import { createDialogs } from '@devastion/ui/dialogs';
import { scrollView } from '@devastion/ui/views';
import type {
  ExtensionAPI,
  ExtensionCommandContext,
  ToolAnnotations,
  ToolExposure,
  ToolNamespace,
} from '@earendil-works/pi-coding-agent';
import { Type } from 'typebox';
import { LANGUAGES } from '../config.ts';
import type { Language } from '../config.ts';
import {
  findSymbols,
  formatFailure,
  formatLocations,
  formatMatches,
  formatStatus,
  formatSymbols,
  shortPath,
  SYMBOL_KINDS,
} from './format.ts';
import type { LspManager, OpenFile } from './manager.ts';
import type { Position } from './protocol.ts';

const NAMESPACE = {
  name: 'lsp',
  description:
    'Language server lookups for code files: hover (types and docs), definitions, references and symbols.',
};
const READ_ONLY: ToolAnnotations = {
  readOnlyHint: true,
  destructiveHint: false,
  openWorldHint: false,
};
const DEFAULT_MAX_RESULTS = 20;
const SUBCOMMANDS = ['status', 'restart'];

const file = Type.String({
  description: 'The file, relative to the working directory or absolute.',
});
const line = Type.Integer({ minimum: 1, description: 'Line, 1-based.' });
const column = Type.Integer({
  minimum: 1,
  description: 'Column, 1-based: the position of a character in the symbol.',
});

const positionParameters = Type.Object(
  { file, line, column },
  { additionalProperties: false },
);

const referenceParameters = Type.Object(
  {
    file,
    line,
    column,
    includeDeclaration: Type.Optional(
      Type.Boolean({
        description: 'Include the declaration itself. Default true.',
      }),
    ),
  },
  { additionalProperties: false },
);

const kindNames = [...SYMBOL_KINDS.values()];

const findParameters = Type.Object(
  {
    file,
    query: Type.String({
      minLength: 1,
      description: 'Text to match against symbol names and details.',
    }),
    kinds: Type.Optional(
      Type.Array(Type.Union(kindNames.map((kind) => Type.Literal(kind))), {
        minItems: 1,
        description: 'Only symbols of these kinds.',
      }),
    ),
    exact: Type.Optional(
      Type.Boolean({
        description: 'Match whole names exactly. Default false.',
      }),
    ),
    topLevelOnly: Type.Optional(
      Type.Boolean({ description: 'Only top-level symbols. Default false.' }),
    ),
    maxResults: Type.Optional(
      Type.Integer({
        minimum: 1,
        description: `Most matches returned. Default ${DEFAULT_MAX_RESULTS}.`,
      }),
    ),
  },
  { additionalProperties: false },
);

const symbolsParameters = Type.Object(
  { file },
  { additionalProperties: false },
);

interface TextContent {
  type: 'text';
  text: string;
}

interface LspDetails {
  ok: boolean;
  language?: Language;
  workspace?: string;
}

interface LspResult {
  content: Array<TextContent>;
  details: LspDetails;
}

function position(params: { line: number; column: number }): Position {
  return { line: params.line - 1, character: params.column - 1 };
}

function isLanguage(value: string): value is Language {
  return LANGUAGES.some((language) => language === value);
}

async function lookup(
  manager: LspManager,
  path: string,
  signal: AbortSignal | undefined,
  run: (open: OpenFile) => Promise<string>,
): Promise<LspResult> {
  const result = await manager.withFile(path, signal, run);
  if (!result.ok) {
    return {
      content: [
        { type: 'text', text: formatFailure(manager.cwd(), result.failure) },
      ],
      details: {
        ok: false,
        ...(result.failure.language !== undefined && {
          language: result.failure.language,
        }),
      },
    };
  }
  return {
    content: [{ type: 'text', text: result.value }],
    details: {
      ok: true,
      language: result.server.language,
      workspace: result.server.root,
    },
  };
}

