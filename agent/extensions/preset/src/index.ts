import { join } from 'node:path';

import { PRESET_REQUEST_EVENT, isRecord } from '@devastion/pi-lib';
import { CONFIG_DIR_NAME, getAgentDir } from '@earendil-works/pi-coding-agent';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import type { KeyId } from '@earendil-works/pi-tui';

import { createTierReader, nodeFs } from './agents.ts';
import { registerPresetCommand } from './commands.ts';
import { loadConfig } from './config.ts';
import { PresetSession } from './session.ts';
import { latestBranchPreset } from './state.ts';
import { applySpawnOverride } from './tiers.ts';

/*
 * Resolved VERIFY items (pi 1.7.0, opensec-pi-subagents 0.20.13):
 * - Auth: `ctx.modelRegistry.hasConfiguredAuth(model)` before, and `pi.setModel() === false` as the
 *   final check. `setModel` is recorded in the session but never changes the settings default.
 * - Mid-run `setModel` is not documented as safe: a preset applied while the agent runs is queued
 *   for `agent_settled`.
 * - Subagent mechanism A (runtime override) does not exist. Mechanism B works only for agents
 *   whose file has no `model:`: the package resolves `agentConfig.model ?? params.model`, so a file
 *   model beats the call's. That is why agent files carry `tier:` instead, and why
 *   `allowModelOverride` must be on in subagents.json. Spawns that are not an `Agent` tool call
 *   (@mentions, RPC, scheduled jobs, workflow agent()) ignore a model and inherit the parent's.
 * - `--model` / `--provider` are read with `pi.getFlag`; whether pi exposes built-in flags there
 *   is unverified, and the worst case is that the preset's main model replaces the CLI one.
 */

const SUBAGENT_TOOL = 'Agent';

/** `preset` switches the main model and, through tiers, the subagent models. */
// oxlint-disable-next-line import/no-default-export -- pi loads an extension through its default export
export default async function preset(pi: ExtensionAPI): Promise<void> {
  const initial = await loadConfig();
  const session = new PresetSession(pi, initial.config);
  const readTier = createTierReader({
    dirs: () => {
      const project = session.projectDir();
      const global = join(getAgentDir(), 'agents');
      return project === undefined ? [global] : [join(project, CONFIG_DIR_NAME, 'agents'), global];
    },
    aliases: () => session.config().agentTierAliases,
    fs: nodeFs,
  });

  pi.registerFlag('preset', { description: 'Start with this preset', type: 'string' });

  pi.on('session_start', async (event, ctx) => {
    await session.startup(ctx, event.reason);
  });

  pi.on('session_tree', async (_event, ctx) => {
    session.confirmedFromBranch(ctx);
    const name = latestBranchPreset(ctx.sessionManager.getBranch());
    if (name !== undefined && name !== session.active()?.entry.name) {
      await session.activate(ctx, name, { persist: false, record: false, keepMainModel: false });
    }
  });

  pi.on('agent_settled', async (_event, ctx) => {
    await session.settled(ctx);
  });

  pi.on('before_agent_start', (event) => {
    const instructions = session.active()?.entry.preset.instructions;
    return instructions === undefined
      ? undefined
      : { systemPrompt: `${event.systemPrompt}\n\n${instructions}` };
  });

  pi.on('tool_call', async (event) => {
    const active = session.active();
    if (active === undefined || event.toolName !== SUBAGENT_TOOL || !isRecord(event.input)) {
      return;
    }
    const type = event.input['subagent_type'];
    const tier = typeof type === 'string' ? await readTier(type) : undefined;
    if (tier !== undefined) {
      applySpawnOverride(event.input, tier, active.tiers);
    }
  });

  pi.events.on(PRESET_REQUEST_EVENT, () => {
    session.publish();
  });

  registerPresetCommand(pi, session);

  // oxlint-disable-next-line no-unsafe-type-assertion -- the key comes from the user's preset.json; pi rejects an invalid one when it registers
  pi.registerShortcut(session.config().shortcut as KeyId, {
    description: 'Cycle presets',
    handler: async (ctx) => {
      const names = [...session.presets().keys()];
      const next = names[(names.indexOf(session.active()?.entry.name ?? '') + 1) % names.length];
      if (next !== undefined) {
        await session.activate(ctx, next, { persist: true, record: true, keepMainModel: false });
      }
    },
  });
}
