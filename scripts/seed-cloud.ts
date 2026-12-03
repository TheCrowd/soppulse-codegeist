/**
 * Seeds a live Atlassian Cloud Developer Site (Confluence + Jira Service Management)
 * with SOPPulse's realistic Smart Factory dataset (4 SOP pages + 18 JSM incidents).
 *
 * Usage:
 *   1. Copy .env.example to .env and fill ATLASSIAN_SITE_URL, ATLASSIAN_EMAIL,
 *      ATLASSIAN_API_TOKEN, JSM_PROJECT_KEY, CONFLUENCE_SPACE_KEY
 *   2. Run: npm run seed:cloud
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SEED_INCIDENTS, SEED_SOPS } from './seed-dataset';

// Auto-load local .env if present (zero external dependency)
const envPath = join(process.cwd(), '.env');
if (existsSync(envPath)) {
  for (const rawLine of readFileSync(envPath, 'utf-8').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx > 0) {
      const key = line.slice(0, eqIdx).trim();
      const val = line.slice(eqIdx + 1).trim().replace(/^["']|["']$/g, '');
      if (!(key in process.env)) {
        process.env[key] = val;
      }
    }
  }
}

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}. Check .env.example`);
  }
  return value;
}

function makeAuthHeader(email: string, token: string): string {
  return `Basic ${Buffer.from(`${email}:${token}`).toString('base64')}`;
}

async function seedConfluenceSops(siteUrl: string, authHeader: string, spaceKey: string) {
  console.log(`\n[Confluence] Looking up space "${spaceKey}"...`);
  const spaceRes = await fetch(`${siteUrl}/wiki/api/v2/spaces?keys=${encodeURIComponent(spaceKey)}`, {
    headers: { Authorization: authHeader, Accept: 'application/json' },
  });
  if (!spaceRes.ok) {
    throw new Error(`Confluence space lookup failed: ${spaceRes.status} ${await spaceRes.text()}`);
  }
  const spaceJson = (await spaceRes.json()) as { results?: Array<{ id: string; key: string }> };
  let space = spaceJson.results?.[0];

  if (!space) {
    console.log(`  * Space "${spaceKey}" not found — creating it automatically...`);
    const createSpaceRes = await fetch(`${siteUrl}/wiki/rest/api/space`, {
      method: 'POST',
      headers: {
        Authorization: authHeader,
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        key: spaceKey,
        name: 'Smart Factory SOP Knowledge Base',
        description: {
          plain: {
            value: 'Controlled Standard Operating Procedures maintained by SOPPulse.',
            representation: 'plain',
          },
        },
      }),
    });
    if (!createSpaceRes.ok) {
      throw new Error(
        `Failed to create Confluence space "${spaceKey}": ${createSpaceRes.status} ${await createSpaceRes.text()}`
      );
    }
    // Re-fetch via v2 to obtain canonical numeric spaceId
    const retryRes = await fetch(`${siteUrl}/wiki/api/v2/spaces?keys=${encodeURIComponent(spaceKey)}`, {
      headers: { Authorization: authHeader, Accept: 'application/json' },
    });
    const retryJson = (await retryRes.json()) as { results?: Array<{ id: string; key: string }> };
    space = retryJson.results?.[0];
    if (!space) {
      throw new Error(`Created Confluence space "${spaceKey}" but could not retrieve its spaceId.`);
    }
    console.log(`  + Created Confluence space "${spaceKey}" (id=${space.id})`);
  }

  for (const sop of SEED_SOPS) {
    const createRes = await fetch(`${siteUrl}/wiki/api/v2/pages`, {
      method: 'POST',
      headers: {
        Authorization: authHeader,
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        spaceId: space.id,
        status: 'current',
        title: sop.title,
        body: {
          representation: 'storage',
          value: sop.rawStorageHtml,
        },
      }),
    });

    if (createRes.ok) {
      const created = (await createRes.json()) as { id: string; title: string };
      console.log(`  + Created SOP page [${created.id}]: ${created.title}`);
    } else {
      console.warn(`  ! Skipped "${sop.title}" (${createRes.status}): ${await createRes.text()}`);
    }
  }
}

async function resolveProjectAndIssueType(
  siteUrl: string,
  authHeader: string,
  preferredKey: string
): Promise<{ projectKey: string; issueTypeId: string; issueTypeName: string }> {
  const tryProject = async (key: string) => {
    const res = await fetch(`${siteUrl}/rest/api/3/project/${encodeURIComponent(key)}`, {
      headers: { Authorization: authHeader, Accept: 'application/json' },
    });
    if (!res.ok) return null;
    return (await res.json()) as {
      key: string;
      issueTypes?: Array<{ id: string; name: string; subtask?: boolean }>;
    };
  };

  let project = await tryProject(preferredKey);
  if (!project && preferredKey !== 'SOP') {
    console.log(`  * JSM project "${preferredKey}" not found — falling back to existing project "SOP"...`);
    project = await tryProject('SOP');
  }
  if (!project) {
    throw new Error(`JSM project "${preferredKey}" not found on site.`);
  }

  const nonSubtasks = (project.issueTypes ?? []).filter((t) => !t.subtask);
  const chosen =
    nonSubtasks.find((t) => /incident/i.test(t.name)) ??
    nonSubtasks.find((t) => /service request|task/i.test(t.name)) ??
    nonSubtasks[0];

  if (!chosen) {
    throw new Error(`No valid non-subtask issue type found in project "${project.key}".`);
  }

  return { projectKey: project.key, issueTypeId: chosen.id, issueTypeName: chosen.name };
}

async function seedJsmIncidents(siteUrl: string, authHeader: string, requestedProjectKey: string) {
  const { projectKey, issueTypeId, issueTypeName } = await resolveProjectAndIssueType(
    siteUrl,
    authHeader,
    requestedProjectKey
  );
  console.log(
    `\n[JSM] Seeding ${SEED_INCIDENTS.length} field incident tickets into project "${projectKey}" (issueType: "${issueTypeName}")...`
  );

  for (const inc of SEED_INCIDENTS) {
    const createRes = await fetch(`${siteUrl}/rest/api/3/issue`, {
      method: 'POST',
      headers: {
        Authorization: authHeader,
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        fields: {
          project: { key: projectKey },
          issuetype: { id: issueTypeId },
          summary: inc.summary,
          labels: [...inc.labels, inc.equipmentId.toLowerCase()],
          description: {
            type: 'doc',
            version: 1,
            content: [
              {
                type: 'paragraph',
                content: [{ type: 'text', text: inc.description }],
              },
              {
                type: 'paragraph',
                content: [{ type: 'text', text: `Resolution: ${inc.resolutionNotes}` }],
              },
            ],
          },
        },
      }),
    });

    if (!createRes.ok) {
      console.warn(`  ! Failed creating "${inc.summary}" (${createRes.status}): ${await createRes.text()}`);
      continue;
    }

    const created = (await createRes.json()) as { key: string };
    console.log(`  + Created JSM issue ${created.key}: ${inc.summary}`);

    // Add field comments
    for (const comment of inc.comments) {
      await fetch(`${siteUrl}/rest/api/3/issue/${created.key}/comment`, {
        method: 'POST',
        headers: {
          Authorization: authHeader,
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          body: {
            type: 'doc',
            version: 1,
            content: [
              {
                type: 'paragraph',
                content: [{ type: 'text', text: `${comment.author}: ${comment.body}` }],
              },
            ],
          },
        }),
      });
    }

    // Attempt transitioning ticket to Done/Closed so JQL statusCategory = Done captures it
    const transRes = await fetch(`${siteUrl}/rest/api/3/issue/${created.key}/transitions`, {
      headers: { Authorization: authHeader, Accept: 'application/json' },
    });
    if (transRes.ok) {
      const transJson = (await transRes.json()) as {
        transitions?: Array<{ id: string; name: string; to?: { statusCategory?: { key?: string } } }>;
      };
      const doneTransition = transJson.transitions?.find(
        (t) =>
          t.to?.statusCategory?.key === 'done' ||
          /done|close|resolve/i.test(t.name)
      );
      if (doneTransition) {
        await fetch(`${siteUrl}/rest/api/3/issue/${created.key}/transitions`, {
          method: 'POST',
          headers: {
            Authorization: authHeader,
            Accept: 'application/json',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ transition: { id: doneTransition.id } }),
        });
      }
    }
  }
}

function readCliArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  return idx >= 0 && process.argv[idx + 1] ? process.argv[idx + 1] : undefined;
}

async function main() {
  const siteUrl = (readCliArg('--site') ?? requireEnv('ATLASSIAN_SITE_URL')).replace(/\/$/, '');
  const email = requireEnv('ATLASSIAN_EMAIL');
  const token = requireEnv('ATLASSIAN_API_TOKEN');
  const projectKey = readCliArg('--project') ?? process.env.JSM_PROJECT_KEY ?? 'SOP';
  const spaceKey = readCliArg('--space') ?? process.env.CONFLUENCE_SPACE_KEY ?? 'SOP';

  const authHeader = makeAuthHeader(email, token);
  await seedConfluenceSops(siteUrl, authHeader, spaceKey);
  await seedJsmIncidents(siteUrl, authHeader, projectKey);
  console.log('\nSeeding complete! Open SOPPulse Command Center in Confluence and click "Run Drift Scan".');
}

main().catch((err) => {
  console.error('\n[Seed Error]', err instanceof Error ? err.message : err);
  process.exit(1);
});
