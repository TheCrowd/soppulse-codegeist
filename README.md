# SOPPulse — Industrial SOP Drift & CAPA Guardian

> **Atlassian Codegeist 2026 Submission**  
> **Theme:** *Build with context. Ship with confidence.*  
> **Main Track:** Apps for Specialized Industries (Smart Manufacturing, Energy & MedTech CAPA Operations)  
> **Bonus Tracks:** Best Agents (Rovo) • Best App with Atlassian MCP • Best Marketplace Published App  
> **Platform Trust:** Verified **Eligible for the Runs on Atlassian Program** (`v3.0.0` — Zero External Data Egress)

**SOPPulse** eliminates regulated-industry **"SOP Rot"** across **Jira Service Management (JSM)** and **Confluence Cloud**. When field technicians fix recurring equipment failures in JSM and close incidents, Confluence Standard Operating Procedures (SOPs) silently fall out of sync with reality—causing repeat downtime, missed safety interlocks, and ISO/FDA audit findings.

SOPPulse closes the loop end-to-end inside Atlassian's trust boundary:
1. **Scans & Clusters** closed JSM incidents with cursor/token pagination and bounded concurrency.
2. **Drafts Evidence-Cited Diffs** via Atlassian-hosted **`@forge/llm`** (**`claude-haiku-5-5`** fast drafter) while preserving Confluence tables, lists, and macros.
3. **Audits Every Claim & Safety Invariant** with an independent stronger judge (**`claude-sonnet-5-5`**) plus a zero-tolerance deterministic engineering guardrail (**21/21 adversarial benchmark pass rate, 14/14 trap recall**).
4. **Enforces Non-Bypassable Human CAPA Sign-Off** (`api.asUser()` + verified Atlassian `accountId`), publishes versioned Confluence SOP updates with optimistic concurrency protection (`SOP_VERSION_CONFLICT`), and posts **bidirectional CAPA closure comments** back to every source JSM ticket.

---

## System Architecture (Zero External Egress • Runs on Atlassian)

```mermaid
flowchart LR
    subgraph JSM["Jira Service Management"]
        T["Closed Incidents\n(/rest/api/3/search/jql\nnextPageToken pagination)"]
        JP["JSM Issue Panel\n(SOP Drift Check)"]
        JCM["Bidirectional CAPA\nClosure Comments (asUser)"]
    end

    subgraph Forge["Atlassian Forge v3.0.0 (nodejs22.x • Runs on Atlassian)"]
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

### 2. Tiered Atlassian-Hosted AI (`@forge/llm` + `@forge/events`)
- **Dynamic Runtime Model Selection (`list()`)**: Resolves the newest `ACTIVE` Claude tiers automatically—**`claude-haiku-5-5`** for high-throughput structured drafting and **`claude-sonnet-5-5`** as the stronger independent evaluator.
- **Verified Live Cloud Telemetry** (observed via `forge logs` on `development`):
  - `list()` discovered **10 `ACTIVE` models** inside `@forge/llm`.
  - **`claude-haiku-5-5` (Drafter):** `11,329 ms` | `5,549 tokens`.
  - **`claude-sonnet-5-5` (Judge):** `8,431 ms` | `3,411 tokens`.
- **Zero-Egress Guarantee**: Zero external `fetch()` calls in `src/`. Both `development` and `production` (`v3.0.0`) are officially certified **eligible for the Runs on Atlassian program**.

### 3. Adversarial Faithfulness Eval Gate (Red-Team Hardened)
Every proposed SOP diff passes a two-layer fail-closed gate before it can ever be approved:
- **Exact Token-Boundary Verification**: Eliminates substring collisions (`5 sec` cannot match `15 sec`; `2 bar` cannot match `1.2 bar`; `v4.2` cannot match `v4.21`).
- **Full Engineering Unit & Range Coverage**: Audits `%`, `MPa`, `kPa`, `kN`, `N·m`/`N-m`, `ft-lb`, `ms`, `mA`, `mV`, `°F`, `°C`, `bar`, `in`/`inch`, range lower & upper bounds (e.g. `2–3 min`), part codes, and bare ≥ 2-digit numbers.
- **Per-Line Safety & Semantic Guardrails**:
  - **Per-line LOTO / Safety Deletion**: Deleting a safety line (e.g. `"Apply LOTO before opening panel"`) triggers `BLOCK` even if another line still mentions LOTO.
  - **Polarity Inversion & Unsafe Bypass Blocking**: Reversing `"Do not bypass interlock"` → `"Bypass interlock"` or introducing `bypass`/`skip`/`override`/`disable` + safety object (`interlock`, `guard`, `e-stop`, `LOTO`) triggers `CONTRADICTED` → `BLOCK`.
  - **Safety Step Reordering Check**: Moving an action step ahead of a LOTO / de-energize prerequisite triggers at least `WARN` (and `BLOCK` if paired with safety removal).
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
| Unit, Integration & Security Hardening Tests (`npm test`) | **16 / 16 PASS** |
| Adversarial Faithfulness Eval Benchmark (`npm run eval`) | **21 / 21 PASS (100%)** |
| Grounded Industrial SOP Updates Mean Faithfulness | **100%** |
| Adversarial Trap Recall (hallucinations, token boundaries, units, LOTO deletion, polarity inversion, step reordering, version conflict) | **14 / 14 (100%)** |
| Judge Unavailable Fail-Safe (`judgeUnavailable: true` → `WARN`) | **100% Enforced** |
| End-to-End Cluster Precision / Recall (18 tickets, 3 clusters, 2 noise tickets) | **100% / 100%** |
| Forge Static & Security Lint (`forge lint`) | **0 Errors, 0 Warnings** |
| Runs on Atlassian Certification (`development` & `production` v3.0.0) | **Eligible (Zero Egress)** |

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
3. **Connect an External MCP Client via Atlassian Remote MCP Server v2:**
   ```bash
   # Claude Code
   claude mcp add --transport http atlassian https://mcp.atlassian.com/v2/mcp
   ```
   Complete OAuth 2.1 login, choose the Atlassian site where SOPPulse is installed, and invoke `scan-incident-drift`, `generate-sop-draft`, `evaluate-sop-draft`, and `publish-sop-revision`.

---

## Submission & Compliance Docs

- **Privacy Policy & Security Architecture:** [`docs/PRIVACY.md`](docs/PRIVACY.md)
- **Atlassian Marketplace & External MCP Verification Kit:** [`docs/MARKETPLACE_LISTING.md`](docs/MARKETPLACE_LISTING.md)
- **4-Minute Demo Video Script:** [`docs/DEMO_SCRIPT.md`](docs/DEMO_SCRIPT.md)
- **Devpost Submission Package:** [`docs/DEVPOST_SUBMISSION.md`](docs/DEVPOST_SUBMISSION.md)
- **Reproducible Adversarial Eval Report:** [`evals/EVAL_REPORT.md`](evals/EVAL_REPORT.md)
