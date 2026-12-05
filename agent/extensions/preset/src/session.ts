import { join } from 'node:path';

import { PRESET_CHANGED_EVENT, describeError, emitMetric } from '@devastion/pi-lib';
import type { PresetChangedV1 } from '@devastion/pi-lib';
import { agentConfigPath } from '@devastion/pi-lib/config';
import { CONFIG_DIR_NAME } from '@earendil-works/pi-coding-agent';
import type {
  ExtensionAPI,
  ExtensionContext,
  ModelRegistry,
} from '@earendil-works/pi-coding-agent';

import { applyPreset, noCredentials } from './apply.ts';
import type { ApplyDeps, ApplyReport } from './apply.ts';
import { loadConfig } from './config.ts';
import type { PresetConfig } from './config.ts';
import { loadPresets } from './load.ts';
import type { LoadedPresets } from './load.ts';
import { STATE_ENTRY, confirmedOnBranch, resolveStartup, writeStateFile } from './state.ts';
import { resolveTier } from './tiers.ts';
import type { PresetEntry, Tier, TierMap } from './types.ts';

const STATUS_KEY = 'preset';

type PiModel = NonNullable<ReturnType<ModelRegistry['find']>>;

export type Active = { readonly entry: PresetEntry; readonly tiers: TierMap };

export type ApplyMode = {
  /** Keep the choice as the default for new sessions. */
  readonly persist: boolean;
  /** Write a `preset:state` entry (not when restoring one that is already on the branch). */
  readonly record: boolean;
  /** The user named a model on the command line: leave the main model and thinking alone. */
  readonly keepMainModel: boolean;
};

export type Session = {
  readonly config: () => PresetConfig;
  readonly presets: () => LoadedPresets['presets'];
  readonly active: () => Active | undefined;
  /** Directory whose `.pi/agents` may hold project agents; set only for a trusted project. */
  readonly projectDir: () => string | undefined;
  readonly reload: (ctx: ExtensionContext) => Promise<void>;
  readonly activate: (ctx: ExtensionContext, name: string, mode: ApplyMode) => Promise<boolean>;
  readonly switchMain: (ctx: ExtensionContext, tier: Tier) => Promise<void>;
  readonly startup: (ctx: ExtensionContext, reason: string) => Promise<void>;
  readonly publish: () => void;
  readonly settled: (ctx: ExtensionContext) => Promise<void>;
  readonly confirmedFromBranch: (ctx: ExtensionContext) => void;
};

async function confirmWith(
  ctx: ExtensionContext,
  title: string,
  message: string,
): Promise<boolean> {
  // Without a UI nobody can accept the risk, so the answer is no.
  if (!ctx.hasUI) {
    return false;
  }
  const answer = await ctx.ui.confirm(title, message);
  return answer;
}

function applyDeps(pi: ExtensionAPI, ctx: ExtensionContext): ApplyDeps<PiModel> {
  return {
    registry: ctx.modelRegistry,
    setModel: async (model) => {
      const ok = await pi.setModel(model);
      return ok;
    },
    setThinkingLevel: (level) => {
      pi.setThinkingLevel(level);
    },
    confirm: async (title, message) => {
      const answer = await confirmWith(ctx, title, message);
      return answer;
    },
  };
}

function changedPayload(active: Active): PresetChangedV1 {
  const { entry, tiers } = active;
  const main = tiers[entry.preset.main.tier];
  function pick(tier: keyof TierMap): PresetChangedV1['tiers']['strong'] {
    const { provider, model, available } = tiers[tier];
    return { provider, model, available };
  }
  return {
    name: entry.name,
    main: { provider: main.provider, model: main.model },
    tiers: { strong: pick('strong'), mid: pick('mid'), cheap: pick('cheap') },
  };
}

async function save(ctx: ExtensionContext, name: string): Promise<void> {
  try {
    await writeStateFile(name);
  } catch (error: unknown) {
    ctx.ui.notify(`preset: cannot save the default (${describeError(error)})`, 'warning');
  }
}

function announce(
  ctx: ExtensionContext,
  name: string,
  report: Extract<ApplyReport, { kind: 'applied' }>,
): void {
  const extra =
    report.unavailable.length === 0
      ? ''
      : `; tiers unavailable: ${report.unavailable.join(', ')}; subagents using them keep their own model`;
  ctx.ui.notify(`Preset ${name}: ${report.main.provider}/${report.main.model}${extra}`, 'info');
}

/** All session state of the extension: loaded presets, the active one, a queued one. */
export class PresetSession implements Session {
  private currentConfig: PresetConfig;
  private loaded: LoadedPresets = { presets: new Map(), warnings: [] };
  private current: Active | undefined;
  private pending: { readonly name: string; readonly persist: boolean } | undefined;
  private confirmed: ReadonlySet<string> = new Set();
  private trustedDir: string | undefined;
  private readonly pi: ExtensionAPI;

  public constructor(pi: ExtensionAPI, config: PresetConfig) {
    this.pi = pi;
    this.currentConfig = config;
  }

  public config(): PresetConfig {
    return this.currentConfig;
  }

