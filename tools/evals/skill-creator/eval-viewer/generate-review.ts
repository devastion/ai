#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import { basename, dirname, extname, join, relative } from 'node:path';
import { isJsonObject } from '@devastion/harness';
import type { JsonObject } from '@devastion/harness';
import {
  parseArgs,
  runMain,
  ScriptError,
} from '../../../../apps/agents/scripts/cli.ts';
import { userPath } from '../../src/paths.ts';
import { openInBrowser } from '../../src/open.ts';

const METADATA_FILES = new Set([
  'transcript.md',
  'user_notes.md',
  'metrics.json',
]);
const TEXT_EXTENSIONS = new Set([
  '.txt',
  '.md',
  '.json',
  '.csv',
  '.py',
  '.js',
  '.ts',
  '.tsx',
  '.jsx',
  '.yaml',
  '.yml',
  '.xml',
  '.html',
  '.css',
  '.sh',
  '.rb',
  '.go',
  '.rs',
  '.java',
  '.c',
  '.cpp',
  '.h',
  '.hpp',
  '.sql',
  '.r',
  '.toml',
]);
const IMAGE_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.svg',
  '.webp',
]);
const MIME_TYPES = new Map(
  Object.entries({
    '.svg': 'image/svg+xml',
    '.xlsx':
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    '.docx':
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    '.pptx':
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.webp': 'image/webp',
    '.pdf': 'application/pdf',
    '.txt': 'text/plain',
    '.md': 'text/markdown',
    '.json': 'application/json',
    '.csv': 'text/csv',
    '.html': 'text/html',
    '.css': 'text/css',
    '.js': 'text/javascript',
    '.xml': 'application/xml',
    '.zip': 'application/zip',
    '.diff': 'text/x-diff',
  }),
);
const SKIPPED_DIRS = new Set([
  'node_modules',
  '.git',
  '__pycache__',
  'skill',
  'inputs',
]);
const DEFAULT_PORT = 3117;
const TEMPLATE = join(import.meta.dirname, 'viewer.html');

export type EmbeddedFile =
  | { name: string; type: 'text'; content: string }
  | { name: string; type: 'image' | 'binary'; mime: string; data_uri: string }
  | { name: string; type: 'pdf'; data_uri: string }
  | { name: string; type: 'xlsx'; data_b64: string }
  | { name: string; type: 'error'; content: string };

export interface Run {
  id: string;
  prompt: string;
  eval_id: number | null;
  outputs: Array<EmbeddedFile>;
  grading: JsonObject | null;
}

interface EmbeddedData {
  skill_name: string;
  runs: ReadonlyArray<Run>;
  previous_feedback: Record<string, string>;
  previous_outputs: Record<string, Array<EmbeddedFile>>;
  benchmark?: JsonObject;
}

export interface Previous {
  feedback: string;
  outputs: Array<EmbeddedFile>;
}

const isDir = (path: string): boolean =>
  existsSync(path) && statSync(path).isDirectory();
const isFile = (path: string): boolean =>
  existsSync(path) && statSync(path).isFile();

export function getMimeType(path: string): string {
  return (
    MIME_TYPES.get(extname(path).toLowerCase()) ?? 'application/octet-stream'
  );
}

