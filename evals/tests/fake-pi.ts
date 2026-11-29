#!/usr/bin/env node
/* oxlint-disable no-continue, no-await-in-loop, max-nested-calls, typescript/no-unsafe-assignment -- stand-alone child-process stub: sync I/O keeps its ordering simple */
// Stand-in for `pi` in tests. Controlled by environment variables:
//   FAKE_PI_RECORD      file to write { argv, stdin, cwd, files, env } to
//   FAKE_PI_FIXTURE     JSONL file replayed to stdout (default: tests/fixtures/basic.jsonl)
//   FAKE_PI_ACTIONS     ";"-separated actions run before replaying:
//                         write:<rel path>=<content>   create/overwrite a file in cwd
//                         stderr:<text>                write to stderr
//                         sleep:<ms>                   wait
//                         grandchild:<pid file>        start a long `sleep` and write its pid
//                         exit:<code>                  exit after replaying
//   FAKE_PI_VERSION     printed for --version
import { spawn } from 'node:child_process';
import { readdirSync, readFileSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';

const argv = process.argv.slice(2);
if (argv[0] === '--version') {
  process.stdout.write(`${process.env['FAKE_PI_VERSION'] ?? '1.7.0'}\n`);
  process.exit(0);
}

function listFiles(dir: string, base = dir): Record<string, string> {
  const files: Record<string, string> = {};
  for (const name of readdirSync(dir)) {
    if (name === '.git') {
      continue;
    }
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) {
      Object.assign(files, listFiles(full, base));
    } else {
      files[path.relative(base, full)] = readFileSync(full, 'utf8');
    }
  }
  return files;
}

const stdin = readFileSync(0, 'utf8');

if (process.env['FAKE_PI_RECORD'] !== undefined && process.env['FAKE_PI_RECORD'] !== '') {
  writeFileSync(
    process.env['FAKE_PI_RECORD'],
    JSON.stringify({
      argv,
      stdin,
      cwd: process.cwd(),
      files: listFiles(process.cwd()),
      env: { PI_CODING_AGENT_DIR: process.env['PI_CODING_AGENT_DIR'] },
    }),
  );
}

let exitCode = 0;
for (const action of (process.env['FAKE_PI_ACTIONS'] ?? '').split(';').filter(Boolean)) {
  const colon = action.indexOf(':');
  const kind = action.slice(0, colon);
  const arg = action.slice(colon + 1);
  if (kind === 'write') {
    const eq = arg.indexOf('=');
    const target = path.join(process.cwd(), arg.slice(0, eq));
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, arg.slice(eq + 1).replaceAll(String.raw`\n`, '\n'));
  } else if (kind === 'stderr') {
    process.stderr.write(`${arg}\n`);
  } else if (kind === 'sleep') {
    await new Promise((resolve) => {
      setTimeout(resolve, Number(arg));
    });
  } else if (kind === 'grandchild') {
    const child = spawn('sleep', ['300'], { stdio: 'ignore' });
    child.unref();
    writeFileSync(arg, String(child.pid));
  } else if (kind === 'exit') {
    exitCode = Number(arg);
  }
}

// Judge mode (--print, no fixture): pass every assertion found in the prompt.
if (argv.includes('--print') && (process.env['FAKE_PI_FIXTURE'] ?? '') === '') {
  const match = /Assertions:\n(?<list>\[[\s\S]*?\n\])/u.exec(stdin);
  const list = match?.groups?.['list'];
  const assertions: string[] = list === undefined || list === '' ? [] : JSON.parse(list);
  const results = assertions.map((text) => ({ text, passed: true, evidence: 'fake judge' }));
  process.stdout.write(
    `${JSON.stringify({
      assertion_results: results,
      summary: { passed: results.length, failed: 0, total: results.length, pass_rate: 1 },
    })}\n`,
  );
  process.exit(exitCode);
}

const fixture =
  process.env['FAKE_PI_FIXTURE'] ??
  path.join(path.dirname(new URL(import.meta.url).pathname), 'fixtures', 'basic.jsonl');
process.stdout.write(readFileSync(fixture));
process.exitCode = exitCode;
