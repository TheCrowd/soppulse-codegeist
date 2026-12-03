# SOPPulse — Codegeist 2026 Devpost Submission Package

> Ready-to-paste English copy aligned to Codegeist 2026 judging criteria (**Theme Alignment, Quality of Idea, Technical Implementation, Design & UX, Presentation**) and targeted tracks.

---

## Project Metadata

- **Project Name:** `SOPPulse`
- **Elevator Pitch / Tagline (≤ 200 chars):**  
  `Zero-egress AI guardian that turns closed JSM incidents into citation-grounded Confluence SOP revisions—backed by tiered Claude 5.5 eval gates and non-bypassable human CAPA sign-off.`
- **Main Track:** `Apps for Specialized Industries`
- **Bonus Tracks:**
  - `Best Agents` (Rovo Agent — `SOPPulse Healer Agent`)
  - `Best App with Atlassian MCP` (`rovo:mcp` — `SOPPulse Industrial SOP MCP` via `https://mcp.atlassian.com/v2/mcp`)
  - `Best Marketplace Published App` (free Marketplace listing + *Runs on Atlassian* `v3.0.0`)
- **Built With Tags:**  
  `atlassian-forge`, `confluence`, `jira-service-management`, `rovo`, `mcp`, `forge-llm`, `claude`, `typescript`, `react`, `vite`

---

## Inspiration

In high-stakes specialized industries—automotive smart factories, energy grids, and MedTech manufacturing—every minute of unplanned equipment downtime costs thousands of dollars, and outdated procedures create severe safety and regulatory liability (ISO 9001, ISO 13485, FDA 21 CFR Part 11).

Yet the same pattern repeats across plants everywhere: field technicians diagnose a recurring failure in **Jira Service Management (JSM)** (e.g., *"lowering CNC-5X-400 spindle alarm from 75 °C to 62 °C and switching to filter MF-400 stops thermal shutdowns"*), resolve the ticket, and rush to the next line. Meanwhile, the official Standard Operating Procedure in **Confluence** stays frozen at version 1. Weeks later, another shift hits the exact same fault following an obsolete SOP.

Generic AI "summarize & overwrite" bots make this **worse** in regulated environments: one hallucinated bolt torque (`42 Nm` instead of `34 Nm`), one silently deleted Lockout/Tagout (LOTO) warning, or an AI agent self-approving a CAPA revision can hurt an operator or fail an FDA audit. We built **SOPPulse** to deliver the hackathon theme literally: **Build with context. Ship with confidence.**

---

## What It Does

**SOPPulse** is a cross-product Atlassian Forge app (**Confluence Cloud + Jira Service Management + Rovo + Atlassian MCP**) that automates the entire **Incident → Evidence-Cited Diff → Adversarial Faithfulness Audit → Human CAPA Sign-Off → Bidirectional JSM Closure** loop inside Atlassian's zero-egress boundary:

1. **Automated Drift Detection & Domain-Agnostic Clustering:** Scans closed JSM tickets using paginated JQL (`nextPageToken`) and Confluence pages using cursor pagination (`_links.next`), clustering recurring root causes across both hyphenated industrial equipment IDs (`CNC-5X-400`, `PUMP-CL-220`) and general MedTech/facility devices while filtering out noise tickets.
2. **Tiered Atlassian-Hosted AI (`@forge/llm`):** Dynamically discovers active Claude models via `list()` and separates responsibilities:
   - **Fast Drafter (`claude-haiku-5-5`)** drafts evidence-cited, block-preserving Confluence SOP diffs (`<ol>`, `<ul>`, verbatim `<table>` & `<ac:structured-macro>` preservation) with inline `[TICKET-ID]` citations.
   - **Stronger Independent Judge (`claude-sonnet-5-5`)** audits every extracted factual claim against raw JSM resolution text.
