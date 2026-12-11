import type { Agent } from './agents';

const FORMAT = [
  '#{pane_id}',
  '#{pane_active}',
  '#{window_active}',
  '#{session_attached}',
  '#{pane_title}',
].join('\t');
const FIELD_COUNT = 5;
const QUERY_TIMEOUT_SECONDS = 1;

interface PaneRow {
  pane: string;
  shown: boolean;
  title: string;
}

interface TmuxAgent extends Agent {
  tmuxPane: string;
  tmuxSocket: string;
  tmuxBin: string;
}

const rowsBySocket = new Map<string, Array<PaneRow>>();
const querying = new Set<string>();

export function isTmuxAgent(agent: Agent): agent is TmuxAgent {
  return (
    agent.tmuxPane !== undefined &&
    agent.tmuxSocket !== undefined &&
    agent.tmuxBin !== undefined
  );
}

function parsePanes(text: string): Array<PaneRow> {
  const rows: Array<PaneRow> = [];
  for (const line of text.split('\n')) {
    const parts = line.split('\t');
    if (parts.length < FIELD_COUNT || !/^%\d+$/.test(parts[0] ?? '')) {
      continue;
    }
    const [pane = '', active, windowActive, attached] = parts;
    rows.push({
      pane,
      shown:
        active === '1' && windowActive === '1' && Number(attached ?? 0) > 0,
      title: parts.slice(FIELD_COUNT - 1).join('\t'),
    });
  }
  return rows;
}

export function paneTitle(agent: TmuxAgent): string | undefined {
  return rowsBySocket
    .get(agent.tmuxSocket)
    ?.find((row) => row.pane === agent.tmuxPane)?.title;
}

export function paneInView(
  agent: TmuxAgent,
  focusedTitle: string | null,
): boolean {
  const row = rowsBySocket
    .get(agent.tmuxSocket)
    ?.find((candidate) => candidate.pane === agent.tmuxPane);
  return (
    row !== undefined &&
    row.shown &&
    focusedTitle !== null &&
    row.title === focusedTitle
  );
}

export function queryServers(watched: Iterable<Agent>, done: () => void): void {
  const servers = new Map<string, TmuxAgent>();
  for (const agent of watched) {
    if (isTmuxAgent(agent)) {
      servers.set(agent.tmuxSocket, agent);
    }
  }
  for (const socket of rowsBySocket.keys()) {
    if (!servers.has(socket)) {
      rowsBySocket.delete(socket);
    }
  }
  for (const [socket, agent] of servers) {
    if (querying.has(socket)) {
      continue;
    }
    querying.add(socket);
    hs.task
      .runAsync(
        agent.tmuxBin,
        ['-S', socket, 'list-panes', '-a', '-F', FORMAT],
        { timeout: QUERY_TIMEOUT_SECONDS },
      )
      .then((result) => {
        rowsBySocket.set(socket, parsePanes(result.stdout));
        done();
      })
      .catch(() => undefined)
      .finally(() => querying.delete(socket));
  }
}

export function forgetServers(): void {
  rowsBySocket.clear();
}

export function switchToPane(agent: TmuxAgent): Promise<boolean> {
  const { tmuxPane: pane, tmuxSocket: socket } = agent;
  return hs.task
    .runAsync(agent.tmuxBin, [
      '-S',
      socket,
      'switch-client',
      '-t',
      pane,
      ';',
      'select-window',
      '-t',
      pane,
      ';',
      'select-pane',
      '-t',
      pane,
    ])
    .then(() => true)
    .catch(() => false);
}

export function sendKeys(
  agent: TmuxAgent,
  keys: ReadonlyArray<string>,
): Promise<boolean> {
  return hs.task
    .runAsync(agent.tmuxBin, [
      '-S',
      agent.tmuxSocket,
      'send-keys',
      '-t',
      agent.tmuxPane,
      ...keys,
    ])
    .then(() => true)
    .catch(() => false);
}

export function pasteIntoPane(
  agent: TmuxAgent,
  file: string,
): Promise<boolean> {
  const buffer = `pi-${agent.pid}`;
  return hs.task
    .runAsync(agent.tmuxBin, [
      '-S',
      agent.tmuxSocket,
      'load-buffer',
      '-b',
      buffer,
      file,
      ';',
      'paste-buffer',
      '-p',
      '-d',
      '-b',
      buffer,
      '-t',
      agent.tmuxPane,
    ])
    .then(() => true)
    .catch(() => false);
}
