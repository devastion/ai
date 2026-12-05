/* oxlint-disable eslint/max-lines -- session and reload ownership is kept with the event handlers */
import { basename } from 'node:path';

import type {
  ExtensionAPI,
  ExtensionContext,
  RegisteredMcpServer,
} from '@earendil-works/pi-coding-agent';

import type { ConfigResult } from './config.ts';
import { createFooter } from './footer.ts';
import { mergeRateLimits } from './ratelimit.ts';
import { startRateTicker } from './ratetick.ts';
import { Repo } from './repo.ts';
import type { Closable } from './repo.ts';
import { Store } from './store.ts';
import { branchUsage, contextInfo, projectSkillPath, skillsRead } from './usage.ts';

/** Seams for I/O that tests replace. */
export type Deps = {
  readonly loadConfig: () => Promise<ConfigResult>;
  readonly watchHead: (gitDir: string, onChange: () => void) => Closable;
  readonly gitDirIdentity: (gitDir: string) => Promise<string | undefined>;
  readonly home: () => string;
};

const TICK_MS = 1000;
const MUTATING_TOOLS = new Set(['bash', 'powershell', 'write', 'edit']);

/** The thinking level type comes from a package that is not installed here, so it is read as unknown. */
function levelText(level: unknown): string {
  return typeof level === 'string' ? level : 'off';
}

/**
 * VERIFIED (1.7.0 `RegisteredMcpServer`): `{ name, config, extensionPath }`. The registry holds
 * registered servers only; pi exposes no connection state, so "connected" means registered and
 * not `enabled: false`. Servers that `mcp.json` defines are not in this list.
 */
export function countMcpServers(servers: readonly RegisteredMcpServer[]): number {
  return servers.filter((server) => server.config.enabled !== false).length;
}

function warnConfig(ctx: ExtensionContext, result: ConfigResult): void {
  for (const warning of result.warnings) {
    ctx.ui.notify(warning, 'warning');
  }
}

type ModelLike = { name: string; id: string; provider: string };

/** VERIFIED (1.7.0 `Model`): `name` is the display name; fall back to `id` when it is empty. */
function modelState(model: ModelLike | undefined): { name: string; provider: string } | undefined {
  return model === undefined
    ? undefined
    : { name: model.name === '' ? model.id : model.name, provider: model.provider };
}

/** Owns the config, the stopwatch timer and the state that the event handlers share. */
export class Controller {
  public readonly store = new Store();
  private readonly pi: ExtensionAPI;
  private readonly deps: Deps;
  private repo: Repo | undefined;
  private pending = Promise.resolve();
  private active = false;
  private cwd = '';
  private readonly observedSkillReads = new Set<string>();
  private ticker: NodeJS.Timeout | undefined;
  private usageTimer: NodeJS.Timeout | undefined;
  private rateTicker: NodeJS.Timeout | undefined;

  public constructor(pi: ExtensionAPI, deps: Deps) {
    this.pi = pi;
    this.deps = deps;
  }

  public async start(ctx: ExtensionContext): Promise<void> {
    this.stop();
    if (ctx.mode !== 'tui') {
      return;
    }
    const repo = this.createRepo(ctx);
    this.repo = repo;
    await this.track(this.initialise(ctx, repo));
  }

  private async initialise(ctx: ExtensionContext, repo: Repo): Promise<void> {
    const result = await this.deps.loadConfig();
    if (this.repo !== repo) {
      return;
    }
    this.cwd = ctx.cwd;
    this.active = true;
    this.store.reset({ cwd: ctx.cwd, home: this.deps.home(), config: result.config });
    warnConfig(ctx, result);
    this.installFooter(ctx);
    this.syncSession(ctx);
    this.syncMcp(ctx, this.pi.getMcpServers());
    await repo.setup(ctx.cwd);
    if (this.repo !== repo) {
      return;
    }
    this.rebuildSkills(ctx);
    repo.refreshNow();
    this.rateTicker = startRateTicker(this.store, () => this.ticker !== undefined);
  }

  public stop(): void {
    this.pending = Promise.resolve();
    this.active = false;
    this.observedSkillReads.clear();
    clearInterval(this.ticker);
    clearTimeout(this.usageTimer);
    clearInterval(this.rateTicker);
    this.ticker = undefined;
    this.usageTimer = undefined;
    this.rateTicker = undefined;
    this.repo?.stop();
    this.repo = undefined;
  }

  /** `/statusline reload`: reload the config and rediscover the repository before refreshing. */
  public async reload(ctx: ExtensionContext): Promise<void> {
    const { repo, pending } = this;
    if (repo === undefined || ctx.mode !== 'tui') {
      ctx.ui.notify('statusline: active in the TUI only', 'info');
      return;
    }
    await this.track(this.reloadAfter(pending, ctx, repo));
  }

  private async reloadAfter(
    pending: Promise<void>,
    ctx: ExtensionContext,
    repo: Repo,
  ): Promise<void> {
    await pending;
    if (this.repo !== repo || !this.active) {
      return;
    }
    const result = await this.deps.loadConfig();
    if (this.repo !== repo) {
      return;
    }
    this.store.update({ config: result.config });
    warnConfig(ctx, result);
    await repo.setup(ctx.cwd);
    if (this.repo !== repo) {
      return;
    }
    this.rebuildSkills(ctx);
    repo.refreshNow();
    const warnings = result.warnings.length;
    ctx.ui.notify(
      warnings === 0
        ? 'statusline: config reloaded'
        : `statusline: config reloaded with ${String(warnings)} warning(s)`,
      'info',
    );
  }

