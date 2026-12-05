import { argv } from 'node:process';

import { isRecord, parseSshStatus, requestSshStatus, SSH_STATUS_EVENT } from '@devastion/pi-lib';
import type { ExtensionAPI, SessionEntry } from '@earendil-works/pi-coding-agent';

function assertInactiveSsh(pi: ExtensionAPI): void {
  const replies: unknown[] = [];
  const unsubscribe = pi.events.on(SSH_STATUS_EVENT, (reply) => {
    replies.push(reply);
  });
  try {
    requestSshStatus(pi.events);
  } finally {
    unsubscribe();
  }
  const sshCommand = pi.getCommands().some(({ name }) => name === 'ssh' || name.startsWith('ssh:'));
  if (replies.length > 0 || sshCommand) {
    const status = parseSshStatus(replies[0]);
    if (replies.length !== 1 || status === undefined) {
      throw new Error('Cannot verify SSH status. Reload Pi or restart in a local session.');
    }
    if (status.active) {
      throw new Error('Disconnect SSH before switching workspaces.');
    }
  }
}

export function assertLocalWorkspace(pi: ExtensionAPI, branch: readonly SessionEntry[]): void {
  const flag = pi.getFlag('ssh');
  const flagSet = flag !== undefined && flag !== false && flag !== '';
  if (flagSet || argv.some((arg) => arg === '--ssh' || arg.startsWith('--ssh='))) {
    throw new Error('Restart Pi without --ssh before switching workspaces.');
  }
  assertInactiveSsh(pi);

  const saved = branch.findLast(
    (entry) => entry.type === 'custom' && entry.customType === 'ssh:target',
  );
  if (saved?.type === 'custom' && (!isRecord(saved.data) || saved.data['target'] !== null)) {
    throw new Error(
      'This branch has a saved or unknown SSH target. Select a local branch before switching workspaces.',
    );
  }
}
