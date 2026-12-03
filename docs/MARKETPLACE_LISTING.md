# SOPPulse — Atlassian Marketplace & MCP Distribution Kit

This document consolidates everything needed to:
1. Enable **Developer Console Distribution** or submit **SOPPulse** for the **Best Marketplace Published App (\$1,500)** bonus track.
2. Verify & capture screenshots of **External MCP Client** integration (`https://mcp.atlassian.com/v2/mcp`) for the **Best App with Atlassian MCP (\$1,500)** bonus track.

---

## 1. Live App & Deployment Identifiers

- **App Name:** `SOPPulse — Industrial SOP Drift & CAPA Guardian`
- **Forge App Key:** `soppulse-codegeist`
- **Forge App ID:** `ari:cloud:ecosystem::app/7714c6a8-9cc3-49b9-9c79-46a5d3ccc1b7`
- **Production Version:** `3.0.0` (**Eligible for Runs on Atlassian** — Zero Data Egress)
- **Developer Console Distribution URL:**  
  `https://developer.atlassian.com/console/myapps/7714c6a8-9cc3-49b9-9c79-46a5d3ccc1b7/manage/distribution`
- **App Icon (SVG):** `assets/logo.svg` (render to 144×144 PNG and 512×512 PNG for Marketplace Partner Portal upload)
- **Privacy Policy:** `docs/PRIVACY.md` (link to raw/rendered GitHub URL after pushing repository)

> **Important Note on Distribution vs. Marketplace:**  
> Once you submit SOPPulse to the Atlassian Marketplace, Marketplace becomes the installation channel (and satisfies both Codegeist judging and the *Best Marketplace Published App* \$1,500 prize). Submit **free listing** by **December 10–12, 2026** so Marketplace review completes comfortably ahead of the **December 22, 2026 (12:00 PM PT)** deadline. If you want an immediate judge install link before Marketplace approval, toggle **Sharing** on the Developer Console Distribution page first.

---

## 2. Ready-to-Paste Atlassian Marketplace Listing Copy

### App Name
`SOPPulse — AI SOP Drift & CAPA Guardian`

### Tagline (≤ 120 chars)
`Turn closed JSM incidents into citation-grounded Confluence SOP updates with non-bypassable Faithfulness & CAPA gates.`

### Summary / Short Description
`SOPPulse detects outdated Confluence SOPs from recurring Jira Service Management incidents, drafts traceable diffs using tiered Atlassian-hosted Claude 5.5 models, blocks hallucinations & LOTO deletions, and closes the CAPA loop back to JSM—100% Runs on Atlassian.`

### Three Marketplace Highlights
1. **Closed-Loop JSM → Confluence → JSM CAPA Traceability**  
   Clusters recurring equipment & quality incidents across JSM, drafts block-preserving Confluence SOP diffs with inline `[TICKET-ID]` citations, and writes verified CAPA closure comments back to every source JSM ticket using the signed-in approver's `accountId`.
2. **Adversarial Faithfulness Eval Gate (100% Trap Recall)**  
   Pairs a fast drafter (`claude-haiku-5-5`) with an independent stronger judge (`claude-sonnet-5-5`) plus deterministic engineering guardrails (exact token boundaries, engineering units, per-line LOTO deletion, polarity-inversion blocking, and step-reordering checks).
3. **Zero-Egress Runs on Atlassian + Rovo & Atlassian MCP**  
   All inference runs natively via `@forge/llm` with zero external data egress. Exposes a Rovo Agent and 4 Atlassian MCP tools (`soppulse`) while enforcing human-only CAPA sign-off so AI can never silently approve regulated procedures.

### Categories & Compatibility
- **Products:** Confluence Cloud (Required), Jira Service Management / Jira Cloud (Connected)
- **Categories:** IT & Service Management, Documentation, Compliance & Audit, AI / Rovo Agents
- **Pricing:** Free (Hackathon / Open Evaluation)
- **Data Residency / Security:** *Runs on Atlassian* (Zero Egress)

