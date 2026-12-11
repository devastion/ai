#!/usr/bin/env node
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, join, relative } from 'node:path';
import {
  parseArgs,
  ROOT,
  run,
  runMain,
  ScriptError,
} from '../apps/agents/scripts/cli.ts';

const USAGE =
  'usage: scripts/build-sea.ts --agent <name> [--no-code-cache] [--snapshot]';
const PI = realpathSync(
  join(ROOT, 'node_modules/@earendil-works/pi-coding-agent'),
);
const STAGE = join(ROOT, '.stage');
const DIST = join(ROOT, 'apps/agents/dist');
const ROLLDOWN = join(
  dirname(
    createRequire(
      createRequire(import.meta.url).resolve('vite-plus/package.json'),
    ).resolve('vite/package.json'),
  ),
  'dist/rolldown/index.mjs',
);
const DISK_PACKAGES = new Set(['@ff-labs/fff-node']);
const DISK_PACKAGE_DEPS = ['ffi-rs', '@yuuang', '@ff-labs/fff-node'];
const STUBBED = new Set(['@ff-labs/fff-bun']);
const CONTEXT_MODE_TLA = 'await startServer(cliArgs, process.env);';
const SNAPSHOT_BANNER = `for (const [name, value] of Object.entries({
  __seaImportMetaUrl: () => require("node:url").pathToFileURL(process.execPath).href,
  __seaImportMetaFilename: () => process.execPath,
  __seaImportMetaDirname: () => require("node:path").dirname(process.execPath),
})) Object.defineProperty(globalThis, name, { get: value });`;

type Plugin = ReturnType<typeof seaPlugin>;

interface BuildOptions {
  input: string;
  platform: 'node';
  plugins: Array<Plugin>;
  transform: { define: Record<string, string> };
  logLevel: 'warn';
  output: {
    file: string;
    format: 'esm' | 'cjs';
    banner?: string;
    dynamicImportInCjs?: boolean;
    codeSplitting: boolean;
    minify: boolean;
  };
}

interface Rolldown {
  build: (options: BuildOptions) => Promise<object>;
}

function isRolldown(value: unknown): value is Rolldown {
  return (
    typeof value === 'object' &&
    value !== null &&
    'build' in value &&
    typeof value.build === 'function'
  );
}

function exportNames(name: string): Array<string> {
  const loaded: unknown = createRequire(join(STAGE, 'plugins', 'x.js'))(name);
  return typeof loaded === 'object' && loaded !== null
    ? Object.keys(loaded).filter(
        (key) => /^[A-Za-z_$][\w$]*$/.test(key) && key !== 'default',
      )
    : [];
}

function pi(file: string): string {
  return JSON.stringify(join(PI, file));
}

function entrySource(manifest: string, from: string): string {
  return `import ${pi('dist/bun/sandbox-env-setup.js')};
import ${pi('dist/bun/runtime-setup.js')};
import { setupCli } from ${pi('dist/cli/setup.js')};
import { main } from ${pi('dist/main.js')};
import plugins from ${JSON.stringify(`./${relative(from, manifest)}`)};

const extensionFactories = plugins.map((plugin) =>
  typeof plugin === "function" || plugin.builtin !== undefined
    ? plugin
    : { ...plugin, builtin: true, replaceable: plugin.replaceable ?? true },
);

setupCli();
main(process.argv.slice(2), { extensionFactories });
`;
}

function snapshotEntrySource(manifest: string, from: string): string {
  return `import { startupSnapshot } from "node:v8";
import ${pi('dist/bun/runtime-setup.js')};
import { APP_NAME } from ${pi('dist/config.js')};
import { setupCli } from ${pi('dist/cli/setup.js')};
import { main } from ${pi('dist/main.js')};
import plugins from ${JSON.stringify(`./${relative(from, manifest)}`)};

const extensionFactories = plugins.map((plugin) =>
  typeof plugin === "function" || plugin.builtin !== undefined
    ? plugin
    : { ...plugin, builtin: true, replaceable: plugin.replaceable ?? true },
);

startupSnapshot.setDeserializeMainFunction(() => {
  process.title = APP_NAME;
  process.emitWarning = () => {};
  setupCli();
  main(process.argv.slice(2), { extensionFactories });
});
`;
}

