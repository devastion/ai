import { readFile } from 'node:fs/promises';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { Type } from 'typebox';
import type { ReferencesOptions } from '../config.ts';
import { formatFailure, shortPath } from '../lsp/format.ts';
import type { LspManager, OpenFile } from '../lsp/manager.ts';
import { uriToPath } from '../lsp/manager.ts';
import type { Location, Position } from '../lsp/protocol.ts';
import { formatReferences } from './format.ts';
import { isImportLine, kindAt, locateSymbol } from './locate.ts';
import type {
  Definition,
  Location as Place,
  Reference,
  ReferencesResult,
} from './result.ts';

const TOOL_NAME = 'references';
const MS_PER_SECOND = 1000;
const WRITE_HIGHLIGHT = 3;

const parameters = Type.Object({
  path: Type.String({
    description: 'The file where the symbol is defined or used.',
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

const placeKey = (uri: string, at: Position): string =>
  `${uri}:${at.line}:${at.character}`;

function sortReferences(result: ReferencesResult): ReferencesResult {
  return {
    ...result,
    references: result.references.toSorted(
      (a, b) =>
        a.file.localeCompare(b.file) || a.line - b.line || a.column - b.column,
    ),
  };
}

function deadline<T>(
  work: Promise<T>,
  seconds: number,
  signal: AbortSignal | undefined,
): Promise<T> {
  const limit = AbortSignal.timeout(seconds * MS_PER_SECOND);
  const stop = signal === undefined ? limit : AbortSignal.any([signal, limit]);
  return new Promise<T>((resolve, reject) => {
    const fail = (): void => {
      reject(
        limit.aborted
          ? new Error(`references: no answer within ${seconds}s`)
          : new Error('references: cancelled'),
      );
    };
    if (stop.aborted) {
      fail();
      return;
    }
    stop.addEventListener('abort', fail, { once: true });
    work.then(resolve, reject).finally(() => {
      stop.removeEventListener('abort', fail);
    });
  });
}

async function collect(
  manager: LspManager,
  open: OpenFile,
  symbol: string,
  line: number | undefined,
): Promise<ReferencesResult | { error: string }> {
  const { client } = open.server;
  const name = symbol.split('.').filter(Boolean).at(-1) ?? symbol;
  const text = await readFile(open.file, 'utf8');
  const symbols = await client.symbols(open.uri).catch(() => []);
  const located = locateSymbol(text, symbol, line, symbols);
  if ('error' in located) {
    return { error: located.error };
  }
  const at = located.position;
  const [definitions, found] = await Promise.all([
    client.definition(open.uri, at).catch((): Array<Location> => []),
    client.references(open.uri, at, true),
  ]);
  const uris = [...new Set([...definitions, ...found].map((l) => l.uri))];
  const texts = new Map<string, Array<string>>();
  const symbolsOf = new Map<string, typeof symbols>();
  const writes = new Set<string>();
  await Promise.all(
    uris.map(async (uri) => {
      const content =
        uri === open.uri
          ? text
          : await readFile(uriToPath(uri), 'utf8').catch(() => '');
      texts.set(uri, content.split('\n'));
      if (uri !== open.uri) {
        client.open(uri, content);
      }
      const first =
        found.find((l) => l.uri === uri) ??
        definitions.find((l) => l.uri === uri);
      if (first === undefined) {
        return;
      }
      for (const mark of await client
        .highlights(uri, first.range.start)
        .catch(() => [])) {
        if (mark.kind === WRITE_HIGHLIGHT) {
          writes.add(placeKey(uri, mark.range.start));
        }
      }
      symbolsOf.set(
        uri,
        uri === open.uri ? symbols : await client.symbols(uri).catch(() => []),
      );
    }),
  );
  const lineText = (location: Location): string =>
    (texts.get(location.uri)?.[location.range.start.line] ?? '').trim();
  const place = (location: Location): Place => ({
    file: uriToPath(location.uri),
    line: location.range.start.line + 1,
    column: location.range.start.character + 1,
    text: lineText(location),
  });
  const defined = new Set(
    definitions.map((d) => placeKey(d.uri, d.range.start)),
  );
  return {
    symbol,
    searched: `${open.server.language} language server, workspace ${shortPath(manager.cwd(), open.server.root)}`,
    definitions: definitions.map((d): Definition => ({
      ...place(d),
      kind: kindAt(symbolsOf.get(d.uri) ?? [], name, d.range.start),
    })),
    references: found.map((r): Reference => ({
      ...place(r),
      write: writes.has(placeKey(r.uri, r.range.start)),
      definition: defined.has(placeKey(r.uri, r.range.start)),
      import: isImportLine(lineText(r)),
    })),
  };
}

export function registerReferences(
  pi: ExtensionAPI,
  manager: LspManager,
  options: () => ReferencesOptions,
): void {
  pi.registerTool({
    name: TOOL_NAME,
    label: 'References',
    description:
      "Finds a symbol's definition and every reference to it in its language server's workspace (TypeScript, Go, Rust, Python and the other languages with a server), so renames, imports and shadowed names are told apart, unlike text search. Writes, imports and the definition are marked (an import is recognised by its line's text). Output is bounded, and says when it was truncated.",
    promptSnippet: 'Definition and references of a symbol',
    promptGuidelines: [
      'Use references (not grep) before renaming, moving or changing the signature of a symbol, to find every caller.',
    ],
    parameters,
    async execute(_toolCallId, params, signal) {
      const { maxItems, timeoutSeconds } = options();
      const cwd = manager.cwd();
      const outcome = await deadline(
        manager.withFile(params.path, signal, (open) =>
          collect(manager, open, params.symbol, params.line),
        ),
        timeoutSeconds,
        signal,
      );
      if (!outcome.ok) {
        throw new Error(formatFailure(cwd, outcome.failure));
      }
      if ('error' in outcome.value) {
        throw new Error(`references: ${outcome.value.error}`);
      }
      const result = sortReferences(outcome.value);
      const rel = (file: string): string => shortPath(cwd, file);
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
}
