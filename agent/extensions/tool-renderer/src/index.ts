import { describeError, isRecord } from '@devastion/pi-lib';
import type {
  ExtensionAPI,
  ExtensionContext,
  ToolRenderers,
} from '@earendil-works/pi-coding-agent';
import type { Component } from '@earendil-works/pi-tui';

import { defaultConfig, isRenderMode, loadConfig, TOOL_NAMES } from './config.ts';
import type { LoadResult, RenderMode, ToolName, ToolRendererConfig } from './config.ts';
import { createCompactRenderers } from './renderers.ts';

/*
 * Resolved VERIFY items (pi 1.7.0 types, node_modules/@earendil-works/pi-coding-agent):
 * - `pi.registerToolRenderer(resolver)`: the resolver gets `(toolName, next)`; `next()` is the
 *   renderers the later resolvers and then the registered tool would use. Resolvers run in
 *   extension load order. No tool is registered here.
 * - The built-in tool definitions carry no `renderCall` or `renderResult` (the edit tool has
 *   `renderShell: "self"`); pi adds them from `core/tools/renderers`. That module is not in the
 *   package's `exports`, so `importBuiltInRenderers` reaches it by file URL. The `ssh` extension
 *   spreads the built-in definitions, so it gets the same renderers and is covered.
 * - The interactive mode has no "redraw" call for extensions. `redraw` flips `setToolsExpanded`
 *   twice, which re-renders every tool row.
 */

const MODE_ENTRY = 'tool-render:mode';
const MODES: readonly RenderMode[] = ['compact', 'full'];

type Renderers = Required<Pick<ToolRenderers, 'renderCall' | 'renderResult'>> &
  Pick<ToolRenderers, 'renderShell'>;
type RenderContext = Renderers['renderResult'] extends (
  result: never,
  options: never,
  theme: never,
  context: infer Context,
) => unknown
  ? Context
  : never;

export type ToolRendererDeps = {
  readonly loadConfig?: () => Promise<LoadResult>;
  /** The built-in renderers per tool name, or `undefined` when pi's module cannot be reached. */
  readonly loadBuiltIns?: () => Promise<Readonly<Record<string, ToolRenderers>> | undefined>;
};

/** Loads pi's built-in renderers by file URL. Returns `undefined` when that fails. */
export async function importBuiltInRenderers(): Promise<
  Readonly<Record<string, ToolRenderers>> | undefined
> {
  try {
    const entry = import.meta.resolve('@earendil-works/pi-coding-agent');
    const url = new URL('core/tools/renderers/index.js', entry).href;
    const mod: unknown = await import(url);
    const create = isRecord(mod) ? mod['createAllToolRenderers'] : undefined;
    if (typeof create !== 'function') {
      return undefined;
    }
    const renderers: unknown = Reflect.apply(create, undefined, []);
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- pi's createAllToolRenderers returns Record<ToolName, ToolRenderers>
    return isRecord(renderers) ? (renderers as Record<string, ToolRenderers>) : undefined;
  } catch {
    return undefined;
  }
}

function isToolName(name: string): name is ToolName {
  return TOOL_NAMES.some((tool) => tool === name);
}

/** Same function, or the same code from another call of the same factory (bash builds its own). */
function sameFunction(a: unknown, b: unknown): boolean {
  return (
    typeof a === 'function' && typeof b === 'function' && (a === b || a.toString() === b.toString())
  );
}

function isBuiltIn(renderers: ToolRenderers, builtIn: ToolRenderers | undefined): boolean {
  return (
    builtIn !== undefined &&
    sameFunction(renderers.renderCall, builtIn.renderCall) &&
    sameFunction(renderers.renderResult, builtIn.renderResult)
  );
}

function hasRenderers(renderers: ToolRenderers): renderers is Renderers {
  return renderers.renderCall !== undefined && renderers.renderResult !== undefined;
}

/** The mode saved in the newest `tool-render:mode` entry of the branch. */
export function savedMode(branch: readonly unknown[]): RenderMode | undefined {
  for (const entry of branch.toReversed()) {
    if (isRecord(entry) && entry['type'] === 'custom' && entry['customType'] === MODE_ENTRY) {
      const mode = isRecord(entry['data']) ? entry['data']['mode'] : undefined;
      if (isRenderMode(mode)) {
        return mode;
      }
    }
  }
  return undefined;
}

/** Re-renders every tool row: the mode is read while rendering, and pi has no direct redraw. */
function redraw(ctx: ExtensionContext): void {
  const expanded = ctx.ui.getToolsExpanded();
  ctx.ui.setToolsExpanded(!expanded);
  ctx.ui.setToolsExpanded(expanded);
}

/** Everything the resolver and the handlers share. Renderers read it while rendering. */
class RendererState {
  public config: ToolRendererConfig;
  public mode: RenderMode;
  public builtIns: Readonly<Record<string, ToolRenderers>> | undefined;
  public ui: ExtensionContext['ui'] | undefined;
  public reported = false;
  /** Components built here, so the original is never handed one. */
  public readonly ours = new WeakSet<Component>();

  public constructor() {
    const { defaultMode, expandedLines } = defaultConfig();
    this.config = { defaultMode, expandedLines };
    this.mode = defaultMode;
  }

  public report(tool: ToolName, error: unknown): void {
    if (this.reported) {
      return;
    }
    this.reported = true;
    this.ui?.notify(
      `tool-renderer: compact ${tool} rendering failed (${describeError(error)}); using the built-in renderer`,
      'warning',
    );
  }

