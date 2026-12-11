import { labelOf, sortedAgents } from './agents';
import { alert } from './log';

let chooser: HSChooser | null = null;

export function chooseAgent(
  onPick: (id: string, alternate: boolean) => void,
): void {
  const sorted = sortedAgents();
  if (sorted.length === 0) {
    alert('No agents');
    return;
  }
  chooser ??= hs.chooser.create();
  chooser.placeholder = 'Return focuses · ⌥Return sends the clipboard';
  chooser.onSelect = (choice) => {
    const id: unknown = choice?.['agentId'];
    if (typeof id === 'string') {
      onPick(id, hs.eventtap.currentModifiers().includes('alt'));
    }
  };
  chooser.setChoices(
    sorted.map((agent) => ({
      text: labelOf(agent),
      subText: [agent.state, agent.wait?.summary, agent.cwd]
        .filter((part) => part !== undefined)
        .join(' · '),
      agentId: agent.id,
    })),
  );
  chooser.show();
}

export function closeChooser(): void {
  chooser?.hide();
  chooser = null;
}
