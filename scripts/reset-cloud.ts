/**
 * Resets the 4 seeded Confluence SOP pages back to their original "outdated" baseline content
 * so you can cleanly re-run live demos or re-record the Codegeist submission video in seconds.
 *
 * Usage: npm run reset:cloud
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SEED_SOPS } from './seed-dataset';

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
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

function readCliArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  return idx >= 0 && process.argv[idx + 1] ? process.argv[idx + 1] : undefined;
}

async function main() {
  const siteUrl = (readCliArg('--site') ?? requireEnv('ATLASSIAN_SITE_URL')).replace(/\/$/, '');
  const email = requireEnv('ATLASSIAN_EMAIL');
  const token = requireEnv('ATLASSIAN_API_TOKEN');
  const spaceKey = readCliArg('--space') ?? process.env.CONFLUENCE_SPACE_KEY ?? 'SOP';
  const authHeader = `Basic ${Buffer.from(`${email}:${token}`).toString('base64')}`;

  const spaceRes = await fetch(
    `${siteUrl}/wiki/api/v2/spaces?keys=${encodeURIComponent(spaceKey)}`,
    { headers: { Authorization: authHeader, Accept: 'application/json' } }
  );
  const spaceJson = (await spaceRes.json()) as { results?: Array<{ id: string }> };
  const space = spaceJson.results?.[0];
  if (!space) {
    throw new Error(`Confluence space "${spaceKey}" not found.`);
  }

  const pagesRes = await fetch(`${siteUrl}/wiki/api/v2/spaces/${space.id}/pages?limit=50`, {
    headers: { Authorization: authHeader, Accept: 'application/json' },
  });
  const pagesJson = (await pagesRes.json()) as {
    results?: Array<{ id: string; title: string; version?: { number?: number } }>;
  };
  const livePages = pagesJson.results ?? [];

  console.log(`\n[Reset] Restoring seeded SOP pages in space "${spaceKey}" to outdated baseline...`);
  for (const seed of SEED_SOPS) {
    const match = livePages.find((p) => p.title === seed.title);
    if (!match) {
      console.warn(`  ! Page not found: ${seed.title}`);
      continue;
    }
    const nextVersion = (match.version?.number ?? 1) + 1;
    const putRes = await fetch(`${siteUrl}/wiki/api/v2/pages/${match.id}`, {
      method: 'PUT',
      headers: {
        Authorization: authHeader,
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        id: match.id,
        status: 'current',
        title: seed.title,
        version: {
          number: nextVersion,
          message: 'SOPPulse Demo Reset: restored baseline SOP prior to self-healing run',
        },
        body: {
          representation: 'storage',
          value: seed.rawStorageHtml,
        },
      }),
    });

    if (putRes.ok) {
      console.log(`  + Reset "${seed.title}" -> v${nextVersion} (baseline restored)`);
    } else {
      console.warn(`  ! Failed resetting "${seed.title}": ${putRes.status} ${await putRes.text()}`);
    }
  }

  console.log('\nReset complete! Open SOPPulse Command Center and click "Run Drift Scan" for a fresh demo.');
}

main().catch((err) => {
  console.error('\n[Reset Error]', err instanceof Error ? err.message : err);
  process.exit(1);
});
