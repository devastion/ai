#!/usr/bin/env node
// Builds the agents defined in apps/agents/agent.config.ts. Resolves and validates the config, deploys @devastion/plugins
// once, builds the Pi fork, then per agent: generates its plugin manifest, compiles it with its runtime (pi-bolt: Pi-Bolt's
// ahead-of-time build; pi: stock Bun, build-pi.sh --stable) into apps/agents/dist/<name>/, brands the output package.json
// (piConfig.name, piConfig.configDir, bin), writes defaults/settings.json, defaults/extensions.json and
// extensions.schema.json, and renames the executable. Never writes to vendor/pi.
// Usage: scripts/build-bin.ts [--agent <name>]... [--all]     (default: every agent)
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import {
  isJsonObject,
  jsonText,
  output,
  parseArgs,
  readJsonObject,
  ROOT,
  run,
  runMain,
  ScriptError,
} from '../apps/agents/scripts/cli.ts';
import { writeExtensionsSchema } from '../apps/agents/scripts/gen-extensions-schema.ts';
import { writeAgentManifest } from '../apps/agents/scripts/gen-plugins.ts';
import {
  loadAgents,
  loadExtensionModules,
} from '../apps/agents/scripts/resolve-config.ts';

const USAGE = 'usage: scripts/build-bin.ts [--agent <name>]... [--all]';
const PI = join(ROOT, 'vendor/pi');
const BOLT = join(ROOT, 'vendor/pi-bolt');
const STAGE = join(ROOT, '.stage');
const DEPLOY = join(STAGE, 'plugins');
const DIST = join(ROOT, 'apps/agents/dist');
const RESOLVED = join(STAGE, 'resolved.json');
/** Pi-Bolt's CI version of stock Bun, the oldest the "pi" runtime accepts. */
const MIN_BUN = '1.4.2';

function atLeast(version: string, min: string): boolean {
  const [a = 0, b = 0, c = 0] = version.split('.').map(Number);
  const [x = 0, y = 0, z = 0] = min.split('.').map(Number);
  return a !== x ? a > x : b !== y ? b > y : c >= z;
}

function step(message: string): void {
  process.stdout.write(`\n==> ${message}\n`);
}

function indent(text: string): string {
  return `${text
    .replace(/\n$/, '')
    .split('\n')
    .map((line) => `    ${line}`)
    .join('\n')}\n`;
}

/** Symlinks under `dir` (absolute paths). */
function symlinks(dir: string): Array<string> {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isSymbolicLink())
    .map((entry) => join(entry.parentPath, entry.name));
}