function lazyDiskModule(name: string, names: Array<string>): string {
  return `import { createRequire } from "node:module";
import { dirname, join } from "node:path";
let loaded;
const load = () => (loaded ??= createRequire(join(dirname(process.execPath), "node_modules", "x.js"))(${JSON.stringify(name)}));
const lazy = (key) => new Proxy(function () {}, {
  get: (_, prop) => load()[key][prop],
  apply: (_, self, args) => load()[key].apply(self, args),
  construct: (_, args) => new (load()[key])(...args),
});
${names.map((key) => `export const ${key} = lazy(${JSON.stringify(key)});`).join('\n')}
export default new Proxy({}, { get: (_, prop) => load()[prop] });
`;
}

function exeDirPath(parts: Array<string>): string {
  return `import { dirname, join } from "node:path";
export default join(dirname(process.execPath), ${parts.map((part) => JSON.stringify(part)).join(', ')});
`;
}

function seaPlugin(out: string, warnings: Array<string>, lazyDisk = false) {
  return {
    name: 'sea',
    resolveId(source: string, importer: string | undefined) {
      if (source.startsWith('bun:') || STUBBED.has(source)) {
        warnings.push(`stubbed ${source} (from ${importer ?? '?'})`);
        return { id: `\0stub:${source}` };
      }
      if (DISK_PACKAGES.has(source)) {
        return { id: `\0disk:${source}` };
      }
      return null;
    },
    load(id: string) {
      if (id.startsWith('\0stub:')) {
        return `throw new Error(${JSON.stringify(`${id.slice(6)} is not available in a Node single executable`)});\nexport default undefined;`;
      }
      if (id.startsWith('\0disk:')) {
        const name = id.slice(6);
        const names = exportNames(name);
        if (lazyDisk) {
          return lazyDiskModule(name, names);
        }
        return `import { createRequire } from "node:module";
import { dirname, join } from "node:path";
const m = createRequire(join(dirname(process.execPath), "node_modules", "x.js"))(${JSON.stringify(name)});
export default m;
export const { ${names.join(', ')} } = m;
`;
      }
      if (/\.(md|wasm)$/.test(id) && !id.includes('photon')) {
        const name = basename(id);
        mkdirSync(join(out, 'embedded'), { recursive: true });
        cpSync(id, join(out, 'embedded', name));
        return exeDirPath(['embedded', name]);
      }
      return null;
    },
    transform(code: string, id: string) {
      if (id === join(PI, 'dist/config.js')) {
        const patched = code
          .replaceAll('if (isBunBinary) {', 'if (isBunBinary || isSeaBinary) {')
          .replace(
            'export const isBunRuntime',
            'const isSeaBinary = process.getBuiltinModule("node:sea")?.isSea() === true;\nexport const isBunRuntime',
          );
        return { code: patched };
      }
      if (id.includes('/context-mode/') && code.includes(CONTEXT_MODE_TLA)) {
        return {
          code: code.replace(
            CONTEXT_MODE_TLA,
            'void startServer(cliArgs, process.env);',
          ),
        };
      }
      return null;
    },
  };
}

async function bundle(
  input: string,
  file: string,
  plugin: Plugin,
  format: 'esm' | 'cjs' = 'esm',
): Promise<void> {
  const rolldown: unknown = await import(ROLLDOWN);
  if (!isRolldown(rolldown)) {
    throw new ScriptError(`${ROLLDOWN} does not export build`);
  }
  const define = new Map([
    ['PI_BUNDLED_NODE', 'true'],
    ['import.meta.main', 'false'],
  ]);
  const output: BuildOptions['output'] = {
    file,
    format,
    codeSplitting: false,
    minify: false,
  };
  if (format === 'cjs') {
    define.set('import.meta.url', '__seaImportMetaUrl');
    define.set('import.meta.dirname', '__seaImportMetaDirname');
    define.set('import.meta.filename', '__seaImportMetaFilename');
    output.banner = SNAPSHOT_BANNER;
    output.dynamicImportInCjs = false;
  }
  await rolldown.build({
    input,
    platform: 'node',
    plugins: [plugin],
    transform: { define: Object.fromEntries(define) },
    logLevel: 'warn',
    output,
  });
}

