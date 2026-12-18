import { spawn } from 'node:child_process';
import { realpath, stat } from 'node:fs/promises';
import { extname } from 'node:path';

import { git } from '@devastion/shared/git-workspace';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { Type } from 'typebox';

import { BoundedStreamBuffer } from '../../../apps/pi/lib/bounded-stream.ts';
import {
  isPathWithin,
  privatePath,
  resolveToolPath,
} from '../../../apps/pi/lib/path.ts';

const input = Type.Object(
  {
    pattern: Type.String({ minLength: 1, maxLength: 300 }),
    language: Type.Optional(Type.String({ maxLength: 40 })),
    path: Type.Optional(Type.String({ maxLength: 4096 })),
  },
  { additionalProperties: false },
);
function run(args: Array<string>, cwd: string, signal: AbortSignal) {
  signal.throwIfAborted();
  return new Promise<string>((resolve, reject) => {
    const child = spawn('ast-grep', args, {
      cwd,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { PATH: process.env.PATH, HOME: process.env.HOME },
    });
    const out = new BoundedStreamBuffer({
      maxBytes: 24_000,
      marker: (bytes) =>
        `\n[${bytes} bytes of matches omitted. Narrow the pattern or path to see them.]\n`,
    });
    const err = new BoundedStreamBuffer({ maxBytes: 1000 });
    child.stdout.on('data', (chunk: Buffer) => out.append(chunk));
    child.stderr.on('data', (chunk: Buffer) => err.append(chunk));
    const abort = () => child.kill('SIGKILL');
    signal.addEventListener('abort', abort, { once: true });
    child.once('error', reject);
    child.once('close', (code) => {
      signal.removeEventListener('abort', abort);
      if (signal.aborted) {
        reject(signal.reason);
      } else if (code === 0 || code === 1) {
        resolve(out.finish());
      } else {
        reject(new Error(err.finish() || 'ast-grep failed'));
      }
    });
  });
}
export default function structure(pi: ExtensionAPI) {
  pi.registerTool({
    name: 'structural_search',
    label: 'Structural search',
    description:
      'Search source code by AST pattern using ast-grep installed on PATH. Use syntax patterns such as $F($$$ARGS).',
    parameters: input,
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      openWorldHint: false,
    },
    async execute(_id, { pattern, language, path }, signal, _update, ctx) {
      if (!ctx.isProjectTrusted()) {
        throw new Error('Requires a trusted workspace.');
      }
      const root = await realpath(ctx.cwd);
      const target = path
        ? await realpath(resolveToolPath(path, ctx.cwd)).catch(() => undefined)
        : root;
      if (
        !target ||
        !isPathWithin(root, target) ||
        privatePath(target) ||
        !(await stat(target)).isDirectory()
      ) {
        throw new Error('Expected a public workspace directory.');
      }
      const lang = language ?? 'typescript';
      if (
        ![
          'typescript',
          'tsx',
          'javascript',
          'jsx',
          'python',
          'rust',
          'go',
          'nix',
          'yaml',
          'json',
        ].includes(lang)
      ) {
        throw new Error('Unsupported language.');
      }
      const stop = AbortSignal.any([
        ...(signal ? [signal] : []),
        AbortSignal.timeout(10_000),
      ]);
      const result = await run(
        ['run', '--pattern', pattern, '--lang', lang, target],
        root,
        stop,
      );
      return {
        content: [
          {
            type: 'text',
            text: result.trim()
              ? result
              : `No structural matches for ${pattern}.`,
          },
        ],
        details: undefined,
      };
    },
  });
  pi.registerTool({
    name: 'workspace_overview',
    label: 'Workspace overview',
    description:
      'List bounded top-level entries and count tracked and unignored untracked files by extension using Git. No file contents are read.',
    parameters: Type.Object({}, { additionalProperties: false }),
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      openWorldHint: false,
    },
    async execute(_id, _input, signal, _update, ctx) {
      if (!ctx.isProjectTrusted()) {
        throw new Error('Requires a trusted workspace.');
      }
      const root = await realpath(ctx.cwd);
      const { stdout, truncated } = await git(
        root,
        ['ls-files', '-z', '--cached', '--others', '--exclude-standard'],
        signal ?? AbortSignal.timeout(5000),
      );
      if (truncated || stdout.length > 100_000) {
        throw new Error('Workspace inventory exceeds 100 KB.');
      }
      const files = stdout
        .toString('utf8')
        .split('\0')
        .filter(Boolean)
        .filter((f) => !privatePath(f))
        .map((f) => f.replaceAll(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, '�'));
      const counts = new Map<string, number>();
      for (const f of files) {
        const ext = extname(f) || '(extensionless)';
        counts.set(ext, (counts.get(ext) ?? 0) + 1);
      }
      return {
        content: [
          {
            type: 'text',
            text: `Workspace · ${files.length} files\n${[...counts]
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([e, n]) => `${e}: ${n}`)
              .join(
                '\n',
              )}\n\nTop-level entries\n${[...new Set(files.map((f) => f.split('/')[0]).filter((x): x is string => Boolean(x)))].sort().slice(0, 40).join('\n')}`,
          },
        ],
        details: undefined,
      };
    },
  });
}
