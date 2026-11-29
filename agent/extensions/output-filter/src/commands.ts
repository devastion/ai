/* oxlint-disable eslint/no-param-reassign -- the session state is a mutable holder that the command updates */
import { completeSubcommands } from '@devastion/pi-lib';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

import type { State } from './state.ts';

const TOP_PATTERNS = 5;
const SUBCOMMANDS = [
  { value: 'on', description: 'Enable output filtering for this session' },
  { value: 'off', description: 'Disable output filtering for this session' },
] as const;

function stateLabel(state: State): string {
  if (state.override !== undefined) {
    return `${state.override} (session)`;
  }
  return state.config.enabled ? 'on' : 'off (config)';
}

function describeState(state: State): string {
  const top = [...state.hits]
    .toSorted((a, b) => b[1] - a[1])
    .slice(0, TOP_PATTERNS)
    .map(([source, count]) => `  ${String(count)} × ${source}`);
  return [
    `output-filter: ${stateLabel(state)}`,
    `removed this session: ${String(state.lines)} lines, ${String(state.chars)} characters`,
    'top noise patterns:',
    ...(top.length === 0 ? ['  none'] : top),
  ].join('\n');
}

export function registerOutputFilterCommand(pi: ExtensionAPI, state: State): void {
  pi.registerCommand('output-filter', {
    description: 'Show output-filter statistics; subcommands: on, off',
    getArgumentCompletions: (prefix) => completeSubcommands(SUBCOMMANDS, prefix),
    // oxlint-disable-next-line typescript/require-await -- pi's handler type returns a promise
    handler: async (args, ctx) => {
      const sub = args.trim();
      if (sub === 'on' || sub === 'off') {
        state.override = sub;
        ctx.ui.notify(`output-filter ${sub} for this session`, 'info');
      } else if (sub === '') {
        ctx.ui.notify(describeState(state), 'info');
      } else {
        ctx.ui.notify('usage: /output-filter [on|off]', 'warning');
      }
    },
  });
}
