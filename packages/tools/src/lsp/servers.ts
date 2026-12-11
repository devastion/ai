import { spawnSync } from 'node:child_process';
import {
  accessSync,
  constants,
  existsSync,
  readFileSync,
  statSync,
} from 'node:fs';
import { delimiter, dirname, extname, join, resolve } from 'node:path';
import type { Language, LspOptions, PythonServer } from '../config.ts';
import { isObject, parseJson, str } from '../json.ts';
import type { JsonObject } from '../json.ts';
import type { Environment } from './env.ts';

const EXTENSION_LANGUAGES = new Map<string, Language>([
  ['.ts', 'typescript'],
  ['.tsx', 'typescript'],
  ['.mts', 'typescript'],
  ['.cts', 'typescript'],
  ['.js', 'typescript'],
  ['.jsx', 'typescript'],
  ['.mjs', 'typescript'],
  ['.cjs', 'typescript'],
  ['.py', 'python'],
  ['.pyi', 'python'],
  ['.rs', 'rust'],
  ['.go', 'go'],
  ['.rb', 'ruby'],
  ['.java', 'java'],
  ['.lua', 'lua'],
  ['.svelte', 'svelte'],
]);

const LANGUAGE_IDS = new Map<string, string>([
  ['.tsx', 'typescriptreact'],
  ['.js', 'javascript'],
  ['.mjs', 'javascript'],
  ['.cjs', 'javascript'],
  ['.jsx', 'javascriptreact'],
]);

const WORKSPACE_MARKERS = [
  'svelte.config.js',
  'svelte.config.ts',
  'tsconfig.json',
  'jsconfig.json',
  'package.json',
  'pyproject.toml',
  'Cargo.toml',
  'go.mod',
  'Gemfile',
  'pom.xml',
  'build.gradle',
  'build.gradle.kts',
];

const REPOSITORY_MARKERS = [
  'pnpm-workspace.yaml',
  'package-lock.json',
  'yarn.lock',
  'bun.lockb',
  'bun.lock',
  '.git',
];

interface ServerCommand {
  command: string;
  args: ReadonlyArray<string>;
  hint: string;
}

const TYPESCRIPT_HINT =
  'Install TypeScript 7 (npm i -g typescript@7, or in the project), which provides tsc --lsp --stdio; or install typescript-language-server.';

const SERVERS: Readonly<Record<Exclude<Language, 'python'>, ServerCommand>> = {
  typescript: {
    command: 'typescript-language-server',
    args: ['--stdio'],
    hint: TYPESCRIPT_HINT,
  },
  rust: {
    command: 'rust-analyzer',
    args: [],
    hint: 'Install rust-analyzer and put it on PATH.',
  },
  go: {
    command: 'gopls',
    args: ['serve'],
    hint: 'Install gopls: go install golang.org/x/tools/gopls@latest',
  },
  ruby: {
    command: 'solargraph',
    args: ['stdio'],
    hint: 'Install Solargraph: gem install solargraph',
  },
  java: {
    command: 'jdtls',
    args: [],
    hint: 'Install the Eclipse JDT Language Server and put jdtls on PATH.',
  },
  lua: {
    command: 'lua-language-server',
    args: [],
    hint: 'Install lua-language-server and put it on PATH.',
  },
  svelte: {
    command: 'svelteserver',
    args: ['--stdio'],
    hint: 'Install svelte-language-server (npm i -D svelte-language-server).',
  },
};

const PYTHON: Readonly<Record<PythonServer, ServerCommand>> = {
  pylsp: {
    command: 'pylsp',
    args: [],
    hint: 'Install python-lsp-server: pip install python-lsp-server',
  },
  basedpyright: {
    command: 'basedpyright-langserver',
    args: ['--stdio'],
    hint: 'Install basedpyright: pip install basedpyright',
  },
  pyright: {
    command: 'pyright-langserver',
    args: ['--stdio'],
    hint: 'Install pyright: pip install pyright',
  },
};

const NATIVE_TYPESCRIPT_MAJOR = 7;
const VERSION_TIMEOUT_MS = 2000;

export interface ServerSpec {
  language: Language;
  command: string;
  args: ReadonlyArray<string>;
  backend: string;
  hint: string;
  initializationOptions?: JsonObject;
}

export interface ResolveOptions {
  options: LspOptions;
  env: Environment;
  trusted: boolean;
}

export function detectLanguage(file: string): Language | undefined {
  return EXTENSION_LANGUAGES.get(extname(file).toLowerCase());
}

export function languageId(file: string): string {
  const extension = extname(file).toLowerCase();
  return LANGUAGE_IDS.get(extension) ?? detectLanguage(file) ?? 'plaintext';
}

function ancestors(start: string): Array<string> {
  const out: Array<string> = [];
  let current = resolve(start);
  for (;;) {
    out.push(current);
    const parent = dirname(current);
    if (parent === current) {
      return out;
    }
    current = parent;
  }
}

function nearest(
  start: string,
  markers: ReadonlyArray<string>,
): string | undefined {
  return ancestors(start).find((directory) =>
    markers.some((marker) => existsSync(join(directory, marker))),
  );
}

export function workspaceRoot(file: string, fallback: string): string {
  const start = dirname(resolve(file));
  return (
    nearest(start, WORKSPACE_MARKERS) ??
    nearest(start, REPOSITORY_MARKERS) ??
    resolve(fallback)
  );
}

