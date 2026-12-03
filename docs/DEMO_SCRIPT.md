# SOPPulse — 4-Minute Codegeist 2026 Demo Video Script

**Target Duration:** `3:55 – 4:10` (strictly under Devpost's 5-minute limit)  
**Target Live Cloud Site:** `https://one-atlas-wfay.atlassian.net` (Enterprise Forge Demo Site with **Confluence**, **Jira Service Management**, **Rovo**, and **Atlassian MCP**)  
**Data Binding:** Confluence Space **`SOP`** • JSM Project **`ENGS`** (`ENGS-30`–`ENGS-47`)

---

## Pre-Recording 2-Minute Checklist

1. **Reset Confluence SOPs to clean v1 baseline:**
   ```bash
   npx tsx scripts/reset-cloud.ts --site one-atlas-wfay.atlassian.net --space SOP
   ```
2. **Confirm Browser Tabs (1920×1080, 100% zoom, Hide Bookmarks Bar):**
   - **Tab 1:** Confluence `SOP` Space → `SOPPulse Command Center`
   - **Tab 2:** Confluence `SOP-CNC-001` page (showing outdated `75 °C` alarm threshold & clean v1 baseline)
   - **Tab 3:** JSM `ENGS-30` incident ticket (with **SOPPulse SOP Drift Check** issue panel ready)
   - **Tab 4:** Atlassian **Rovo Chat** (`SOPPulse Healer Agent` selected)
   - **Tab 5 (or Split Terminal):** External MCP client (Claude Code / Cursor) connected to `https://mcp.atlassian.com/v2/mcp`
3. **Verify Settings inside Command Center:**
   - Confluence Space Key: `SOP` | JSM Project Key: `ENGS` | Faithfulness Threshold: `90%` | Demo Mode Fallback: **`OFF`**.

---

## Shot-by-Shot Script (`0:00 – 4:00`)

### 0:00 – 0:25 | Hook: The High-Stakes "SOP Rot" Problem (25s)
- **Visual:** Start on **Tab 3 (`ENGS-30`)** showing recurring CNC-5X-400 spindle overheating incidents, then quick cut to **Tab 2 (`SOP-CNC-001`)** showing the outdated `75 °C` spec.
- **Narration:**  
  *"In automotive manufacturing and MedTech plants, every time a technician fixes a machine in Jira Service Management and closes the ticket, the Standard Operating Procedure in Confluence quietly falls behind reality. That 'SOP Rot' leads to repeat downtime, safety violations, and failed ISO audits. Meet **SOPPulse**—an Atlassian-native AI guardian that turns closed JSM incidents into verified, CAPA-compliant Confluence SOP updates—with zero data leaving Atlassian."*

### 0:25 – 0:55 | Live Cloud Async Scan & Plant SOP Health Matrix (30s)
- **Visual:** Switch to **Tab 1 (`SOPPulse Command Center`)**. Show the custom SOPPulse SVG brand header, KPI bar (hover briefly on `Est. Downtime Prevented` showing `1.4h avg MTTR × clustered tickets`), and **Plant SOP Health Matrix**. Click **`Scan Incidents`**.
- **Narration:**  
  *"Inside Confluence, SOPPulse scans our live JSM project `ENGS` against Confluence space `SOP` using paginated APIs and Forge Async Events (`@forge/events`)—so large plants never hit sync timeouts. Under the hood, `@forge/llm` dynamically picks the newest active Claude 5.5 tiers: **`claude-haiku-5-5`** drafts evidence-cited diffs fast, while a stronger independent **`claude-sonnet-5-5`** judge audits every claim."*

### 0:55 – 1:40 | Side-by-Side Split Diff, Citation Drawer & HITL Edit (45s)
- **Visual:** Click the top `CNC-5X-400` proposal. Switch to **Side-by-Side Split Diff**. Click an inline **`[ENGS-30]`** citation badge to open the JSM Evidence Drawer showing raw technician resolution text (`62 °C`, `MF-400` filter). Toggle **Inline HITL Edit**, make a quick human wording polish, and save.
- **Narration:**  
  *"Reviewers don't trust black-box AI summaries. SOPPulse renders a side-by-side diff preserving Confluence lists, tables, and macros. Clicking any inline ticket tag like `[ENGS-30]` opens the exact raw JSM resolution proof—confirming the 62 °C alarm threshold and MF-400 filter. Engineers can also edit wording inline before signing off, which immediately re-runs the faithfulness gate."*

### 1:40 – 2:20 | Adversarial Faithfulness Eval Gate + Live Hallucination Trap (40s)
- **Visual:** Open the **Faithfulness Eval Inspector** showing 100% score & claim-level breakdown (`PASS`). Then click **`Simulate Hallucination Trap`**—watch the gate immediately flip red to **`BLOCK`** (catching fabricated parameters or deleted LOTO steps, with `Approve & Publish` disabled / guarded). Reset back to the clean `PASS` draft.
- **Narration:**  
  *"In regulated plants, one hallucinated torque value or deleted Lockout/Tagout step can injure an operator. SOPPulse enforces a fail-closed, two-layer Eval Gate: deterministic engineering guardrails—checking exact token boundaries, units, per-line LOTO deletion, polarity inversions like 'bypass interlock', and step reordering—paired with our independent Claude Sonnet 5.5 judge. Watch what happens when we inject a hallucination trap: instant **`BLOCK`**. Even if the LLM judge is ever unavailable, SOPPulse fails closed to `WARN`—never silent `PASS`."*

### 2:20 – 3:05 | Controlled Human CAPA Sign-Off → Live Confluence v2 + JSM Backlink (45s)
- **Visual:** Fill CAPA ID (`CAPA-2026-041`), select `ISO 9001:2015`, check the verification attestation box, and click **`Sign & Publish CAPA Revision`**. Click **`Open Published SOP ↗`** to jump straight to **Tab 2** (now **v2** with preserved structure + CAPA Audit Trail showing verified Atlassian **`accountId`**). Then jump to **Tab 3 (`ENGS-30`)** and refresh to show the automatic **reverse CAPA closure comment** posted back onto the JSM incident ticket!
- **Narration:**  
  *"Now a human supervisor signs the CAPA attestation. SOPPulse verifies their real Atlassian `accountId`, publishes via `api.asUser()` with optimistic version-conflict protection, and embeds an immutable CAPA Audit Trail right into Confluence v2. Even better—jump back to JSM ticket `ENGS-30`, and SOPPulse has automatically written a bidirectional CAPA closure comment linking straight to the updated SOP."*

### 3:05 – 3:45 | Non-Bypassable Rovo Agent & External Atlassian MCP Client (40s)
- **Visual:**
  1. Switch to **Tab 4 (Rovo Chat)**: Ask **SOPPulse Healer Agent** to scan & submit a `PASS` proposal → show it transitions ONLY to **`AWAITING_CAPA_SIGN_OFF`** and returns a Command Center link (never self-signs CAPA!), and refuses any `WARN/BLOCK` draft.
  2. Switch to **Tab 5 (External MCP Client)**: Show Claude Code / Cursor connected to **`https://mcp.atlassian.com/v2/mcp`** invoking `scan-incident-drift` / `evaluate-sop-draft` / `publish-sop-revision` with identical non-bypassable governance.
- **Narration:**  
  *"Through **Atlassian Rovo** and our **Atlassian MCP** server, reliability engineers can scan drift and audit claims right from Rovo Chat or external clients like Claude Code via `mcp.atlassian.com/v2/mcp`. Crucially, AI can NEVER forge a CAPA signature or bypass a `WARN` or `BLOCK` gate—even on `PASS`, Rovo and MCP queue the draft to `AWAITING_CAPA_SIGN_OFF` for authenticated human sign-off."*

### 3:45 – 4:00 | Wrap-Up: Verified Benchmarks & Runs on Atlassian (15s)
- **Visual:** Flash a clean summary slide (or `README.md` metrics table + Forge CLI `eligible for the Runs on Atlassian program` badge).
- **Narration:**  
  *"**21/21** adversarial evals with **100% trap recall**, **16/16** security unit tests, zero external data egress—officially **Runs on Atlassian**. With SOPPulse, teams truly build with context and ship regulated SOPs with confidence. Thank you!"*
