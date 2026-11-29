import { completeSubcommands } from '@devastion/pi-lib';
import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';

import { unavailableReason } from './apply.ts';
import type { Session } from './session.ts';
import { resolveTiers } from './tiers.ts';
import { TIERS } from './types.ts';

const SUBCOMMANDS = [
  { value: 'status', description: 'Show the active preset and its tiers' },
  { value: 'list', description: 'List the presets' },
] as const;

function listLines(session: Session, ctx: ExtensionContext): string[] {
  return [...session.presets().values()].map((entry) => {
    const main = entry.preset.tiers[entry.preset.main.tier];
    const problem = unavailableReason(entry, ctx.modelRegistry);
    let tail = '';
    if (session.active()?.entry.name === entry.name) {
      tail = ' [active]';
    } else if (problem !== undefined) {
      tail = ` [unavailable: ${problem}]`;
    }
    return `${entry.name} — ${entry.preset.description} (${main.provider}/${main.model})${tail}`;
  });
}

function statusText(session: Session, pi: ExtensionAPI, ctx: ExtensionContext): string {
  const active = session.active();
  if (active === undefined) {
    return 'No preset active.';
  }
  const { entry, tiers } = active;
  const main = tiers[entry.preset.main.tier];
  // Re-resolve so a login since the last apply shows up.
  const fresh = resolveTiers(entry.preset, ctx.modelRegistry).map;
  const tierLines = TIERS.map((tier) => {
    const t = fresh[tier];
    return `  ${tier} → ${t.provider}/${t.model} (${t.available ? 'ok' : (t.reason ?? 'unavailable')})`;
  });
  return [
    `Preset: ${entry.name} (${entry.source})`,
    `Main: ${main.provider}/${main.model}, thinking ${pi.getThinkingLevel()}`,
    ...tierLines,
    'Subagents: tier overrides on Agent tool calls (mechanism B); @mentions, schedules, RPC and workflows inherit the parent model',
  ].join('\n');
}

async function select(session: Session, ctx: ExtensionContext): Promise<string | undefined> {
  const names = [...session.presets().keys()];
  if (names.length === 0) {
    ctx.ui.notify('No presets defined', 'warning');
    return undefined;
  }
  const lines = listLines(session, ctx);
  const choice = await ctx.ui.select('Preset', lines);
  return choice === undefined ? undefined : names[lines.indexOf(choice)];
}

export function registerPresetCommand(pi: ExtensionAPI, session: Session): void {
  pi.registerCommand('preset', {
    description: 'Switch the model provider: /preset [name|status|list] [--session]',
    getArgumentCompletions: (prefix: string) => {
      const names = [...session.presets().values()].map((e) => ({
        value: e.name,
        description: e.preset.description,
      }));
      return completeSubcommands([...names, ...SUBCOMMANDS], prefix);
    },
    handler: async (args, ctx) => {
      const words = args.trim().split(/\s+/u).filter(Boolean);
      const first = words.find((word) => word !== '--session');
      if (first === 'status') {
        ctx.ui.notify(statusText(session, pi, ctx), 'info');
      } else if (first === 'list') {
        ctx.ui.notify(listLines(session, ctx).join('\n') || 'No presets defined', 'info');
      } else {
        const name = first ?? (await select(session, ctx));
        if (name !== undefined) {
          await session.activate(ctx, name, {
            persist: !words.includes('--session'),
            record: true,
            keepMainModel: false,
          });
        }
      }
    },
  });
}
