#!/usr/bin/env node
// Creates packages/<name> from templates/extension/ (package.json, README.md, src/index.ts, src/config.ts), adds it to
// @devastion/plugins and runs vp install, adds it to apps/agents/agent.config.ts (defaults.extensions, or the agents given
// with --agent) with apps/agents/scripts/edit-config.ts, regenerates packages/plugins/plugins.ts, then runs vp run check.
// Usage: .agents/skills/add-extension/scripts/add.ts <name> [--agent <agent>]...
//        <name>: kebab-case, no prefix (package <scope>/<name>, scope from agent.config.ts)
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, relative } from 'node:path';
import {
  isJsonObject,
  jsonText,
  parseArgs,
  readJsonObject,
  ROOT,
  run,
  runMain,
  ScriptError,
} from '../../../../apps/agents/scripts/cli.ts';
import { loadAgents } from '../../../../apps/agents/scripts/resolve-config.ts';

const USAGE =
  'usage: .agents/skills/add-extension/scripts/add.ts <name> [--agent <agent>]...';
const TEMPLATES = join(import.meta.dirname, '../templates/extension');
const DOCS_TEMPLATE = join(
  import.meta.dirname,
  '../templates/docs/extension.md.tmpl',
);
const HELPERS = join(ROOT, 'apps/agents/scripts');
const PLUGINS = join(ROOT, 'packages/plugins/package.json');
/** edit-config.ts's exit code when the config needs a hand edit. */
const EDIT_BY_HAND = 3;

/** Every template file under `dir`. */
function templates(dir: string): Array<string> {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.tmpl'))
    .map((entry) => join(entry.parentPath, entry.name));
}

runMain(async () => {
  const { values: options, positionals } = parseArgs(USAGE, {
    options: { agent: { type: 'string', multiple: true, default: [] } },
    allowPositionals: true,
  });
  const [name] = positionals;
  if (name === undefined || positionals.length > 1) {
    throw new ScriptError(USAGE, 2);
  }
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name)) {
    throw new ScriptError(`name must be kebab-case: ${name}`, 2);
  }
  if (name === 'plugins' || name === 'config') {
    throw new ScriptError(`${name} is a reserved package name`, 2);
  }
  const target = join(ROOT, 'packages', name);
  const docsPage = join(ROOT, 'apps/docs/extensions', `${name}.md`);
  for (const path of [target, docsPage]) {
    if (existsSync(path)) {
      throw new ScriptError(`${path} already exists`);
    }
  }

  const { scope } = await loadAgents();
  // The Pi release the workspace installs (the root's catalog dev dependency).
  const forkPackage = readJsonObject(
    join(ROOT, 'node_modules/@earendil-works/pi-coding-agent/package.json'),
  );
  const forkDeps = isJsonObject(forkPackage.dependencies)
    ? forkPackage.dependencies
    : {};
  const packageName = `${scope}/${name}`;
  const values: Array<[string, string]> = [
    ['{{packageName}}', packageName],
    ['{{name}}', name],
    ['{{scope}}', scope],
    ['{{piVersion}}', String(forkPackage.version)],
    ['{{typeboxVersion}}', String(forkDeps.typebox)],
  ];

  process.stdout.write(
    `==> rendering ${packageName} into packages/${name} and apps/docs/extensions/${name}.md\n`,
  );
  const outputs: Array<[string, string]> = [
    ...templates(TEMPLATES).map((template): [string, string] => [
      template,
      join(target, relative(TEMPLATES, template).replace(/\.tmpl$/, '')),
    ]),
    [DOCS_TEMPLATE, docsPage],
  ];
  for (const [template, out] of outputs) {
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(
      out,
      values.reduce(
        (text, [placeholder, value]) => text.replaceAll(placeholder, value),
        readFileSync(template, 'utf8'),
      ),
    );
  }

  process.stdout.write(`==> adding ${packageName} to @devastion/plugins\n`);
  // Written directly: with the workspace's `catalogMode: prefer`, `vp add <pkg>@workspace:*` saves it as a broken catalog: entry.
  const plugins = readJsonObject(PLUGINS);
  const deps = isJsonObject(plugins.dependencies) ? plugins.dependencies : {};
  plugins.dependencies = Object.fromEntries(
    Object.entries({ ...deps, [packageName]: 'workspace:*' }).toSorted(
      ([a], [b]) => a.localeCompare(b),
    ),
  );
  writeFileSync(PLUGINS, jsonText(plugins));
  run('vp', ['install']);

  process.stdout.write(`==> adding ${name} to apps/agents/agent.config.ts\n`);
  const edit = spawnSync(
    process.execPath,
    [
      join(HELPERS, 'edit-config.ts'),
      '--extension',
      name,
      ...options.agent.flatMap((agent) => ['--agent', agent]),
    ],
    { cwd: ROOT, stdio: 'inherit' },
  );
  run(process.execPath, [join(HELPERS, 'gen-plugins.ts'), '--all']);
  if (edit.status === EDIT_BY_HAND) {
    process.stderr.write(
      '==> make the edit above by hand, then run: vp run check\n',
    );
    process.exit(EDIT_BY_HAND);
  }
  if (edit.status !== 0) {
    process.exit(edit.status ?? 1);
  }
  run('vp', ['run', 'check']);
  process.stdout.write(
    `==> ${packageName} added. Fill in packages/${name}/src/{config,index}.ts and apps/docs/extensions/${name}.md, then run .agents/skills/build-and-verify/scripts/run.sh\n`,
  );
});