### Recommended 5 Marketplace Screenshots (1840×900)
1. **Command Center Overview:** KPI bar (with transparent MTTR formula), Plant SOP Health Matrix, and 4-stage async scan stepper.
2. **Side-by-Side Split Diff & Evidence Drawer:** Line-level comparison with clickable `[ENGS-30]` ticket evidence and inline HITL editor.
3. **Faithfulness Eval Gate — Live `BLOCK` Trap:** `Simulate Hallucination Trap` catching ungrounded specs / deleted LOTO steps (`BLOCK` badge + claim breakdown).
4. **CAPA E-Signature & Live Confluence v2 + JSM Backlink:** Published SOP badge (`Open Published SOP ↗`), CAPA Audit Trail table with `approverAccountId`, and reverse comment on JSM ticket.
5. **Rovo Agent & External MCP Client:** Rovo Chat queuing a `PASS` proposal (`AWAITING_CAPA_SIGN_OFF`) and refusing a `WARN/BLOCK` draft, alongside an external MCP client calling `soppulse` tools via `https://mcp.atlassian.com/v2/mcp`.

---

## 3. Live Observed `@forge/llm` Cloud Telemetry (Verified on `development`)

Captured directly from live Forge cloud execution (`forge logs`) against Atlassian's `@forge/llm` runtime:

| Tier | Dynamically Selected Model | Observed Latency | Token Usage | Role |
| --- | --- | --- | --- | --- |
| Model Discovery (`list()`) | 10 `ACTIVE` models discovered | — | — | Runtime tier resolution (never hardcoded deprecated IDs) |
| **Fast Drafter** | `claude-haiku-5-5` | **11,329 ms** | **5,549 tokens** | Generates citation-grounded SOP revision drafts from JSM clusters |
| **Stronger Independent Judge** | `claude-sonnet-5-5` | **8,431 ms** | **3,411 tokens** | Independently audits every extracted claim against raw JSM resolution text |
| **Offline Benchmark Suite** | Deterministic + Adversarial Harness | **65.18 ms** (E2E) | 0 external calls | **21/21 PASS** (14/14 adversarial trap recall; 100% cluster P/R) |

---

## 4. External Atlassian MCP Verification Guide (For Best MCP Bonus Track)

SOPPulse exposes 4 governed tools via `rovo:mcp` (`name: SOPPulse Industrial SOP MCP`, `tag: soppulse`) through Atlassian's official Remote MCP Server v2:
- `scan-incident-drift`
- `generate-sop-draft`
- `evaluate-sop-draft`
- `publish-sop-revision` (queues `PASS` drafts to `AWAITING_CAPA_SIGN_OFF`; strictly blocks `WARN`/`BLOCK` and never bypasses human CAPA sign-off)

### Step-by-Step Verification in Claude Code / Cursor / VS Code

1. **Register the Official Atlassian Remote MCP Server v2:**
   - **Claude Code:**
     ```bash
     claude mcp add --transport http atlassian https://mcp.atlassian.com/v2/mcp
     ```
   - **Cursor / VS Code (`mcp.json`):**
     ```json
     {
       "mcpServers": {
         "atlassian": {
           "url": "https://mcp.atlassian.com/v2/mcp"
         }
       }
     }
     ```
2. **Complete OAuth 2.1 Login:** When prompted by your MCP client, sign in with your Atlassian account and select the **`one-atlas-wfay.atlassian.net`** site where SOPPulse `v3.0.0` is installed.
3. **Run 3 Verification Prompts & Capture Screenshots / Screen Recording:**
   - **Prompt A (Tool Discovery & Scan):**  
     *"Use the SOPPulse MCP tool `scan-incident-drift` to scan Confluence space `SOP` against Jira project `ENGS` for outdated industrial SOPs."*
   - **Prompt B (Claim-Level Faithfulness Audit):**  
     *"Call SOPPulse `evaluate-sop-draft` on the top pending proposal to inspect claim-level faithfulness scores, citation coverage, and safety gate status."*
   - **Prompt C (Governance Enforcement):**  
     *"Call SOPPulse `publish-sop-revision` on that proposal."*  
     *(Expected: if `PASS`, queues to `AWAITING_CAPA_SIGN_OFF` and returns the Command Center URL for human CAPA sign-off; if `WARN`/`BLOCK`, returns `REJECTED_REQUIRES_HUMAN_REVIEW` and refuses to publish.)*
