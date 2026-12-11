import { agents, basename } from './agents';
import type { Agent } from './agents';
import { restoreClipboard, snapshotClipboard, waitUntil } from './clipboard';
import { alert, error } from './log';
import { isTmuxAgent, pasteIntoPane, sendKeys } from './tmux';
import { keyboardReady } from './permissions';
import { focusAgent, isFocusedAgent, isInView } from './windows';

const PASTE_DELAY_SECONDS = 0.3;
const FOCUS_TIMEOUT_SECONDS = 1;

function target(): Agent | undefined {
  const terminal = [...agents.values()].filter(
    (agent) => agent.source !== 'pilot',
  );
  return (
    terminal.find((agent) => isInView(agent)) ??
    terminal.toSorted((a, b) => b.heardAt - a.heardAt).at(0)
  );
}

export type AgentKey = 'Enter' | 'Escape';

const KEY_NAMES: Record<AgentKey, string> = {
  Enter: 'return',
  Escape: 'escape',
};

function pasteWithKeyboard(text: string, submit: boolean): void {
  const saved = snapshotClipboard();
  hs.pasteboard.writeString(text);
  hs.timer.doAfter(PASTE_DELAY_SECONDS, () => {
    hs.eventtap.keyStroke(['cmd'], 'v');
    if (submit) {
      hs.timer.doAfter(PASTE_DELAY_SECONDS, () => {
        hs.eventtap.keyStroke([], KEY_NAMES.Enter);
      });
    }
    hs.timer.doAfter(PASTE_DELAY_SECONDS, () => {
      restoreClipboard(saved);
    });
  });
}

async function focusedOrRefuse(agent: Agent, label: string): Promise<boolean> {
  if (await waitUntil(FOCUS_TIMEOUT_SECONDS, () => isFocusedAgent(agent))) {
    return true;
  }
  alert(
    `Could not bring ${basename(agent.cwd)} forward: not sending the ${label}`,
  );
  return false;
}

async function pasteIntoTmux(agent: Agent, text: string): Promise<boolean> {
  if (!isTmuxAgent(agent)) {
    return false;
  }
  const file = `${hs.fs.tempDirectory()}/pi-send-${Date.now()}.txt`;
  if (!hs.fs.write(file, text)) {
    return false;
  }
  try {
    return await pasteIntoPane(agent, file);
  } finally {
    hs.fs.deletePath(file);
  }
}

export async function deliverText(
  text: string,
  label: string,
  chosen?: Agent,
): Promise<void> {
  if (text.trim() === '') {
    alert(`Nothing to send: the ${label} is empty`);
    return;
  }
  const agent = chosen ?? target();
  if (agent === undefined) {
    alert('No agent to send to');
    return;
  }
  if (agent.source === 'pilot') {
    alert('PiPilot projects have no terminal to send to');
    return;
  }
  const name = basename(agent.cwd);
  if (agent.state === 'working' || agent.state === 'waiting') {
    alert(`${name} is ${agent.state}: not sending the ${label}`);
    return;
  }
  focusAgent(agent);
  if (isTmuxAgent(agent)) {
    if (await pasteIntoTmux(agent, text)) {
      alert(`Sent the ${label} to ${name}`);
    } else {
      error(`tmux paste into ${agent.tmuxPane} failed`);
      alert(`Could not send the ${label} to ${name}`);
    }
    return;
  }
  if (!(await focusedOrRefuse(agent, label)) || !keyboardReady()) {
    return;
  }
  pasteWithKeyboard(text, false);
  alert(`Sent the ${label} to ${name}`);
}

export async function deliverReply(agent: Agent, text: string): Promise<void> {
  if (text.trim() === '') {
    alert('Nothing to send: the reply is empty');
    return;
  }
  const name = basename(agent.cwd);
  focusAgent(agent);
  if (isTmuxAgent(agent)) {
    const sent =
      (await pasteIntoTmux(agent, text)) && (await sendKeys(agent, ['Enter']));
    if (!sent) {
      error(`tmux reply into ${agent.tmuxPane} failed`);
    }
    alert(
      sent
        ? `Sent the reply to ${name}`
        : `Could not send the reply to ${name}`,
    );
    return;
  }
  if (!(await focusedOrRefuse(agent, 'reply')) || !keyboardReady()) {
    return;
  }
  pasteWithKeyboard(text, true);
  alert(`Sent the reply to ${name}`);
}

export async function deliverKey(agent: Agent, key: AgentKey): Promise<void> {
  const name = basename(agent.cwd);
  focusAgent(agent);
  if (isTmuxAgent(agent)) {
    if (!(await sendKeys(agent, [key]))) {
      error(`tmux ${key} into ${agent.tmuxPane} failed`);
      alert(`Could not answer ${name}`);
    }
    return;
  }
  if (!(await focusedOrRefuse(agent, 'answer')) || !keyboardReady()) {
    return;
  }
  hs.eventtap.keyStroke([], KEY_NAMES[key]);
}
