import { agents, basename, mostRecentlyHeard } from './agents';
import type { Agent } from './agents';
import { restoreClipboard, snapshotClipboard, waitUntil } from './clipboard';
import { alert, error } from './log';
import { isTmuxAgent, pasteIntoPane } from './tmux';
import { focusAgent, isFocusedAgent, isInView } from './windows';

const PASTE_DELAY_SECONDS = 0.3;
const FOCUS_TIMEOUT_SECONDS = 1;

function target(): Agent | undefined {
  return (
    [...agents.values()].find((agent) => isInView(agent)) ?? mostRecentlyHeard()
  );
}

function pasteWithKeyboard(text: string): void {
  const saved = snapshotClipboard();
  hs.pasteboard.writeString(text);
  hs.timer.doAfter(PASTE_DELAY_SECONDS, () => {
    hs.eventtap.keyStroke(['cmd'], 'v');
    hs.timer.doAfter(PASTE_DELAY_SECONDS, () => {
      restoreClipboard(saved);
    });
  });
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

export async function deliverText(text: string, label: string): Promise<void> {
  if (text.trim() === '') {
    alert(`Nothing to send: the ${label} is empty`);
    return;
  }
  const agent = target();
  if (agent === undefined) {
    alert('No agent to send to');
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
  if (!(await waitUntil(FOCUS_TIMEOUT_SECONDS, () => isFocusedAgent(agent)))) {
    alert(`Could not bring ${name} forward: not sending the ${label}`);
    return;
  }
  pasteWithKeyboard(text);
  alert(`Sent the ${label} to ${name}`);
}
