# SOPPulse — End-User License Agreement (EULA)

**Effective Date:** December 6, 2026  
**Software:** SOPPulse (`soppulse-codegeist`) for Atlassian Cloud  
**Distribution:** Free Atlassian Marketplace App (MIT Open-Source Core)

---

## 1. Acceptance of Terms

By installing, accessing, or using **SOPPulse** ("the App") on your Atlassian Cloud site, you ("Customer" or "User") agree to be bound by this End-User License Agreement ("EULA"). If you are installing the App on behalf of an organization, you represent that you have authority to bind that organization to these terms.

---

## 2. License Grant

Subject to your compliance with this EULA and the underlying MIT License ([`LICENSE`](../LICENSE)), the maintainers of SOPPulse grant you a non-exclusive, worldwide, royalty-free, revocable license to install and use the App on Atlassian Cloud sites you administer for internal business, evaluation, or compliance workflow purposes.

---

## 3. Data Handling & "Runs on Atlassian" Architecture

- The App operates natively on Atlassian Forge (`Runs on Atlassian` eligible) with **zero external data egress**.
- All Confluence pages, Jira Service Management tickets, proposal records, and AI inferences (`@forge/llm`) remain inside Atlassian Cloud's security boundary and are governed by your Atlassian Cloud Terms of Service and our Privacy Policy ([`docs/PRIVACY.md`](PRIVACY.md)).

---

## 4. Human-in-the-Loop Regulatory Responsibility

SOPPulse provides automated incident clustering, draft generation, deterministic safety checks, faithfulness evaluation, and CAPA sign-off tracking to assist quality and reliability teams.

- **Human Verification Required:** AI-assisted drafts and automated evaluations are decision-support tools and **do not** replace qualified engineering, quality assurance, or regulatory review.
- **Customer Responsibility:** Customer retains sole responsibility for reviewing, validating, approving, and auditing all Standard Operating Procedures (SOPs), Lockout/Tagout (LOTO) instructions, equipment specifications, and CAPA records published to Confluence or Jira under ISO 9001, IATF 16949, ISO 13485, FDA 21 CFR Part 11, or any other applicable safety or regulatory standard.

---

## 5. Disclaimer of Warranties

THE APP IS PROVIDED **"AS IS"** AND **"AS AVAILABLE"**, WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE, REGULATORY CERTIFICATION, OR NON-INFRINGEMENT.

---

## 6. Limitation of Liability

TO THE MAXIMUM EXTENT PERMITTED BY APPLICABLE LAW, IN NO EVENT SHALL THE AUTHORS, MAINTAINERS, OR CONTRIBUTORS OF SOPPULSE BE LIABLE FOR ANY INDIRECT, INCIDENTAL, SPECIAL, CONSEQUENTIAL, OR PUNITIVE DAMAGES, OR ANY LOSS OF DATA, EQUIPMENT DOWNTIME, PRODUCTION LOSS, OR REGULATORY FINES ARISING OUT OF OR IN CONNECTION WITH YOUR USE OF THE APP.

---

## 7. Termination

You may terminate this EULA at any time by uninstalling the App from your Atlassian Cloud site. Upon uninstallation, Atlassian Forge revokes all site API access tokens and purges app storage in accordance with Atlassian's Forge data lifecycle policy.

---

## 8. Contact

Questions regarding this EULA or licensing may be directed through the support channels documented in [`docs/SUPPORT.md`](SUPPORT.md).