function registerTools(pi: ExtensionAPI, manager: LspManager): void {
  const common = {
    exposure: 'deferred',
    namespace: NAMESPACE,
    annotations: READ_ONLY,
  } satisfies {
    exposure: ToolExposure;
    namespace: ToolNamespace;
    annotations: ToolAnnotations;
  };
  const relativeTo = (open: OpenFile): string =>
    shortPath(manager.cwd(), open.file);

  pi.registerTool({
    ...common,
    name: 'lsp_hover',
    label: 'LSP hover',
    description:
      'The type and documentation of the symbol at a position, from the language server.',
    parameters: positionParameters,
    execute: async (_toolCallId, params, signal) =>
      lookup(manager, params.file, signal, async (open) => {
        const text = await open.server.client.hover(open.uri, position(params));
        return text || 'No hover information.';
      }),
  });
  pi.registerTool({
    ...common,
    name: 'lsp_definition',
    label: 'LSP definition',
    description:
      'Where the symbol at a position is defined, as file:line:column.',
    parameters: positionParameters,
    execute: async (_toolCallId, params, signal) =>
      lookup(manager, params.file, signal, async (open) =>
        formatLocations(
          manager.cwd(),
          await open.server.client.definition(open.uri, position(params)),
          'No definition found.',
        ),
      ),
  });
  pi.registerTool({
    ...common,
    name: 'lsp_references',
    label: 'LSP references',
    description:
      'Every reference to the symbol at a position across the workspace, as file:line:column; more precise than a text search.',
    parameters: referenceParameters,
    execute: async (_toolCallId, params, signal) =>
      lookup(manager, params.file, signal, async (open) =>
        formatLocations(
          manager.cwd(),
          await open.server.client.references(
            open.uri,
            position(params),
            params.includeDeclaration ?? true,
          ),
          'No references found.',
        ),
      ),
  });
  pi.registerTool({
    ...common,
    name: 'lsp_document_symbols',
    label: 'LSP document symbols',
    description:
      'The symbols of a file (classes, functions, variables, …) as a tree with their line ranges.',
    parameters: symbolsParameters,
    execute: async (_toolCallId, params, signal) =>
      lookup(manager, params.file, signal, async (open) =>
        formatSymbols(
          relativeTo(open),
          await open.server.client.symbols(open.uri),
        ),
      ),
  });
  pi.registerTool({
    ...common,
    name: 'lsp_find_symbol',
    label: 'LSP find symbol',
    description:
      'The symbols of a file whose name or detail matches a query, with kind filters, exact matching and a top-level-only mode.',
    parameters: findParameters,
    execute: async (_toolCallId, params, signal) =>
      lookup(manager, params.file, signal, async (open) =>
        formatMatches(
          relativeTo(open),
          params.query,
          findSymbols(await open.server.client.symbols(open.uri), {
            query: params.query,
            kinds: new Set(params.kinds ?? []),
            exact: params.exact ?? false,
            topLevelOnly: params.topLevelOnly ?? false,
            maxResults: params.maxResults ?? DEFAULT_MAX_RESULTS,
          }),
        ),
      ),
  });
}

async function show(ctx: ExtensionCommandContext, text: string): Promise<void> {
  if (ctx.mode === 'tui' && ctx.hasUI) {
    await scrollView(ctx, { title: 'Language servers', text });
    return;
  }
  ctx.ui.notify(text, 'info');
}

function registerCommand(pi: ExtensionAPI, manager: LspManager): void {
  const dialogs = createDialogs(pi, 'tools');

  const restart = async (
    target: string | undefined,
    ctx: ExtensionCommandContext,
  ): Promise<void> => {
    let choice = target;
    if (choice === undefined && ctx.mode === 'tui' && ctx.hasUI) {
      const picked = await dialogs.select(ctx, {
        title: 'Restart which language server?',
        options: [
          {
            value: 'all',
            label: 'All',
            description: 'stop every running server',
          },
          ...LANGUAGES.map((language) => ({
            value: language,
            label: language,
          })),
        ],
      });
      choice =
        picked !== undefined && 'value' in picked ? picked.value : undefined;
      if (choice === undefined) {
        return;
      }
    }
    if (choice === undefined || choice === 'all') {
      await manager.restart();
      ctx.ui.notify(
        'lsp: stopped every language server; they start again on next use.',
        'info',
      );
      return;
    }
    if (!isLanguage(choice)) {
      ctx.ui.notify(
        `lsp: unknown language "${choice}"; use one of: all, ${LANGUAGES.join(', ')}`,
        'warning',
      );
      return;
    }
    await manager.restart(choice);
    ctx.ui.notify(
      `lsp: stopped the ${choice} language server; it starts again on next use.`,
      'info',
    );
  };

  pi.registerCommand('lsp', {
    description:
      'Language servers: /lsp status shows them, /lsp restart [language|all] stops them',
    getArgumentCompletions: (prefix) => {
      const [first = '', second] = prefix.trimStart().split(/\s+/u);
      if (second === undefined) {
        return SUBCOMMANDS.flatMap((value) =>
          value.startsWith(first) ? [{ value, label: value }] : [],
        );
      }
      if (first !== 'restart') {
        return null;
      }
      return ['all', ...LANGUAGES].flatMap((value) =>
        value.startsWith(second)
          ? [{ value: `restart ${value}`, label: value }]
          : [],
      );
    },
    handler: async (args, ctx) => {
      const [subcommand = 'status', target] = args
        .trim()
        .split(/\s+/u)
        .filter(Boolean);
      if (subcommand === 'status') {
        await show(ctx, formatStatus(manager));
        return;
      }
      if (subcommand === 'restart') {
        await restart(target, ctx);
        return;
      }
      ctx.ui.notify(
        `lsp: unknown subcommand "${subcommand}"; use status or restart`,
        'warning',
      );
    },
  });
}

export function registerLsp(pi: ExtensionAPI, manager: LspManager): void {
  registerTools(pi, manager);
  registerCommand(pi, manager);
  pi.on('session_shutdown', async () => {
    await manager.restart();
  });
}
