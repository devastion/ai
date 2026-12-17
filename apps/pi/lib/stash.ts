import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

import { asRecord } from '@devastion/shared/json';

import { displayLabel } from './ui/display-label.ts';

const directory = join(homedir(), '.local', 'share', 'pi');
const path = join(directory, 'prompt-stash.json');
const limit = 30;

export type Draft = { id: string; text: string; created: number };

async function load(): Promise<Array<Draft>> {
  try {
    const value: unknown = JSON.parse(await readFile(path, 'utf8'));
    if (!Array.isArray(value)) {
      return [];
    }
    return value
      .flatMap((item: unknown) => {
        const draft = asRecord(item);
        return typeof draft?.id === 'string' &&
          typeof draft.text === 'string' &&
          typeof draft.created === 'number'
          ? [{ id: draft.id, text: draft.text, created: draft.created }]
          : [];
      })
      .slice(-limit);
  } catch {
    return [];
  }
}

async function save(items: Array<Draft>) {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  await writeFile(path, JSON.stringify(items.slice(-limit)) + '\n', {
    mode: 0o600,
  });
}

function newDraft(text: string): Draft {
  return { id: crypto.randomUUID().slice(0, 8), text, created: Date.now() };
}

export function listStashedDrafts() {
  return load();
}

export async function stashDraft(text: string) {
  if (!text.trim()) {
    return undefined;
  }
  const items = await load();
  const draft = newDraft(text);
  items.push(draft);
  await save(items);
  return draft;
}

export async function consumeStashedDraft(id?: string) {
  const items = await load();
  const index =
    id === undefined
      ? items.length - 1
      : items.findIndex((draft) => draft.id === id);
  const draft = items[index];
  if (!draft) {
    return undefined;
  }
  items.splice(index, 1);
  await save(items);
  return draft;
}

export async function swapStashedDraft(text: string) {
  const items = await load();
  const previous = items.pop();
  items.push(newDraft(text));
  await save(items);
  return previous;
}

export function draftPreview(draft: Draft, length: number) {
  return displayLabel(draft.text.slice(0, length).replaceAll(/\s+/gu, ' '));
}
