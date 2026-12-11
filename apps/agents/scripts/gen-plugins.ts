import { execFileSync } from 'node:child_process';
import {
  existsSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join, relative } from 'node:path';
import { parseJson } from '@devastion/config';
import type { ResolvedAgent } from '@devastion/config';
import { parseArgs, ROOT, runMain, ScriptError } from './cli.ts';
import { loadAgents, PLUGINS_DIR } from './resolve-config.ts';

const MANIFEST = join(PLUGINS_DIR, 'plugins.ts');
interface Plugin {
  specifier: string;
  name: string;
}

function identifier(name: string, taken: Set<string>): string {
  const base = name
    .replaceAll(/[^a-zA-Z0-9]+(.)?/g, (_match, next: string | undefined) =>
      next === undefined ? '' : next.toUpperCase(),
    )
    .replace(/^[0-9]/, '_$&');
  let id = base;
  for (let i = 2; taken.has(id); i++) {
    id = `${base}${i}`;
  }
  taken.add(id);
  return id;
}

export function renderManifest(plugins: ReadonlyArray<Plugin>): string {
  const names = new Set<string>();
  for (const plugin of plugins) {
    if (names.has(plugin.name)) {
      throw new ScriptError(
        `two extensions would be named builtin:${plugin.name}`,
      );
    }
    names.add(plugin.name);
  }
  const taken = new Set(['plugins']);
  const ids = plugins.map((plugin) => identifier(plugin.name, taken));
  return [
    "import type { InlineExtension } from '@earendil-works/pi-coding-agent';",
    ...plugins.map(
      (plugin, i) => `import ${ids[i]} from '${plugin.specifier}';`,
    ),
    '',
    'const plugins: Array<InlineExtension> = [',
    ...plugins.map(
      (plugin, i) => `  { name: '${plugin.name}', factory: ${ids[i]} },`,
    ),
    '];',
    '',
    'export default plugins;',
    '',
  ].join('\n');
}

function shortName(packageName: string): string {
  return packageName.slice(packageName.lastIndexOf('/') + 1);
}

function entrySpecifier(packageName: string): string {
  const dir = join(PLUGINS_DIR, 'node_modules', packageName);
  const pkg = parseJson(readFileSync(join(dir, 'package.json'), 'utf8'));
  const pi =
    typeof pkg === 'object' && pkg !== null && !Array.isArray(pkg)
      ? pkg.pi
      : undefined;
  const entries =
    typeof pi === 'object' && pi !== null && !Array.isArray(pi)
      ? pi.extensions
      : undefined;
  if (entries === undefined) {
    return packageName;
  }
  if (
    !Array.isArray(entries) ||
    entries.length !== 1 ||
    typeof entries[0] !== 'string'
  ) {
    throw new ScriptError(
      `${packageName}: pi.extensions must list exactly one entry to compile in`,
    );
  }
  const exports =
    typeof pkg === 'object' && pkg !== null && !Array.isArray(pkg)
      ? pkg.exports
      : undefined;
  if (exports !== undefined) {
    const subpath = `./${join(entries[0])}`;
    if (
      typeof exports !== 'object' ||
      exports === null ||
      Array.isArray(exports) ||
      exports[subpath] !== subpath
    ) {
      throw new ScriptError(
        `${packageName}: its exports map does not export its pi.extensions entry (${subpath}), so it cannot be imported by path`,
      );
    }
    return `${packageName}/${join(entries[0])}`;
  }
  let entry = join(entries[0]);
  if (statSync(join(dir, entry)).isDirectory()) {
    const index = ['index.ts', 'index.js'].find((file) =>
      existsSync(join(dir, entry, file)),
    );
    if (index === undefined) {
      throw new ScriptError(
        `${packageName}: pi.extensions directory ${entry} has no index.ts or index.js`,
      );
    }
    entry = join(entry, index);
  }
  return `${packageName}/${entry}`;
}

function plugin(packageName: string): Plugin {
  return {
    specifier: entrySpecifier(packageName),
    name: shortName(packageName),
  };
}

function allPlugins(): Array<Plugin> {
  const pkg = parseJson(
    readFileSync(join(PLUGINS_DIR, 'package.json'), 'utf8'),
  );
  const deps =
    typeof pkg === 'object' && pkg !== null && !Array.isArray(pkg)
      ? pkg.dependencies
      : undefined;
  const names =
    typeof deps === 'object' && deps !== null && !Array.isArray(deps)
      ? Object.keys(deps)
      : [];
  return names.toSorted().map(plugin);
}

function renderAll(): string {
  const scratch = join(PLUGINS_DIR, '.plugins.generated.ts');
  writeFileSync(scratch, renderManifest(allPlugins()));
  try {
    execFileSync('vp', ['fmt', scratch], { cwd: ROOT, stdio: 'ignore' });
    return readFileSync(scratch, 'utf8');
  } finally {
    rmSync(scratch, { force: true });
  }
}

export function writeAgentManifest(agent: ResolvedAgent, out: string): void {
  writeFileSync(
    out,
    renderManifest(
      agent.extensions.map((extension) => plugin(extension.packageName)),
    ),
  );
}

async function main(): Promise<void> {
  const usage =
    'usage: gen-plugins.ts --agent <name> --out <file> | --all [--check]';
  const { values } = parseArgs(usage, {
    options: {
      agent: { type: 'string' },
      out: { type: 'string' },
      all: { type: 'boolean' },
      check: { type: 'boolean' },
    },
  });
  if (values.all) {
    if (values.agent !== undefined || values.out !== undefined) {
      throw new ScriptError(
        '--all writes packages/plugins/plugins.ts: no --agent or --out',
        2,
      );
    }
    const expected = renderAll();
    const current = existsSync(MANIFEST) ? readFileSync(MANIFEST, 'utf8') : '';
    if (values.check) {
      if (current !== expected) {
        console.error(
          `error: ${relative(ROOT, MANIFEST)} is stale: run node apps/agents/scripts/gen-plugins.ts --all`,
        );
        process.exit(1);
      }
      return;
    }
    if (current !== expected) {
      writeFileSync(MANIFEST, expected);
      process.stdout.write(`updated ${relative(ROOT, MANIFEST)}\n`);
    }
    return;
  }
  if (values.agent === undefined || values.out === undefined || values.check) {
    throw new ScriptError(usage, 2);
  }
  const { agents } = await loadAgents([values.agent]);
  writeAgentManifest(agents[0], values.out);
}

if (process.argv[1] === import.meta.filename) {
  runMain(main);
}
