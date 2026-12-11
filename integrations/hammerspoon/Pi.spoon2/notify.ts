import { labelOf } from './agents';
import type { Agent } from './agents';
import { featureOn, settings } from './settings';
import { isInView } from './windows';

const shown = new Map<string, HSNotification>();
const BODIES = { waiting: 'Waiting for you', done: 'Turn finished' } as const;
const SECOND_MS = 1000;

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
  onClick: (id: string) => void,
): void {
  if (
    !featureOn('notify') ||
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
    callback: () => onClick(agent.id),
  });
  if (notification !== null) {
    notification.send();
    shown.set(agent.id, notification);
  }
}
