import { completeSubcommands } from '@devastion/pi-lib';
import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';

import { unavailableReason } from './apply.ts';
import type { Session } from './session.ts';
import { resolveTiers } from './tiers.ts';
import { TIERS, isTier } from './types.ts';

const SUBCOMMANDS = [
  { value: 'status', description: 'Show the active preset and its tiers' },
  { value: 'list', description: 'List the presets' },
  { value: 'main', description: 'Switch only the main model to a tier' },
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
  const { entry } = active;
  const main = entry.preset.tiers[entry.preset.main.tier];
  const actual = ctx.model === undefined ? 'none' : `${ctx.model.provider}/${ctx.model.id}`;
  // Re-resolve so a login since the last apply shows up.
  const fresh = resolveTiers(entry.preset, ctx.modelRegistry).map;
  const tierLines = TIERS.map((tier) => {
    const t = fresh[tier];
    return `  ${tier} → ${t.provider}/${t.model} (${t.available ? 'ok' : (t.reason ?? 'unavailable')})`;
  });
  return [
    `Preset: ${entry.name} (${entry.source})`,
    `Main: ${actual}, thinking ${pi.getThinkingLevel()}`,
    `Configured main: ${entry.preset.main.tier} → ${main.provider}/${main.model}`,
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

function selectsNamedMain(words: readonly string[], session: Session): boolean {
  return (
    session.presets().has('main') &&
    ['main', 'main --session', '--session main'].includes(words.join(' '))
  );
}

export function registerPresetCommand(pi: ExtensionAPI, session: Session): void {
  pi.registerCommand('preset', {
    description: 'Switch presets or the main model: /preset [name|status|list|main] [--session]',
    getArgumentCompletions: (prefix: string) => {
      const match = /^main\s+(?<tier>[^\s]*)$/u.exec(prefix);
      if (match !== null) {
        const items = TIERS.filter((tier) => tier.startsWith(match.groups?.['tier'] ?? '')).map(
          (tier) => ({
            value: `main ${tier}`,
            label: `main ${tier}`,
          }),
        );
        return items.length === 0 ? null : items;
      }
      const names = [...session.presets().values()].map((e) => ({
        value: e.name,
        description: e.preset.description,
      }));
      return completeSubcommands([...names, ...SUBCOMMANDS], prefix);
    },
    handler: async (args, ctx) => {
      const words = args.trim().split(/\s+/u).filter(Boolean);
      const first = words.find((word) => word !== '--session');
      if (first === 'main' && !selectsNamedMain(words, session)) {
        const [, tier, ...extra] = words;
        if (extra.length > 0 || !isTier(tier)) {
          ctx.ui.notify('Usage: /preset main <strong|mid|cheap>', 'error');
        } else {
          await session.switchMain(ctx, tier);
        }
      } else if (first === 'status') {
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