  private track(work: Promise<void>): Promise<void> {
    // The caller observes failures; a failed operation must not poison the session queue.
    // oxlint-disable-next-line promise/prefer-await-to-then -- keep an independent queue tail
    this.pending = work.catch(() => {
      // Only the queue continues after a failure.
    });
    return work;
  }

  public onModelSelect(model: ModelLike, ctx: ExtensionContext): void {
    if (this.active) {
      this.store.update({ model: modelState(model) });
      this.refreshUsage(ctx);
    }
  }

  public onThinking(level: unknown): void {
    if (this.active) {
      this.store.update({ thinking: levelText(level) });
    }
  }

  public onSessionName(name: string | undefined): void {
    if (this.active) {
      this.store.update({ sessionName: name });
    }
  }

  /** The session persists a message after the handlers ran, so read the branch one tick later. */
  public onMessageEnd(ctx: ExtensionContext): void {
    if (this.active) {
      clearTimeout(this.usageTimer);
      this.usageTimer = setTimeout(() => {
        this.refreshUsage(ctx);
      }, 0);
    }
  }

  public onBranchChange(ctx: ExtensionContext): void {
    if (this.active) {
      this.observedSkillReads.clear();
      this.refreshUsage(ctx);
      this.rebuildSkills(ctx);
    }
  }

  public onAgentStart(): void {
    if (!this.active) {
      return;
    }
    clearInterval(this.ticker);
    this.store.update({ run: { startedAt: Date.now(), endedAt: undefined } });
    this.ticker = setInterval(() => {
      this.store.notify();
    }, TICK_MS);
    this.ticker.unref();
  }

  public onAgentSettled(): void {
    if (!this.active) {
      return;
    }
    clearInterval(this.ticker);
    this.ticker = undefined;
    const { run } = this.store.state;
    if (run !== undefined) {
      this.store.update({ run: { ...run, endedAt: Date.now() } });
    }
    this.repo?.refreshNow();
  }

  public onToolResult(event: {
    toolName: string;
    isError: boolean;
    input: Record<string, unknown>;
  }): void {
    if (!this.active) {
      return;
    }
    if (MUTATING_TOOLS.has(event.toolName)) {
      this.repo?.request();
    }
    const raw = event.input['path'];
    if (event.toolName === 'read' && !event.isError && typeof raw === 'string') {
      this.addSkill(raw);
    }
  }

  public onProviderResponse(headers: Record<string, string>, ctx: ExtensionContext): void {
    const provider = ctx.model?.provider;
    if (!this.active || provider === undefined) {
      return;
    }
    const { rateLimits } = this.store.state;
    const previous = rateLimits.get(provider) ?? [];
    const windows = mergeRateLimits(provider, headers, previous, Date.now());
    if (windows !== previous) {
      this.store.update({ rateLimits: new Map(rateLimits).set(provider, windows) });
    }
  }

  public syncMcp(ctx: ExtensionContext, servers: readonly RegisteredMcpServer[]): void {
    if (this.active) {
      const count = countMcpServers(servers);
      ctx.ui.setStatus('mcp', count > 0 ? `⬡ ${String(count)}` : undefined);
    }
  }

  private createRepo(ctx: ExtensionContext): Repo {
    return new Repo(this.store, {
      exec: async (command, args, options) => {
        const result = await this.pi.exec(command, [...args], options);
        return result;
      },
      watchHead: this.deps.watchHead,
      gitDirIdentity: this.deps.gitDirIdentity,
      onRootsChange: () => {
        this.rebuildSkills(ctx);
      },
      refreshMs: () => this.store.state.config.gitRefreshMs,
      onError: (error) => {
        ctx.ui.notify(`statusline: git refresh failed: ${String(error)}`, 'error');
      },
    });
  }

  private installFooter(ctx: ExtensionContext): void {
    ctx.ui.setFooter((tui, theme, data) =>
      createFooter({
        store: this.store,
        theme,
        statuses: () => data.getExtensionStatuses(),
        requestRender: () => {
          tui.requestRender();
        },
      }),
    );
  }

  private syncSession(ctx: ExtensionContext): void {
    this.store.update({
      model: modelState(ctx.model),
      thinking: levelText(this.pi.getThinkingLevel()),
      sessionName: this.pi.getSessionName(),
    });
    this.refreshUsage(ctx);
  }

  private refreshUsage(ctx: ExtensionContext): void {
    const branch = ctx.sessionManager.getBranch();
    const context = contextInfo(ctx.getContextUsage(), this.pi.getSettings(), ctx.model);
    const { cache, cost, tokens } = branchUsage(branch);
    this.store.update({ context, cache, cost, tokens });
  }

  private rebuildSkills(ctx: ExtensionContext): void {
    const roots = this.repo?.roots ?? [];
    // A successful tool result can arrive before its branch entry is persisted, including during discovery.
    const skills = new Set(skillsRead(ctx.sessionManager.getBranch(), this.cwd, roots));
    for (const raw of this.observedSkillReads) {
      const path = projectSkillPath(raw, this.cwd, roots);
      if (path !== undefined) {
        skills.add(path);
      }
    }
    this.store.update({ skills: [...skills] });
  }

  private addSkill(raw: string): void {
    if (basename(raw) !== 'SKILL.md') {
      return;
    }
    this.observedSkillReads.add(raw);
    const path = projectSkillPath(raw, this.cwd, this.repo?.roots ?? []);
    const { skills } = this.store.state;
    if (path !== undefined && !skills.includes(path)) {
      this.store.update({ skills: [...skills, path] });
    }
  }
}
