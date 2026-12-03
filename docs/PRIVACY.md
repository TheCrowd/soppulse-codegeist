# SOPPulse — Privacy Policy & Data Security Architecture

**Effective Date:** December 4, 2026  
**App Name:** SOPPulse (`soppulse-codegeist`)  
**Forge App ID:** `ari:cloud:ecosystem::app/7714c6a8-9cc3-49b9-9c79-46a5d3ccc1b7`  
**Platform Eligibility:** Runs on Atlassian (Zero External Data Egress)

---

## 1. Zero-Egress Data Handling ("Runs on Atlassian")

SOPPulse is built natively on **Atlassian Forge** and is verified eligible for the **Runs on Atlassian** program (`v3.0.0`).

- **Zero External Network Calls:** SOPPulse declares zero external egress permissions in `manifest.yml` and makes zero `fetch()` calls to any third-party servers, vendor APIs, or external analytics endpoints.
- **Atlassian-Hosted AI Inference (`@forge/llm`):** All LLM drafting (`claude-haiku-5-5`) and independent faithfulness evaluation (`claude-sonnet-5-5`) execute inside Atlassian's managed `@forge/llm` gateway. Your Confluence SOPs and Jira Service Management (JSM) incident data never leave the Atlassian Cloud boundary.
- **Atlassian-Hosted Storage (`@forge/kvs`):** Revision proposals, faithfulness evaluation reports, and workspace configuration are persisted exclusively in Forge Key-Value Storage (`@forge/kvs`), scoped strictly to your Atlassian site installation and encrypted at rest by Atlassian.

---

## 2. Data Accessed & Minimal Permission Scopes

SOPPulse requests only the minimum Forge OAuth scopes required to operate its closed-loop SOP maintenance and CAPA workflow:

| Forge Scope | Purpose |
| --- | --- |
| `storage:app` | Store SOP revision proposals (isolated per-proposal keys), faithfulness evaluation audit logs, and admin configuration in `@forge/kvs`. |
| `read:page:confluence` / `read:space:confluence` | Read SOP pages in the configured Confluence space (with cursor pagination) to detect drift against resolved JSM incidents. |
| `write:page:confluence` | Publish human-approved SOP revisions to Confluence using block-level patching and optimistic concurrency checks (`SOP_VERSION_CONFLICT`). |
| `read:jira-work` | Query resolved JSM incident tickets (with `nextPageToken` pagination) and display linked SOP proposals in the Jira Issue Panel. |
| `write:jira-work` | Post bidirectional CAPA closure comments back onto source JSM incident tickets upon human CAPA sign-off (`asUser()`). |
| `read:jira-user` | Verify the signed-in human approver's Atlassian `accountId` and `displayName` (`/rest/api/3/myself`) and check admin permissions (`/rest/api/3/mypermissions`) before permitting configuration updates. |

---

## 3. Data Stored & Retention

SOPPulse stores only operational metadata required for the review workflow in `@forge/kvs`:

1. **Workspace Configuration (`soppulse:config`):** Target Confluence space key, JSM project key, lookback window, faithfulness threshold (`70%–100%`), and explicit demo fallback toggle (default `false`).
2. **Proposal Index & Per-Proposal Records (`soppulse:proposal-index`, `soppulse:proposal:<id>`):** Drafted SOP diff, source JSM ticket keys, deterministic + LLM judge evaluation reports, and CAPA sign-off metadata (`approverAccountId`, `approvedBy`, `capaId`, `complianceFramework`, `approvedAt`).
3. **Async Job Status (`soppulse:scan-job:<id>`):** Short-lived progress telemetry for `@forge/events` background scan jobs.

**No Personal Sensitive Data:** SOPPulse does not collect passwords, payment information, browser telemetry, or external tracking cookies. When a human approver signs a CAPA revision, their Atlassian `accountId` and `displayName` are recorded strictly inside the site's Confluence CAPA Audit Trail and Forge storage to satisfy ISO 9001 / ISO 13485 / FDA 21 CFR Part 11 traceability requirements.

**Data Deletion:** Uninstalling SOPPulse from your Atlassian site removes access to all site APIs and causes Forge-managed app storage to be purged according to Atlassian's Forge data lifecycle policy.

---

## 4. Human-in-the-Loop Governance & Security Controls

- **Fail-Closed Verification:** If the LLM Judge is unavailable or returns malformed JSON, SOPPulse marks `judgeUnavailable: true` (`deterministic-only`) and downgrades the gate to at least `WARN` (never silent `PASS`).
- **Non-Bypassable CAPA Sign-Off:** Rovo Agent and Atlassian MCP clients can inspect proposals and queue verified `PASS` drafts to `AWAITING_CAPA_SIGN_OFF`, but **cannot** override `BLOCK`/`WARN` gates, self-sign CAPA attestations, or directly publish SOP changes. Final publication requires an authenticated human user in the SOPPulse Command Center (`api.asUser()`).
- **RBAC Configuration Guard:** Updating gate thresholds, space/project bindings, or demo mode requires verified Jira administrative permissions (`/rest/api/3/mypermissions`).

---

## 5. Contact & Security Disclosures

For privacy inquiries, data handling questions, or security reports, please open an issue or contact the maintainers via the SOPPulse repository support channel listed on the Atlassian Marketplace / Devpost submission page.