function copyDiskPackages(out: string): void {
  const from = join(STAGE, 'plugins/node_modules');
  for (const name of [...DISK_PACKAGE_DEPS, '@ff-labs']) {
    if (name === '@ff-labs') {
      for (const sub of readdirSync(join(from, name)).filter((dir) =>
        dir.startsWith('fff-bin-'),
      )) {
        cpSync(join(from, name, sub), join(out, 'node_modules', name, sub), {
          recursive: true,
          dereference: true,
        });
      }
      continue;
    }
    cpSync(join(from, name), join(out, 'node_modules', name), {
      recursive: true,
      dereference: true,
    });
  }
}

async function main(): Promise<void> {
  const { values } = parseArgs(USAGE, {
    options: {
      agent: { type: 'string' },
      'no-code-cache': { type: 'boolean' },
      snapshot: { type: 'boolean' },
    },
  });
  const name = values.agent;
  if (name === undefined) {
    throw new ScriptError(USAGE, 2);
  }
  const agentStage = join(STAGE, name);
  const manifest = join(agentStage, 'plugins/plugins.ts');
  const out = join(DIST, name);
  if (!existsSync(manifest) || !existsSync(out)) {
    throw new ScriptError(`run \`vp run build -- --agent ${name}\` first`);
  }
  const sea = join(agentStage, 'sea');
  rmSync(sea, { recursive: true, force: true });
  mkdirSync(sea, { recursive: true });
  rmSync(join(out, 'embedded'), { recursive: true, force: true });
  rmSync(join(out, 'node_modules'), { recursive: true, force: true });

  const warnings: Array<string> = [];
  const entry = join(sea, 'entry.ts');
  const snapshot = values.snapshot === true;
  writeFileSync(
    entry,
    snapshot ? snapshotEntrySource(manifest, sea) : entrySource(manifest, sea),
  );
  const main = join(sea, snapshot ? 'main.cjs' : 'main.mjs');
  const started = Date.now();
  await bundle(
    entry,
    main,
    seaPlugin(out, warnings, snapshot),
    snapshot ? 'cjs' : 'esm',
  );
  await bundle(
    join(PI, 'dist/utils/image-resize-worker.js'),
    join(out, 'image-resize-worker.js'),
    seaPlugin(out, warnings),
  );
  await bundle(
    join(PI, 'dist/extensions/codemode/worker.js'),
    join(out, 'codemode-worker.js'),
    seaPlugin(out, warnings),
  );
  process.stdout.write(
    `bundled in ${Date.now() - started} ms: ${(statSync(main).size / 1e6).toFixed(1)} MB\n`,
  );
  for (const warning of new Set(warnings)) {
    process.stdout.write(`  ${warning}\n`);
  }
  copyDiskPackages(out);

  const config = join(sea, 'sea.json');
  const exe = join(out, name);
  rmSync(exe, { force: true });
  writeFileSync(
    config,
    JSON.stringify({
      main,
      mainFormat: snapshot ? 'commonjs' : 'module',
      output: exe,
      disableExperimentalSEAWarning: true,
      useCodeCache: !snapshot && !values['no-code-cache'],
      useSnapshot: snapshot,
    }),
  );
  if (snapshot) {
    run('env', [
      '-i',
      `PATH=${process.env.PATH ?? ''}`,
      process.execPath,
      '--build-sea',
      config,
    ]);
  } else {
    run(process.execPath, ['--build-sea', config]);
  }
  if (process.platform === 'darwin') {
    run('codesign', ['--sign', '-', '--force', exe]);
  }
  process.stdout.write(
    `built ${relative(ROOT, exe)}: ${(statSync(exe).size / 1e6).toFixed(1)} MB\n`,
  );
}

runMain(main);
