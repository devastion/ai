#!/usr/bin/env node
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import {
  isJsonObject,
  jsonText,
  output,
  parseArgs,
  parseJson,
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
const PI = realpathSync(
  join(ROOT, 'node_modules/@earendil-works/pi-coding-agent'),
);
const PI_DEPS = dirname(dirname(PI));
const STAGE = join(ROOT, '.stage');
const DEPLOY = join(STAGE, 'plugins');
const DIST = join(ROOT, 'apps/agents/dist');
const RESOLVED = join(STAGE, 'resolved.json');
const MIN_BUN = '1.4.2';
const HOST_PACKAGES = ['@earendil-works', 'typebox', '@sinclair/typebox'];
const BUNDLED_RESOURCES = ['skills', 'prompts'];
const WORKERS: Array<[string, string]> = [
  ['src/utils/image-resize-worker.ts', 'dist/utils/image-resize-worker.js'],
  ['src/extensions/codemode/worker.ts', 'dist/extensions/codemode/worker.js'],
];
const UNPATCHED = join(PI, 'dist/bundle') + sep;

function isEvals(source: string): boolean {
  const parts = relative(ROOT, source).split(sep);
  return (
    (parts[0] === 'skills' && parts.length === 3 && parts[2] === 'evals') ||
    (parts[0] === 'prompts' && parts.length === 2 && parts[1] === 'evals')
  );
}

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

function linkHostPackages(): void {
  const modules = join(STAGE, 'node_modules');
  rmSync(modules, { recursive: true, force: true });
  mkdirSync(join(modules, '@earendil-works'), { recursive: true });
  for (const name of readdirSync(join(PI_DEPS, '@earendil-works'))) {
    symlinkSync(
      realpathSync(join(PI_DEPS, '@earendil-works', name)),
      join(modules, '@earendil-works', name),
    );
  }
  const typebox = realpathSync(join(PI_DEPS, 'typebox'));
  symlinkSync(typebox, join(modules, 'typebox'));
  mkdirSync(join(modules, '@sinclair'));
  symlinkSync(typebox, join(modules, '@sinclair/typebox'));
}

function pi(file: string): string {
  return JSON.stringify(join(PI, file));
}

function entrySource(manifest: string, from: string): string {
  return `import ${pi('dist/bun/sandbox-env-setup.js')};
import ${pi('dist/bun/runtime-setup.js')};
import { setupCli } from ${pi('dist/cli/setup.js')};
import { main } from ${pi('dist/main.js')};

const { default: plugins } = await import(${JSON.stringify(`./${relative(from, manifest)}`)});

const extensionFactories = plugins.map((plugin) =>
  typeof plugin === "function" || plugin.builtin !== undefined
    ? plugin
    : { ...plugin, builtin: true, replaceable: plugin.replaceable ?? true },
);

setupCli();
main(process.argv.slice(2), { extensionFactories });
`;
}

function copyAssets(out: string): void {
  for (const file of ['package.json', 'README.md', 'CHANGELOG.md']) {
    cpSync(join(PI, file), join(out, file));
  }
  for (const dir of ['docs', 'examples']) {
    cpSync(join(PI, dir), join(out, dir), { recursive: true });
  }
  cpSync(
    join(
      realpathSync(join(PI_DEPS, '@silvia-odwyer/photon-node')),
      'photon_rs_bg.wasm',
    ),
    join(out, 'photon_rs_bg.wasm'),
  );
  const theme = join(PI, 'dist/modes/interactive/theme');
  mkdirSync(join(out, 'theme'));
  for (const file of readdirSync(theme).filter((name) =>
    name.endsWith('.json'),
  )) {
    cpSync(join(theme, file), join(out, 'theme', file));
  }
  cpSync(join(PI, 'dist/modes/interactive/assets'), join(out, 'assets'), {
    recursive: true,
  });
  cpSync(join(PI, 'dist/core/export-html'), join(out, 'export-html'), {
    recursive: true,
  });
  const os = process.platform;
  const prebuilds = join('native', os, 'prebuilds', `${os}-${process.arch}`);
  const tui = realpathSync(join(PI_DEPS, '@earendil-works/pi-tui'));
  if (existsSync(join(tui, prebuilds))) {
    cpSync(join(tui, prebuilds), join(out, prebuilds), { recursive: true });
  }
}

function checkInputs(metafile: string): void {
  const meta = parseJson(readFileSync(metafile, 'utf8'));
  const inputs =
    isJsonObject(meta) && isJsonObject(meta.inputs) ? meta.inputs : {};
  const unpatched = Object.keys(inputs)
    .map((input) => join(dirname(metafile), input))
    .filter((input) => input.startsWith(UNPATCHED));
  if (unpatched.length > 0) {
    throw new ScriptError(
      `the build compiled in Pi's unpatched dist/bundle:\n${unpatched.join('\n')}`,
    );
  }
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

  step('resolving apps/agents/agent.config.ts');
  mkdirSync(STAGE, { recursive: true });
  const resolved = await loadAgents(values.agent);
  const modules = await loadExtensionModules(resolved.scope);
  writeFileSync(`${RESOLVED}.tmp`, jsonText(resolved));
  renameSync(`${RESOLVED}.tmp`, RESOLVED);
  for (const agent of resolved.agents) {
    process.stdout.write(`    ${agent.name}\n`);
  }

  step('checking stock Bun');
  const bun = process.env.BUN_BIN || 'bun';
  let bunVersion: string;
  try {
    bunVersion = output(bun, ['--version']);
  } catch {
    throw new ScriptError(
      `stock Bun not found (${bun}): install Bun >= ${MIN_BUN} or set BUN_BIN`,
    );
  }
  if (!atLeast(bunVersion, MIN_BUN)) {
    throw new ScriptError(`stock Bun ${bunVersion} is older than ${MIN_BUN}`);
  }
  process.stdout.write(`    stock Bun ${bunVersion}\n`);
  const piVersion = String(readJsonObject(join(PI, 'package.json')).version);
  process.stdout.write(`    Pi ${piVersion} (${relative(ROOT, PI)})\n`);

  step('deploying @devastion/plugins to .stage/plugins');
  rmSync(DEPLOY, { recursive: true, force: true });
  run('pnpm', [
    'deploy',
    '--filter',
    '@devastion/plugins',
    '--prod',
    '--node-linker',
    'hoisted',
    DEPLOY,
  ]);
  for (const name of HOST_PACKAGES) {
    rmSync(join(DEPLOY, 'node_modules', name), {
      recursive: true,
      force: true,
    });
  }
  linkHostPackages();

  if (existsSync(join(DIST, 'package.json'))) {
    rmSync(DIST, { recursive: true, force: true });
  }

  const built: Array<string> = [];
  for (const agent of resolved.agents) {
    const { name } = agent;
    const out = join(DIST, name);
    const agentStage = join(STAGE, name);
    const plugins = join(agentStage, 'plugins');
    const app = join(agentStage, 'app');

    step(`${name}: plugin manifest`);
    rmSync(agentStage, { recursive: true, force: true });
    mkdirSync(agentStage, { recursive: true });
    run('cp', ['-al', DEPLOY, plugins]);
    const manifest = join(plugins, 'plugins.ts');
    rmSync(manifest, { force: true });
    writeAgentManifest(agent, manifest);
    process.stdout.write(indent(readFileSync(manifest, 'utf8')));

    step(`${name}: compiling with stock Bun`);
    const entry = join(app, 'dist/entry.ts');
    mkdirSync(dirname(entry), { recursive: true });
    writeFileSync(entry, entrySource(manifest, dirname(entry)));
    for (const [path, module] of WORKERS) {
      mkdirSync(dirname(join(app, path)), { recursive: true });
      writeFileSync(join(app, path), `import ${pi(module)};\n`);
    }
    rmSync(out, { recursive: true, force: true });
    mkdirSync(out, { recursive: true });
    const metafile = join(app, 'meta.json');
    run(
      bun,
      [
        'build',
        '--compile',
        '--no-compile-autoload-bunfig',
        '--no-compile-autoload-dotenv',
        '--compile-autoload-package-json',
        '--bytecode',
        '--format=esm',
        `--metafile=${metafile}`,
        './dist/entry.ts',
        ...WORKERS.map(([path]) => `./${path}`),
        '--outfile',
        join(out, 'pi'),
      ],
      { cwd: app },
    );
    checkInputs(metafile);
    copyAssets(out);
    for (const dir of BUNDLED_RESOURCES) {
      cpSync(join(ROOT, dir), join(out, dir), {
        recursive: true,
        filter: (source) => !isEvals(source),
      });
    }

    step(`${name}: branding, defaults and schema`);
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
      join(out, 'defaults/keybindings.json'),
      jsonText(agent.keybindings),
    );
    writeFileSync(
      join(out, 'defaults/extensions.json'),
      jsonText(agent.extensionOverrides),
    );
    writeExtensionsSchema(agent, modules, join(out, 'extensions.schema.json'));
    renameSync(join(out, 'pi'), join(out, name));
    built.push(`${name}: ${relative(ROOT, join(out, name))}`);
  }

  step('built');
  process.stdout.write(indent(built.join('\n')));
}

runMain(main);
