import { execFile } from 'node:child_process';
import { devNull } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

import { isRecord } from '@devastion/shared/json';

import { formatState, parseState } from './notation.ts';

const run = promisify(execFile);
const script = join(import.meta.dirname, 'oracle.lua');

const base = '--clean --headless -n -i NONE --cmd'.split(' ');
const noMatchit = 'let g:loaded_matchit = 1';

export async function nvimVersion() {
  const { stdout } = await run('nvim', ['--version']);
  return stdout.split('\n', 1)[0] ?? '';
}

export async function nvim(state: string, keys: string): Promise<string> {
  const { text, offset } = parseState(state);
  const lines = text.split('\n');
  let row = 0;
  let col = offset;
  for (const line of lines) {
    if (col <= line.length) {
      break;
    }
    col -= line.length + 1;
    row++;
  }
  const { stdout, stderr } = await run(
    'nvim',
    [...base, noMatchit, '-S', script, '-c', 'qa!'],
    {
      timeout: 10_000,
      env: {
        ...process.env,

        NVIM_LOG_FILE: devNull,
        PI_VIM_CASE: JSON.stringify({
          lines,
          row,
          col: Buffer.byteLength((lines[row] ?? '').slice(0, col)),
          keys,
        }),
      },
    },
  );
  const fail = (problem: string) =>
    new Error(
      `Neovim ${problem} for ${JSON.stringify(keys)} on ${JSON.stringify(state)}: ${stderr || stdout}`,
    );
  let result: unknown;
  try {
    result = JSON.parse(stdout);
  } catch {
    throw fail('printed no result');
  }
  if (
    !isRecord(result) ||
    !Array.isArray(result['lines']) ||
    typeof result['row'] !== 'number' ||
    typeof result['col'] !== 'number'
  ) {
    throw fail('printed an unexpected result');
  }
  if (result['mode'] !== 'n') {
    throw fail(`ended in mode ${String(result['mode'])}, not Normal,`);
  }
  const after = result['lines'].map(String);
  const start = after
    .slice(0, result['row'])
    .reduce((sum, line) => sum + line.length + 1, 0);
  return formatState(after.join('\n'), start + result['col']);
}
