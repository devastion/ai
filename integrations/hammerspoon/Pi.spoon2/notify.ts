import { labelOf } from './agents';
import type { Agent } from './agents';
import type { AgentKey } from './deliver';
import { isLocked } from './power';
import { featureOn, settings } from './settings';
import { isInView } from './windows';

export interface NotifyHandlers {
  focus: (id: string) => void;
  reply: (agent: Agent, text: string) => void;
  answer: (agent: Agent, key: AgentKey) => void;
}

const shown = new Map<string, HSNotification>();
const BODIES = { waiting: 'Waiting for you', done: 'Turn finished' } as const;
const SECOND_MS = 1000;

function actionsOf(agent: Agent): Array<HSNotificationAction> {
  const mode = settings().notifyActions;
  if (mode === 'none') {
    return [];
  }
  if (agent.state === 'done' || agent.wait?.kind === 'input') {
    return [
      {
        identifier: 'reply',
        title: 'Reply',
        textInput: true,
        textInputPlaceholder: 'Reply to the agent',
      },
    ];
  }
  if (mode === 'all' && agent.wait?.kind === 'confirm') {
    return [
      { identifier: 'approve', title: 'Approve' },
      { identifier: 'deny', title: 'Deny', destructive: true },
    ];
  }
  return [];
}

function bodyOf(agent: Agent): string {
  if (agent.state === 'waiting') {
    return agent.wait?.summary ?? BODIES.waiting;
  }
  return agent.last ?? BODIES.done;
}

export function withdraw(id: string): void {
  shown.get(id)?.withdraw();
  shown.delete(id);
}

export function withdrawAll(): void {
  for (const id of shown.keys()) {
    withdraw(id);
  }
}

export function withdrawResolved(agents: ReadonlyMap<string, Agent>): void {
  for (const id of shown.keys()) {
    const agent = agents.get(id);
    if (
      agent === undefined ||
      (agent.state !== 'waiting' && agent.state !== 'done') ||
      isInView(agent)
    ) {
      withdraw(id);
    }
  }
}

export function notifyEntered(
  agent: Agent,
  previous: Agent | undefined,
  handlers: NotifyHandlers,
): void {
  if (
    !featureOn('notify') ||
    agent.source === 'pilot' ||
    (agent.state !== 'waiting' && agent.state !== 'done') ||
    isInView(agent)
  ) {
    return;
  }
  const turnMs = agent.at - (previous?.since ?? agent.at);
  if (
    agent.state === 'done' &&
    turnMs < settings().notifyMinSeconds * SECOND_MS
  ) {
    return;
  }
  withdraw(agent.id);
  const notification = hs.notify.create({
    title: labelOf(agent),
    body: bodyOf(agent),
    threadIdentifier: `agent-${agent.id}`,
    actions: actionsOf(agent),
    interruptionLevel: isLocked() ? 'timeSensitive' : 'active',
    callback: (response) => {
      switch (response.actionIdentifier) {
        case 'reply':
          handlers.reply(agent, response.userText ?? '');
          break;
        case 'approve':
          handlers.answer(agent, 'Enter');
          break;
        case 'deny':
          handlers.answer(agent, 'Escape');
          break;
        default:
          handlers.focus(agent.id);
      }
    },
  });
  if (notification !== null) {
    notification.send();
    shown.set(agent.id, notification);
  }
  if (
    agent.state === 'waiting' &&
    settings().announceWhenLocked &&
    isLocked()
  ) {
    void hs.speech.announce(`${labelOf(agent)} is waiting`);
  }
}
