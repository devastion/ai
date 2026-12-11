// The dialogs again with Pi's built-in select and input only, for modes without custom UI (RPC). They return what the
// kit's own components return.
import type { ExtensionUIContext } from '@earendil-works/pi-coding-agent';
import type { ListItem, ListResult } from './list-view.ts';

const DONE = 'Done';

export interface FallbackList {
  title: string;
  items: ReadonlyArray<ListItem>;
  other?: { label: string; prompt: string } | undefined;
  signal?: AbortSignal | undefined;
}

/** The title with the body under it: the built-in dialogs have no body. */
export function withBody(title: string, body: string | undefined): string {
  return body === undefined || body === '' ? title : `${title}\n${body}`;
}

/** A menu entry: the label, and the description after a dash. */
function entry(item: ListItem): string {
  return item.description === undefined || item.description === ''
    ? item.label
    : `${item.label} — ${item.description}`;
}

/** The user's own answer, trimmed; '' when they wrote nothing, undefined when they cancelled. */
async function written(
  ui: ExtensionUIContext,
  prompt: string,
  signal: AbortSignal | undefined,
): Promise<string | undefined> {
  return (await ui.input(prompt, undefined, { signal }))?.trim();
}

export async function selectFallback(
  ui: ExtensionUIContext,
  list: FallbackList,
): Promise<ListResult | undefined> {
  const { title, items, other, signal } = list;
  const entries = items.map(entry);
  const menu = other === undefined ? entries : [...entries, other.label];
  for (;;) {
    const picked = await ui.select(title, menu, { signal });
    if (picked === undefined) {
      return undefined;
    }
    const index = menu.indexOf(picked);
    if (index < items.length || other === undefined) {
      return { indices: [index] };
    }
    const text = await written(ui, other.prompt, signal);
    if (text === undefined) {
      return undefined;
    }
    if (text !== '') {
      return { indices: [], other: text };
    }
  }
}

/** A menu of checkboxes the user toggles one at a time, ended by "Done". */
export async function multiSelectFallback(
  ui: ExtensionUIContext,
  list: FallbackList,
): Promise<ListResult | undefined> {
  const { title, items, other, signal } = list;
  const checked = new Set<number>();
  let own: string | undefined;
  for (;;) {
    const entries = items.map(
      (item, index) => `${checked.has(index) ? '[x]' : '[ ]'} ${entry(item)}`,
    );
    if (other !== undefined) {
      entries.push(
        own === undefined ? `[ ] ${other.label}` : `[x] ${other.label}: ${own}`,
      );
    }
    const menu = [...entries, DONE];
    const picked = await ui.select(title, menu, { signal });
    if (picked === undefined) {
      return undefined;
    }
    const index = menu.indexOf(picked);
    if (index < items.length) {
      if (!checked.delete(index)) {
        checked.add(index);
      }
    } else if (other !== undefined && index === items.length) {
      const text = await written(ui, other.prompt, signal);
      if (text === undefined) {
        return undefined;
      }
      own = text === '' ? undefined : text;
    } else {
      const indices = [...checked].toSorted((a, b) => a - b);
      return own === undefined ? { indices } : { indices, other: own };
    }
  }
}