  /** The original must not be handed a component it did not build. */
  public forOriginal(context: RenderContext): RenderContext {
    const last = context.lastComponent;
    return last !== undefined && this.ours.has(last)
      ? { ...context, lastComponent: undefined }
      : context;
  }

  /**
   * Full mode draws with the original. Compact mode draws with ours and falls back to the original
   * when ours throws. An error of the original, or of ours when there is none, propagates.
   */
  public choose(
    tool: ToolName,
    compact: () => Component,
    original: (() => Component) | undefined,
  ): Component {
    if (original !== undefined && this.mode === 'full') {
      return original();
    }
    try {
      return compact();
    } catch (error: unknown) {
      if (original === undefined) {
        throw error;
      }
      this.report(tool, error);
      return original();
    }
  }

  public wrap(tool: ToolName, orig?: Renderers): ToolRenderers {
    const compact = createCompactRenderers(tool, {
      expandedLines: () => this.config.expandedLines[tool],
      track: (component) => {
        this.ours.add(component);
      },
      selfShell: orig?.renderShell === 'self',
    });
    return {
      ...(orig === undefined ? {} : { renderShell: orig.renderShell }),
      renderCall: (args, theme, context) =>
        this.choose(
          tool,
          () => compact.renderCall(args, theme, context),
          orig && (() => orig.renderCall(args, theme, this.forOriginal(context))),
        ),
      renderResult: (result, options, theme, context) =>
        this.choose(
          tool,
          () => compact.renderResult(result, options, theme, context),
          orig && (() => orig.renderResult(result, options, theme, this.forOriginal(context))),
        ),
    };
  }

  public resolve(name: string, orig: ToolRenderers | undefined): ToolRenderers | undefined {
    if (!isToolName(name)) {
      return orig;
    }
    if (orig === undefined) {
      return this.mode === 'full' ? undefined : this.wrap(name);
    }
    // Another extension's own renderers pass through unchanged.
    if (!hasRenderers(orig) || !isBuiltIn(orig, this.builtIns?.[name])) {
      return orig;
    }
    return this.wrap(name, orig);
  }

  /** `session_start`: forget the last session's failure and find pi's built-in renderers. */
  public async begin(
    loadBuiltIns: () => Promise<Readonly<Record<string, ToolRenderers>> | undefined>,
  ): Promise<void> {
    this.reported = false;
    this.builtIns = await loadBuiltIns();
  }

  public setMode(mode: RenderMode, ui: ExtensionContext['ui']): void {
    this.mode = mode;
    this.ui = ui;
  }

  public async restore(load: () => Promise<LoadResult>, ctx: ExtensionContext): Promise<void> {
    this.ui = ctx.ui;
    const loaded = await load();
    this.config = loaded.config;
    for (const warning of loaded.warnings) {
      ctx.ui.notify(warning, 'warning');
    }
    this.mode = savedMode(ctx.sessionManager.getBranch()) ?? loaded.config.defaultMode;
  }
}

function registerLifecycle(pi: ExtensionAPI, state: RendererState, deps: ToolRendererDeps): void {
  const load = deps.loadConfig ?? loadConfig;
  const loadBuiltIns = deps.loadBuiltIns ?? importBuiltInRenderers;
  pi.on('session_start', async (_event, ctx) => {
    await state.begin(loadBuiltIns);
    if (state.builtIns === undefined) {
      ctx.ui.notify(
        "tool-renderer: cannot reach pi's built-in renderers; tools keep their normal rendering",
        'warning',
      );
    }
    await state.restore(load, ctx);
  });
  pi.on('session_tree', async (_event, ctx) => {
    await state.restore(load, ctx);
    redraw(ctx);
  });
}

function registerModeCommand(pi: ExtensionAPI, state: RendererState): void {
  pi.registerCommand('tool-render', {
    description: 'Tool output rendering: /tool-render [compact|full]',
    getArgumentCompletions: (prefix) => {
      const items = MODES.filter((item) => item.startsWith(prefix.trim())).map((item) => ({
        value: item,
        label: item,
      }));
      // oxlint-disable-next-line unicorn/no-null -- pi's completion type returns null for no items
      return items.length > 0 ? items : null;
    },
    handler: async (args, ctx) => {
      const wanted = args.trim();
      if (wanted === '') {
        ctx.ui.notify(`tool-render: ${state.mode}`, 'info');
      } else if (isRenderMode(wanted)) {
        state.setMode(wanted, ctx.ui);
        pi.appendEntry(MODE_ENTRY, { mode: wanted });
        redraw(ctx);
        ctx.ui.notify(`tool-render: ${wanted}`, 'info');
      } else {
        ctx.ui.notify('tool-render: use /tool-render compact or /tool-render full', 'warning');
      }
      await Promise.resolve();
    },
  });
}

/** Builds the extension. Tests inject the config and the built-in renderers. */
export function createToolRendererExtension(
  deps: ToolRendererDeps = {},
): (pi: ExtensionAPI) => void {
  return (pi) => {
    const state = new RendererState();
    pi.registerToolRenderer((name, next) => state.resolve(name, next()));
    registerLifecycle(pi, state, deps);
    registerModeCommand(pi, state);
  };
}

/** Draws read, bash, edit, write, grep, find and ls calls as one-line summaries. */
// oxlint-disable-next-line import/no-default-export -- pi loads an extension through its default export
export default function toolRenderer(pi: ExtensionAPI): void {
  createToolRendererExtension()(pi);
}