function parseObject(text: string): JsonObject | undefined {
  try {
    const value: unknown = JSON.parse(text);
    return isJsonObject(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

function readObject(file: string): JsonObject | undefined {
  return existsSync(file) ? parseObject(readFileSync(file, 'utf8')) : undefined;
}

export function embedFile(path: string): EmbeddedFile {
  const name = basename(path);
  const ext = extname(path).toLowerCase();
  const mime = getMimeType(path);
  let raw: Buffer;
  try {
    raw = readFileSync(path);
  } catch {
    return ext === '.pdf' || ext === '.xlsx' || !TEXT_EXTENSIONS.has(ext)
      ? { name, type: 'error', content: '(Error reading file)' }
      : { name, type: 'text', content: '(Error reading file)' };
  }
  if (TEXT_EXTENSIONS.has(ext)) {
    return { name, type: 'text', content: raw.toString('utf8') };
  }
  const b64 = raw.toString('base64');
  if (IMAGE_EXTENSIONS.has(ext)) {
    return {
      name,
      type: 'image',
      mime,
      data_uri: `data:${mime};base64,${b64}`,
    };
  }
  if (ext === '.pdf') {
    return { name, type: 'pdf', data_uri: `data:${mime};base64,${b64}` };
  }
  if (ext === '.xlsx') {
    return { name, type: 'xlsx', data_b64: b64 };
  }
  return { name, type: 'binary', mime, data_uri: `data:${mime};base64,${b64}` };
}

export function buildRun(root: string, runDir: string): Run {
  let prompt = '';
  let evalId: number | null = null;
  for (const candidate of [
    join(runDir, 'eval_metadata.json'),
    join(dirname(runDir), 'eval_metadata.json'),
  ]) {
    if (existsSync(candidate)) {
      const metadata = readObject(candidate);
      if (metadata) {
        prompt = typeof metadata.prompt === 'string' ? metadata.prompt : '';
        evalId = typeof metadata.eval_id === 'number' ? metadata.eval_id : null;
      }
      if (prompt) {
        break;
      }
    }
  }
  if (!prompt) {
    for (const candidate of [
      join(runDir, 'transcript.md'),
      join(runDir, 'outputs', 'transcript.md'),
    ]) {
      if (existsSync(candidate)) {
        try {
          const text = readFileSync(candidate, 'utf8');
          const match = /## Eval Prompt\n\n([\s\S]*?)(?=\n##|$)/.exec(text);
          if (match?.[1]) {
            prompt = match[1].trim();
          }
        } catch {
          prompt = '';
        }
        if (prompt) {
          break;
        }
      }
    }
  }
  if (!prompt) {
    prompt = '(No prompt found)';
  }
  const id = relative(root, runDir).replaceAll(/[/\\]/g, '-');
  const outputsDir = join(runDir, 'outputs');
  const outputs = isDir(outputsDir)
    ? readdirSync(outputsDir)
        .toSorted()
        .map((name) => join(outputsDir, name))
        .filter((path) => isFile(path) && !METADATA_FILES.has(basename(path)))
        .map((path) => embedFile(path))
    : [];
  let grading: JsonObject | null = null;
  for (const candidate of [
    join(runDir, 'grading.json'),
    join(dirname(runDir), 'grading.json'),
  ]) {
    if (existsSync(candidate)) {
      grading = readObject(candidate) ?? null;
      if (grading) {
        break;
      }
    }
  }
  return { id, prompt, eval_id: evalId, outputs, grading };
}

function findRunsRecursive(
  root: string,
  current: string,
  runs: Array<Run>,
): void {
  if (!isDir(current)) {
    return;
  }
  if (isDir(join(current, 'outputs'))) {
    runs.push(buildRun(root, current));
    return;
  }
  for (const child of readdirSync(current).toSorted()) {
    const path = join(current, child);
    if (isDir(path) && !SKIPPED_DIRS.has(child)) {
      findRunsRecursive(root, path, runs);
    }
  }
}

export function findRuns(workspace: string): Array<Run> {
  const runs: Array<Run> = [];
  findRunsRecursive(workspace, workspace, runs);
  return runs.toSorted((a, b) => {
    const ea = a.eval_id ?? Number.POSITIVE_INFINITY;
    const eb = b.eval_id ?? Number.POSITIVE_INFINITY;
    if (ea !== eb) {
      return ea < eb ? -1 : 1;
    }
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}

export function loadPreviousIteration(
  workspace: string,
): Map<string, Previous> {
  const result = new Map<string, Previous>();
  const feedbackMap = new Map<string, string>();
  const data = readObject(join(workspace, 'feedback.json'));
  if (data && Array.isArray(data.reviews)) {
    for (const review of data.reviews) {
      const r = isJsonObject(review) ? review : undefined;
      if (
        r &&
        typeof r.run_id === 'string' &&
        typeof r.feedback === 'string' &&
        r.feedback.trim()
      ) {
        feedbackMap.set(r.run_id, r.feedback);
      }
    }
  }
  for (const run of findRuns(workspace)) {
    result.set(run.id, {
      feedback: feedbackMap.get(run.id) ?? '',
      outputs: run.outputs,
    });
  }
  for (const [runId, feedback] of feedbackMap) {
    if (!result.has(runId)) {
      result.set(runId, { feedback, outputs: [] });
    }
  }
  return result;
}

export function generateHtml(
  runs: ReadonlyArray<Run>,
  skillName: string,
  previous?: ReadonlyMap<string, Previous>,
  benchmark?: JsonObject,
): string {
  const template = readFileSync(TEMPLATE, 'utf8');
  const previousFeedback: Record<string, string> = {};
  const previousOutputs: Record<string, Array<EmbeddedFile>> = {};
  for (const [runId, data] of previous ?? []) {
    if (data.feedback) {
      previousFeedback[runId] = data.feedback;
    }
    if (data.outputs.length > 0) {
      previousOutputs[runId] = data.outputs;
    }
  }
  const embedded: EmbeddedData = {
    skill_name: skillName,
    runs,
    previous_feedback: previousFeedback,
    previous_outputs: previousOutputs,
  };
  if (benchmark) {
    embedded.benchmark = benchmark;
  }
  const dataJson = JSON.stringify(embedded).replaceAll('</', String.raw`<\/`);
  return template.replace(
    '/*__EMBEDDED_DATA__*/',
    () => `const EMBEDDED_DATA = ${dataJson};`,
  );
}

function killPort(port: number): void {
  const result = spawnSync('lsof', ['-ti', `:${port}`], {
    encoding: 'utf8',
    timeout: 5000,
  });
  if (result.error) {
    if ('code' in result.error && result.error.code === 'ENOENT') {
      process.stderr.write(
        'Note: lsof not found, cannot check if port is in use\n',
      );
    }
    return;
  }
  const pids = result.stdout
    .trim()
    .split('\n')
    .filter((pid) => pid.trim());
  for (const pid of pids) {
    try {
      process.kill(Number(pid.trim()), 'SIGTERM');
    } catch {
      continue;
    }
  }
  if (pids.length > 0) {
    spawnSync('sleep', ['0.5']);
  }
}

function readBenchmark(path: string | undefined): JsonObject | undefined {
  return path ? readObject(path) : undefined;
}

function send(
  response: ServerResponse,
  status: number,
  type: string,
  body: string | Buffer,
): void {
  const content = typeof body === 'string' ? Buffer.from(body, 'utf8') : body;
  response.writeHead(status, {
    'Content-Type': type,
    'Content-Length': content.length,
  });
  response.end(content);
}

export function createReviewServer(options: {
  workspace: string;
  skillName: string;
  feedbackPath: string;
  previous: ReadonlyMap<string, Previous>;
  benchmarkPath?: string | undefined;
}): Server {
  return createServer((request: IncomingMessage, response: ServerResponse) => {
    if (
      request.method === 'GET' &&
      (request.url === '/' || request.url === '/index.html')
    ) {
      const html = generateHtml(
        findRuns(options.workspace),
        options.skillName,
        options.previous,
        readBenchmark(options.benchmarkPath),
      );
      send(response, 200, 'text/html; charset=utf-8', html);
      return;
    }
    if (request.method === 'GET' && request.url === '/api/feedback') {
      const data = existsSync(options.feedbackPath)
        ? readFileSync(options.feedbackPath)
        : Buffer.from('{}');
      send(response, 200, 'application/json', data);
      return;
    }
    if (request.method === 'POST' && request.url === '/api/feedback') {
      const chunks: Array<Buffer> = [];
      request.on('data', (chunk: Buffer) => chunks.push(chunk));
      request.on('end', () => {
        try {
          const data = parseObject(Buffer.concat(chunks).toString('utf8'));
          if (!data || !('reviews' in data)) {
            throw new Error("Expected JSON object with 'reviews' key");
          }
          writeFileSync(
            options.feedbackPath,
            `${JSON.stringify(data, null, 2)}\n`,
          );
          send(response, 200, 'application/json', '{"ok":true}');
        } catch (error) {
          send(
            response,
            500,
            'application/json',
            JSON.stringify({
              error: error instanceof Error ? error.message : String(error),
            }),
          );
        }
      });
      return;
    }
    send(response, 404, 'text/plain', 'Not Found');
  });
}

function listen(server: Server, port: number): Promise<number> {
  return new Promise((resolvePort, reject) => {
    const onError = (error: Error): void => {
      server.off('listening', onListening);
      reject(error);
    };
    const onListening = (): void => {
      server.off('error', onError);
      const address = server.address();
      resolvePort(typeof address === 'object' && address ? address.port : port);
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, '127.0.0.1');
  });
}

const out = (line = ''): boolean => process.stdout.write(`${line}\n`);

const USAGE = `usage: generate-review.ts <workspace> [--port 3117] [--skill-name NAME]
                          [--previous-workspace DIR] [--benchmark FILE] [--static FILE]

Generate and serve the eval review. Feedback auto-saves to <workspace>/feedback.json.`;

async function main(): Promise<void> {
  const { values, positionals } = parseArgs(USAGE, {
    allowPositionals: true,
    options: {
      port: { type: 'string', short: 'p', default: String(DEFAULT_PORT) },
      'skill-name': { type: 'string', short: 'n' },
      'previous-workspace': { type: 'string' },
      benchmark: { type: 'string' },
      static: { type: 'string', short: 's' },
    },
  });
  const workspaceArg = positionals[0];
  if (workspaceArg === undefined) {
    throw new ScriptError(USAGE, 2);
  }
  const workspace = userPath(workspaceArg);
  if (!isDir(workspace)) {
    throw new ScriptError(`${workspace} is not a directory`);
  }
  const runs = findRuns(workspace);
  if (runs.length === 0) {
    throw new ScriptError(`No runs found in ${workspace}`);
  }
  const skillName =
    values['skill-name'] ?? basename(workspace).replace('-workspace', '');
  const feedbackPath = join(workspace, 'feedback.json');
  const previous = values['previous-workspace']
    ? loadPreviousIteration(userPath(values['previous-workspace']))
    : new Map<string, Previous>();
  const benchmarkPath = values.benchmark
    ? userPath(values.benchmark)
    : undefined;

  if (values.static) {
    const html = generateHtml(
      runs,
      skillName,
      previous,
      readBenchmark(benchmarkPath),
    );
    const target = userPath(values.static);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, html);
    process.stdout.write(`\n  Static viewer written to: ${target}\n\n`);
    return;
  }

  let port = Number(values.port);
  killPort(port);
  const server = createReviewServer({
    workspace,
    skillName,
    feedbackPath,
    previous,
    benchmarkPath,
  });
  try {
    port = await listen(server, port);
  } catch {
    port = await listen(server, 0);
  }
  const url = `http://localhost:${port}`;
  out();
  out('  Eval Viewer');
  out('  ─────────────────────────────────');
  out(`  URL:       ${url}`);
  out(`  Workspace: ${workspace}`);
  out(`  Feedback:  ${feedbackPath}`);
  if (previous.size > 0) {
    out(`  Previous:  ${values['previous-workspace']} (${previous.size} runs)`);
  }
  if (benchmarkPath) {
    out(`  Benchmark: ${benchmarkPath}`);
  }
  out();
  out('  Press Ctrl+C to stop.');
  out();
  openInBrowser(url);
  process.on('SIGINT', () => {
    out('\nStopped.');
    server.close();
    process.exit(0);
  });
}

if (process.argv[1] === import.meta.filename) {
  runMain(main);
}