async function main(): Promise<void> {
  const { values } = parseArgs(USAGE, {
    options: {
      agent: { type: 'string', multiple: true, default: [] },
      all: { type: 'boolean' },
    },
  });
  if (values.all && values.agent.length > 0) {
    throw new ScriptError('--all and --agent exclude each other', 2);
  }

  const forkStatus = output('git', ['-C', PI, 'status', '--porcelain']);
  const checkFork = (): void => {
    const now = output('git', ['-C', PI, 'status', '--porcelain']);
    if (now !== forkStatus) {
      throw new ScriptError(`the build changed vendor/pi:\n${now}`);
    }
  };

  step('resolving apps/agents/agent.config.ts');
  mkdirSync(STAGE, { recursive: true });
  const resolved = await loadAgents(values.agent);
  const modules = await loadExtensionModules(resolved.scope);
  writeFileSync(`${RESOLVED}.tmp`, jsonText(resolved));
  renameSync(`${RESOLVED}.tmp`, RESOLVED);
  for (const agent of resolved.agents) {
    process.stdout.write(`    ${agent.name} (${agent.runtime})\n`);
  }
  const runtimes = new Set(resolved.agents.map((agent) => agent.runtime));

  const stableBun = process.env.PIBOLT_STABLE_BUN || 'bun';
  if (runtimes.has('pi')) {
    step('checking stock Bun for the pi runtime');
    let bunVersion: string;
    try {
      bunVersion = output(stableBun, ['--version']);
    } catch {
      throw new ScriptError(
        `stock Bun not found (${stableBun}): install Bun >= ${MIN_BUN} or set PIBOLT_STABLE_BUN (needed by runtime "pi")`,
      );
    }
    if (!atLeast(bunVersion, MIN_BUN)) {
      throw new ScriptError(
        `stock Bun ${bunVersion} is older than ${MIN_BUN} (Pi-Bolt's CI version)`,
      );
    }
    process.stdout.write(`    stock Bun ${bunVersion}\n`);
  }

  step('deploying @devastion/plugins to .stage/plugins');
  rmSync(DEPLOY, { recursive: true, force: true });
  // `vp pm` does not forward `deploy` (vp 1.10: "Command 'deploy' not found"), so this one step calls pnpm directly.
  // Hoisted: real folders, because Pi-Bolt copies the plugins with `rsync -a`, which would keep pnpm's symlinks.
  run('pnpm', [
    'deploy',
    '--filter',
    '@devastion/plugins',
    '--prod',
    '--node-linker',
    'hoisted',
    DEPLOY,
  ]);
  const links = symlinks(join(DEPLOY, 'node_modules'));
  if (links.length > 0) {
    throw new ScriptError(
      `symlinks in .stage/plugins/node_modules (Pi-Bolt would copy them broken):\n${links.join('\n')}`,
    );
  }

  step('building the Pi fork');
  run(join(ROOT, 'scripts/build-fork.sh'), []);
  checkFork();

  if (runtimes.has('pi-bolt')) {
    const tag = `bolt-v${readFileSync(join(BOLT, 'VERSION'), 'utf8').trim()}`;
    step(`fetching the Pi-Bolt runtime ${tag}`);
    // fetch-runtime.sh defaults to the latest release; pin the one matching the submodule.
    run(join(BOLT, 'scripts/fetch-runtime.sh'), ['--version', tag]);
  }

  const forkPackage = readJsonObject(
    join(PI, 'packages/coding-agent/package.json'),
  );
  const piVersion = String(forkPackage.version);
  // build-pi.sh runs the new binary (darwin_hot_pages.py) with the agent-dir variable of the name the fork's package.json
  // gives it (PI_CODING_AGENT_DIR upstream): point it, and that of the fork's name, at a scratch home, never the real one.
  const forkConfig = forkPackage.piConfig;
  const forkName =
    isJsonObject(forkConfig) &&
    typeof forkConfig.name === 'string' &&
    forkConfig.name !== ''
      ? forkConfig.name
      : 'pi';
  const forkAgentDirVar = `${forkName.toUpperCase()}_CODING_AGENT_DIR`;
  const scratch = mkdtempSync(join(tmpdir(), 'build-bin.'));
  try {
    // A dist/ from before per-agent builds held one binary and its assets directly: remove it.
    if (existsSync(join(DIST, 'package.json'))) {
      rmSync(DIST, { recursive: true, force: true });
    }

    const built: Array<string> = [];
    for (const agent of resolved.agents) {
      const { name, runtime } = agent;
      const out = join(DIST, name);
      const agentStage = join(STAGE, name);
      const plugins = join(agentStage, 'plugins');

      step(`${name}: plugin manifest`);
      rmSync(agentStage, { recursive: true, force: true });
      mkdirSync(agentStage, { recursive: true });
      // Hard links: the deploy is shared. The manifest is removed first, so the new one is a new file, not the deploy's.
      run('cp', ['-al', DEPLOY, plugins]);
      const manifest = join(plugins, 'plugins.ts');
      rmSync(manifest, { force: true });
      writeAgentManifest(agent, manifest);
      process.stdout.write(indent(readFileSync(manifest, 'utf8')));

      step(`${name}: compiling (${runtime})`);
      const runtimeArgs =
        runtime === 'pi-bolt'
          ? ['--profile', join(BOLT, 'profiles', `pi-${piVersion}`)]
          : ['--stable'];
      rmSync(out, { recursive: true, force: true });
      run(
        join(BOLT, 'scripts/build-pi.sh'),
        ['--pi', PI, '--plugins', manifest, '--out', out, ...runtimeArgs],
        {
          env: {
            PI_CODING_AGENT_DIR: scratch,
            [forkAgentDirVar]: scratch,
            PIBOLT_STABLE_BUN: stableBun,
          },
        },
      );
      checkFork();

      step(`${name}: branding, defaults and schema`);
      // Pi reads piConfig from the package.json beside the executable at startup (getPackageDir()).
      const outPackageFile = join(out, 'package.json');
      const outPackage = readJsonObject(outPackageFile);
      const outConfig = isJsonObject(outPackage.piConfig)
        ? outPackage.piConfig
        : {};
      outPackage.piConfig = { ...outConfig, name, configDir: agent.configDir };
      outPackage.bin = { [name]: 'dist/bundle/cli.js' };
      writeFileSync(outPackageFile, jsonText(outPackage, '\t'));
      mkdirSync(join(out, 'defaults'), { recursive: true });
      writeFileSync(
        join(out, 'defaults/settings.json'),
        jsonText(agent.settings),
      );
      writeFileSync(
        join(out, 'defaults/extensions.json'),
        jsonText(agent.extensionOverrides),
      );
      writeExtensionsSchema(
        agent,
        modules,
        join(out, 'extensions.schema.json'),
      );
      // On macOS a pi-bolt `pi` is a launcher that finds pi-bin, pi-bin.hot and pi-spawn by those fixed names
      // (vendor/pi-bolt/scripts/lib/darwin-launcher.c), so only the entry point is renamed.
      renameSync(join(out, 'pi'), join(out, name));
      built.push(`${name} (${runtime}): ${relative(ROOT, join(out, name))}`);
    }

    step('built');
    process.stdout.write(indent(built.join('\n')));
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

runMain(main);
