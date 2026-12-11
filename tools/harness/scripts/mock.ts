#!/usr/bin/env node
// Runs the built binary by hand without reaching a real model: starts the mock
// model, a clean sandbox HOME wired to it, and a sink that logs every HTTP
// request it receives (point an extension's outbound URL at it). Prints the
// command to run, then waits for Ctrl-C and removes the sandbox.
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import {
  parseArgs,
  runMain,
  ScriptError,
} from '../../../apps/agents/scripts/cli.ts';
import { createSandbox, startMockModel } from '../src/index.ts';
import type { Turn } from '../src/index.ts';

const USAGE = `usage: node tools/harness/scripts/mock.ts [--agent <name>] [--turns <file.json>]
  --turns  a JSON array of turns, e.g. [{"toolCalls":[{"name":"bash","arguments":{"command":"ls"}}]},{"text":"Done."}];
           default: every request gets the reply "Done."`;

function readTurns(file: string): Array<Turn> {
  const turns: unknown = JSON.parse(readFileSync(file, 'utf8'));
  if (!Array.isArray(turns)) {
    throw new ScriptError(`${file}: expected a JSON array of turns`, 2);
  }
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the mock model reads only text and toolCalls
  return turns as Array<Turn>;
}

function shellQuote(value: string): string {
  return /^[\w./:=@%+-]+$/.test(value)
    ? value
    : `'${value.replaceAll("'", String.raw`'\''`)}'`;
}

runMain(async () => {
  const { values } = parseArgs(USAGE, {
    options: { agent: { type: 'string' }, turns: { type: 'string' } },
  });
  const model = await startMockModel(
    values.turns === undefined
      ? () => ({ text: 'Done.' })
      : readTurns(values.turns),
  );
  const sandbox = await createSandbox({
    model,
    ...(values.agent !== undefined && { agent: values.agent }),
  });

  const sink = createServer((req, res) => {
    let body = '';
    req.setEncoding('utf8');
    req.on('data', (chunk: string) => {
      body += chunk;
    });
    req.on('end', () => {
      process.stdout.write(
        `\n[sink] ${req.method} ${req.url}\n${JSON.stringify(req.headers)}\n${body}\n`,
      );
      res.writeHead(200, { 'content-type': 'application/json' }).end('{}');
    });
  });
  await new Promise<void>((resolve) => {
    sink.listen(0, '127.0.0.1', resolve);
  });
  const address = sink.address();
  const sinkUrl =
    address !== null && typeof address !== 'string'
      ? `http://127.0.0.1:${address.port}`
      : '';

  const env = Object.entries(sandbox.env)
    .map(([key, value]) => `${key}=${shellQuote(value)}`)
    .join(' ');
  const command = [sandbox.agent.bin, ...sandbox.modelArgs]
    .map(shellQuote)
    .join(' ');
  process.stdout.write(
    [
      `mock model: ${model.baseUrl} (provider ${model.provider}, model ${model.model})`,
      `sink:       ${sinkUrl}`,
      `config dir: ${sandbox.configDir}`,
      '',
      'Run the agent (add env variables before the binary, arguments after it):',
      `  cd ${shellQuote(sandbox.project)} && env -i ${env} ${command}`,
      '',
      'Ctrl-C stops the mock and deletes the sandbox.',
      '',
    ].join('\n'),
  );

  await new Promise<void>((resolve) => {
    process.once('SIGINT', resolve);
    process.once('SIGTERM', resolve);
  });
  sink.closeAllConnections();
  sink.close();
  await model.close();
  await sandbox.cleanup();
});
