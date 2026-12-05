import { isRecord } from '@devastion/pi-lib';
import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';
import { Type } from 'typebox';

export type State = { items: string[] };

const TOOL = '__TOOL_NAME__';

function itemsFromEntry(entry: unknown): string[] | undefined {
  if (!isRecord(entry) || entry['type'] !== 'message') {
    return undefined;
  }
  const { message } = entry;
  if (!isRecord(message) || message['role'] !== 'toolResult' || message['toolName'] !== TOOL) {
    return undefined;
  }
  const { details } = message;
  if (!isRecord(details) || !Array.isArray(details['items'])) {
    return undefined;
  }
  const items: unknown[] = details['items'];
  return items.every((item) => typeof item === 'string') ? items : undefined;
}

function stateFromBranch(entries: readonly unknown[]): State {
  let items: string[] = [];
  for (const entry of entries) {
    items = itemsFromEntry(entry) ?? items;
  }
  return { items };
}

const schema = Type.Object({ text: Type.String({ description: 'Item to add' }) });

export default function extension(pi: ExtensionAPI): void {
  let state: State = { items: [] };

  function rebuild(_event: unknown, ctx: ExtensionContext): void {
    state = stateFromBranch(ctx.sessionManager.getBranch());
  }
  pi.on('session_start', rebuild);
  pi.on('session_tree', rebuild);

  pi.registerTool({
    name: TOOL,
    label: '__NAME__',
    description: '__DESCRIPTION__',
    promptGuidelines: [`Use ${TOOL} when the user asks to record an item.`],
    parameters: schema,
    execute(_toolCallId, params) {
      const text = params.text.trim();
      if (text === '') {
        return Promise.reject(new Error('text must not be empty'));
      }
      state = { items: [...state.items, text] };
      return Promise.resolve({
        content: [
          {
            type: 'text',
            text: state.items.map((item, index) => `${String(index + 1)}. ${item}`).join('\n'),
          },
        ],
        details: state,
      });
    },
  });

  pi.registerCommand('__NAME__', {
    description: 'Show the current items',
    handler: (_args, ctx) => {
      if (ctx.hasUI) {
        ctx.ui.notify(state.items.join(', ') || '(empty)', 'info');
      }
      return Promise.resolve();
    },
  });
}
