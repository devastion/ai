import { copyToClipboard } from '@earendil-works/pi-coding-agent';
import type {
  ExtensionAPI,
  ExtensionCommandContext,
  ExtensionContext,
  MarkdownTransformContext,
} from '@earendil-works/pi-coding-agent';

import { parseArgs } from './args.ts';
import { copy } from './clipboard.ts';
import type { ClipboardDeps } from './clipboard.ts';
import { labelFences } from './fences.ts';
import { lookupFirst, stripAnsi } from './match.ts';
import { assistantTexts, numberBranch } from './numbering.ts';
import type { NumberedBlock, Numbering } from './numbering.ts';
import { buildPicker, completions } from './pick.ts';

export type Deps = ClipboardDeps & {
  readonly labelFences: typeof labelFences;
};

export function realDeps(): Deps {
  return { copyToClipboard, labelFences };
}

const EMPTY: Numbering = {
  blocks: [],
  firstByText: new Map(),
  firstByMessage: new Map(),
  unsaved: [],
};

/** Numbering of the branch plus the finished-message texts the branch may not hold yet. */
class Store {
  public numbering: Numbering = EMPTY;
  /** `message_end` fires before the entry is saved, so keep its texts until the branch has them. */
  #pending: readonly string[] = [];
  #timer: ReturnType<typeof setTimeout> | undefined;

  public rebuild(ctx: ExtensionContext): void {
    this.numbering = numberBranch(ctx.sessionManager.getBranch(), this.#pending);
    this.#pending = this.numbering.unsaved;
  }

  public reset(ctx: ExtensionContext): void {
    clearTimeout(this.#timer);
    this.#pending = [];
    this.rebuild(ctx);
  }

  public messageEnd(message: unknown, ctx: ExtensionContext): void {
    const texts = assistantTexts(message);
    if (texts.length === 0) {
      return;
    }
    this.#pending = [...this.#pending, ...texts];
    this.rebuild(ctx);
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => {
      this.rebuild(ctx);
    }, 0);
  }
}

function formatLabel(number: number): string {
  return `*[${number} · /code ${number}]*`;
}

function transform(
  store: Store,
  deps: Deps,
  markdown: string,
  context: MarkdownTransformContext,
): string {
  if (context.isStreaming) {
    return markdown;
  }
  try {
    const first = lookupFirst(store.numbering, markdown, context.messageId);
    if (first === undefined) {
      return markdown;
    }
    return deps.labelFences(markdown, first, formatLabel, stripAnsi(markdown));
  } catch {
    return markdown;
  }
}

function blockNotice(block: NumberedBlock): string {
  const chars = block.code.length;
  return `Copied block ${block.number} (${block.lang === '' ? 'text' : block.lang}, ${chars} chars).`;
}

async function copyBlock(
  deps: Deps,
  ctx: ExtensionCommandContext,
  block: NumberedBlock,
): Promise<void> {
  const result = await copy(block.code, deps);
  if (result.ok) {
    ctx.ui.notify(blockNotice(block), 'info');
  } else {
    ctx.ui.notify(`Clipboard unavailable: ${result.reason}.`, 'error');
  }
}

async function listBlocks(
  deps: Deps,
  ctx: ExtensionCommandContext,
  blocks: readonly NumberedBlock[],
): Promise<void> {
  const picker = buildPicker(blocks);
  if (ctx.mode !== 'tui') {
    ctx.ui.notify(picker.options.join('\n'), 'info');
    return;
  }
  const choice = await ctx.ui.select('Copy code block', [...picker.options]);
  const number = choice === undefined ? undefined : picker.byLabel.get(choice);
  const block = blocks.find((item) => item.number === number);
  if (block !== undefined) {
    await copyBlock(deps, ctx, block);
  }
}

async function runCode(
  store: Store,
  deps: Deps,
  raw: string,
  ctx: ExtensionCommandContext,
): Promise<void> {
  const { blocks } = store.numbering;
  const last = blocks.at(-1);
  if (last === undefined) {
    ctx.ui.notify('No code blocks in this session.', 'warning');
    return;
  }
  const args = parseArgs(raw);
  if (args.kind === 'error') {
    ctx.ui.notify(args.text, 'warning');
  } else if (args.kind === 'list') {
    await listBlocks(deps, ctx, blocks);
  } else if (args.kind === 'last') {
    await copyBlock(deps, ctx, last);
  } else {
    const block = blocks.find((item) => item.number === args.number);
    if (block === undefined) {
      ctx.ui.notify(`Block ${args.number} does not exist (1–${blocks.length}).`, 'warning');
    } else {
      await copyBlock(deps, ctx, block);
    }
  }
}

/**
 * Numbers the fenced code blocks of the assistant replies on the current branch, labels them in
 * finished replies and copies one by number or from a picker.
 */
export function createCopyCode(pi: ExtensionAPI, deps: Deps): void {
  const store = new Store();

  pi.registerMarkdownTransformer((markdown, context) => transform(store, deps, markdown, context), {
    messageTypes: ['assistant'],
  });

  pi.on('session_start', (_event, ctx) => {
    store.reset(ctx);
  });
  pi.on('session_tree', (_event, ctx) => {
    store.reset(ctx);
  });
  pi.on('session_compact', (_event, ctx) => {
    store.reset(ctx);
  });
  pi.on('message_end', (event, ctx) => {
    store.messageEnd(event.message, ctx);
  });

  pi.registerCommand('code', {
    description: 'Copy a numbered code block: /code [N|last|list]',
    getArgumentCompletions: (prefix) => completions(store.numbering.blocks, prefix),
    handler: async (args, ctx) => {
      store.rebuild(ctx);
      await runCode(store, deps, args, ctx);
    },
  });
}

// oxlint-disable-next-line import/no-default-export -- pi loads an extension through its default export
export default function copyCode(pi: ExtensionAPI): void {
  createCopyCode(pi, realDeps());
}
