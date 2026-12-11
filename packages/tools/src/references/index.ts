import { statSync } from 'node:fs';
import { extname, relative } from 'node:path';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { Type } from 'typebox';
import type { ReferencesOptions } from '../config.ts';
import { normalizePath } from '../diagnostics/targets.ts';
import { runCommand } from '../exec.ts';
import {
  detectRuntimes,
  EXTENSIONS,
  installScript,
} from '../outline/runtime.ts';
import { formatReferences } from './format.ts';
import { parseReferences } from './parse.ts';
import type { ReferencesResult } from './parse.ts';
import { REFERENCES_SCRIPT } from './script.ts';

const TOOL_NAME = 'references';
const TAIL_CHARS = 1000;

const parameters = Type.Object({
  path: Type.String({
    description: 'The TS/JS file where the symbol is defined or used.',
  }),
  symbol: Type.String({
    minLength: 1,
    description:
      'The identifier to look up, as written in that file (for a member, its name: "total" or "Cart.total").',
  }),
  line: Type.Optional(
    Type.Integer({
      minimum: 1,
      description:
        'The line where the identifier appears, when the name occurs more than once in the file. Default: its declaration in the file, else its first occurrence.',
    }),
  ),
});

export interface ReferencesDetails {
  symbol: string;
  definitions: Array<{ file: string; line: number; kind: string }>;
  references: Array<{
    file: string;
    line: number;
    column: number;
    write: boolean;
  }>;
}

function sortReferences(result: ReferencesResult): ReferencesResult {
  return {
    ...result,
    references: result.references.toSorted(
      (a, b) =>
        a.file.localeCompare(b.file) || a.line - b.line || a.column - b.column,
    ),
  };
}

export function registerReferences(
  pi: ExtensionAPI,
  options: () => ReferencesOptions,
): void {
  let registered = false;
  let available = false;

  const register = (): void => {
    pi.registerTool({
      name: TOOL_NAME,
      label: 'References',
      description:
        "Finds a TS/JS symbol's definition and every reference to it in the files of its tsconfig (and the projects that config references), with the TypeScript language service (the project's own typescript), so renames, imports and shadowed names are told apart, unlike text search. Packages that import it under another tsconfig are not searched. Writes and the definition are marked. Output is bounded, and says when it was truncated.",
      promptSnippet: 'Definition and references of a TS/JS symbol',
      promptGuidelines: [
        'Use references (not grep) before renaming, moving or changing the signature of a TS/JS symbol, to find every caller.',
      ],
      parameters,
      async execute(_toolCallId, params, signal, _onUpdate, ctx) {
        const { maxItems, timeoutSeconds } = options();
        const cwd = ctx.cwd;
        const target = normalizePath(params.path, cwd);
        if (statSync(target, { throwIfNoEntry: false })?.isFile() !== true) {
          throw new Error(`references: ${params.path} is not a file`);
        }
        if (!EXTENSIONS.js.includes(extname(target))) {
          throw new Error(`references: ${params.path} is not a TS/JS file`);
        }
        if (!detectRuntimes(cwd).js) {
          throw new Error(
            `references: no runtime for TS/JS (needs node and typescript in node_modules) in ${cwd}`,
          );
        }
        const run = await runCommand(
          [
            'node',
            installScript(TOOL_NAME, 'references.mjs', REFERENCES_SCRIPT),
            target,
            params.symbol,
            ...(params.line === undefined ? [] : [String(params.line)]),
          ],
          cwd,
          timeoutSeconds * 1000,
          signal,
        );
        if (run.status !== 'exit') {
          throw new Error(`references: ${run.note ?? run.status}`);
        }
        const parsed = parseReferences(run.stdout);
        if ('error' in parsed) {
          const output = run.stderr.trim().slice(-TAIL_CHARS);
          throw new Error(
            `references: ${parsed.error}${output === '' ? '' : `\n${output}`}`,
          );
        }
        const result = sortReferences(parsed);
        const rel = (file: string): string => relative(cwd, file) || file;
        return {
          content: [
            { type: 'text', text: formatReferences(cwd, result, maxItems) },
          ],
          details: {
            symbol: result.symbol,
            definitions: result.definitions.map((d) => ({
              file: rel(d.file),
              line: d.line,
              kind: d.kind,
            })),
            references: result.references.slice(0, maxItems).map((r) => ({
              file: rel(r.file),
              line: r.line,
              column: r.column,
              write: r.write,
            })),
          } satisfies ReferencesDetails,
        };
      },
    });
  };

  const setAvailable = (now: boolean): void => {
    if (now === available) {
      return;
    }
    available = now;
    const active = pi.getActiveTools().filter((name) => name !== TOOL_NAME);
    pi.setActiveTools(now ? [...active, TOOL_NAME] : active);
  };

  pi.on('session_start', (_event, ctx) => {
    const usable = detectRuntimes(ctx.cwd).js;
    if (usable && !registered) {
      registered = true;
      available = true;
      register();
    } else if (registered) {
      setAvailable(usable);
    }
  });
}
