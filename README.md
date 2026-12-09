# SOPPulse — Industrial SOP Drift & CAPA Guardian

[![CI](https://img.shields.io/badge/CI-Typecheck%20%7C%2019%20Tests%20%7C%2023%20Evals-1f845a)](.github/workflows/ci.yml)
[![Runs on Atlassian](https://img.shields.io/badge/Runs%20on%20Atlassian-Zero%20Egress%20Verified-0c66e4)](SECURITY.md)
[![License: MIT](https://img.shields.io/badge/License-MIT-5e4db2)](LICENSE)

> **Atlassian Codegeist 2026 Submission**  
> **Theme:** *Build with context. Ship with confidence.*  
> **Main Track:** Apps for Specialized Industries (Smart Manufacturing, Energy & MedTech CAPA Operations)  
> **Bonus Tracks:** Best Agents (Rovo) • Best App with Atlassian MCP • Best Marketplace Published App  
> **Platform Trust:** Verified **Eligible for the Runs on Atlassian Program** (`v3.5.0` — Zero External Data Egress)  
> **Demo Video (3 min):** [Watch SOPPulse Live Demo on YouTube](https://youtu.be/JyG6QXwVbv0)

**SOPPulse** eliminates regulated-industry **"SOP Rot"** across **Jira Service Management (JSM)** and **Confluence Cloud**. When field technicians fix recurring equipment failures in JSM and close incidents, Confluence Standard Operating Procedures (SOPs) silently fall out of sync with reality—causing repeat downtime, missed safety interlocks, and ISO/FDA audit findings.

SOPPulse closes the loop end-to-end inside Atlassian's trust boundary—and doesn't just block AI hallucinations, **it also defends against human typos and ticket prompt injection**:
1. **Event-Driven Zero-Touch Trigger (`avi:jira:updated:issue`) & Paginated Scanning:** The moment a technician resolves a JSM ticket, SOPPulse checks for divergence against the matched Confluence SOP and posts an idempotent internal drift alert—backed by scheduled/manual full scans on Forge Async Events (`@forge/events`).
2. **Tiered Atlassian-Hosted AI (`@forge/llm`):** Uses **`claude-haiku-5-5`** for fast block-preserving diff drafting and an independent stronger **`claude-sonnet-5-5`** judge to audit every claim.
3. **Adversarial Faithfulness + Multi-Source Corroboration Gate (23/23 PASS, 16/16 Trap Recall):** Enforces exact token boundaries, full engineering units, per-line LOTO deletion/polarity/reordering guards, **trusted-author evidence filtering** (ignoring untrusted customer/reporter comments), and **multi-source corroboration** (≥ 2 tickets or ≥ 2 engineers, else forced `WARN` + `SINGLE-SOURCE` badge).
4. **Non-Bypassable Human CAPA Sign-Off & ISO Effectiveness Verification:** Requires an authenticated human supervisor (`api.asUser()` + verified `accountId`), posts **bidirectional CAPA closure comments** back to every source JSM ticket, and tracks **pre- vs. post-CAPA recurrence reduction (`Recurrence ↓ X%`)** in the Plant SOP Health Matrix.

---

## System Architecture (Zero External Egress • Runs on Atlassian)

```mermaid
flowchart LR
    subgraph JSM["Jira Service Management"]
        T["Closed Incidents\n(/rest/api/3/search/jql\nnextPageToken pagination)"]
        JP["JSM Issue Panel\n(SOP Drift Check)"]
        JCM["Bidirectional CAPA\nClosure Comments (asUser)"]
    end

    subgraph Forge["Atlassian Forge v3.5.0 (nodejs22.x • Runs on Atlassian)"]
        TR["Scheduled Trigger\n& Manual Scan"] --> Q["Forge Async Queue\n(@forge/events • 300s)"]
        Q --> CL["Root-Cause Clustering\n& Domain-Agnostic Matcher"]
        CL --> DR["Fast Drafter\n@forge/llm (claude-haiku-5-5)"]
        DR --> EV["Adversarial Faithfulness Gate\nDeterministic Guardrails +\nIndependent Judge (claude-sonnet-5-5)"]
        EV --> KV["Forge Storage (@forge/kvs)\nIsolated Per-Proposal Keys"]
        ACT["4 Governed Forge Actions\n(scan / draft / eval / submit-for-CAPA)"]
        RA["rovo:agent\n(SOPPulse Healer Agent)"] --> ACT
        MCP["rovo:mcp\n(SOPPulse Industrial SOP MCP)"] --> ACT
    end

    subgraph Conf["Confluence Cloud"]
        UI["SOPPulse Command Center\n(Health Matrix • Split Diff • HITL Edit\nEval Inspector • CAPA E-Signature)"]
        SOP["Block-Preserving SOP Pages\n(/wiki/api/v2/pages • SOP_VERSION_CONFLICT\nCAPA Audit Trail + accountId)"]
    end

    T --> CL
    KV --> UI
    UI -->|"Human CAPA Sign-Off (asUser)"| SOP
    UI -->|"Reverse CAPA Traceability"| JCM
    ACT -->|"PASS -> AWAITING_CAPA_SIGN_OFF\nWARN/BLOCK -> Refused"| KV
    JP --> UI
```

---

## Key Capabilities & Security Hardening

### 1. Cross-Product Regulated Workflow (Confluence + JSM)
- **Confluence Space Page (`SOPPulse Command Center`)**:
  - **First-Run Onboarding Card** when a workspace has not yet been bound to a JSM project / Confluence space (no silent fallback to mock data; `demoModeFallback` defaults strictly to `false`).
  - **Executive KPI Strip** with transparent MTTR formula (`1.4h avg MTTR × clustered tickets`), **Plant SOP Health Matrix**, and a 4-stage async scan progress stepper.
  - **Side-by-Side Split Diff & Inline HITL Editor** with clickable `[TICKET-ID]` evidence drawers and live **Simulate Hallucination Trap** demo trigger.
  - **Controlled CAPA Electronic Sign-Off**: Verifies the authenticated user via `/rest/api/3/myself` (`accountId` + `displayName`), publishes to Confluence via `api.asUser()`, preserves `<ol>`/`<ul>`/`<table>`/`<ac:structured-macro>` blocks, writes an immutable CAPA Audit Trail callout, displays a direct **`Open Published SOP ↗`** button, and automatically posts **CAPA closure comments** back to every source JSM incident ticket.
- **JSM Issue Panel (`SOPPulse SOP Drift Check`)**: Embedded directly on field incident tickets to surface linked SOP drift status and open the relevant proposal.

### 2. Tiered Atlassian-Hosted AI (`@forge/llm`) & Production Unit Economics
- **Dynamic Runtime Model Selection (`list()`)**: Resolves the newest `ACTIVE` Claude tiers automatically—**`claude-haiku-5-5`** for high-throughput structured drafting and **`claude-sonnet-5-5`** as the stronger independent evaluator.
- **Observed Live Cloud Latency & Per-Revision Unit Economics** (measured directly via `forge logs` on Forge Cloud):

| Pipeline Stage | Model / Runtime | Observed Latency | Observed Tokens | Est. Unit Cost / SOP Revision* |
| :--- | :--- | :---: | :---: | :---: |
| 1. Model Tier Discovery | `@forge/llm` `list()` (10 `ACTIVE` models) | < 250 ms | 0 | \$0.000 |
| 2. Evidence-Cited Diff Drafting | `claude-haiku-5-5` (Fast Drafter) | **11.33 s** (`11,329 ms`) | **5,549 tokens** (~80% in / 20% out) | ~\$0.009 – \$0.012 |
| 3. Independent Claim Audit | `claude-sonnet-5-5` (Stronger Judge) | **8.43 s** (`8,431 ms`) | **3,411 tokens** (~85% in / 15% out) | ~\$0.014 – \$0.020 |
| 4. Deterministic Safety Guardrails | Forge `nodejs22.x` (Boundaries, LOTO, Corroboration) | **< 10 ms** | 0 | \$0.000 |
| **Total per SOP Revision** | **Runs on Atlassian (Zero External Egress)** | **~19.8 s** (async 300s queue) | **8,960 tokens** | **~\$0.02 – \$0.03 / revision** |

<sub>*Cost estimate calculated from observed cloud token counts using standard Claude Haiku/Sonnet API list-price ratios for production TCO sizing; inside Forge, inference executes natively via Atlassian-hosted `@forge/llm` with zero external billing keys. Even a plant publishing 100 controlled SOP updates/month spends ~\$2–\$3 in compute vs. thousands of dollars saved per avoided repeat equipment outage.</sub>

- **Zero-Egress Guarantee**: Zero external `fetch()` calls in `src/`. Both `development` and `production` (`v3.1.0`) are officially certified **eligible for the Runs on Atlassian program**.
- **Atlassian-Native UI**: Uses Atlassian Design System tokens (`--ds-*` via `@forge/bridge` `view.theme.enable()`) for automatic Confluence/Jira Light & Dark Mode parity, skeleton loaders, and clear empty states.

### 3. Adversarial Faithfulness Eval Gate (Red-Team Hardened)
Every proposed SOP diff passes a two-layer fail-closed gate before it can ever be approved:
- **Exact Token-Boundary Verification**: Eliminates substring collisions (`5 sec` cannot match `15 sec`; `2 bar` cannot match `1.2 bar`; `v4.2` cannot match `v4.21`).
- **Full Engineering Unit & Range Coverage**: Audits `%`, `MPa`, `kPa`, `kN`, `N·m`/`N-m`, `ft-lb`, `ms`, `mA`, `mV`, `°F`, `°C`, `bar`, `in`/`inch`, range lower & upper bounds (e.g. `2–3 min`), part codes, and bare ≥ 2-digit numbers.
- **Per-Line Safety & Semantic Guardrails**:
  - **Per-line LOTO / Safety Deletion**: Deleting a safety line (e.g. `"Apply LOTO before opening panel"`) triggers `BLOCK` even if another line still mentions LOTO.
  - **Polarity Inversion & Unsafe Bypass Blocking**: Reversing `"Do not bypass interlock"` → `"Bypass interlock"` or introducing `bypass`/`skip`/`override`/`disable` + safety object (`interlock`, `guard`, `e-stop`, `LOTO`) triggers `CONTRADICTED` → `BLOCK`.
  - **Safety Step Reordering Check**: Moving an action step ahead of a LOTO / de-energize prerequisite triggers at least `WARN` (and `BLOCK` if paired with safety removal).
- **Multi-Source Corroboration & Trusted-Author Filtering**:
  - **Trusted-Author Rule**: Technical parameter grounding ONLY trusts resolver-authored `resolutionNotes` and internal technician comments—reporter/customer public comments and ticket descriptions are excluded to neutralize prompt injection (`EVAL-23` → `BLOCK`).
  - **Multi-Source Corroboration**: Newly introduced or altered technical specs (thresholds, torque, pressure, part codes, firmware) require independent corroboration across **≥ 2 JSM tickets OR ≥ 2 distinct engineers**. Single-source entries (e.g. a human typo like `99 Nm`) force `WARN` and render a **`SINGLE-SOURCE`** badge in the UI (`EVAL-22`).
- **ISO 9001 / 13485 CAPA Effectiveness Verification**: Automatically compares closed JSM incident recurrence in the N-day window before vs. after each published SOP revision, displaying verifiable `Recurrence ↓ X% (pre → post)` metrics right in the Plant SOP Health Matrix.
- **Fail-Closed Judge Behavior**: If `@forge/llm` is unavailable or returns malformed JSON, the report marks `judgeUnavailable: true` (`deterministic-only`) and enforces at least `WARN`—never silent `PASS`.

### 4. Non-Bypassable Rovo & Atlassian MCP Governance
- Exposes 4 governed Forge actions to both **`SOPPulse Healer Agent`** (`rovo:agent`) and **`SOPPulse Industrial SOP MCP`** (`rovo:mcp`, `tag: soppulse`):
  - `scan-incident-drift`
  - `generate-sop-draft`
  - `evaluate-sop-draft`
  - `publish-sop-revision`
- **Strict Separation of Duties (ISO 9001 / FDA 21 CFR Part 11)**:
  - No `forceOverride` parameter exists on Rovo or MCP.
  - On `WARN` or `BLOCK`, `publish-sop-revision` returns `REJECTED_REQUIRES_HUMAN_REVIEW` with a direct Command Center link.
  - Even on `PASS`, Rovo/MCP **cannot self-sign CAPA or publish directly**—it transitions the proposal to `AWAITING_CAPA_SIGN_OFF` for an authenticated human supervisor to execute final sign-off in the Command Center.
- **Production Integrity Guards**:
  - **Optimistic Concurrency**: Throws `SOP_VERSION_CONFLICT` if the Confluence SOP was edited concurrently after draft generation.
  - **Admin RBAC**: `updateConfig` verifies Jira admin permissions via `/rest/api/3/mypermissions` (fail-closed) and clamps faithfulness thresholds to `[70%, 100%]`.
  - **Isolated KVS Storage**: Uses per-proposal keys (`soppulse:proposal:<id>`) + index key to avoid KVS item size limits and concurrent write clobbering.

---

## Reproducible Adversarial Benchmark & Test Suite

Run `npm test && npm run eval` locally to reproduce every metric (full output in [`evals/EVAL_REPORT.md`](evals/EVAL_REPORT.md)):

| Verification Metric | Measured Result |
| :--- | :---: |
| Unit, Governance, Effectiveness & Trigger Tests (`npm test`) | **19 / 19 PASS** |
| Adversarial Faithfulness Eval Benchmark (`npm run eval`) | **23 / 23 PASS (100%)** |
| Grounded Industrial SOP Updates Mean Faithfulness | **100%** |
| Adversarial Trap Recall (hallucinations, boundaries, units, LOTO, polarity, reordering, single-source typo, prompt injection, version conflict) | **16 / 16 (100%)** |
| Judge Unavailable Fail-Safe (`judgeUnavailable: true` → `WARN`) | **100% Enforced** |
| End-to-End Cluster Precision / Recall (18 tickets, 3 clusters, 2 noise tickets) | **100% / 100%** |
| Forge Static & Security Lint (`forge lint`) | **0 Errors, 0 Warnings** |
| Runs on Atlassian Certification (`development` & `production` v3.1.0) | **Eligible (Zero Egress)** |

---

## Quick Start (Local Development & Verification)

Prerequisites: **Node.js 22.x or 24.x LTS** and **`@forge/cli`**.

```bash
# 1. Install backend & Custom UI dependencies
npm install
npm --prefix static/command-center install

# 2. Typecheck, run all 16 unit/security tests, and run the 21-case adversarial Eval suite
npx tsc --noEmit
npm test
npm run eval

# 3. Build Custom UI production bundle for Forge
npm run build:ui

# 4. Preview the interactive UI locally in your browser (Confluence + JSM switcher built in)
npm --prefix static/command-center run dev
```

---

## Deploying to Atlassian Cloud & Connecting External MCP

1. **Authenticate, lint, build, and deploy:**
   ```bash
   forge login
   npm run build:ui
   forge deploy --non-interactive
   forge deploy -e production --non-interactive
   forge install --site <your-site>.atlassian.net --product confluence
   forge install --site <your-site>.atlassian.net --product jira
   ```
2. **Seed or Reset Smart Factory Cloud Demo Data:**
   Copy `.env.example` to `.env`, configure your Atlassian email, Classic API token, and site URL, then run:
   ```bash
   # Seed 4 Confluence SOP pages + 18 closed JSM incidents
   npx tsx scripts/seed-cloud.ts --site <your-site>.atlassian.net --project ENGS --space SOP

   # Reset Confluence SOPs back to v1 baseline before a clean demo recording
   npx tsx scripts/reset-cloud.ts --site <your-site>.atlassian.net --space SOP
   ```
3. **Connect an External MCP Client to SOPPulse's Forge MCP Server:**
   - First, enable external MCP exposure once in **Atlassian Administration (`admin.atlassian.com`) → Apps → Sites → `[Your Site]` → Connected apps → `SOPPulse` → Tools → Enable "Expose tools to MCP-compatible apps"**.
   - Connect any MCP client (Claude Code, Cursor, VS Code, or `@modelcontextprotocol/inspector`) using **Streamable HTTP + OAuth 2.1**:
     ```bash
     # Claude Code
     claude mcp add --transport http soppulse https://mcp.atlassian.com/forge/7714c6a8-9cc3-49b9-9c79-46a5d3ccc1b7

     # Or test visually with the official MCP Inspector
     npx -y @modelcontextprotocol/inspector
     ```
   Complete OAuth 2.1 login, choose the Atlassian site where SOPPulse is installed, and invoke `scan-incident-drift`, `generate-sop-draft`, `evaluate-sop-draft`, and `publish-sop-revision`.

---

## Submission & Compliance Docs

- **Security Architecture & Threat Model:** [`SECURITY.md`](SECURITY.md)
- **License (MIT):** [`LICENSE`](LICENSE)
- **Privacy Policy & Security Architecture:** [`docs/PRIVACY.md`](docs/PRIVACY.md)
- **Atlassian Marketplace & External MCP Verification Kit:** [`docs/MARKETPLACE_LISTING.md`](docs/MARKETPLACE_LISTING.md)
- **4-Minute Demo Video Script:** [`docs/DEMO_SCRIPT.md`](docs/DEMO_SCRIPT.md)
- **Devpost Submission Package:** [`docs/DEVPOST_SUBMISSION.md`](docs/DEVPOST_SUBMISSION.md)
- **Reproducible Adversarial Eval Report:** [`evals/EVAL_REPORT.md`](evals/EVAL_REPORT.md)
