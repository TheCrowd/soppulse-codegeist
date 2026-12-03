# SOPPulse — Incident → SOP Self-Healing Agent

> **Atlassian Codegeist 2026 Submission**  
> **Theme:** *Build with context. Ship with confidence.*  
> **Main Track:** Apps for Specialized Industries (Manufacturing, Energy & Medical Field Operations)  
> **Bonus Tracks:** Best Agents (Rovo) • Best App with Atlassian MCP

**SOPPulse** eliminates enterprise "SOP Rot" in high-stakes industrial operations. When field technicians resolve equipment incidents in **Jira Service Management (JSM)** and close tickets, Standard Operating Procedures in **Confluence** silently fall behind reality—causing identical equipment failures, safety hazards, and repeated downtime.

SOPPulse autonomously scans closed JSM incidents, clusters recurring root causes, matches affected Confluence SOPs, generates **evidence-cited section diffs** via Atlassian native **`@forge/llm`** (**Zero Data Egress / Runs on Atlassian**), verifies every proposed claim through a **Claim-Level Faithfulness Eval Gate**, and empowers operations supervisors to publish versioned SOP updates in **one click**—from Confluence, JSM, Rovo Chat, or any MCP client.

---

## Architecture

```mermaid
flowchart LR
    subgraph JSM["Jira Service Management"]
        T["Closed Incident Tickets\n(/rest/api/3/search/jql)"]
        JP["JSM Issue Panel\n(SOP Drift Check)"]
    end

    subgraph Forge["Atlassian Forge App (nodejs22.x • Runs on Atlassian)"]
        TR["Scheduled Trigger\n& Manual Scan"] --> Q["Forge Async Queue\n(@forge/events)"]
        Q --> CL["Root-Cause Clustering\n& SOP Matcher"]
        CL --> LLM["SOP Drift & Diff Drafter\n(@forge/llm - Claude)"]
        LLM --> EV["Faithfulness Eval Gate\n(Hybrid Guardrail + LLM Judge)"]
        EV --> KV["Forge Storage\n(@forge/kvs)"]
        ACT["4 Forge Actions\n(scan / draft / eval / publish)"]
        RA["rovo:agent\n(SOPPulse Healer Agent)"] --> ACT
        MCP["rovo:mcp\n(Industrial SOP MCP Server)"] --> ACT
    end

    subgraph Conf["Confluence Cloud"]
        UI["SOPPulse Command Center\n(Diff Viewer + Eval + 1-Click Publish)"]
        SOP["Versioned SOP Pages\n(/wiki/api/v2/pages + Audit Trail)"]
    end

    T --> CL
    KV --> UI
    UI -->|"1-Click Publish"| SOP
    ACT --> Q
    ACT --> SOP
    JP --> ACT
```

---

## Key Capabilities

1. **Cross-Product Forge App (Confluence + JSM)**
   - **Confluence Space Page (`SOPPulse Command Center`)**: Executive KPI strip, SOP Drift Queue, interactive line-level Diff Viewer with clickable `[OPS-xxx]` JSM citation drawers, Claim-Level Faithfulness Inspector, and **1-Click Approve & Publish** (surgical section-level Storage Format patching + automated Audit Trail callout).
   - **JSM Issue Panel (`SOPPulse SOP Drift Check`)**: Embedded directly inside field incident tickets to show matched Confluence SOP coverage, recurring cluster count, and 1-click patch drafting.
2. **Zero Data Egress AI (`@forge/llm` + `@forge/events`)**
   - Uses Atlassian-hosted Claude models inside the Atlassian trust boundary—crucial for manufacturing, energy, and healthcare compliance.
   - Offloads multi-ticket scanning, drafting, and evaluation to **Forge Async Events (`@forge/events`)** so heavy pipelines never hit the 25-second synchronous timeout.