3. **Adversarial Claim-Level Faithfulness Gate (Fail-Closed):** Combines the LLM Judge with zero-tolerance deterministic engineering guardrails:
   - Exact token-boundary matching (`5 sec` ≠ `15 sec`, `2 bar` ≠ `1.2 bar`, `v4.2` ≠ `v4.21`).
   - Full engineering units & range bounds (`%`, `MPa`, `kPa`, `kN`, `N·m`, `ft-lb`, `ms`, `mA`, `mV`, `°F`, `°C`, `in`, single-digit ranges like `2–3 min`, bare ≥ 2-digit numbers).
   - **Per-line Safety Deletion & Polarity Guardrails:** Deleting a LOTO/PPE line triggers `BLOCK` even if LOTO appears elsewhere; reversing `"Do not bypass interlock"` → `"Bypass interlock"` triggers `CONTRADICTED` → `BLOCK`; moving an action step before a LOTO prerequisite triggers `WARN`/`BLOCK`.
   - **Fail-Closed Judge:** If `@forge/llm` is unavailable or returns malformed JSON, SOPPulse sets `judgeUnavailable: true` (`deterministic-only`) and caps the gate at `WARN`—never silent `PASS`.
4. **Non-Bypassable Human CAPA Sign-Off & Bidirectional Traceability:**
   - **Command Center UI** (Confluence Space Page) provides a Plant SOP Health Matrix, Side-by-Side Split Diff, clickable `[TICKET-ID]` Evidence Drawer, inline HITL editing, and a live **`Simulate Hallucination Trap`** button.
   - Final publication requires an authenticated human supervisor (`api.asUser()` + verified `/rest/api/3/myself` `accountId`), rejects stale concurrent edits with `SOP_VERSION_CONFLICT`, embeds an immutable CAPA Audit Trail table in Confluence, links directly to the published SOP (`Open Published SOP ↗`), and writes **reverse CAPA closure comments** back onto every source JSM ticket.
5. **Governed Rovo Agent (`rovo:agent`) & External MCP Server (`rovo:mcp`):**
   - Exposes 4 typed Forge actions (`scan-incident-drift`, `generate-sop-draft`, `evaluate-sop-draft`, `publish-sop-revision`) to both **Rovo Chat** and external MCP clients via **`https://mcp.atlassian.com/v2/mcp`**.
   - **Zero Gate Bypass:** No `forceOverride` parameter exists on Rovo/MCP. Any `WARN`/`BLOCK` draft is refused with a Command Center review link, and even `PASS` drafts transition strictly to `AWAITING_CAPA_SIGN_OFF`—ensuring AI can assist relentlessly while **only a verified human** signs regulated CAPA approvals.

---

## How We Built It

- **Platform & Runtime:** Atlassian Forge (`nodejs22.x`), TypeScript, React + Vite Custom UI (`@forge/bridge`), `@forge/api`, `@forge/kvs`, `@forge/events` (300s async pipeline consumer), and `@forge/llm`.
- **100% Runs on Atlassian (Zero Data Egress):** Zero external `fetch()` calls in `src/`. Both `development` and `production` (`v3.0.0`) are verified **eligible for the Runs on Atlassian program**.
- **Production-Grade Storage & Governance:**
  - Isolated per-proposal KVS keys (`soppulse:proposal:<id>`) + index key to prevent KVS size-limit exhaustion and parallel worker clobbering.
  - Bounded concurrency helper (`runWithConcurrency(..., 3)`) for Confluence/JSM batch calls.
  - Fail-closed admin RBAC (`/rest/api/3/mypermissions`) on `updateConfig` with `[70%, 100%]` threshold clamping.
  - Explicit First-Run Onboarding card (`demoModeFallback: false` by default; no silent fallback to mock data).

---

## Challenges We Ran Into (And How Red-Teaming Made SOPPulse Stronger)

1. **Adversarial Guardrail Edge Cases:** Our initial deterministic verifier passed naive happy-path tests, but red-team probing revealed subtle bypasses: substring matches (`5 sec` matching `15 sec`, `v4.2` matching `v4.21`), missing lower bounds in ranges (`2–3 min`), deleting one LOTO line while another LOTO line remained, inverting `"Do not bypass interlock"` into `"Bypass interlock"`, and reordering an action ahead of LOTO. We rebuilt `evalService.ts` with token-boundary parsing, per-line safety diffing, negation/polarity checks, and ordering invariants—then locked all 4 probes into our permanent **21-case adversarial benchmark**.
2. **Preventing AI Self-Approval via Rovo & MCP:** Early drafts let Rovo/MCP publish directly on `PASS`, which would effectively allow an AI agent to stamp a human CAPA attestation. We hardened `publish-sop-revision` so Rovo/MCP can only queue `PASS` proposals into `AWAITING_CAPA_SIGN_OFF` and link the supervisor to the authenticated UI.
3. **Confluence Storage Format Fidelity:** Regex paragraph replacement destroys tables and Confluence macros. We engineered block-level patching in `confluenceService.ts` that emits semantic `<ol>/<ul>` lists while preserving existing `<table>` and `<ac:structured-macro>` blocks verbatim, guarded by `SOP_VERSION_CONFLICT` optimistic locking.

