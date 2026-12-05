/* oxlint-disable node/no-sync -- Capture and write the live snapshot without a yield between SSH validation and session switch. */
import { randomUUID } from 'node:crypto';
import {
  closeSync,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, resolve } from 'node:path';

import { SessionManager } from '@earendil-works/pi-coding-agent';
import type { CustomEntry, ExtensionContext } from '@earendil-works/pi-coding-agent';

const OWNER_READ_WRITE = 0o600;

type Source = ExtensionContext['sessionManager'] & {
  getCustomSessionDir?: () => string | undefined;
};

type FileIdentity = { readonly dev: bigint; readonly ino: bigint };

type Snapshot = {
  readonly path: string;
  readonly finish: (remove: boolean) => void;
};

function customSessionDir(source: Source): string | undefined {
  if (typeof source.getCustomSessionDir === 'function') {
    return source.getCustomSessionDir();
  }
  const effective = resolve(source.getSessionDir());
  const defaultDir = SessionManager.create(source.getCwd()).getSessionDir();
  return effective === defaultDir ? undefined : effective;
}

function removeOwnedFile(path: string, owned: FileIdentity): void {
  const current = lstatSync(path, { bigint: true, throwIfNoEntry: false });
  if (current?.dev === owned.dev && current.ino === owned.ino) {
    unlinkSync(path);
  }
}

export function createSnapshot(source: Source, sourcePath: string, targetCwd: string): Snapshot {
  const target = SessionManager.create(targetCwd, customSessionDir(source));
  const path = target.getSessionFile();
  const header = target.getHeader();
  if (path === undefined || header === null) {
    throw new Error('Pi did not allocate a persistent workspace session.');
  }

  const entries = source.getEntries();
  const parentId = source.getLeafId();
  if (parentId !== null && !entries.some((entry) => entry.id === parentId)) {
    throw new Error('The active leaf is missing from the session tree.');
  }
  let id = randomUUID();
  while (entries.some((entry) => entry.id === id)) {
    id = randomUUID();
  }
  const marker: CustomEntry = {
    type: 'custom',
    customType: 'workspace-leaf',
    id,
    parentId,
    timestamp: header.timestamp,
  };
  const jsonl = [{ ...header, parentSession: sourcePath }, ...entries, marker]
    .map((entry) => `${JSON.stringify(entry)}\n`)
    .join('');

  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const fd = openSync(path, 'wx', OWNER_READ_WRITE);
  let owned: FileIdentity;
  try {
    owned = fstatSync(fd, { bigint: true });
  } catch (error) {
    closeSync(fd);
    throw error;
  }
  function finish(file: string, remove: boolean): void {
    try {
      if (remove) {
        removeOwnedFile(file, owned);
      }
    } finally {
      closeSync(fd);
    }
  }
  try {
    writeFileSync(fd, jsonl);
  } catch (error) {
    finish(path, true);
    throw error;
  }
  return {
    path,
    finish: (remove) => {
      finish(path, remove);
    },
  };
}
