# SOPPulse — Atlassian Marketplace & MCP Distribution Kit

This document consolidates everything needed to:
1. Enable **Developer Console Distribution** or submit **SOPPulse** for the **Best Marketplace Published App (\$1,500)** bonus track.
2. Verify & capture screenshots of **External MCP Client** integration (`https://mcp.atlassian.com/v2/mcp`) for the **Best App with Atlassian MCP (\$1,500)** bonus track.

---

## 1. Live App & Deployment Identifiers

- **App Name:** `SOPPulse — Industrial SOP Drift & CAPA Guardian`
- **Forge App Key:** `soppulse-codegeist`
- **Forge App ID:** `ari:cloud:ecosystem::app/7714c6a8-9cc3-49b9-9c79-46a5d3ccc1b7`
- **Production Version:** `3.2.0` (**Eligible for Runs on Atlassian** — Zero Data Egress)
- **Developer Console Distribution URL:**  
  `https://developer.atlassian.com/console/myapps/7714c6a8-9cc3-49b9-9c79-46a5d3ccc1b7/manage/distribution`
- **Visual Assets Ready for Upload:**
  - **App Logo (144×144 PNG):** `assets/logo-144.png`
  - **App Logo (512×512 PNG):** `assets/logo-512.png`
  - **Promo Banner (1120×548 PNG):** `assets/marketplace-banner-1120x548.png`
  - **Screenshots (6 high-res PNGs):** `screenshots/01-cover-hallucination-block.png` through `screenshots/06-architecture-diagram.png`

### Marketplace Form Quick-Fill URLs (Live Public GitHub Links)

| Marketplace Form Field | Ready-to-Paste Public URL |
| --- | --- |
| **Documentation URL (Required)** | `https://github.com/TheCrowd/soppulse-codegeist/blob/main/docs/USER_GUIDE.md` |
| **Privacy Policy URL (Required)** | `https://github.com/TheCrowd/soppulse-codegeist/blob/main/docs/PRIVACY.md` |
| **EULA / Terms URL (Required)** | `https://github.com/TheCrowd/soppulse-codegeist/blob/main/docs/EULA.md` |
| **Support URL (Required)** | `https://github.com/TheCrowd/soppulse-codegeist/blob/main/docs/SUPPORT.md` |
| **Issue Tracker URL** | `https://github.com/TheCrowd/soppulse-codegeist/issues` |
| **Source / Security Overview** | `https://github.com/TheCrowd/soppulse-codegeist/blob/main/SECURITY.md` |

---

## 1B. Ready-to-Paste "Notes for Marketplace Reviewers" (2-Minute Approval Test Script)

Paste the following block into the **Notes for Reviewers / Testing Instructions** field on the Marketplace submission form so reviewers can test smoothly on a blank Confluence + Jira site:

> **Testing SOPPulse on a Fresh Atlassian Site (2 Minutes)**  
> 1. Install SOPPulse onto a site with Confluence Cloud (and Jira / JSM if available).  
> 2. Open any Confluence Space → left sidebar → **Apps → SOPPulse Command Center**.  
> 3. **First-Run Behavior (By Design):** SOPPulse defaults to `demoModeFallback: false` (strictly live data, no silent mock fallback). On a blank site with no configured `SOP` space / JSM project yet, you will see the **First-Run Workspace Setup** card.  
> 4. **Fastest Reviewer Path (Demo Mode Opt-In):** Click **Enable Smart Factory Demo Mode (Explicit Opt-In)** (requires Jira Admin permission via `/rest/api/3/mypermissions`). The Command Center immediately populates with 4 industrial SOPs, ISO 9001 CAPA Effectiveness Matrix (`Recurrence ↓ 67%`), Side-by-Side Split Diff, and clickable `[OPS-101]` JSM citations.  
> 5. **Verify Anti-Hallucination & CAPA Gates:**  
>    - Open the **Faithfulness Eval** tab → click **Simulate Hallucination Trap** → verify the red **`BLOCK`** banner locks publication → click **Restore Grounded Draft**.  
>    - Click **Approve & CAPA Sign-off**, enter any CAPA ID (e.g. `CAPA-2026-001`), check the attestation box, and sign off.  
> 6. **Live Data Path (Optional):** Click **Settings** to bind any real Confluence Space Key and JSM Project Key, disable Demo Mode, and click **Run Drift Scan** (runs asynchronously via `@forge/events` + Atlassian-hosted `@forge/llm` with zero external egress — certified *Runs on Atlassian*).  
> 7. **Rovo & MCP Governance:** On Rovo-enabled sites, select **SOPPulse Healer Agent** in Rovo Chat (`scan-incident-drift`, `evaluate-sop-draft`, `publish-sop-revision`). By compliance design, Rovo/MCP can never bypass `WARN`/`BLOCK` gates or self-sign CAPA — it queues `PASS` drafts to `AWAITING_CAPA_SIGN_OFF` for human sign-off in Command Center.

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

