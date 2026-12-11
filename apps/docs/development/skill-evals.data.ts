import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { defineLoader } from 'vitepress';
import type { HistoryEntry } from '../../../tools/evals/src/history.ts';

export interface ModelHistory {
  model: string;
  entries: Array<HistoryEntry>;
}

export interface SkillHistoryData {
  skill: string;
  models: Array<ModelHistory>;
}

export interface SkillEvalsData {
  skills: Array<SkillHistoryData>;
}

declare const data: SkillEvalsData;
export { data };

const HISTORY_DIR = join(import.meta.dirname, '../../../tools/evals/history');

function isEntry(value: unknown): value is HistoryEntry {
  return (
    typeof value === 'object' &&
    value !== null &&
    'date' in value &&
    typeof value.date === 'string' &&
    'provider' in value &&
    'model' in value &&
    ('benchmark' in value || 'triggers' in value)
  );
}

function readEntries(file: string): Array<HistoryEntry> {
  const value: unknown = JSON.parse(readFileSync(file, 'utf8'));
  if (
    typeof value !== 'object' ||
    value === null ||
    !('entries' in value) ||
    !Array.isArray(value.entries)
  ) {
    throw new Error(`${file} is not a skill history file`);
  }
  const entries: ReadonlyArray<unknown> = value.entries;
  return entries.filter(isEntry);
}

export default defineLoader({
  watch: [`${HISTORY_DIR}/*.json`],
  load(): SkillEvalsData {
    if (!existsSync(HISTORY_DIR)) {
      return { skills: [] };
    }
    const skills = readdirSync(HISTORY_DIR)
      .filter((name) => name.endsWith('.json'))
      .toSorted()
      .map((name): SkillHistoryData => {
        const entries = readEntries(join(HISTORY_DIR, name));
        const byModel = Map.groupBy(
          entries,
          (entry) => `${entry.provider}/${entry.model}`,
        );
        return {
          skill: basename(name, '.json'),
          models: [...byModel].map(([model, group]) => ({
            model,
            entries: group.toSorted((a, b) => a.date.localeCompare(b.date)),
          })),
        };
      });
    return { skills };
  },
});
