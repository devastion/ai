// The outline tool: the symbols of a file or directory with line ranges, so the model reads only the part it needs.
// TS/JS are outlined by the project's own `typescript` under its own node, Python by `ast` under `uv run python`
// (src/outline/runtime.ts); the tool is registered only when a runtime exists for the working directory.
import { readdirSync, statSync } from 'node:fs';
import { extname, join, relative } from 'node:path';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { Type } from 'typebox';
import type { OutlineOptions } from '../config.ts';
import { normalizePath } from '../diagnostics/targets.ts';
import { runCommand } from '../exec.ts';
import { formatDirectory, formatFile } from './format.ts';
import { countSymbols, parseOutput } from './parse.ts';
import type { FileOutline, OutlineSymbol } from './parse.ts';
import { detectRuntimes, languageOf, outlineCommand } from './runtime.ts';
import type { Language, Runtimes } from './runtime.ts';

const TOOL_NAME = 'outline';
/** The most files outlined for one directory. */
const MAX_FILES = 500;
const SKIPPED_DIRECTORIES = new Set([
  'node_modules',
  'dist',
  'build',
  '__pycache__',
  'venv',
]);
const TAIL_CHARS = 1000;

const parameters = Type.Object({
  path: Type.String({
    description:
      'A TS/JS or Python file (its symbols with line ranges), or a directory (per-file symbol counts and top-level exports).',
  }),
});

export interface OutlineDetails {
  path: string;
  kind: 'file' | 'directory';
  files: Array<{
    file: string;
    symbolCount: number;
    /** Names of the top-level exported symbols. */
    exports: Array<string>;
    /** For a single file: its symbols with line ranges. */
    symbols?: Array<OutlineSymbol>;
    error?: string;
  }>;
}

function sourceFiles(directory: string, out: Array<string>): void {
  const entries = readdirSync(directory, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  for (const entry of entries) {
    if (out.length >= MAX_FILES) {
      return;
    }
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      if (!entry.name.startsWith('.') && !SKIPPED_DIRECTORIES.has(entry.name)) {
        sourceFiles(path, out);
      }
    } else if (entry.isFile() && languageOf(extname(entry.name))) {
      out.push(path);
    }
  }
}

function describeRuntimes(runtimes: Runtimes): string {
  const parts = [
    runtimes.js ? 'TS/JS (node with typescript)' : '',
    runtimes.python ? 'Python (uv)' : '',
  ].filter(Boolean);
  return parts.join(' and ');
}

export function registerOutline(
  pi: ExtensionAPI,
  options: () => OutlineOptions,
): void {
  let registered = false;
  let available = false;

  const run = async (
    language: Language,
    files: ReadonlyArray<string>,
    cwd: string,
    signal: AbortSignal | undefined,
  ): Promise<Array<FileOutline>> => {
    const result = await runCommand(
      outlineCommand(language, files),
      cwd,
      options().timeoutSeconds * 1000,
      signal,
    );
    if (result.status !== 'exit') {
      throw new Error(`outline: ${result.note ?? result.status}`);
    }
    const parsed = parseOutput(result.stdout);
    if ('error' in parsed) {
      const output = result.stderr.trim().slice(-TAIL_CHARS);
      throw new Error(
        `outline: ${parsed.error}${output === '' ? '' : `\n${output}`}`,
      );
    }
    return parsed.files;
  };

  const register = (): void => {
    pi.registerTool({
      name: TOOL_NAME,
      label: 'Outline',
      description:
        'The symbols (exports, classes, functions, methods) of a TS/JS or Python file with their line ranges, so you can read only the part you need; for a directory, the symbol count and top-level exports of each file. Output is bounded, and says when it was truncated.',
      promptSnippet: 'Symbols of a file or directory with line ranges',
      promptGuidelines: [
        'Use outline to find where a symbol is before reading a large file, then read only that line range.',
      ],
      parameters,
      async execute(_toolCallId, params, signal, _onUpdate, ctx) {
        const { maxItems } = options();
        const cwd = ctx.cwd;
        const target = normalizePath(params.path, cwd);
        const stat = statSync(target, { throwIfNoEntry: false });
        if (!stat) {
          throw new Error(`outline: ${params.path} does not exist`);
        }
        const runtimes = detectRuntimes(cwd);
        const shown = relative(cwd, target) || '.';
        if (stat.isFile()) {
          const language = languageOf(extname(target));
          if (!language) {
            throw new Error(
              `outline: ${params.path} is not a TS/JS or Python file`,
            );
          }
          if (!runtimes[language]) {
            throw new Error(
              `outline: no runtime for ${language === 'js' ? 'TS/JS (needs node and typescript in node_modules)' : 'Python (needs uv and a pyproject.toml)'} in ${cwd}`,
            );
          }
          const [outline] = await run(language, [target], cwd, signal);
          if (!outline) {
            throw new Error('outline: the script returned no file');
          }
          return {
            content: [
              { type: 'text', text: formatFile(cwd, outline, maxItems) },
            ],
            details: {
              path: shown,
              kind: 'file',
              files: [detailsOf(cwd, outline, true)],
            } satisfies OutlineDetails,
          };
        }
        const found: Array<string> = [];
        sourceFiles(target, found);
        const byLanguage = new Map<Language, Array<string>>();
        const notes: Array<string> = [];
        for (const file of found) {
          const language = languageOf(extname(file));
          if (language && runtimes[language]) {
            byLanguage.set(language, [
              ...(byLanguage.get(language) ?? []),
              file,
            ]);
          }
        }
        const skipped = found.length - [...byLanguage.values()].flat().length;
        if (skipped > 0) {
          notes.push(
            `[${skipped} file${skipped === 1 ? '' : 's'} skipped: no runtime for their language here (available: ${describeRuntimes(runtimes) || 'none'})]`,
          );
        }
        if (found.length >= MAX_FILES) {
          notes.push(
            `[only the first ${MAX_FILES} source files were outlined; outline a subdirectory for the rest]`,
          );
        }
        const outlines: Array<FileOutline> = [];
        for (const [language, files] of byLanguage) {
          outlines.push(...(await run(language, files, cwd, signal)));
        }
        outlines.sort((a, b) => a.file.localeCompare(b.file));
        return {
          content: [
            {
              type: 'text',
              text: formatDirectory(cwd, target, outlines, notes, maxItems),
            },
          ],
          details: {
            path: shown,
            kind: 'directory',
            files: outlines
              .slice(0, maxItems)
              .map((o) => detailsOf(cwd, o, false)),
          } satisfies OutlineDetails,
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

  // The tool is registered when a session starts in a directory with a runtime, and hidden again when a later session
  // (resume, new) starts in one without.
  pi.on('session_start', (_event, ctx) => {
    const runtimes = detectRuntimes(ctx.cwd);
    const usable = runtimes.js || runtimes.python;
    if (usable && !registered) {
      registered = true;
      available = true;
      register();
    } else if (registered) {
      setAvailable(usable);
    }
  });
}

function detailsOf(
  cwd: string,
  outline: FileOutline,
  withSymbols: boolean,
): OutlineDetails['files'][number] {
  return {
    file: relative(cwd, outline.file) || outline.file,
    symbolCount: countSymbols(outline.symbols),
    exports: outline.symbols.filter((s) => s.exported).map((s) => s.name),
    ...(withSymbols && { symbols: outline.symbols }),
    ...(outline.error !== undefined && { error: outline.error }),
  };
}
