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
   - **Tab 5 (or Split Terminal):** External MCP client (MCP Inspector / Claude Code / Cursor) connected to `https://mcp.atlassian.com/forge/7714c6a8-9cc3-49b9-9c79-46a5d3ccc1b7`
3. **Verify Settings inside Command Center:**
   - Confluence Space Key: `SOP` | JSM Project Key: `ENGS` | Faithfulness Threshold: `90%` | Demo Mode Fallback: **`OFF`**.

---

## Shot-by-Shot Script (`0:00 – 4:00`)

### 0:00 – 0:15 | Conclusion-First Hook (First 10 Seconds Win the Judge!)
- **Visual:** Start IMMEDIATELY on the red **`BLOCK`** Faithfulness Eval Gate banner stopping an injected `42 Nm` torque hallucination & deleted LOTO step, then fast-cut to **Tab 3 (`ENGS-30`)** + **`[SOPPulse Auto-Drift Check]`** internal comment firing as a technician closes a ticket. *(Add clear English subtitles throughout the entire video.)*
- **Narration:**  
  *"When a factory technician closes a JSM incident, **SOPPulse** catches Confluence SOP drift automatically, blocks both AI hallucinations **and** human typos before publication, and proves CAPA effectiveness inside Atlassian—with zero data egress."*

### 0:15 – 0:55 | Zero-Touch Issue-Resolved Trigger + CAPA Effectiveness Matrix (40s)
- **Visual:** Show **Tab 3 (`ENGS-30`)** with the automatic `[SOPPulse Auto-Drift Check]` alert fired by `avi:jira:updated:issue` the moment the ticket moved to Resolved. Switch to **Tab 1 (`SOPPulse Command Center`)** showing Atlassian-native tokens (Light/Dark parity), the **CAPA Effectiveness (ISO 9001)** KPI card (`Recurrence ↓ X%`), and the **Plant SOP Health & CAPA Effectiveness Matrix**. Click **`Run Drift Scan`** briefly to show the 4-stage `@forge/events` progress bar.
- **Narration:**  
  *"No manual polling needed—the second a technician resolves a ticket, our Forge trigger (`avi:jira:updated:issue`) detects parameter divergence against `SOP-CNC-001` and posts an internal alert. Inside the Atlassian-native Command Center, `@forge/llm` pairs **`claude-haiku-5-5`** (fast drafter, 11.3s) with an independent **`claude-sonnet-5-5`** judge (8.4s)—costing ~2–3 cents per SOP revision—while our ISO 9001 Effectiveness Matrix tracks real pre- vs. post-CAPA incident recurrence."*

### 0:55 – 1:40 | Side-by-Side Split Diff, Citation Drawer & HITL Edit (45s)
- **Visual:** Click the top `CNC-5X-400` proposal. Switch to **Side-by-Side Split Diff**. Click an inline **`[ENGS-30]`** citation badge to open the JSM Evidence Drawer showing raw technician resolution text (`62 °C`, `MF-400` filter). Toggle **Inline HITL Edit**, make a quick human wording polish, and save.
- **Narration:**  
  *"Reviewers don't trust black-box AI summaries. SOPPulse renders a side-by-side diff preserving Confluence lists, tables, and macros. Clicking any inline ticket tag like `[ENGS-30]` opens the exact raw JSM resolution proof—confirming the 62 °C alarm threshold and MF-400 filter. Engineers can also edit wording inline before signing off, which immediately re-runs the faithfulness gate."*

### 1:40 – 2:20 | Adversarial Eval + Multi-Source Corroboration ("Blocks Human Typos Too!") (40s)
- **Visual:** Open the **Faithfulness Eval Inspector** showing `100%` score, green **`CORROBORATED (2+ sources)`** pills, and claim-level breakdown (`PASS`). Highlight the **Multi-Source Corroboration** rule (single-ticket typos like `99 Nm` → **`WARN` + `SINGLE-SOURCE`**; untrusted customer portal comments ignored → **`BLOCK`**). Then click **`Simulate Hallucination Trap`**—watch the gate immediately flip red to **`BLOCK`**. Restore the clean `PASS` draft.
- **Narration:**  
  *"We don't just block AI hallucinations—we block human typos and ticket prompt injection too. Technical specs only trust resolver resolutions and internal comments, and require **2+ independent tickets or engineers**—any single-source entry forces `WARN`. Watch what happens when we inject a hallucination trap (`42 Nm` / fake ticket): instant red **`BLOCK`**, verified across **23/23** adversarial evals with **100% trap recall**."*

### 2:20 – 3:05 | Controlled Human CAPA Sign-Off → Live Confluence v2 + JSM Backlink (45s)
- **Visual:** Fill CAPA ID (`CAPA-2026-041`), select `ISO 9001:2015`, check the verification attestation box, and click **`Sign & Publish CAPA Revision`**. Click **`Open Published SOP ↗`** to jump straight to **Tab 2** (now **v2** with preserved structure + CAPA Audit Trail showing verified Atlassian **`accountId`**). Then jump to **Tab 3 (`ENGS-30`)** and refresh to show the automatic **reverse CAPA closure comment** posted back onto the JSM incident ticket!
- **Narration:**  
  *"Now a human supervisor signs the CAPA attestation. SOPPulse verifies their real Atlassian `accountId`, publishes via `api.asUser()` with optimistic version-conflict protection, and embeds an immutable CAPA Audit Trail right into Confluence v2. Even better—jump back to JSM ticket `ENGS-30`, and SOPPulse has automatically written a bidirectional CAPA closure comment linking straight to the updated SOP."*

### 3:05 – 3:45 | Non-Bypassable Rovo Agent & External Atlassian MCP Client (40s)
- **Visual:**
  1. Switch to **Tab 4 (Rovo Chat)**: Ask **SOPPulse Healer Agent** to scan & submit a `PASS` proposal → show it transitions ONLY to **`AWAITING_CAPA_SIGN_OFF`** and returns a Command Center link (never self-signs CAPA!), and refuses any `WARN/BLOCK` draft.
  2. Switch to **Tab 5 (External MCP Client)**: Show MCP Inspector / Claude Code connected to **`https://mcp.atlassian.com/forge/7714c6a8-9cc3-49b9-9c79-46a5d3ccc1b7`** discovering all 4 SOPPulse tools and invoking `scan-incident-drift` / `publish-sop-revision` with identical non-bypassable governance.
- **Narration:**  
  *"Through **Atlassian Rovo** and our **Atlassian Forge MCP** server, reliability engineers can scan drift and audit claims right from Rovo Chat or external MCP clients via `mcp.atlassian.com/forge/<appId>`. Crucially, AI can NEVER forge a CAPA signature or bypass a `WARN` or `BLOCK` gate—even on `PASS`, Rovo and MCP queue the draft to `AWAITING_CAPA_SIGN_OFF` for authenticated human sign-off."*

### 3:45 – 4:00 | Wrap-Up: Verified Benchmarks & Runs on Atlassian (15s)
- **Visual:** Flash a clean summary slide (or `README.md` metrics table + Forge CLI `eligible for the Runs on Atlassian program` badge).
- **Narration:**  
  *"**21/21** adversarial evals with **100% trap recall**, **16/16** security unit tests, zero external data egress—officially **Runs on Atlassian**. With SOPPulse, teams truly build with context and ship regulated SOPs with confidence. Thank you!"*
