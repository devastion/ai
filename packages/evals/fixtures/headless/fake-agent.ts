// Stands in for the `agent` CLI in offline tests. It records its arguments
// and pid, then replays a recorded JSON event stream.
//   FAKE_AGENT_ARGS      file to write { argv, pid } to
//   FAKE_AGENT_STREAM    .jsonl file to print line by line
//   FAKE_AGENT_STDERR    one line to print on stderr
//   FAKE_AGENT_SLEEP_MS  wait this long before exiting
//   FAKE_AGENT_EXIT      exit code (default 0)
import { readFileSync, writeFileSync } from 'node:fs';
import { setTimeout } from 'node:timers/promises';

const env = process.env;
const [, , ...argv] = process.argv;
const argsFile = env['FAKE_AGENT_ARGS'];
if (argsFile) {
  writeFileSync(argsFile, JSON.stringify({ argv, pid: process.pid }));
}
if (argv[0] === '--version') {
  process.stdout.write('0.1.0-fake\n');
} else {
  const stream = env['FAKE_AGENT_STREAM'];
  if (stream) {
    process.stdout.write(readFileSync(stream, 'utf8'));
  }
  const stderr = env['FAKE_AGENT_STDERR'];
  if (stderr) {
    process.stderr.write(`${stderr}\n`);
  }
  await setTimeout(Number(env['FAKE_AGENT_SLEEP_MS'] ?? 0));
  process.exitCode = Number(env['FAKE_AGENT_EXIT'] ?? 0);
}
