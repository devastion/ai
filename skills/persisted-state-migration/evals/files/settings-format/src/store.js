import { readFileSync, writeFileSync } from 'node:fs';

export function load(path) {
  const raw = JSON.parse(readFileSync(path, 'utf8'));
  return { theme: raw.theme ?? 'light', fontSize: raw.fontSize ?? 14 };
}

export function save(path, settings) {
  writeFileSync(path, JSON.stringify({ version: 1, ...settings }));
}