SOPPulse exposes 4 governed tools via `rovo:mcp` (`name: SOPPulse Industrial SOP MCP`, `tag: soppulse`) through Atlassian's managed Forge MCP endpoint (`https://mcp.atlassian.com/forge/7714c6a8-9cc3-49b9-9c79-46a5d3ccc1b7`):
- `scan-incident-drift`
- `generate-sop-draft`
- `evaluate-sop-draft`
- `publish-sop-revision` (queues `PASS` drafts to `AWAITING_CAPA_SIGN_OFF`; strictly blocks `WARN`/`BLOCK` and never bypasses human CAPA sign-off)

### Step-by-Step Verification in MCP Inspector / Claude Code / Cursor / VS Code

1. **Enable External MCP Exposure (One-Time Admin Toggle):**
   Open **Atlassian Administration (`admin.atlassian.com`) → Apps → Sites → `one-atlas-wfay.atlassian.net` → Connected apps → `soppulse-codegeist` → Tools** and enable **Expose tools to MCP-compatible apps**.
2. **Register SOPPulse's Managed Forge MCP Endpoint (Streamable HTTP + OAuth 2.1):**
   - **Claude Code:**
     ```bash
     claude mcp add --transport http soppulse https://mcp.atlassian.com/forge/7714c6a8-9cc3-49b9-9c79-46a5d3ccc1b7
     ```
   - **Cursor / VS Code (`mcp.json`):**
     ```json
     {
       "mcpServers": {
         "soppulse": {
           "url": "https://mcp.atlassian.com/forge/7714c6a8-9cc3-49b9-9c79-46a5d3ccc1b7"
         }
       }
     }
     ```
   - **Official MCP Inspector:** Run `npx -y @modelcontextprotocol/inspector`, select `Streamable HTTP`, and enter `https://mcp.atlassian.com/forge/7714c6a8-9cc3-49b9-9c79-46a5d3ccc1b7`.
2. **Complete OAuth 2.1 Login:** When prompted by your MCP client, sign in with your Atlassian account and select the **`one-atlas-wfay.atlassian.net`** site where SOPPulse `v3.0.0` is installed.
3. **Run 3 Verification Prompts & Capture Screenshots / Screen Recording:**
   - **Prompt A (Tool Discovery & Scan):**  
     *"Use the SOPPulse MCP tool `scan-incident-drift` to scan Confluence space `SOP` against Jira project `ENGS` for outdated industrial SOPs."*
   - **Prompt B (Claim-Level Faithfulness Audit):**  
     *"Call SOPPulse `evaluate-sop-draft` on the top pending proposal to inspect claim-level faithfulness scores, citation coverage, and safety gate status."*
   - **Prompt C (Governance Enforcement):**  
     *"Call SOPPulse `publish-sop-revision` on that proposal."*  
     *(Expected: if `PASS`, queues to `AWAITING_CAPA_SIGN_OFF` and returns the Command Center URL for human CAPA sign-off; if `WARN`/`BLOCK`, returns `REJECTED_REQUIRES_HUMAN_REVIEW` and refuses to publish.)*
