import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, test } from 'vitest';

import { darwin } from '../../extensions/sandbox/darwin.ts';
import { linux } from '../../extensions/sandbox/linux.ts';
import type { Policy } from '../../extensions/sandbox/policy.ts';
import { privatePath } from '../../lib/path.ts';

test.for(['workspace', 'strict', 'readonly'] as const)(
  'private paths match both platform policies (%s)',
  async (mode, { onTestFinished }) => {
    const root = mkdtempSync(join(tmpdir(), 'sandbox-policy-'));
    onTestFinished(() => rmSync(root, { recursive: true, force: true }));
    const policy: Policy = {
      mode,
      root,
      scratch: '/tmp',
      shell: '/bin/bash',
      env: {},
    };
    const cases = [
      'a.PEM',
      'test.Key',
      'id_ed25519_sk',
      'credentials.json',
      'gcloud/credentials.db',
      'private.sops.yaml',
      'public.ts',
      'settings.md',
    ];
    for (const name of cases) {
      mkdirSync(join(root, name), { recursive: true });
    }
    const { args } = await linux(
      policy,
      new AbortController().signal,
      'fake-bwrap',
    );
    const profile =
      darwin(policy).args.find((arg) => arg.startsWith('(version')) ?? '';
    const pattern = /\(regex #"([^"]+)"\)\)$/u.exec(profile)?.[1];
    if (!pattern) {
      throw new Error('Missing Darwin private path rule');
    }
    const deny = new RegExp(pattern, 'u');
    for (const name of cases) {
      const path = join(root, name);
      const hidden = !['public.ts', 'settings.md'].includes(name);
      expect(privatePath(path)).toBe(hidden);
      expect(deny.test(path)).toBe(hidden);
      expect(args.includes(path)).toBe(hidden);
    }
    expect(args[args.indexOf(root) - 1]).toBe(
      mode === 'readonly' ? '--ro-bind' : '--bind',
    );
    expect(args).toContain('--unshare-net');
    expect(
      profile.includes('(allow file-write* (subpath (param "ROOT")))'),
    ).toBe(mode !== 'readonly');
  },
);
