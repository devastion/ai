import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { verifyCandidates } from '../src/candidate.ts';

function fixture(format: 'sha1' | 'sha256') {
  const dir = mkdtempSync(join(tmpdir(), 'candidate-'));
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.toUpperCase().startsWith('GIT_')));
  function git(args: string[], input = Buffer.alloc(0)): Buffer {
    const result = spawnSync('git', ['-C', dir, '--no-replace-objects', ...args], {
      env: {
        ...env,
        GIT_CONFIG_NOSYSTEM: '1',
        GIT_CONFIG_GLOBAL: '/dev/null',
        GIT_AUTHOR_NAME: 'Test',
        GIT_AUTHOR_EMAIL: 'test@example.invalid',
        GIT_COMMITTER_NAME: 'Test',
        GIT_COMMITTER_EMAIL: 'test@example.invalid',
      },
      input,
      timeout: 5000,
    });
    if (result.error) {
      throw result.error;
    }
    if (result.status !== 0) {
      throw new Error(result.stderr.toString());
    }
    return result.stdout;
  }
  try {
    git(['init', '-q', `--object-format=${format}`]);
  } catch (error) {
    rmSync(dir, { recursive: true, force: true });
    throw error;
  }
  return {
    git,
    close: () => {
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

describe('verifyCandidates', () => {
  it.for(['sha1', 'sha256'] as const)('verifies real %s objects and their computed chain', (format, context) => {
    let repository: ReturnType<typeof fixture>;
    try {
      repository = fixture(format);
    } catch (error) {
      if (
        format === 'sha256' &&
        error instanceof Error &&
        /unknown (?:option|hash algorithm)|unsupported (?:hash|object) format/iu.test(error.message)
      ) {
        context.skip();
        return;
      }
      throw error;
    }
    const { git, close } = repository;
    try {
      const tree = git(['mktree']).toString().trim();
      const message = Buffer.from('first\n');
      const first = git(['commit-tree', tree], message).toString().trim();
      const secondMessage = Buffer.from('second\n\nbody\n');
      const second = git(['commit-tree', tree, '-p', first], secondMessage).toString().trim();
      const raws = [first, second].map((id) => git(['cat-file', 'commit', id]));
      const expected = [
        { tree, parent: null, message },
        { tree, parent: first, message: secondMessage },
      ];

      expect(verifyCandidates(raws, expected)).toStrictEqual([first, second]);
      expect(() =>
        verifyCandidates([raws[0]!, Buffer.from(raws[1]!.toString().replace('second', 'SECOND'))], expected),
      ).toThrow(/.+/u);
      expect(() =>
        verifyCandidates(raws, [expected[0]!, { ...expected[1]!, parent: '0'.repeat(tree.length) }]),
      ).toThrow(/.+/u);
      expect(() => verifyCandidates(raws, [expected[0]!, { ...expected[1]!, tree: '0'.repeat(tree.length) }])).toThrow(
        /.+/u,
      );
    } finally {
      close();
    }
  });

  it('rejects misplaced mandatory headers and malformed identities', () => {
    const { git, close } = fixture('sha1');
    try {
      const tree = git(['mktree']).toString().trim();
      const message = Buffer.from('message\n');
      const id = git(['commit-tree', tree], message).toString().trim();
      const raw = git(['cat-file', 'commit', id]).toString();
      const expected = [{ tree, parent: id, message }];
      const lateParent = raw.replace('\n\n', `\nparent ${id}\n\n`);

      expect(() => verifyCandidates([Buffer.from(lateParent)], expected)).toThrow('Invalid header order');

      for (const identity of [
        'Test <a> -1 +0000',
        'Test <a> 01 +0000',
        'Test <a> 1 +123',
        'Test<a> 1 +0000',
        'Test <a<b> 1 +0000',
        'Test <a> 9223372036854775808 +0000',
      ]) {
        for (const key of ['author', 'committer']) {
          const altered = raw.replace(new RegExp(`^${key} .*`, 'mu'), `${key} ${identity}`);

          expect(() => verifyCandidates([Buffer.from(altered)], [{ tree, parent: null, message }])).toThrow(
            'Invalid identity',
          );
        }
      }
      const tabbed = raw.replace(/^author .*/mu, 'author Test\tName <a\tb> 1 +0000');
      const tabbedId = git(['hash-object', '-t', 'commit', '--stdin'], Buffer.from(tabbed)).toString().trim();

      expect(verifyCandidates([Buffer.from(tabbed)], [{ tree, parent: null, message }])).toStrictEqual([tabbedId]);
    } finally {
      close();
    }
  });

  it('rejects an expected parent matching the candidate but not its computed predecessor', () => {
    const { git, close } = fixture('sha1');
    try {
      const tree = git(['mktree']).toString().trim();
      const message = Buffer.from('message\n');
      const first = git(['commit-tree', tree], message).toString().trim();
      const other = git(['commit-tree', tree], Buffer.from('other\n')).toString().trim();
      const second = git(['commit-tree', tree, '-p', other], message).toString().trim();
      const raws = [first, second].map((id) => git(['cat-file', 'commit', id]));

      expect(() =>
        verifyCandidates(raws, [
          { tree, parent: null, message },
          { tree, parent: other, message },
        ]),
      ).toThrow('Expected chain mismatch');
    } finally {
      close();
    }
  });

  it('rejects malformed, truncated and altered objects without returning partial IDs', () => {
    const { git, close } = fixture('sha1');
    try {
      const tree = git(['mktree']).toString().trim();
      const message = Buffer.from('message\n');
      const id = git(['commit-tree', tree], message).toString().trim();
      const raw = git(['cat-file', 'commit', id]);
      const text = raw.toString();
      const expected = [{ tree, parent: null, message }];
      const invalid = [
        text.replace(`tree ${tree}`, `tree ${tree}\ntree ${tree}`),
        text.replace(`tree ${tree}`, `tree ${tree}\nparent ${id}\nparent ${id}`),
        text.replace(`tree ${tree}`, 'tree bad'),
        text.replace('author ', ' author '),
        text.replace('committer ', 'author '),
        text.replace('\n\n', '\ngpgsig sig\ngpgsig duplicate\n\n'),
        text.replace('author ', 'author \u0001'),
        text.replace('\n\n', '\n'),
        text.slice(0, -1),
        `${text}\0`,
      ];
      for (const value of invalid) {
        expect(() => verifyCandidates([Buffer.from(value)], expected)).toThrow(/.+/u);
      }

      expect(() => verifyCandidates([], expected)).toThrow(/.+/u);
      expect(() => verifyCandidates([raw], [{ ...expected[0]!, tree: 'BAD' }])).toThrow(/.+/u);
      expect(() => verifyCandidates([raw], [{ ...expected[0]!, message: Buffer.from('message') }])).toThrow(/.+/u);

      const signed = Buffer.from(text.replace('\n\n', '\ngpgsig -----BEGIN\n continuation\n -----END\n\n'));

      expect(verifyCandidates([signed], expected)).toHaveLength(1);

      const binary = Buffer.concat([raw.subarray(0, raw.indexOf('\n\n') + 2), Buffer.from([255, 10])]);

      expect(verifyCandidates([binary], [{ tree, parent: null, message: Buffer.from([255, 10]) }])).toHaveLength(1);
    } finally {
      close();
    }
  });
});
