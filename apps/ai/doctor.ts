import {
  existsSync,
  lstatSync,
  readdirSync,
  realpathSync,
  statSync,
} from 'node:fs';
import { join, sep } from 'node:path';

/** Where a doctor run looks: the checkout, plus the home and environment that locate each Harness. */
interface DoctorPaths {
  root: string;
  home: string;
  env: Readonly<Record<string, string | undefined>>;
}

/** One path Home Manager manages for a Harness, named as `ai doctor` prints it. */
interface Delivery {
  name: string;
  path: string;
}

interface Harness {
  name: string;
  deliveries: (paths: DoctorPaths) => ReadonlyArray<Delivery>;
}

function agentDir({ home, env }: DoctorPaths): string {
  return (
    env.AGENT_CODING_AGENT_DIR ??
    join(env.XDG_CONFIG_HOME ?? join(home, '.config'), 'agent')
  );
}

// The links nix-systems' ai-resources aspect installs. Add a Harness by adding an entry here.
const harnesses: ReadonlyArray<Harness> = [
  {
    name: 'Agent',
    deliveries: (paths) =>
      ['packages/ai-pi', 'AGENTS.md', 'APPEND_SYSTEM.md'].map((name) => ({
        name,
        path: join(agentDir(paths), name),
      })),
  },
];

type Source = 'live' | 'pinned' | 'missing' | 'broken';

function source(path: string, checkout: string): Source {
  try {
    lstatSync(path);
  } catch {
    return 'missing';
  }
  let target: string;
  try {
    target = realpathSync(path);
  } catch {
    return 'broken';
  }
  return target === checkout || target.startsWith(checkout + sep)
    ? 'live'
    : 'pinned';
}

function summary(sources: ReadonlyArray<Source>): string {
  const kinds = new Set(sources);
  if (kinds.has('broken')) {
    return 'broken';
  }
  kinds.delete('missing');
  const [only, ...rest] = kinds;
  if (only === undefined) {
    return 'not installed';
  }
  return rest.length === 0 ? only : 'mixed';
}

// The `ai build` outputs under dist/, all built from domains/.
const targets = ['pi', 'marketplace', 'codex'];

function fileTimes(dir: string): Array<number> {
  if (!existsSync(dir)) {
    return [];
  }
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => statSync(join(entry.parentPath, entry.name)).mtimeMs);
}

/** Compares each dist/ target's oldest file with the newest file under domains/. */
function distStatus(root: string): string {
  const newestSource = Math.max(0, ...fileTimes(join(root, 'domains')));
  const stale: Array<string> = [];
  const missing: Array<string> = [];
  for (const target of targets) {
    const times = fileTimes(join(root, 'dist', target));
    if (times.length === 0) {
      missing.push(target);
    } else if (Math.min(...times) < newestSource) {
      stale.push(target);
    }
  }
  if (stale.length === 0 && missing.length === 0) {
    return 'dist/: up to date';
  }
  const parts = [
    ...(stale.length > 0 ? [stale.join(', ')] : []),
    ...(missing.length > 0 ? [`missing: ${missing.join(', ')}`] : []),
  ];
  return `dist/: stale (${parts.join('; ')}); run ai build`;
}

interface DoctorReport {
  text: string;
  broken: boolean;
}

/**
 * Reports, per Harness, whether each managed path reads the pinned build or the
 * live checkout, and whether dist/ is stale. Only a broken link counts as broken.
 */
export function doctor(paths: DoctorPaths): DoctorReport {
  const checkout = existsSync(paths.root)
    ? realpathSync(paths.root)
    : paths.root;
  const lines: Array<string> = [];
  let broken = false;
  for (const harness of harnesses) {
    const entries = harness.deliveries(paths).map((delivery) => ({
      ...delivery,
      source: source(delivery.path, checkout),
    }));
    broken ||= entries.some((entry) => entry.source === 'broken');
    lines.push(
      `${harness.name}: ${summary(entries.map((entry) => entry.source))}`,
    );
    for (const entry of entries) {
      const detail = entry.source === 'broken' ? ` (${entry.path})` : '';
      lines.push(`  ${entry.name}: ${entry.source}${detail}`);
    }
  }
  lines.push(distStatus(paths.root));
  return { text: `${lines.join('\n')}\n`, broken };
}
