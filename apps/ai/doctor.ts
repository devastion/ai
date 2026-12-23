import {
  existsSync,
  lstatSync,
  readFileSync,
  readdirSync,
  realpathSync,
  statSync,
} from 'node:fs';
import { join, sep } from 'node:path';

import { parse as parseToml } from 'smol-toml';

import { marketplaceName } from './build-marketplace.ts';

/** Where a doctor run looks: the checkout, plus the home and environment that locate each Harness. */
interface DoctorPaths {
  readonly root: string;
  readonly home: string;
  readonly env: Readonly<Record<string, string | undefined>>;
}

type Source = 'live' | 'pinned' | 'missing' | 'broken';

/** One thing Home Manager installs for a Harness, named as `ai doctor` prints it. */
interface Delivery {
  readonly name: string;
  readonly path: string;
  readonly source: Source;
}

/** A Harness `ai doctor` reports on: what Home Manager installs for it. */
interface DoctoredHarness {
  readonly name: string;
  readonly deliveries: (
    paths: DoctorPaths,
    checkout: string,
  ) => ReadonlyArray<Delivery>;
  /** The ai plugins the Harness enables, for Harnesses that take plugins. */
  readonly plugins?: (paths: DoctorPaths) => ReadonlyArray<string>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Where a resolved path reads from: the checkout (live) or anywhere else (pinned). */
function classifyTarget(target: string, checkout: string): Source {
  return target === checkout || target.startsWith(checkout + sep)
    ? 'live'
    : 'pinned';
}

/** A link Home Manager installs: missing when absent, broken when dangling. */
function describeLink(name: string, path: string, checkout: string): Delivery {
  try {
    lstatSync(path);
  } catch {
    return { name, path, source: 'missing' };
  }
  try {
    return { name, path, source: classifyTarget(realpathSync(path), checkout) };
  } catch {
    return { name, path, source: 'broken' };
  }
}

/** A path a settings file names: missing when unset, broken when absent. */
function describeSetting(
  name: string,
  path: string | undefined,
  checkout: string,
): Delivery {
  if (path === undefined) {
    return { name, path: '', source: 'missing' };
  }
  try {
    return { name, path, source: classifyTarget(realpathSync(path), checkout) };
  } catch {
    return { name, path, source: 'broken' };
  }
}

/** The file's parsed contents, or undefined when it is absent or unreadable. */
function readSettings(
  path: string,
  parse: (text: string) => unknown,
): Record<string, unknown> | undefined {
  try {
    const value = parse(readFileSync(path, 'utf8'));
    return isRecord(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

/** The Domains in `enabled` (plugin id to on/off) whose plugin comes from the ai marketplace. */
function findEnabledPlugins(
  enabled: Record<string, unknown>,
): ReadonlyArray<string> {
  const suffix = `@${marketplaceName}`;
  return Object.entries(enabled)
    .filter(([id, on]) => id.endsWith(suffix) && on === true)
    .map(([id]) => id.slice(0, -suffix.length));
}

function getRecord(
  value: Record<string, unknown> | undefined,
  key: string,
): Record<string, unknown> | undefined {
  const field = value?.[key];
  return isRecord(field) ? field : undefined;
}

function getString(
  value: Record<string, unknown> | undefined,
  key: string,
): string | undefined {
  const field = value?.[key];
  return typeof field === 'string' ? field : undefined;
}

function getAgentDir({ home, env }: DoctorPaths): string {
  return (
    env['AGENT_CODING_AGENT_DIR'] ??
    join(env['XDG_CONFIG_HOME'] ?? join(home, '.config'), 'agent')
  );
}

function readClaudeSettings({
  home,
  env,
}: DoctorPaths): Record<string, unknown> | undefined {
  const dir = env['CLAUDE_CONFIG_DIR'] ?? join(home, '.claude');
  return readSettings(join(dir, 'settings.json'), JSON.parse);
}

function getCodexDir({ home, env }: DoctorPaths): string {
  return env['CODEX_HOME'] ?? join(home, '.codex');
}

function readCodexConfig(
  paths: DoctorPaths,
): Record<string, unknown> | undefined {
  return readSettings(join(getCodexDir(paths), 'config.toml'), parseToml);
}

// What nix-systems' ai-resources aspect installs per Harness. To add a
// Harness, add an entry here (see AGENTS.md for the other files involved).
const doctoredHarnesses: ReadonlyArray<DoctoredHarness> = [
  {
    name: 'Agent',
    deliveries: (paths, checkout) =>
      ['packages/ai-pi', 'AGENTS.md', 'APPEND_SYSTEM.md'].map((name) =>
        describeLink(name, join(getAgentDir(paths), name), checkout),
      ),
  },
  {
    // A directory marketplace in settings.json, and its plugins enabled there.
    name: 'Claude',
    deliveries: (paths, checkout) => {
      const marketplaces = getRecord(
        readClaudeSettings(paths),
        'extraKnownMarketplaces',
      );
      const source = getRecord(
        getRecord(marketplaces, marketplaceName),
        'source',
      );
      return [
        describeSetting('marketplace', getString(source, 'path'), checkout),
      ];
    },
    plugins: (paths) =>
      findEnabledPlugins(
        getRecord(readClaudeSettings(paths), 'enabledPlugins') ?? {},
      ),
  },
  {
    // A local marketplace and its plugins in config.toml, plus Roles and
    // prompts linked into the Codex home, since Codex plugins carry neither.
    name: 'Codex',
    deliveries: (paths, checkout) => {
      const marketplace = getRecord(
        getRecord(readCodexConfig(paths), 'marketplaces'),
        marketplaceName,
      );
      return [
        describeSetting(
          'marketplace',
          getString(marketplace, 'source'),
          checkout,
        ),
        ...['agents', 'prompts'].map((name) =>
          describeLink(name, join(getCodexDir(paths), name), checkout),
        ),
      ];
    },
    plugins: (paths) => {
      const plugins = getRecord(readCodexConfig(paths), 'plugins') ?? {};
      return findEnabledPlugins(
        Object.fromEntries(
          Object.entries(plugins).map(([id, plugin]) => [
            id,
            isRecord(plugin) && plugin['enabled'],
          ]),
        ),
      );
    },
  },
];

function summarize(sources: ReadonlyArray<Source>): string {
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

// The `ai build` outputs under dist/.
const targets = ['pi', 'marketplace', 'codex'];

function listFileTimes(
  dir: string,
  include: (name: string) => boolean = () => true,
): Array<number> {
  if (!existsSync(dir)) {
    return [];
  }
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && include(entry.name))
    .map((entry) => statSync(join(entry.parentPath, entry.name)).mtimeMs);
}

/** The newest file `ai build` reads: the Domains and the build code. */
function findNewestSource(root: string): number {
  const buildCode = join(root, 'apps', 'ai');
  const isBuildCode = (name: string): boolean =>
    name.endsWith('.ts') && !name.endsWith('.test.ts');
  const buildTimes = existsSync(buildCode)
    ? readdirSync(buildCode, { withFileTypes: true })
        .filter((entry) => entry.isFile() && isBuildCode(entry.name))
        .map((entry) => statSync(join(buildCode, entry.name)).mtimeMs)
    : [];
  return Math.max(0, ...listFileTimes(join(root, 'domains')), ...buildTimes);
}

/** Compares each dist/ target's oldest file with the newest Domain or build code file. */
function describeDist(root: string): string {
  const newestSource = findNewestSource(root);
  const stale: Array<string> = [];
  const missing: Array<string> = [];
  for (const target of targets) {
    const times = listFileTimes(join(root, 'dist', target));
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

/** What `ai doctor` prints, and whether a link is broken (the only failure). */
interface DoctorReport {
  readonly text: string;
  readonly isBroken: boolean;
}

/**
 * Reports, per Harness, whether each managed path reads the pinned build or the
 * live checkout, and whether dist/ is stale. Only a broken link counts as broken.
 */
export function runDoctor(paths: DoctorPaths): DoctorReport {
  const checkout = existsSync(paths.root)
    ? realpathSync(paths.root)
    : paths.root;
  const lines: Array<string> = [];
  let isBroken = false;
  for (const harness of doctoredHarnesses) {
    const deliveries = harness.deliveries(paths, checkout);
    isBroken ||= deliveries.some(({ source }) => source === 'broken');
    lines.push(
      `${harness.name}: ${summarize(deliveries.map(({ source }) => source))}`,
    );
    for (const { name, path, source } of deliveries) {
      const detail = source === 'broken' ? ` (${path})` : '';
      lines.push(`  ${name}: ${source}${detail}`);
    }
    if (harness.plugins) {
      const plugins = harness.plugins(paths);
      lines.push(
        `  plugins: ${plugins.length > 0 ? plugins.join(', ') : 'none enabled'}`,
      );
    }
  }
  lines.push(describeDist(paths.root));
  return { text: `${lines.join('\n')}\n`, isBroken };
}