3. **Claim-Level Faithfulness Eval Engine (Anti-Hallucination Gate)**
   - Extracts atomic factual claims from every added/modified SOP line (automatically ignoring pure step-renumbering).
   - Enforces a **two-layer verifier**:
     - **Deterministic Guardrail**: Zero-tolerance verification of every technical measurement (temperature, torque, pressure, flow rate, duration, firmware version), industrial part code (`MF-400`, `#OR-220-VT`, `K1/K2`), and JSM ticket citation key against the source tickets.
     - **Independent LLM-as-a-Judge**: Semantic entailment check when running with `@forge/llm` or an external eval provider.
   - Blocks publication (`BLOCK`) automatically if any contradicted/hallucinated parameter or fabricated citation is detected.
4. **Rovo Agent (`rovo:agent`) + Atlassian MCP Server (`rovo:mcp`)**
   - Exposes 4 typed Forge `action` tools to both **Atlassian Rovo Chat** and external **Model Context Protocol (MCP)** clients:
     - `scan-incident-drift`
     - `generate-sop-draft`
     - `evaluate-sop-draft`
     - `publish-sop-revision`

---

## Reproducible Faithfulness Eval Benchmark

Run `npm run eval` locally to reproduce the full 10-case industrial hallucination-trap & end-to-end pipeline benchmark (full report in [`evals/EVAL_REPORT.md`](evals/EVAL_REPORT.md)):

| Metric | Measured Result |
| :--- | :---: |
| Benchmark Suite Pass Rate | **10 / 10 (100%)** |
| Grounded SOP Updates Mean Faithfulness | **100%** |
| Hallucination Trap Detection Recall (wrong temp, wrong torque, fake part, fake firmware, speculative step) | **5 / 5 (100%)** |
| Fabricated Citation Detection (`[OPS-999]`) | **100% Blocked** |
| End-to-End Root-Cause Cluster Precision / Recall (18 tickets, 3 clusters, 2 noise tickets) | **100% / 100%** |
| End-to-End Generated Drafts Faithfulness & Citation Coverage | **100% / 100%** |

---

## Quick Start (Local Development & Verification)

Prerequisites: **Node.js 22.x or 24.x LTS** and `@forge/cli`.

```bash
# 1. Install backend & Custom UI dependencies
npm install
npm --prefix static/command-center install

# 2. Typecheck, run all unit/integration/Rovo/MCP tests, and run the Faithfulness Eval suite
npm run typecheck
npm test
npm run eval

# 3. Build Custom UI production bundle for Forge
npm run build:ui

# 4. Preview the interactive UI locally in your browser (Confluence + JSM switcher built in)
npm --prefix static/command-center run dev
```

---

## Deploying to Your Atlassian Cloud Developer Site

1. **Provision a free Atlassian Cloud Developer Site** with **Confluence**, **Jira Service Management**, and **Rovo** enabled at [developer.atlassian.com](https://developer.atlassian.com/platform/forge/getting-started/).
2. **Authenticate and register this Forge app:**
   ```bash
   forge login
   forge register
   forge lint
   ```
3. **Build UI, deploy, and install on Confluence & Jira/JSM:**
   ```bash
   npm run build:ui
   forge deploy
   forge install --product confluence
   forge install --product jira
   ```
4. **Seed Realistic Smart Factory Demo Data (Optional — app also ships with built-in Sandbox fallback):**
   - Create a Confluence Space (e.g., key `SOP`) and a JSM Project (e.g., key `OPS`).
   - Copy `.env.example` to `.env`, add your Atlassian API token & site URL, then run:
     ```bash
     npm run seed:cloud
     ```
5. **Explore All Surfaces:**
   - **Confluence**: Open your space sidebar → **SOPPulse Command Center** → inspect Diffs, click `[OPS-101]` citations, review **Faithfulness Eval**, and click **Approve & 1-Click Publish**.
   - **Jira Service Management**: Open any seeded incident (e.g., `OPS-101`) → expand **SOPPulse SOP Drift Check** panel.
   - **Atlassian Rovo Chat**: Mention **SOPPulse Healer Agent** and ask: *"Scan recent closed JSM incidents for SOP drift and check faithfulness eval scores."*
   - **Atlassian MCP**: Connect an MCP client to your Atlassian site's MCP endpoint to discover and invoke `scan-incident-drift`, `generate-sop-draft`, `evaluate-sop-draft`, and `publish-sop-revision`.
