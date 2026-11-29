import type { ExtensionContext } from '@earendil-works/pi-coding-agent';

export type CommandTarget = {
  describe: () => string;
  setEnabled: (enabled: boolean) => void;
  mute: (value: string) => string;
  sendTest: () => Promise<boolean>;
};

const USAGE = 'notify: usage /notify [test | on | off | mute <minutes 0-480>]';
const TEST_SUPPRESSED = 'notify: test suppressed (off, muted or "done" disabled)';

async function runTest(target: CommandTarget): Promise<string> {
  return (await target.sendTest()) ? 'notify: test sent' : TEST_SUPPRESSED;
}

async function reply(args: string, target: CommandTarget): Promise<[string, 'info' | 'warning']> {
  const [sub = '', value = ''] = args.trim().split(/\s+/u);
  switch (sub) {
    case '': {
      return [target.describe(), 'info'];
    }
    case 'on':
    case 'off': {
      target.setEnabled(sub === 'on');
      return [`notify: ${sub} for this session`, 'info'];
    }
    case 'mute': {
      return [target.mute(value), 'info'];
    }
    case 'test': {
      return [await runTest(target), 'info'];
    }
    default: {
      return [USAGE, 'warning'];
    }
  }
}

/** `/notify`, `/notify test`, `/notify on|off`, `/notify mute <minutes>`. */
export async function runCommand(
  args: string,
  ctx: ExtensionContext,
  target: CommandTarget,
): Promise<void> {
  const [message, level] = await reply(args, target);
  ctx.ui.notify(message, level);
}
