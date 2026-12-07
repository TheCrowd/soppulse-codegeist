# SOPPulse — User & Administrator Guide

**Version:** `3.2.0` (Cloud — *Runs on Atlassian* Zero External Egress)  
**Compatible Products:** Confluence Cloud (Required) • Jira Service Management / Jira Cloud (Connected) • Atlassian Rovo • Atlassian Remote MCP Server v2

---

## 1. Overview

**SOPPulse** keeps regulated Standard Operating Procedures (SOPs) in **Confluence Cloud** synchronized with real field resolutions closed in **Jira Service Management (JSM)**.

Instead of letting AI blindly overwrite critical procedures, SOPPulse enforces a governed, closed-loop CAPA workflow entirely inside Atlassian's trust boundary:
- **Zero External Data Egress:** All AI drafting (`claude-haiku-5-5`) and independent faithfulness auditing (`claude-sonnet-5-5`) run natively on Atlassian-hosted `@forge/llm`.
- **Fail-Closed Safety Gates:** Blocks hallucinated specifications, deleted Lockout/Tagout (LOTO) steps, safety polarity inversions, and untrusted customer-comment prompt injection; flags single-source human typos with `WARN` (`SINGLE-SOURCE`).
- **Human-Only CAPA Electronic Sign-Off:** Final Confluence publication requires an authenticated human supervisor (`api.asUser()` + verified Atlassian `accountId`) and posts bidirectional CAPA closure comments back onto every source JSM ticket.

---

## 2. Installation & First-Run Setup

### Prerequisites
- An Atlassian Cloud site with **Confluence Cloud** and **Jira Service Management** (or Jira Cloud).
- **Jira Administrator** or **Project Administrator** permissions to save workspace configuration in SOPPulse Settings.

### Step-by-Step Setup
1. Install **SOPPulse** from the Atlassian Marketplace onto your Atlassian site (connect both **Confluence** and **Jira** during installation).
2. Open the Confluence Space that stores your Standard Operating Procedures (for example, space key `SOP`).
3. In the Confluence left sidebar, click **Apps → SOPPulse Command Center**.
4. **First-Run Workspace Setup:**  
   Because SOPPulse runs strictly against live Atlassian Cloud data by default (`demoModeFallback: false`), a newly installed blank site displays a **First-Run Workspace Setup** card with two options:
   - **Connect Live Data (Production):** Click **Open Settings to Configure Space & Project**, enter your **Confluence Space Key** (e.g., `SOP`) and **JSM Project Key** (e.g., `OPS` or `ENGS`), set your **Lookback Days** (default `30`) and **Faithfulness Gate Threshold** (`70%–100%`, default `85%`), then click **Save**.
   - **Evaluate in Sandbox Mode:** Click **Enable Smart Factory Demo Mode (Explicit Opt-In)** to load a built-in industrial dataset (4 SOPs, 18 incidents) without touching live Jira or Confluence data.

---

## 3. Using the SOPPulse Command Center

### A. Executive KPIs & Plant SOP Health Matrix
- **Active SOP Drift Alerts:** Pending SOP revisions awaiting supervisor review or CAPA sign-off.
- **Healed SOPs Published:** Controlled SOP revisions published with an immutable CAPA audit trail.
- **Mean Faithfulness Eval:** Average claim-level groundedness across pending drafts.
- **CAPA Effectiveness (ISO 9001 / 13485):** Compares closed JSM incident counts before vs. after each published SOP revision, displaying verified `Recurrence ↓ X% (pre→post)` badges inside the **Plant SOP Health & CAPA Effectiveness Matrix**.

### B. Running a Drift Scan
- Click **Run Drift Scan** in the top bar (or rely on the daily scheduled trigger).
- SOPPulse executes a 4-stage asynchronous pipeline on Forge Async Events (`@forge/events`, 300s worker timeout):
  1. **Fetch JSM & Confluence** (paginated REST APIs)
  2. **Root-Cause Clustering** (groups recurring equipment/process faults; ignores noise tickets)
  3. **Draft Diff** (`claude-haiku-5-5` fast drafter with inline `[TICKET-KEY]` citations)
  4. **Faithfulness Judge** (`claude-sonnet-5-5` independent auditor + deterministic safety guardrails)

### C. Reviewing Diffs, Citations & Inline HITL Editing
1. Select any proposal in the **SOP Drift Queue** (or click a drifted SOP card in the Health Matrix).
2. Open the **SOP Diff & Drift** tab and toggle between **Side-by-Side Split** and **Unified Diff**.
3. Click any blue inline citation chip (e.g., `[ENGS-30]`) to open the **JSM Evidence Drawer** showing the exact technician resolution text and internal field comments.
4. Click **Edit Section** on any section to polish wording inline; saving automatically re-runs the Faithfulness Eval Gate.

