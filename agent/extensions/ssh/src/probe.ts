import { quotePath } from './quote.ts';

const SUPPORTED_OS = ['Linux', 'Darwin', 'FreeBSD', 'OpenBSD'] as const;
const REQUIRED = ['cat', 'mkdir', 'mv', 'test'] as const;
const PROBED = ['base64', 'test', 'mkdir', 'mv', 'cat', 'file', 'rg', 'find', 'ls'] as const;

const CWD = 'pi-ssh-cwd:';
const OS = 'pi-ssh-os:';
const TOOL = 'pi-ssh-tool:';

export type Probe =
  | {
      readonly ok: true;
      readonly cwd: string;
      readonly os: string;
      readonly tools: readonly string[];
    }
  | { readonly ok: false; readonly reason: string };

/** One round trip: prints the working directory, the OS and the tools found. Prefixed lines survive login-shell noise. */
export function buildProbe(path: string | undefined): string {
  const lines = [];
  if (path !== undefined) {
    lines.push(`cd ${quotePath(path)} || exit 1`);
  }
  lines.push(
    `printf '${CWD}%s\\n' "$(pwd -P)"`,
    `printf '${OS}%s\\n' "$(uname -s)"`,
    `for c in ${PROBED.join(' ')}; do if command -v "$c" >/dev/null 2>&1; then echo "${TOOL}$c"; fi; done`,
  );
  return lines.join('\n');
}

function collect(stdout: string, prefix: string): string[] {
  return stdout
    .split('\n')
    .map((line) => line.replace(/\r$/u, ''))
    .filter((line) => line.startsWith(prefix))
    .map((line) => line.slice(prefix.length));
}

function refusal(os: string, tools: readonly string[]): string | undefined {
  if (!SUPPORTED_OS.some((name) => name === os)) {
    return `ssh: unsupported remote OS ${os}`;
  }
  const missing = REQUIRED.filter((name) => !tools.includes(name));
  return missing.length > 0 ? `ssh: remote lacks required tools: ${missing.join(', ')}` : undefined;
}

export function parseProbe(stdout: string): Probe {
  const [cwd] = collect(stdout, CWD);
  const [os] = collect(stdout, OS);
  const tools = collect(stdout, TOOL);
  if (cwd === undefined || cwd === '' || os === undefined) {
    return { ok: false, reason: 'ssh: probe returned no working directory or OS name' };
  }
  const reason = refusal(os, tools);
  return reason === undefined ? { ok: true, cwd, os, tools } : { ok: false, reason };
}
