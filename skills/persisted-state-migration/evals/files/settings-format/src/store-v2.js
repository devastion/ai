import { readFileSync, writeFileSync } from 'node:fs';

export function load(path) {
  const raw = JSON.parse(readFileSync(path, 'utf8'));
  if (raw.version === 1) {
    const migrated = {
      version: 2,
      ui: { theme: raw.theme, fontSize: raw.fontSize },
    };
    writeFileSync(path, JSON.stringify(migrated));
    return migrated.ui;
  }
  return raw.ui;
}

export function save(path, settings) {
  writeFileSync(path, JSON.stringify({ version: 2, ui: settings }));
}