---

## Accomplishments That We're Proud Of

- **Verified Runs on Atlassian (`v3.0.0`):** Zero external egress across both `development` and `production` deployments, keeping sensitive factory and MedTech CAPA records strictly inside Atlassian Cloud.
- **Reproducible 21/21 Adversarial Eval Benchmark & 16/16 Security Unit Tests:** `100%` grounded faithfulness, **`14/14 (100%)` adversarial trap recall**, `100%/100%` clustering precision & recall, and `0` Forge lint errors/warnings.
- **Real Cloud `@forge/llm` Tiered Telemetry:** Verified live in Forge Cloud with `claude-haiku-5-5` (11.3s / 5,549 tokens) drafting and `claude-sonnet-5-5` (8.4s / 3,411 tokens) judging.
- **True Bidirectional CAPA Closed Loop:** JSM Incidents → Confluence SOP v2 (`asUser()` + `accountId`) → Reverse CAPA Closure Comments posted back to every source JSM ticket.

---

## What We Learned

- **Separation of Drafter vs. Judge Matters:** Pairing a fast drafter (`claude-haiku-5-5`) with a stronger independent judge (`claude-sonnet-5-5`) plus deterministic engineering guardrails gives far better latency, cost efficiency, and safety reliability than using one model to grade its own work.
- **Governance Must Be Enforced in the Backend, Not Prompts:** Prompt instructions alone cannot stop an agent from bypassing a compliance gate; removing `forceOverride` from `manifest.yml` and enforcing authenticated `asUser()` state machines in `workflowService.ts` guarantees compliance across UI, Rovo, and MCP alike.

---

## What's Next for SOPPulse

- **21 CFR Part 11 Multi-Signature Workflows:** Sequential Quality Assurance + Plant Safety Officer dual sign-offs with periodic SOP review reminders.
- **Confluence Attachment & Diagram Drift:** Extending claim verification to embedded P&ID schematics and calibration tables.
- **Enterprise Multi-Plant Rollout:** Cross-space SOP fleet dashboards and automated effectiveness verification (confirming repeat JSM incident rates drop 30 days post-SOP publication).

---

## Judge 3-Minute Test Guide

1. **Install SOPPulse** via our Marketplace / Distribution link onto a Confluence + Jira Service Management site (or watch our live deployment on `one-atlas-wfay.atlassian.net`).
2. **Open Confluence → `SOPPulse Command Center`:**
   - First-time blank sites show a clean **First-Run Onboarding Card** (bind your JSM Project & Confluence Space in **Settings**, or toggle explicit Demo Mode for instant sandbox exploration).
   - Click **`Scan Incidents`** to watch the 4-stage `@forge/events` async pipeline populate the **Plant SOP Health Matrix**.
3. **Inspect & Red-Team a Proposal:**
   - Open any proposal → compare **Side-by-Side Split Diff** → click an inline `[ENGS-30]` badge to inspect raw JSM resolution evidence.
   - Click **`Simulate Hallucination Trap`** to verify instant **`BLOCK`** enforcement in the Faithfulness Eval Inspector.
4. **Sign & Close the CAPA Loop:**
   - Reset the trap, enter a CAPA ID (e.g. `CAPA-2026-041`), attest, and click **`Sign & Publish CAPA Revision`**.
   - Click **`Open Published SOP ↗`** to see Confluence v2 + CAPA Audit Trail with your real Atlassian `accountId`, then open the cited JSM ticket to see the automatic **reverse CAPA closure comment**.
5. **Verify Rovo & Atlassian MCP:**
   - In Rovo Chat, ask **`SOPPulse Healer Agent`** to scan drift and submit a proposal—confirm it queues `AWAITING_CAPA_SIGN_OFF` rather than bypassing human sign-off.
   - Connect any MCP client (Claude Code / Cursor) to `https://mcp.atlassian.com/v2/mcp` and invoke `scan-incident-drift`, `evaluate-sop-draft`, and `publish-sop-revision`.