### D. Faithfulness Eval Gate & Multi-Source Corroboration
Switch to the **Faithfulness Eval** tab to inspect claim-by-claim verification:
- **`PASS` (Green):** Every claim is supported on exact token boundaries, all safety invariants are preserved, the independent Sonnet Judge succeeded, and modified parameters are corroborated by **≥ 2 independent tickets or ≥ 2 distinct engineers** (`CORROBORATED` badge).
- **`WARN` (Amber):** Triggered when a parameter appears in only 1 ticket/engineer (`SINGLE-SOURCE` warning against typos), when a safety step was reordered, or when the LLM Judge was unavailable (`deterministic-only` fail-safe).
- **`BLOCK` (Red):** Triggered on hallucinated measurements/part codes, fabricated ticket citations, per-line LOTO/safety deletions, safety polarity inversions (`Bypass interlock`), or untrusted customer-comment injections.
- **Live Stress-Test:** Click **Simulate Hallucination Trap** at any time to verify the red `BLOCK` gate locking publication, then click **Restore Grounded Draft**.

### E. Controlled CAPA Electronic Sign-Off & Bidirectional JSM Closure
1. Click **Approve & CAPA Sign-off** on a verified proposal.
2. Enter your **CAPA Reference ID** (e.g., `CAPA-2026-041`), select the **Compliance Framework** (`ISO 9001 / IATF 16949`, `ISO 13485 / FDA CAPA`, or `General Ops`), check the **Controlled SOP Attestation** box, and click **Sign & Publish Controlled SOP**.
3. SOPPulse verifies your authenticated Atlassian `accountId` (`/rest/api/3/myself`), checks Confluence optimistic concurrency (`SOP_VERSION_CONFLICT` prevents overwriting concurrent edits), publishes the new SOP version preserving lists/tables/macros, embeds a **CAPA Audit Trail** callout, shows an **`Open Published SOP ↗`** button, and automatically posts **CAPA closure comments** back onto every cited JSM ticket.

---

## 4. Event-Driven Trigger & JSM Issue Panel

- **Zero-Touch Auto-Drift Alert (`avi:jira:updated:issue`):** Whenever a JSM ticket in your configured project transitions to a **Resolved / Done / Closed** status, SOPPulse checks its trusted technician resolution against the matched Confluence SOP. If parameters diverge, SOPPulse posts a single idempotent internal comment (`[SOPPulse Auto-Drift Check]`) linking directly to the Command Center.
- **JSM Issue Panel (`SOPPulse SOP Drift Check`):** Open any JSM incident ticket and expand the **SOPPulse SOP Drift Check** panel to see the matched Confluence SOP, match confidence, and linked revision proposal.

---

## 5. Atlassian Rovo Agent & External MCP Integration

SOPPulse exposes 4 governed tools to both **Atlassian Rovo Chat** (`SOPPulse Healer Agent`) and external **MCP clients** via Atlassian's managed Forge MCP endpoint (`https://mcp.atlassian.com/forge/7714c6a8-9cc3-49b9-9c79-46a5d3ccc1b7`):
- `scan-incident-drift` — Fast-path (< 2s) cluster detection + async drafting queue
- `generate-sop-draft` — Draft an evidence-cited update for a specific cluster or issue key
- `evaluate-sop-draft` — Audit claim-level faithfulness and safety invariants
- `publish-sop-revision` — Queues a verified `PASS` proposal into **`AWAITING_CAPA_SIGN_OFF`** and returns the Command Center URL

> **Non-Bypassable Governance:** Neither Rovo nor MCP can override `WARN`/`BLOCK` gates, self-sign CAPA attestations, or publish directly to Confluence. Final sign-off always happens by an authenticated human supervisor in the Command Center.

### Connecting an External MCP Client (Claude Code / Cursor / VS Code / MCP Inspector)
1. **Enable External Exposure (One-Time Site Admin Step):** Open **Atlassian Administration (`admin.atlassian.com`) → Apps → Sites → `[Your Site]` → Connected apps → SOPPulse → Tools** and enable **Expose tools to MCP-compatible apps**.
2. **Add the Forge MCP Endpoint (Streamable HTTP + OAuth 2.1):**
   ```bash
   claude mcp add --transport http soppulse https://mcp.atlassian.com/forge/7714c6a8-9cc3-49b9-9c79-46a5d3ccc1b7
   ```
3. Complete OAuth 2.1 login, select the Atlassian site where SOPPulse is installed, and invoke any SOPPulse tool directly from your IDE or terminal.

---

## 6. Permissions & Troubleshooting

- **Why can't I save Settings?** Updating space/project bindings or gate thresholds requires **Jira Administrator** or **Project Administrator** permissions (`/rest/api/3/mypermissions`, fail-closed). Thresholds are strictly bounded between `70%` and `100%`.
- **Why did publishing fail with `SOP_VERSION_CONFLICT`?** Someone edited the Confluence SOP page after the draft was generated. Run a fresh drift scan to rebase the draft onto the latest page version before signing off.
- **Need Help?** See [`docs/SUPPORT.md`](SUPPORT.md) or open an issue at https://github.com/TheCrowd/soppulse-codegeist/issues.