function executable(path: string): boolean {
  try {
    accessSync(path, constants.X_OK);
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

function inDirectories(
  directories: ReadonlyArray<string>,
  command: string,
): string | undefined {
  return directories
    .map((directory) => join(directory, command))
    .find(executable);
}

function onPath(command: string, env: Environment): string | undefined {
  return inDirectories(
    (env['PATH'] ?? '').split(delimiter).filter(Boolean),
    command,
  );
}

function nodeBin(root: string, command: string): string | undefined {
  return inDirectories(
    ancestors(root).map((directory) => join(directory, 'node_modules', '.bin')),
    command,
  );
}

function pythonBin(root: string, command: string): string | undefined {
  const venv = process.platform === 'win32' ? 'Scripts' : 'bin';
  return inDirectories(
    ancestors(root).flatMap((directory) => [
      join(directory, '.venv', venv),
      join(directory, 'node_modules', '.bin'),
    ]),
    command,
  );
}

function spec(
  language: Language,
  server: ServerCommand,
  command: string,
  backend: string,
): ServerSpec {
  return { language, command, args: server.args, backend, hint: server.hint };
}

function packageMajor(packageJson: string): number | undefined {
  try {
    const manifest = parseJson(readFileSync(packageJson, 'utf8'));
    const version = isObject(manifest) ? str(manifest['version']) : '';
    const major = Number.parseInt(version.split('.')[0] ?? '', 10);
    return Number.isNaN(major) ? undefined : major;
  } catch {
    return undefined;
  }
}

function localNativeTypescript(root: string): string | undefined {
  for (const directory of ancestors(root)) {
    const packageDir = join(directory, 'node_modules', 'typescript');
    const tsc = inDirectories([join(directory, 'node_modules', '.bin')], 'tsc');
    const major = packageMajor(join(packageDir, 'package.json'));
    if (
      tsc !== undefined &&
      major !== undefined &&
      major >= NATIVE_TYPESCRIPT_MAJOR &&
      !existsSync(join(packageDir, 'lib', 'tsserver.js'))
    ) {
      return tsc;
    }
  }
  return undefined;
}

function pathNativeTypescript(env: Environment): string | undefined {
  const tsc = onPath('tsc', env);
  if (tsc === undefined) {
    return undefined;
  }
  const version = spawnSync(tsc, ['--version'], {
    encoding: 'utf8',
    timeout: VERSION_TIMEOUT_MS,
    env,
  });
  const major = Number.parseInt(
    /Version\s+(\d+)/u.exec(version.stdout)?.[1] ?? '',
    10,
  );
  return major >= NATIVE_TYPESCRIPT_MAJOR ? tsc : undefined;
}

function nativeTypescript(command: string, hint: string): ServerSpec {
  return {
    language: 'typescript',
    command,
    args: ['--lsp', '--stdio'],
    backend: 'tsc --lsp',
    hint,
  };
}

function typescriptServer(
  root: string,
  env: Environment,
  trusted: boolean,
): ServerSpec {
  const server = SERVERS.typescript;
  const local = trusted ? localNativeTypescript(root) : undefined;
  if (local !== undefined) {
    return nativeTypescript(local, TYPESCRIPT_HINT);
  }
  const native = pathNativeTypescript(env);
  if (native !== undefined) {
    return nativeTypescript(native, TYPESCRIPT_HINT);
  }
  const languageServer =
    (trusted ? nodeBin(root, server.command) : undefined) ??
    onPath(server.command, env);
  if (languageServer !== undefined) {
    return {
      ...spec('typescript', server, languageServer, server.command),
      initializationOptions: { tsserver: { useSyntaxServer: 'never' } },
    };
  }
  return nativeTypescript('tsc', TYPESCRIPT_HINT);
}

function pythonServer(
  root: string,
  env: Environment,
  choice: LspOptions['pythonServer'],
  trusted: boolean,
): ServerSpec {
  const order: ReadonlyArray<PythonServer> =
    choice === 'auto' ? ['pylsp', 'basedpyright', 'pyright'] : [choice];
  for (const backend of order) {
    const server = PYTHON[backend];
    const found =
      (trusted ? pythonBin(root, server.command) : undefined) ??
      onPath(server.command, env);
    if (found !== undefined) {
      return spec('python', server, found, backend);
    }
  }
  const first = order[0] ?? 'pylsp';
  return spec('python', PYTHON[first], PYTHON[first].command, first);
}

export function resolveServer(
  language: Language,
  root: string,
  { options, env, trusted }: ResolveOptions,
): ServerSpec {
  const configured = options.servers[language];
  if (configured !== undefined) {
    const [command = '', ...args] = configured;
    return {
      language,
      command,
      args,
      backend: 'configured',
      hint: `Check servers.${language} in the tools options.`,
    };
  }
  if (language === 'typescript') {
    return typescriptServer(root, env, trusted);
  }
  if (language === 'python') {
    return pythonServer(root, env, options.pythonServer, trusted);
  }
  const server = SERVERS[language];
  return spec(
    language,
    server,
    (trusted ? nodeBin(root, server.command) : undefined) ?? server.command,
    server.command,
  );
}