  public presets(): LoadedPresets['presets'] {
    return this.loaded.presets;
  }

  public active(): Active | undefined {
    return this.current;
  }

  public projectDir(): string | undefined {
    return this.trustedDir;
  }

  public publish(): void {
    if (this.current !== undefined) {
      this.pi.events.emit(PRESET_CHANGED_EVENT, changedPayload(this.current));
    }
  }

  public async reload(ctx: ExtensionContext): Promise<void> {
    const configResult = await loadConfig();
    this.currentConfig = configResult.config;
    this.trustedDir = ctx.isProjectTrusted() ? ctx.cwd : undefined;
    this.loaded = await loadPresets({
      globalPath: agentConfigPath('presets.json'),
      projectPath:
        this.trustedDir === undefined
          ? undefined
          : join(this.trustedDir, CONFIG_DIR_NAME, 'presets.json'),
    });
    for (const warning of [...configResult.warnings, ...this.loaded.warnings]) {
      ctx.ui.notify(warning, 'warning');
    }
  }

  public confirmedFromBranch(ctx: ExtensionContext): void {
    this.confirmed = confirmedOnBranch(ctx.sessionManager.getBranch());
  }

  public async activate(ctx: ExtensionContext, name: string, mode: ApplyMode): Promise<boolean> {
    const entry = this.loaded.presets.get(name);
    if (entry === undefined) {
      const names = [...this.loaded.presets.keys()].join(', ') || 'none defined';
      ctx.ui.notify(`Unknown preset "${name}". Available: ${names}`, 'error');
      return false;
    }
    if (!ctx.isIdle()) {
      this.pending = { name, persist: mode.persist };
      ctx.ui.notify(`Preset ${name} applies when this run ends`, 'info');
      return false;
    }
    const report = await applyPreset(applyDeps(this.pi, ctx), entry, {
      confirmed: this.confirmed.has(name),
      keepMainModel: mode.keepMainModel,
    });
    if (report.kind === 'declined') {
      ctx.ui.notify(`Preset ${name} not applied`, 'info');
      return false;
    }
    if (report.kind === 'refused') {
      ctx.ui.notify(report.reason, 'error');
      return false;
    }
    await this.commit(ctx, { entry, tiers: report.tiers }, report, mode);
    return true;
  }

  public async switchMain(ctx: ExtensionContext, tier: Tier): Promise<void> {
    if (!ctx.isIdle()) {
      ctx.ui.notify('Cannot switch the main model while the agent is running', 'warning');
      return;
    }
    if (this.current === undefined) {
      ctx.ui.notify('No preset active.', 'warning');
      return;
    }
    const { resolved, model } = resolveTier(
      this.current.entry.preset.tiers[tier],
      ctx.modelRegistry,
    );
    if (model === undefined) {
      ctx.ui.notify(`${resolved.provider}/${resolved.model} is not registered`, 'error');
      return;
    }
    if (!resolved.available) {
      ctx.ui.notify(noCredentials(resolved.provider), 'error');
      return;
    }
    const thinking = this.pi.getThinkingLevel();
    if (!(await this.pi.setModel(model))) {
      ctx.ui.notify(noCredentials(resolved.provider), 'error');
      return;
    }
    this.pi.setThinkingLevel(thinking);
    ctx.ui.notify(`Main model: ${resolved.provider}/${resolved.model}`, 'info');
  }

  private async commit(
    ctx: ExtensionContext,
    active: Active,
    report: Extract<ApplyReport, { kind: 'applied' }>,
    mode: ApplyMode,
  ): Promise<void> {
    const { name } = active.entry;
    this.current = active;
    this.confirmed = new Set([...this.confirmed, name]);
    if (mode.record) {
      this.pi.appendEntry(STATE_ENTRY, { name });
    }
    if (mode.persist) {
      await save(ctx, name);
    }
    ctx.ui.setStatus(STATUS_KEY, name);
    this.publish();
    emitMetric(this.pi.events, 'preset', 'apply', { name, provider: report.main.provider });
    announce(ctx, name, report);
  }

  public async startup(ctx: ExtensionContext, reason: string): Promise<void> {
    await this.reload(ctx);
    this.confirmedFromBranch(ctx);
    const first = reason === 'startup';
    const target = await resolveStartup({
      flag: first ? this.pi.getFlag('preset') : undefined,
      branch: ctx.sessionManager.getBranch(),
    });
    if (target !== undefined) {
      // `--model` / `--provider` beat the preset's main model; the tiers still come from the preset.
      const cliModel =
        first && ['model', 'provider'].some((flag) => typeof this.pi.getFlag(flag) === 'string');
      await this.activate(ctx, target.name, {
        persist: false,
        record: target.source !== 'branch',
        keepMainModel: cliModel,
      });
    }
  }

  public async settled(ctx: ExtensionContext): Promise<void> {
    const next = this.pending;
    this.pending = undefined;
    if (next !== undefined) {
      await this.activate(ctx, next.name, {
        persist: next.persist,
        record: true,
        keepMainModel: false,
      });
    }
  }
}
