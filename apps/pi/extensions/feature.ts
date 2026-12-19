import {
  appendFileSync,
  existsSync,
  mkdirSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';

import {
  dataDirectory,
  storeEnabled,
  TelemetryStore,
} from '@devastion/telemetry/store';
import type {
  ExtensionAPI,
  ExtensionCommandContext,
  ExtensionContext,
} from '@earendil-works/pi-coding-agent';

import {
  acArgs,
  createArgs,
  findArgs,
  hasBacklog,
  notesArgs,
  parseTasks,
  statusArgs,
} from '../lib/backlog.ts';
import { completeArgs } from '../lib/completions.ts';
import {
  acBlock,
  criteria,
  evidenceGate,
  issueProblems,
  mergeResults,
  checks,
  parseMarkers,
  parseResults,
  passed,
  resultsBlock,
} from '../lib/criteria.ts';
import type { AcEntry, Check } from '../lib/criteria.ts';
import {
  isSshRouted,
  playbookReview,
  routerReviewPhase,
} from '../lib/events.ts';
import type {
  PlaybookReviewRequest,
  RouterReviewPhaseRequest,
} from '../lib/events.ts';
import {
  archiveChange,
  changeFiles,
  changeIsValid,
  changeName,
  changeRootOf,
  createChange,
  hasOpenSpecRoot,
  writeChangeFiles,
} from '../lib/feature-openspec.ts';
import type { Run } from '../lib/feature-openspec.ts';
import {
  extractFollowups,
  isStage,
  parseFeatureArgs,
  parseIssueArgs,
  stagePrompt,
  stageSpecs,
  transition,
} from '../lib/feature-stages.ts';
import type {
  RouterPin,
  Stage,
  StagePromptInput,
} from '../lib/feature-stages.ts';
import { FeatureStore, spendByStage } from '../lib/feature-store.ts';
import type { Feature, Kind as RecordKind } from '../lib/feature-store.ts';
import {
  addWorktree,
  applyDiff,
  currentBranch,
  ffOnly,
  hasCommitsAfter,
  headOf,
  headSync,
  isAncestor,
  isClean,
  isolatePreflight,
  knowledgeDiffs,
  mergeInto,
  worktreeRoot,
} from '../lib/issue-git.ts';
import type { GitRun } from '../lib/issue-git.ts';
import { issueBranch, issuePath, renderIssue } from '../lib/issue-record.ts';
import { exportMarkdown } from '../lib/markdown-export.ts';
import {
  applyMarkers,
  executionInstructions,
  extractSteps,
  extractSuggestions,
  isFinished,
  planMarkdown,
  progressLines,
  slug,
  summary,
} from '../lib/plan.ts';
import type { StepStatus } from '../lib/plan.ts';
import { isReadOnlyTool, readOnlyToolNames } from '../lib/router-logic.ts';
import { sessionMask } from '../lib/secrets.ts';
import { choose } from '../lib/ui/choose.ts';
import { inputDialog } from '../lib/ui/input-dialog.ts';
import { toast } from '../lib/ui/toast.ts';
import {
  collectRuns,
  evidenceNotes,
  failureReport,
  maxVerifyAttempts,
  passedRun,
  runMarkers,
} from '../lib/verify.ts';
import type { CheckRun } from '../lib/verify.ts';

const CONTEXT = 'feature-context';
const issueBudgetUsd = 10;
const maxKnowledgeUpdates = 2;
const issueEgressTools = new Set([
  'web_search',
  'web_fetch',
  'docs_fetch',
  'github',
]);
const STATUS = 'feature';
const WIDGET = 'feature-progress';
const architectTimeoutMs = 3 * 60 * 1000;
const leaseRenewMs = 30_000;
const reviewTimeoutMs = 5 * 60 * 1000;
const maxBrief = 8000;
const openspecTimeoutMs = 20_000;
const gitTimeoutMs = 60_000;
const kickoff =
  'Implement the approved plan now, following the progress markers described in the plan execution notes.';
const resume =
  'Continue the approved plan with the next unfinished step, using the same progress markers.';

type Kind =
  | 'accept'
  | 'refine'
  | 'rerun'
  | 'implementHere'
  | 'implementFresh'
  | 'fix'
  | 'revise'
  | 'skip'
  | 'continue'
  | 'followups'
  | 'finish'
  | 'export'
  | 'archiveSpec'
  | 'isolate'
  | 'cancelIssue'
  | 'escalate'
  | 'applyKnowledge'
  | 'followupIssue'
  | 'integrate'
  | 'pause';
type Action = { kind: Kind } | { kind: 'suggestion'; text: string };
interface Item {
  label: string;
  action: Action;
}
type RunMessage = {
  role: string;
  content?: unknown;
  toolCallId?: string;
  toolName?: string;
  isError?: boolean;
};

function textOf(message: { content?: unknown }): string {
  const { content } = message;
  if (typeof content === 'string') {
    return content;
  }
  return Array.isArray(content)
    ? content
        .flatMap((part: { type?: string; text?: string }) =>
          part.type === 'text' && typeof part.text === 'string'
            ? [part.text]
            : [],
        )
        .join('\n')
    : '';
}

function isReview(ctx: ExtensionContext): boolean {
  return ctx.model?.provider === 'router' && ctx.model.id === 'review';
}

function kindLabel(kind: RecordKind): string {
  return kind === 'issue' ? 'Issue' : 'Feature';
}

// Issue rows store resolved paths so a symlinked cwd still matches.
function realOf(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
}

function section(title: string, body: string): string {
  return body ? `## ${title}\n${body}` : '';
}

async function pick(
  ctx: ExtensionContext,
  title: string,
  labels: Array<string>,
  signal: AbortSignal,
): Promise<number | undefined> {
  if (ctx.mode === 'tui') {
    const result = await choose(ctx, title, labels, { signal });
    return !signal.aborted && result.kind === 'choice'
      ? result.values[0]
      : undefined;
  }
  const value = await ctx.ui.select(title, labels, { signal });
  const index = value === undefined ? -1 : labels.indexOf(value);
  return signal.aborted || index === -1 ? undefined : index;
}

// RPC has no multi-select dialog, so it picks one item at a time until Done.
async function pickMany(
  ctx: ExtensionContext,
  title: string,
  labels: Array<string>,
  signal: AbortSignal,
): Promise<Array<number>> {
  if (ctx.mode === 'tui') {
    const result = await choose(ctx, title, labels, {
      multiple: true,
      signal,
    });
    return !signal.aborted && result.kind === 'choice' ? result.values : [];
  }
  const chosen: Array<number> = [];
  for (;;) {
    const remaining = labels
      .map((_label, index) => index)
      .filter((index) => !chosen.includes(index));
    if (!remaining.length || signal.aborted) {
      return chosen;
    }
    const labelsLeft = [
      ...remaining.map((index) => labels[index] ?? ''),
      'Done',
    ];
    const index = await pick(
      ctx,
      `${title} (${chosen.length} chosen)`,
      labelsLeft,
      signal,
    );
    const next = index === undefined ? undefined : remaining[index];
    if (next === undefined) {
      return chosen;
    }
    chosen.push(next);
  }
}

async function ask(
  ctx: ExtensionContext,
  title: string,
  signal?: AbortSignal,
  initial = '',
): Promise<string | undefined> {
  const value =
    ctx.mode === 'tui'
      ? await inputDialog(ctx, title, initial, signal, {
          multiline: title !== 'Markdown filename',
        })
      : await ctx.ui.input(title, initial, { signal });
  return signal?.aborted ? undefined : value?.trim() || undefined;
}

// Telemetry is optional: a disabled or unreadable store must not block a feature.
function withTelemetry<T>(
  work: (telemetry: TelemetryStore) => T,
): T | undefined {
  if (!storeEnabled()) {
    return undefined;
  }
  let telemetry: TelemetryStore | undefined;
  try {
    telemetry = new TelemetryStore();
    return work(telemetry);
  } catch {
    return undefined;
  } finally {
    telemetry?.close();
  }
}

function stageOf(feature: Feature): Stage {
  if (!isStage(feature.stage)) {
    throw new Error(`Feature #${feature.id} has an unknown stage.`);
  }
  return feature.stage;
}

export default function feature(pi: ExtensionAPI): void {
  let store: FeatureStore | undefined;
  let bound: Feature | undefined;
  let stageRun: number | undefined;
  let statuses: Array<StepStatus> = [];
  let lastPin: RouterPin | undefined;
  let busy = false;
  let epoch = 0;
  let dialog: AbortController | undefined;
  // Only runs started by a stage prompt store their reply as the artifact.
  let expecting = false;
  let runText = '';
  let progressed = false;
  let heartbeat: ReturnType<typeof setInterval> | undefined;
  let leaseHolder: string | undefined;
  // True while the integrate check run is in flight; agent_settled then
  // evaluates the evidence instead of opening the menu.
  let checking = false;
  // Latest bash runs of the listed checks, and continuation requests made so far.
  let roundRuns: Array<CheckRun> = [];
  let checkRounds = 0;
  let mirrorWarned = false;
  const run: Run = (args, cwd) =>
    pi.exec('openspec', [...args], { cwd, timeout: openspecTimeoutMs });
  const git: GitRun = async (args, cwd) => {
    const result = await pi.exec('git', [...args], {
      cwd,
      timeout: gitTimeoutMs,
    });
    return { code: result.code, stdout: result.stdout, stderr: result.stderr };
  };

  function features(): FeatureStore {
    store ??= new FeatureStore();
    return store;
  }

  function stepRows(feature: Feature) {
    return features().steps(feature.id);
  }

  function artifact(feature: Feature, kind: string): string {
    return features().latestArtifact(feature.id, kind)?.body ?? '';
  }

  function criteriaOf(feature: Feature) {
    return criteria(
      feature.kind,
      feature.kind === 'issue'
        ? artifact(feature, 'issue')
        : artifact(feature, 'specs'),
      Boolean(feature.openspecChange),
    );
  }

  function acResults(feature: Feature) {
    return parseResults(artifact(feature, 'ac'));
  }

  // Evidence applies to records created after schema v3 that list criteria.
  function gated(feature: Feature): boolean {
    return feature.evidenceRequired && criteriaOf(feature).length > 0;
  }

  function resetResults(feature: Feature) {
    if (feature.evidenceRequired) {
      features().addArtifact(feature.id, 'ac', '[]');
    }
  }

  function stageInput(feature: Feature): StagePromptInput {
    return {
      kind: feature.kind,
      idea: artifact(feature, 'idea') || feature.idea,
      specs:
        feature.kind === 'issue'
          ? artifact(feature, 'issue')
          : artifact(feature, 'specs'),
      proposal: artifact(feature, 'proposal'),
      issue: artifact(feature, 'issue'),
      openspec: Boolean(feature.openspecChange),
      results: gated(feature)
        ? resultsBlock(criteriaOf(feature), acResults(feature))
        : undefined,
    };
  }

  function stageSpend(feature: Feature) {
    return withTelemetry((telemetry) =>
      spendByStage(features().stageRuns(feature.id), (window) =>
        telemetry.spendBetween(window.sessionId, window.since, window.until),
      ),
    );
  }

  function spentOn(
    feature: Feature,
  ): { cost: number; tokens: number } | undefined {
    const rows = stageSpend(feature);
    return rows?.reduce(
      (sum, row) => ({
        cost: sum.cost + row.spend.cost,
        tokens: sum.tokens + row.spend.tokens,
      }),
      { cost: 0, tokens: 0 },
    );
  }

  function totalCost(feature: Feature): string {
    const total = spentOn(feature);
    return total === undefined ? 'cost n/a' : `$${total.cost.toFixed(2)}`;
  }

  function showCosts(
    ctx: ExtensionContext,
    feature: Feature,
    signal: AbortSignal,
  ) {
    const rows = stageSpend(feature);
    const lines = rows
      ? rows.map(
          ({ stage, spend }) =>
            `${stage} · $${spend.cost.toFixed(2)} · ${spend.tokens} tokens`,
        )
      : ['Cost unavailable: telemetry store is disabled or unreadable.'];
    return pick(ctx, `Costs for #${feature.id}`, [...lines, 'Back'], signal);
  }

  function openCounts(cwd: string): string | undefined {
    const real = realOf(cwd);
    const parts = (['feature', 'issue'] as const).flatMap((kind) => {
      const open = features()
        .list(cwd, { kind, real })
        .filter(
          (item) => item.status === 'active' || item.status === 'paused',
        ).length;
      return open ? [`${open} open ${kind}${open === 1 ? '' : 's'}`] : [];
    });
    return parts.join(' · ') || undefined;
  }

  function render(ctx: ExtensionContext) {
    if (!bound) {
      ctx.ui.setStatus(STATUS, openCounts(ctx.cwd));
      ctx.ui.setWidget(WIDGET, undefined);
      return;
    }
    const stage = stageOf(bound);
    const spec = stageSpecs[stage];
    const label =
      stage === 'implement'
        ? `implement ${statuses.filter((status) => status === 'done').length}/${statuses.length}`
        : spec.label;
    const spent = spentOn(bound);
    const criteriaList = criteriaOf(bound);
    const results = acResults(bound);
    const gate = gated(bound)
      ? ` · AC ${criteriaList.filter((item) => passed(results, item.n)).length}/${criteriaList.length}`
      : '';
    ctx.ui.setStatus(
      STATUS,
      `${kindLabel(bound.kind)} #${bound.id} · ${label}${spec.readOnly ? ' · read-only' : ''}${gate}${spent && spent.cost > 0 ? ` · $${spent.cost.toFixed(2)} of $${issueBudgetUsd}` : ''}`,
    );
    ctx.ui.setWidget(
      WIDGET,
      stage === 'implement'
        ? progressLines(
            stepRows(bound).map((step) => step.title),
            statuses,
          )
        : undefined,
    );
  }

  function pinRouter(feature: Feature) {
    const pin = stageSpecs[stageOf(feature)].pin;
    if (pin === lastPin) {
      return;
    }
    lastPin = pin;
    const request: RouterReviewPhaseRequest = { phase: pin };
    pi.events.emit(routerReviewPhase, request);
  }

  function closeRun() {
    if (stageRun !== undefined) {
      store?.closeStageRun(stageRun);
      stageRun = undefined;
    }
  }

  function openRun(ctx: ExtensionContext, feature: Feature) {
    closeRun();
    stageRun = features().openStageRun(
      feature.id,
      feature.stage,
      ctx.sessionManager.getSessionId(),
    );
  }

  // Only one live session may bind a feature. The lease is renewed while the
  // session runs and released on pause, archive, delete, finish or shutdown.
  function dropLease() {
    if (bound && leaseHolder) {
      features().release(bound.id, leaseHolder);
    }
    leaseHolder = undefined;
  }

  function bind(ctx: ExtensionContext, feature: Feature): boolean {
    const sessionId = ctx.sessionManager.getSessionId();
    if (!features().claim(feature.id, sessionId)) {
      toast(
        ctx,
        `Feature #${feature.id} is open in another Pi session. It frees up when that session closes or stops responding.`,
        'warning',
      );
      return false;
    }
    if (bound?.id !== feature.id) {
      dropLease();
    }
    leaseHolder = sessionId;
    epoch++;
    bound = features().update(feature.id, { status: 'active' });
    heartbeat ??= setInterval(() => {
      if (bound && leaseHolder) {
        features().renew(bound.id, leaseHolder);
      }
    }, leaseRenewMs);
    heartbeat.unref();
    openRun(ctx, bound);
    statuses = stepRows(bound).map((step) => step.status);
    lastPin = undefined;
    pinRouter(bound);
    render(ctx);
    return true;
  }

  function guardLease(ctx: ExtensionContext, target: Feature): boolean {
    if (
      target.id !== bound?.id &&
      features().heldElsewhere(target.id, ctx.sessionManager.getSessionId())
    ) {
      toast(
        ctx,
        `Feature #${target.id} is open in another Pi session.`,
        'warning',
      );
      return false;
    }
    return true;
  }

  function enterStage(
    ctx: ExtensionContext,
    feature: Feature,
    stage: Stage,
  ): Feature {
    bound = features().update(feature.id, { stage });
    openRun(ctx, bound);
    statuses = stepRows(bound).map((step) => step.status);
    pinRouter(bound);
    render(ctx);
    return bound;
  }

  function unbind(ctx?: ExtensionContext) {
    closeRun();
    dropLease();
    clearInterval(heartbeat);
    heartbeat = undefined;
    epoch++;
    dialog?.abort();
    dialog = undefined;
    bound = undefined;
    statuses = [];
    lastPin = undefined;
    expecting = false;
    runText = '';
    progressed = false;
    checking = false;
    mirrorWarned = false;
    if (ctx) {
      render(ctx);
    }
  }

  function send(text: string, record = false): boolean {
    expecting = record;
    pi.sendUserMessage(text);
    return true;
  }

  async function stageBrief(
    ctx: ExtensionContext,
    feature: Feature,
    stage: Stage,
  ): Promise<string> {
    if (isReview(ctx)) {
      return '';
    }
    const specs =
      feature.kind === 'issue'
        ? artifact(feature, 'issue')
        : artifact(feature, 'specs');
    const plan = artifact(feature, 'plan');
    const idea = artifact(feature, 'idea') || feature.idea;
    let request: PlaybookReviewRequest;
    let label: string;
    if (stage === 'spec_review') {
      label = 'Critic findings';
      request = {
        agents: ['critic'],
        readOnly: true,
        task: `Read-only critique in ${ctx.cwd}. Do not edit files or run checks. Find ambiguities, missing edge cases, untestable requirements and conflicts with the idea. Cite requirement names.\n\nIdea:\n${idea}\n\nSpecs:\n${specs}`,
        signal: AbortSignal.timeout(reviewTimeoutMs),
      };
    } else if (stage === 'proposal') {
      label = 'Architect assessment';
      request = {
        agents: ['architect'],
        readOnly: true,
        task: `Read-only design assessment in ${ctx.cwd}. Do not edit files or run checks. Report owners of state and policy, the smallest viable design, files affected, rollout order and rollback boundaries. Cite path:line.\n\nSpecs:\n${specs}`,
        signal: AbortSignal.timeout(architectTimeoutMs),
      };
    } else if (stage === 'verify') {
      label = 'Verifier and reviewer findings';
      request = {
        agents: ['verifier', 'reviewer'],
        readOnly: true,
        task: `Read-only verification in ${ctx.cwd}. Do not edit files or run checks. Check each requirement against the code with path:line evidence. Review the changed files (git diff if available).\n\nSpecs:\n${specs}\n\nApproved plan:\n${plan}`,
        signal: AbortSignal.timeout(reviewTimeoutMs),
      };
    } else {
      return '';
    }
    pi.events.emit(playbookReview, request);
    if (!request.result) {
      return '';
    }
    try {
      const results = await request.result;
      const text = results
        .map((item) =>
          item.status === 'ok'
            ? `${item.agent}: ${item.text}`
            : `${item.agent}: failed (${item.error})`,
        )
        .join('\n\n');
      return `\n\n${label} (background from read-only subagents; verify before relying on it):\n${text.slice(0, maxBrief)}`;
    } catch {
      return '';
    }
  }

  async function runStage(
    ctx: ExtensionContext,
    feature: Feature,
    stage: Stage,
    extra = '',
  ) {
    const started = epoch;
    busy = true;
    let brief = '';
    try {
      brief = await stageBrief(ctx, feature, stage);
    } finally {
      busy = false;
    }
    const current = bound;
    if (
      started !== epoch ||
      !current ||
      current.id !== feature.id ||
      current.stage !== stage
    ) {
      return;
    }
    const prompt = stagePrompt(stage, stageInput(current));
    if (prompt) {
      send(`${prompt}${extra}${brief}`, Boolean(stageSpecs[stage].artifact));
    }
  }

  function replaceSteps(feature: Feature, titles: ReadonlyArray<string>) {
    const previous = stepRows(feature);
    features().replaceSteps(feature.id, titles);
    titles.forEach((title, index) => {
      const old = previous.find((step) => step.title === title);
      if (old?.status === 'done' || old?.status === 'skipped') {
        features().setStepStatus(feature.id, index + 1, old.status);
      }
    });
  }

  function startImplementation(
    ctx: ExtensionContext,
    feature: Feature,
    fresh: boolean,
  ): boolean {
    const titles = extractSteps(artifact(feature, 'plan'));
    if (!transition(feature.kind, 'plan', 'start', titles.length)) {
      toast(ctx, 'The plan has no steps yet. Refine it first.', 'warning');
      return false;
    }
    replaceSteps(feature, titles);
    enterStage(ctx, feature, 'implement');
    void mirror(ctx, feature).then(() => reportValidity(ctx, feature));
    if (fresh) {
      features().update(feature.id, { handoff: true });
      pi.sendUserMessage(`/${feature.kind} implement`, {
        expandPromptTemplates: true,
      });
      return true;
    }
    return send(kickoff);
  }

  function startFix(ctx: ExtensionContext, feature: Feature): boolean {
    const fixes = extractSteps(artifact(feature, 'verify'));
    if (!fixes.length) {
      toast(ctx, 'The verdict lists no fix steps.', 'warning');
      return false;
    }
    replaceSteps(feature, [
      ...stepRows(feature).map((step) => step.title),
      ...fixes,
    ]);
    resetResults(feature);
    enterStage(ctx, feature, 'implement');
    void mirror(ctx, feature);
    return send(kickoff);
  }

  async function exportCurrent(
    ctx: ExtensionContext,
    feature: Feature,
    signal: AbortSignal,
  ) {
    const spec = stageSpecs[stageOf(feature)];
    const body = spec.artifact ? artifact(feature, spec.artifact) : '';
    if (!body) {
      toast(ctx, 'Nothing to export yet.', 'info');
      return;
    }
    if (!ctx.isProjectTrusted() || isSshRouted(pi.events)) {
      toast(ctx, 'Export requires a trusted local project.', 'warning');
      return;
    }
    const name = await ask(
      ctx,
      'Markdown filename',
      signal,
      slug(feature.idea),
    );
    if (name && !signal.aborted) {
      exportMarkdown(
        ctx,
        name,
        sessionMask(pi.events).mask(planMarkdown(feature.idea, body)),
      );
    }
  }

  function menu(feature: Feature): Array<Item> {
    const stage = stageOf(feature);
    if (stage === 'done') {
      return [];
    }
    const rows = stepRows(feature);
    const blocked = rows.find((step) => step.status === 'blocked');
    const items: Array<Item> = [];
    const add = (label: string, kind: Kind) =>
      items.push({ label, action: { kind } });
    switch (stage) {
      case 'issue':
        add('Accept issue → isolate', 'accept');
        add('Refine issue', 'refine');
        if (!feature.workspace) {
          add('Escalate to feature', 'escalate');
        }
        add('Cancel issue', 'cancelIssue');
        break;
      case 'isolate':
        add('Create worktree', 'isolate');
        add('Cancel issue', 'cancelIssue');
        break;
      case 'feedback':
        if (knowledgeDiffs(artifact(feature, 'outcome')).length) {
          add('Apply knowledge updates…', 'applyKnowledge');
        }
        add('Refine outcome', 'refine');
        if (extractFollowups(artifact(feature, 'outcome')).length) {
          add('Start follow-up as issue…', 'followupIssue');
        }
        add('Accept → integrate', 'accept');
        add('Cancel issue', 'cancelIssue');
        break;
      case 'integrate':
        add(
          `Integrate into ${feature.targetBranch ?? 'the target branch'}`,
          'integrate',
        );
        add('Cancel issue', 'cancelIssue');
        break;
      case 'idea':
        add('Accept idea → write specs', 'accept');
        add('Refine idea', 'refine');
        break;
      case 'specs':
        add('Accept specs → review them', 'accept');
        add('Refine specs', 'refine');
        break;
      case 'spec_review':
        add('Accept specs → write proposal', 'accept');
        add('Re-review', 'rerun');
        add('Refine specs', 'refine');
        break;
      case 'proposal':
        add('Accept proposal → write detailed plan', 'accept');
        add('Refine proposal', 'refine');
        break;
      case 'plan':
        if (extractSteps(artifact(feature, 'plan')).length) {
          add('Implement in fresh session', 'implementFresh');
          add('Implement here', 'implementHere');
        }
        add('Refine plan', 'refine');
        break;
      case 'implement':
        if (blocked) {
          add(`Revise step ${blocked.position} with strong model`, 'revise');
          add(`Skip step ${blocked.position}`, 'skip');
        } else {
          add('Continue', 'continue');
        }
        break;
      case 'verify':
        if (
          !gated(feature) ||
          evidenceGate(acResults(feature), criteriaOf(feature))
        ) {
          add(
            feature.kind === 'issue'
              ? 'Accept verdict → feedback'
              : 'Accept verdict → follow-ups',
            'accept',
          );
        }
        add('Fix findings', 'fix');
        add('Re-verify', 'rerun');
        if (feature.kind === 'issue') {
          add('Cancel issue', 'cancelIssue');
        }
        break;
      case 'followups':
        if (extractFollowups(artifact(feature, 'proposal')).length) {
          add('Start selected follow-ups…', 'followups');
        }
        add('Finish feature', 'finish');
        if (feature.openspecChange) {
          add('Archive OpenSpec change', 'archiveSpec');
        }
        break;
    }
    const spec = stageSpecs[stage];
    if (spec.artifact && artifact(feature, spec.artifact)) {
      add('Export as Markdown', 'export');
    }
    if (spec.readOnly && spec.artifact) {
      const reserved = items.map((item) => item.label);
      for (const text of extractSuggestions(
        artifact(feature, spec.artifact),
        reserved,
      )) {
        items.push({ label: text, action: { kind: 'suggestion', text } });
      }
    }
    add('Pause', 'pause');
    return items;
  }

  async function act(
    ctx: ExtensionContext,
    feature: Feature,
    action: Action,
    signal: AbortSignal,
  ): Promise<boolean> {
    const stage = stageOf(feature);
    if (action.kind === 'suggestion') {
      return send(
        `Explore this next, staying read-only, then revise the ${stageSpecs[stage].label.toLowerCase()}: ${action.text}`,
        true,
      );
    }
    switch (action.kind) {
      case 'accept': {
        if (stage === 'issue') {
          const problems = issueProblems(artifact(feature, 'issue'));
          if (problems.length) {
            toast(ctx, problems.join(' '), 'warning');
            return false;
          }
        }
        if (stage === 'feedback' && !(await readyToIntegrate(ctx, feature))) {
          return false;
        }
        const next = transition(feature.kind, stage, 'accept');
        if (!next) {
          return false;
        }
        if (stage === 'specs') {
          await createSpecChange(ctx, feature);
        }
        if (stage === 'issue') {
          await backlogOpen(ctx, feature);
        }
        const updated = enterStage(ctx, feature, next);
        // These stages open a menu instead of running a prompt.
        if (
          next === 'followups' ||
          next === 'isolate' ||
          next === 'integrate' ||
          (next === 'feedback' && artifact(updated, 'outcome') !== '')
        ) {
          return false;
        }
        void runStage(ctx, updated, next);
        return true;
      }
      case 'refine': {
        const change = await ask(ctx, 'What should change?', signal);
        return change
          ? send(
              `Refine the ${stageSpecs[stage].label.toLowerCase()}: ${change}`,
              true,
            )
          : false;
      }
      case 'rerun':
        void runStage(ctx, feature, stage);
        return true;
      case 'implementHere':
        return startImplementation(ctx, feature, false);
      case 'implementFresh':
        return startImplementation(ctx, feature, true);
      case 'fix':
        return startFix(ctx, feature);
      case 'revise': {
        const blocked = stepRows(feature).find(
          (step) => step.status === 'blocked',
        );
        if (!blocked || !transition(feature.kind, 'implement', 'revise')) {
          return false;
        }
        resetResults(feature);
        const updated = enterStage(ctx, feature, 'plan');
        void runStage(
          ctx,
          updated,
          'plan',
          `\n\nRevise only step ${blocked.position} ("${blocked.title}"). The implementer reported it blocked. Read the code it touches and rewrite that step's details so it can be executed without guessing. Keep the other steps unchanged.`,
        );
        return true;
      }
      case 'skip': {
        const blocked = stepRows(feature).find(
          (step) => step.status === 'blocked',
        );
        if (!blocked) {
          return false;
        }
        features().setStepStatus(feature.id, blocked.position, 'skipped');
        statuses = stepRows(feature).map((step) => step.status);
        render(ctx);
        return send(resume);
      }
      case 'continue':
        return send(resume);
      case 'followups': {
        const found = extractFollowups(artifact(feature, 'proposal'));
        const picked = await pickMany(
          ctx,
          'Start which follow-ups as new features?',
          found,
          signal,
        );
        for (const index of picked) {
          const idea = found[index];
          if (idea) {
            await newFeature(ctx, idea);
          }
        }
        if (picked.length) {
          toast(ctx, `Created ${picked.length} feature(s).`, 'info');
        }
        return false;
      }
      case 'finish': {
        const next = transition(feature.kind, stage, 'finish');
        if (!next) {
          return false;
        }
        const done = enterStage(ctx, feature, next);
        features().update(done.id, { status: 'done', sessionId: null });
        toast(
          ctx,
          `Feature #${done.id} done: ${summary(statuses)}. Cost ${totalCost(done)}.`,
          'info',
        );
        unbind(ctx);
        return true;
      }
      case 'export':
        await exportCurrent(ctx, feature, signal);
        return false;
      case 'archiveSpec': {
        const name = feature.openspecChange;
        if (!name) {
          return false;
        }
        const archived = await archiveChange(run, ctx.cwd, name);
        toast(
          ctx,
          archived
            ? `OpenSpec change ${name} archived.`
            : `Could not archive ${name}.`,
          archived ? 'info' : 'error',
        );
        return false;
      }
      case 'isolate':
        return isolate(ctx, feature, signal);
      case 'cancelIssue':
        return cancelIssue(ctx, feature, signal);
      case 'escalate':
        await escalate(ctx, feature);
        return true;
      case 'applyKnowledge':
        return applyKnowledge(ctx, feature, signal);
      case 'followupIssue':
        return followupIssues(ctx, feature, signal);
      case 'integrate':
        return integrate(ctx, feature, signal);
      case 'pause':
        features().update(feature.id, { status: 'paused', sessionId: null });
        unbind(ctx);
        toast(
          ctx,
          `${kindLabel(feature.kind)} #${feature.id} paused. Resume with /${feature.kind}.`,
          'info',
        );
        return true;
    }
  }

  function localOnly(ctx: ExtensionContext, what: string): boolean {
    if (ctx.isProjectTrusted() && !isSshRouted(pi.events)) {
      return true;
    }
    toast(ctx, `${what} requires a trusted local project.`, 'warning');
    return false;
  }

  async function readyToIntegrate(
    ctx: ExtensionContext,
    feature: Feature,
  ): Promise<boolean> {
    if (!localOnly(ctx, 'Integrate')) {
      return false;
    }
    if (!(await isClean(git, feature.workspace ?? ctx.cwd))) {
      toast(ctx, 'Run /commit in the worktree, then reopen /issue.', 'warning');
      return false;
    }
    return true;
  }

  async function applyKnowledge(
    ctx: ExtensionContext,
    feature: Feature,
    signal: AbortSignal,
  ): Promise<boolean> {
    const workspace = feature.workspace;
    if (!workspace || !localOnly(ctx, 'Applying knowledge updates')) {
      return false;
    }
    const diffs = knowledgeDiffs(artifact(feature, 'outcome'));
    const picked = await pickMany(
      ctx,
      'Apply which knowledge updates?',
      diffs.map(
        (item) =>
          `${item.allowed ? '' : 'Rejected: '}${item.paths.join(', ') || 'no paths'}`,
      ),
      signal,
    );
    if (picked.length > maxKnowledgeUpdates) {
      toast(
        ctx,
        `Apply at most ${maxKnowledgeUpdates} knowledge updates per issue.`,
        'warning',
      );
      return false;
    }
    const failures: Array<string> = [];
    let applied = 0;
    for (const index of picked) {
      const item = diffs[index];
      if (!item) {
        continue;
      }
      const error = item.allowed
        ? await applyDiff(git, workspace, item.diff)
        : 'only AGENTS.md and docs/decisions/*.md may change';
      if (error) {
        failures.push(`${item.paths.join(', ')}: ${error}`);
      } else {
        applied++;
      }
    }
    if (picked.length) {
      toast(
        ctx,
        [`Applied ${applied} update(s).`, ...failures].join(' '),
        failures.length ? 'warning' : 'info',
      );
    }
    return false;
  }

  async function followupIssues(
    ctx: ExtensionContext,
    feature: Feature,
    signal: AbortSignal,
  ): Promise<boolean> {
    const found = extractFollowups(artifact(feature, 'outcome'));
    const picked = await pickMany(
      ctx,
      'Start which follow-ups as new issues?',
      found,
      signal,
    );
    for (const index of picked) {
      const idea = found[index];
      if (idea) {
        const created = features().create({
          cwd: feature.cwd,
          idea,
          stage: 'issue',
          sessionId: null,
          kind: 'issue',
        });
        features().update(created.id, { status: 'paused' });
      }
    }
    if (picked.length) {
      toast(
        ctx,
        `Created ${picked.length} issue(s). Open them with /issue in ${feature.cwd}.`,
        'info',
      );
    }
    return false;
  }

  function fixIntegrate(
    ctx: ExtensionContext,
    feature: Feature,
    title: string,
  ) {
    const next = transition(feature.kind, 'integrate', 'fix');
    if (!next) {
      return;
    }
    replaceSteps(feature, [
      ...stepRows(feature).map((step) => step.title),
      title,
    ]);
    resetResults(feature);
    enterStage(ctx, feature, next);
    void mirror(ctx, feature);
    send(kickoff);
  }

  async function finishIntegrate(ctx: ExtensionContext, feature: Feature) {
    const next = transition(feature.kind, 'integrate', 'finish');
    const rev = feature.targetBranch
      ? await headOf(git, feature.cwd, feature.targetBranch)
      : undefined;
    if (!next || !rev) {
      toast(ctx, 'Could not read the target branch revision.', 'error');
      return;
    }
    features().update(feature.id, { integratedRev: rev });
    const done = enterStage(ctx, feature, next);
    features().update(done.id, { status: 'done', sessionId: null });
    const taskId = await backlogTaskId(ctx, feature);
    if (taskId) {
      await backlogRun(ctx, feature, statusArgs(taskId, 'Done'));
    }
    recordIssueRun(ctx, feature);
    toast(
      ctx,
      `Issue #${done.id} integrated into ${feature.targetBranch ?? ''} at ${rev.slice(0, 12)}. Cost ${totalCost(done)}. The worktree ${feature.workspace ?? ''} and branch ${feature.branch ?? ''} remain.`,
      'info',
    );
    unbind(ctx);
  }

  async function integrateProblem(
    feature: Feature,
    workspace: string,
    branch: string,
    baseRev: string,
    targetBranch: string,
  ) {
    if (!(await isClean(git, workspace))) {
      return 'The worktree has uncommitted changes. Run /commit, then integrate again.';
    }
    if (!(await hasCommitsAfter(git, workspace, baseRev, branch))) {
      return 'The branch has no commits after the base revision. Run /commit first.';
    }
    if (!(await isClean(git, feature.cwd))) {
      return `The main checkout ${feature.cwd} has uncommitted changes.`;
    }
    if ((await currentBranch(git, feature.cwd)) !== targetBranch) {
      return `The main checkout is not on ${targetBranch}.`;
    }
    return undefined;
  }

  async function integrate(
    ctx: ExtensionContext,
    feature: Feature,
    signal: AbortSignal,
  ): Promise<boolean> {
    const { workspace, branch, baseRev, targetBranch } = feature;
    if (!localOnly(ctx, 'Integrate')) {
      return false;
    }
    if (
      !workspace ||
      !branch ||
      !baseRev ||
      !targetBranch ||
      workspace !== realOf(ctx.cwd)
    ) {
      toast(
        ctx,
        `Integrate from the issue worktree ${workspace ?? ''}.`,
        'warning',
      );
      return false;
    }
    // A crash after the fast-forward leaves the branch already in the target.
    if (
      (await hasCommitsAfter(git, workspace, baseRev, branch)) &&
      (await isAncestor(git, feature.cwd, branch, targetBranch))
    ) {
      await finishIntegrate(ctx, feature);
      return true;
    }
    if (
      (await pick(
        ctx,
        `Integrate ${branch} into ${targetBranch}?`,
        ['Cancel', 'Integrate'],
        signal,
      )) !== 1
    ) {
      return false;
    }
    const problem = await integrateProblem(
      feature,
      workspace,
      branch,
      baseRev,
      targetBranch,
    );
    if (problem) {
      toast(ctx, problem, 'warning');
      return false;
    }
    if (!(await isAncestor(git, workspace, targetBranch, branch))) {
      if (
        (await pick(
          ctx,
          `${targetBranch} has moved. Merge it into ${branch} first?`,
          ['Cancel', 'Merge'],
          signal,
        )) !== 1
      ) {
        return false;
      }
      if (!(await mergeInto(git, workspace, targetBranch))) {
        fixIntegrate(
          ctx,
          feature,
          `Merge ${targetBranch} into ${branch} and resolve conflicts`,
        );
        return true;
      }
    }
    const prompt = stagePrompt('integrate', stageInput(feature));
    if (!prompt) {
      return false;
    }
    resetResults(feature);
    checking = true;
    checkRounds = 0;
    roundRuns = [];
    return send(prompt);
  }

  async function completeIntegrate(ctx: ExtensionContext, feature: Feature) {
    const { workspace, branch, targetBranch } = feature;
    if (!workspace || !branch || !targetBranch) {
      return;
    }
    const list = criteriaOf(feature);
    const results = acResults(feature);
    const head = await headOf(git, workspace);
    if (!head || !evidenceGate(results, list, head)) {
      const failing = list
        .filter((item) => !passed(results, item.n, head))
        .map((item) => `AC-${item.n}`);
      fixIntegrate(
        ctx,
        feature,
        `Fix failing criteria ${failing.join(', ')} at integrate`,
      );
      return;
    }
    if (!(await isClean(git, workspace))) {
      toast(ctx, 'Run /commit, then integrate again.', 'warning');
      void decide(ctx);
      return;
    }
    if (!(await ffOnly(git, feature.cwd, branch))) {
      toast(
        ctx,
        `Could not fast-forward ${targetBranch}. Choose Integrate to try again.`,
        'warning',
      );
      void decide(ctx);
      return;
    }
    await finishIntegrate(ctx, feature);
  }

  // An isolated issue runs only in its own worktree.
  function placedHere(ctx: ExtensionContext, item: Feature): boolean {
    return item.workspace === null || item.workspace === realOf(ctx.cwd);
  }

  async function showElsewhere(ctx: ExtensionContext, item: Feature) {
    const message = `Continue issue #${item.id} in ${item.workspace ?? ''}.`;
    if (item.workspace && existsSync(item.workspace)) {
      toast(ctx, message, 'info');
      return;
    }
    const choice = await pick(
      ctx,
      `${message} The worktree no longer exists.`,
      ['Back', 'Cancel issue'],
      new AbortController().signal,
    );
    if (choice === 1) {
      await cancelIssue(ctx, item);
    }
  }

  async function isolate(
    ctx: ExtensionContext,
    feature: Feature,
    signal: AbortSignal,
  ): Promise<boolean> {
    if (!ctx.isProjectTrusted()) {
      toast(ctx, 'Isolate requires a trusted project.', 'warning');
      return false;
    }
    if (isSshRouted(pi.events)) {
      toast(
        ctx,
        'Isolate is not available while commands run over SSH.',
        'warning',
      );
      return false;
    }
    const checked = await isolatePreflight(git, ctx.cwd);
    if (!checked.ok) {
      toast(ctx, checked.reason, 'warning');
      return false;
    }
    if (feature.workspace) {
      toast(
        ctx,
        `Issue #${feature.id} already has a worktree at ${feature.workspace}.`,
        'warning',
      );
      return false;
    }
    const next = transition(feature.kind, 'isolate', 'start');
    if (!next) {
      return false;
    }
    const branch = issueBranch(feature.id, feature.title);
    const path = join(worktreeRoot(), checked.repo, `issue-${feature.id}`);
    if (
      (await pick(
        ctx,
        `Create branch ${branch} from ${checked.branch} in ${path}?`,
        ['Cancel', 'Create worktree'],
        signal,
      )) !== 1
    ) {
      return false;
    }
    if (
      checked.dirty &&
      (await pick(
        ctx,
        'The main checkout has uncommitted changes. They are not carried into the worktree. Continue?',
        ['Cancel', 'Continue'],
        signal,
      )) !== 1
    ) {
      return false;
    }
    const added = await addWorktree(git, ctx.cwd, path, branch, checked.head);
    if (!added.ok) {
      toast(ctx, added.reason, 'error');
      return false;
    }
    features().update(feature.id, {
      workspace: added.workspace,
      branch,
      baseRev: checked.head,
      targetBranch: checked.branch,
      stage: next,
      status: 'paused',
      sessionId: null,
    });
    unbind(ctx);
    // The new pi session claims the issue by its worktree (session_start).
    const opened = process.env.TMUX
      ? await pi
          .exec('tmux', ['new-window', '-c', added.workspace, 'pi'], {
            timeout: gitTimeoutMs,
          })
          .then(
            (result) => result.code === 0,
            () => false,
          )
      : false;
    toast(
      ctx,
      opened
        ? `Issue #${feature.id} isolated. Opened pi in a new tmux window.`
        : `Issue #${feature.id} isolated. Start pi in ${added.workspace} to continue.`,
      'info',
    );
    return true;
  }

  async function cancelIssue(
    ctx: ExtensionContext,
    target: Feature,
    signal?: AbortSignal,
  ): Promise<boolean> {
    if (target.status === 'done') {
      toast(ctx, `Issue #${target.id} is done.`, 'info');
      return false;
    }
    if (bound?.id === target.id && !ctx.isIdle()) {
      toast(ctx, 'Wait for the agent to settle first.', 'warning');
      return false;
    }
    if (!guardLease(ctx, target)) {
      return false;
    }
    const reason = await ask(ctx, `Why cancel issue #${target.id}?`, signal);
    if (!reason || !guardLease(ctx, target)) {
      return false;
    }
    features().update(target.id, {
      status: 'archived',
      closeReason: reason,
      sessionId: null,
    });
    if (bound?.id === target.id) {
      unbind(ctx);
    }
    render(ctx);
    toast(
      ctx,
      target.workspace
        ? `Issue #${target.id} cancelled. Its worktree ${target.workspace} and branch ${target.branch ?? ''} remain; remove them yourself if no longer needed.`
        : `Issue #${target.id} cancelled.`,
      'info',
    );
    return true;
  }

  async function escalate(ctx: ExtensionContext, feature: Feature) {
    features().addArtifact(
      feature.id,
      'idea',
      artifact(feature, 'issue') || feature.idea,
    );
    features().addArtifact(feature.id, 'ac', '[]');
    const openspecChange = (await openSpecFor(ctx))
      ? changeName(feature.idea, feature.id)
      : null;
    const updated = features().update(feature.id, {
      kind: 'feature',
      openspecChange,
    });
    void runStage(ctx, enterStage(ctx, updated, 'specs'), 'specs');
  }

  function enterWorktree(ctx: ExtensionContext, issue: Feature) {
    // A fresh-session handoff already sends its own kickoff message.
    if (issue.handoff) {
      features().claimHandoff(issue.id);
      return;
    }
    if (!ctx.isProjectTrusted()) {
      toast(
        ctx,
        'Trust this path to run feedback, integrate and the mirror.',
        'warning',
      );
    }
    const current = bound;
    if (current && stageOf(current) === 'plan' && !artifact(current, 'plan')) {
      void runStage(ctx, current, 'plan');
    } else if (current) {
      void decide(ctx);
    }
  }

  async function decide(ctx: ExtensionContext) {
    dialog?.abort();
    const controller = new AbortController();
    dialog = controller;
    const { signal } = controller;
    try {
      while (!signal.aborted && bound) {
        const current = bound;
        const items = menu(current);
        if (!items.length) {
          return;
        }
        const index = await pick(
          ctx,
          `${stageSpecs[stageOf(current)].label} ready. What next?`,
          items.map((item) => item.label),
          signal,
        );
        const item = index === undefined ? undefined : items[index];
        if (!item || signal.aborted || !bound) {
          return;
        }
        if (await act(ctx, current, item.action, signal)) {
          return;
        }
      }
    } finally {
      if (dialog === controller) {
        dialog = undefined;
      }
    }
  }

  // Detection runs once, at creation: a project that already has an OpenSpec
  // root gets its change name stored and the specs prompt switches format.
  async function openSpecFor(ctx: ExtensionContext): Promise<boolean> {
    return (
      ctx.isProjectTrusted() &&
      !isSshRouted(pi.events) &&
      (await hasOpenSpecRoot(run, ctx.cwd))
    );
  }

  async function newFeature(
    ctx: ExtensionContext,
    idea: string,
  ): Promise<Feature> {
    const created = features().create({
      cwd: ctx.cwd,
      idea,
      stage: 'idea',
      sessionId: null,
    });
    return (await openSpecFor(ctx))
      ? features().update(created.id, {
          openspecChange: changeName(idea, created.id),
        })
      : created;
  }

  // One-way sync: the store is the source of truth; OpenSpec files are
  // rewritten from it. Failures are reported, never fatal to the feature.
  // Stops at integrate so the committed record does not change after the
  // clean-tree check.
  function mirrorIssue(ctx: ExtensionContext, stale: Feature) {
    const feature = features().get(stale.id) ?? stale;
    const stage = stageOf(feature);
    if (
      feature.kind !== 'issue' ||
      !feature.workspace ||
      feature.workspace !== realOf(ctx.cwd) ||
      !['plan', 'implement', 'verify', 'feedback'].includes(stage)
    ) {
      return;
    }
    if (!ctx.isProjectTrusted() || isSshRouted(pi.events)) {
      if (!mirrorWarned) {
        mirrorWarned = true;
        toast(
          ctx,
          'Issue record not written: the worktree must be a trusted local project.',
          'warning',
        );
      }
      return;
    }
    try {
      const target = join(
        feature.workspace,
        issuePath(feature.id, feature.title),
      );
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(
        target,
        sessionMask(pi.events).mask(
          renderIssue({
            id: feature.id,
            title: feature.title,
            issue: artifact(feature, 'issue'),
            branch: feature.branch ?? '',
            baseRev: feature.baseRev ?? '',
            steps: stepRows(feature),
            results: acResults(feature),
            outcome: artifact(feature, 'outcome'),
          }),
        ),
      );
    } catch (error) {
      toast(
        ctx,
        `Issue record write failed: ${error instanceof Error ? error.message : 'unknown error'}`,
        'error',
      );
    }
  }

  // One JSONL line per integrated issue, kept outside the feature store so
  // it can be read without opening it. Telemetry never blocks integration.
  function recordIssueRun(ctx: ExtensionContext, feature: Feature) {
    const runs = features().stageRuns(feature.id);
    const spent = spentOn(feature);
    const started = runs[0]?.startedAt;
    const line = {
      at: new Date().toISOString(),
      issue: feature.id,
      model: ctx.model?.id ?? null,
      attempts: runs.filter((run) => run.stage === 'implement').length,
      gate: 'pass',
      cost: spent?.cost ?? null,
      tokens: spent?.tokens ?? null,
      time_ms: started === undefined ? null : Date.now() - started,
    };
    try {
      appendFileSync(
        join(dataDirectory(), 'issues.jsonl'),
        `${JSON.stringify(line)}\n`,
        { mode: 0o600 },
      );
    } catch {
      // Telemetry is best effort.
    }
  }

  // Backlog.md is optional: without a Backlog project these are no-ops.
  async function backlogRun(
    ctx: ExtensionContext,
    feature: Feature,
    args: ReadonlyArray<string>,
  ): Promise<string | undefined> {
    if (
      !hasBacklog(feature.cwd) ||
      !ctx.isProjectTrusted() ||
      isSshRouted(pi.events)
    ) {
      return undefined;
    }
    const result = await pi
      .exec('backlog', [...args], { cwd: feature.cwd, timeout: gitTimeoutMs })
      .catch(() => undefined);
    return result?.code === 0 ? result.stdout : undefined;
  }

  async function backlogTaskId(
    ctx: ExtensionContext,
    feature: Feature,
  ): Promise<string | undefined> {
    const out = await backlogRun(ctx, feature, findArgs(feature.id));
    return out === undefined ? undefined : parseTasks(out)[0]?.id;
  }

  async function backlogOpen(ctx: ExtensionContext, feature: Feature) {
    if (await backlogTaskId(ctx, feature)) {
      return;
    }
    await backlogRun(
      ctx,
      feature,
      createArgs({
        id: feature.id,
        title: feature.title,
        description: artifact(feature, 'issue'),
        criteria: criteriaOf(feature).map((item) => item.text),
      }),
    );
  }

  async function backlogResults(
    ctx: ExtensionContext,
    feature: Feature,
    merged: ReadonlyArray<AcEntry>,
    notes: string,
  ) {
    const taskId = await backlogTaskId(ctx, feature);
    if (!taskId) {
      return;
    }
    await backlogRun(
      ctx,
      feature,
      acArgs(
        taskId,
        criteriaOf(feature).map((item) => ({
          n: item.n,
          passed: passed(merged, item.n),
        })),
      ),
    );
    await backlogRun(ctx, feature, notesArgs(taskId, notes));
  }

  async function mirror(ctx: ExtensionContext, feature: Feature) {
    mirrorIssue(ctx, feature);
    const name = feature.openspecChange;
    if (!name) {
      return;
    }
    try {
      const root = await changeRootOf(run, ctx.cwd, name);
      if (!root) {
        return;
      }
      writeChangeFiles(
        root,
        changeFiles({
          name,
          idea: artifact(feature, 'idea'),
          specs: artifact(feature, 'specs'),
          design: artifact(feature, 'proposal'),
          steps: stepRows(feature),
        }),
      );
    } catch (error) {
      toast(
        ctx,
        `OpenSpec sync failed: ${error instanceof Error ? error.message : 'unknown error'}`,
        'error',
      );
    }
  }

  async function reportValidity(ctx: ExtensionContext, feature: Feature) {
    const name = feature.openspecChange;
    if (name && (await changeIsValid(run, ctx.cwd, name)) === false) {
      toast(
        ctx,
        `OpenSpec change ${name} has validation errors. Run openspec validate ${name}.`,
        'warning',
      );
    }
  }

  async function createSpecChange(ctx: ExtensionContext, feature: Feature) {
    const name = feature.openspecChange;
    if (!name) {
      return;
    }
    const exists = await changeRootOf(run, ctx.cwd, name);
    if (!exists && !(await createChange(run, ctx.cwd, name))) {
      toast(ctx, `Could not create OpenSpec change ${name}.`, 'error');
      return;
    }
    await mirror(ctx, feature);
  }

  async function create(ctx: ExtensionContext, idea: string, kind: RecordKind) {
    const created =
      kind === 'issue'
        ? features().create({
            cwd: realOf(ctx.cwd),
            idea,
            stage: 'issue',
            sessionId: null,
            kind,
          })
        : await newFeature(ctx, idea);
    if (bind(ctx, created)) {
      await runStage(ctx, created, kind === 'issue' ? 'issue' : 'idea');
    }
  }

  async function enter(
    ctx: ExtensionContext,
    args: string,
    kind: RecordKind = 'feature',
  ) {
    if (ctx.mode !== 'tui' && ctx.mode !== 'rpc') {
      throw new Error(`/${kind} requires interactive TUI or RPC mode.`);
    }
    if (busy || !ctx.isIdle() || ctx.hasPendingMessages()) {
      toast(ctx, 'Wait for the agent to settle first.', 'warning');
      return;
    }
    if (ctx.model?.provider !== 'router') {
      toast(
        ctx,
        'Feature stages split strong and cheap models only on router/auto or router/review; the current model runs every stage.',
        'warning',
      );
    }
    const text = args.trim();
    if (text) {
      await create(ctx, text, kind);
      return;
    }
    if (bound) {
      if (bound.kind !== kind) {
        wrongKind(ctx, bound);
        return;
      }
      void decide(ctx);
      return;
    }
    const open = features()
      .list(ctx.cwd, { kind, real: realOf(ctx.cwd) })
      .filter((item) => item.status !== 'done');
    if (open.length) {
      const signal = new AbortController().signal;
      const index = await pick(
        ctx,
        kindLabel(kind),
        [
          `New ${kind}`,
          ...open.map(
            (item) =>
              `#${item.id} ${item.title} · ${item.stage} · ${item.status}`,
          ),
        ],
        signal,
      );
      if (index === undefined) {
        return;
      }
      const chosen = index > 0 ? open[index - 1] : undefined;
      if (chosen) {
        await resumeFeature(ctx, chosen.id, kind);
        return;
      }
    }
    const idea = await ask(
      ctx,
      kind === 'issue'
        ? 'What should this issue change?'
        : 'What would you like to build?',
    );
    if (idea) {
      await create(ctx, idea, kind);
    }
  }

  function wrongKind(ctx: ExtensionContext, item: Feature) {
    toast(
      ctx,
      item.kind === 'issue'
        ? `#${item.id} is an issue. Use /issue.`
        : `#${item.id} is a feature. Use /feature.`,
      'warning',
    );
  }

  function findFeature(
    ctx: ExtensionContext,
    id: number,
    kind: RecordKind = 'feature',
  ): Feature | undefined {
    const found = features().get(id);
    const real = realOf(ctx.cwd);
    if (
      !found ||
      (found.cwd !== ctx.cwd && found.cwd !== real && found.workspace !== real)
    ) {
      toast(ctx, `No ${kind} #${id} in this project.`, 'warning');
      return undefined;
    }
    if (found.kind !== kind) {
      wrongKind(ctx, found);
      return undefined;
    }
    return found;
  }

  async function handoff(
    ctx: ExtensionCommandContext,
    id?: number,
    kind: RecordKind = 'feature',
  ) {
    const target = id === undefined ? bound : findFeature(ctx, id, kind);
    if (target && target.kind !== kind) {
      wrongKind(ctx, target);
      return;
    }
    if (!target || stageOf(target) !== 'implement') {
      toast(
        ctx,
        'Nothing to hand off. Choose Implement in the plan first.',
        'warning',
      );
      return;
    }
    if (!placedHere(ctx, target)) {
      await showElsewhere(ctx, target);
      return;
    }
    if (target.id !== bound?.id && !bind(ctx, target)) {
      return;
    }
    const current = bound;
    if (!current) {
      return;
    }
    features().update(current.id, { handoff: true });
    const result = await ctx.newSession({
      withSession: async (next) => {
        await next.sendUserMessage(kickoff);
      },
    });
    if (result.cancelled) {
      features().update(current.id, { handoff: false });
      toast(ctx, 'Handoff cancelled.', 'info');
    }
  }

  async function resumeFeature(
    ctx: ExtensionContext,
    id: number,
    kind: RecordKind = 'feature',
  ) {
    const found = findFeature(ctx, id, kind);
    if (!found) {
      return;
    }
    if (busy || !ctx.isIdle() || ctx.hasPendingMessages()) {
      toast(ctx, 'Wait for the agent to settle first.', 'warning');
      return;
    }
    if (found.status === 'done') {
      toast(ctx, `${kindLabel(kind)} #${id} is done.`, 'info');
      return;
    }
    if (found.status === 'archived') {
      toast(
        ctx,
        `${kindLabel(kind)} #${id} is archived. Unarchive it in /${kind} list.`,
        'warning',
      );
      return;
    }
    if (!placedHere(ctx, found)) {
      await showElsewhere(ctx, found);
      return;
    }
    if (bind(ctx, found)) {
      // Follow-up issues are created without a drafted issue.
      if (stageOf(found) === 'issue' && !artifact(found, 'issue')) {
        void runStage(ctx, found, 'issue');
      } else {
        void decide(ctx);
      }
    }
  }

  function targetFeature(
    ctx: ExtensionContext,
    id?: number,
    kind: RecordKind = 'feature',
  ): Feature | undefined {
    if (id !== undefined) {
      return findFeature(ctx, id, kind);
    }
    if (!bound) {
      toast(ctx, `No ${kind} is bound to this session. Pass #N.`, 'warning');
      return undefined;
    }
    if (bound.kind !== kind) {
      wrongKind(ctx, bound);
      return undefined;
    }
    return bound;
  }

  function archiveFeature(ctx: ExtensionContext, id?: number) {
    const target = targetFeature(ctx, id);
    if (!target) {
      return;
    }
    if (bound?.id === target.id && !ctx.isIdle()) {
      toast(ctx, 'Wait for the agent to settle first.', 'warning');
      return;
    }
    if (!guardLease(ctx, target)) {
      return;
    }
    features().update(target.id, { status: 'archived', sessionId: null });
    if (bound?.id === target.id) {
      unbind(ctx);
    }
    render(ctx);
    toast(ctx, `Feature #${target.id} archived.`, 'info');
  }

  async function removeFeature(
    ctx: ExtensionContext,
    id?: number,
    kind: RecordKind = 'feature',
  ) {
    const target = targetFeature(ctx, id, kind);
    if (!target) {
      return;
    }
    if (bound?.id === target.id && !ctx.isIdle()) {
      toast(ctx, 'Wait for the agent to settle before deleting it.', 'warning');
      return;
    }
    if (!guardLease(ctx, target)) {
      return;
    }
    const choice = await pick(
      ctx,
      `Delete #${target.id} "${target.title}" permanently? Its artifacts and history are removed.`,
      ['Cancel', 'Delete'],
      new AbortController().signal,
    );
    if (choice !== 1 || !guardLease(ctx, target)) {
      return;
    }
    if (bound?.id === target.id) {
      unbind(ctx);
    }
    features().delete(target.id);
    render(ctx);
    toast(
      ctx,
      target.workspace
        ? `Issue #${target.id} deleted. Its worktree ${target.workspace} and branch ${target.branch ?? ''} remain; remove them yourself if no longer needed.`
        : `${kindLabel(target.kind)} #${target.id} deleted.`,
      'info',
    );
  }

  async function listFeatures(
    ctx: ExtensionContext,
    kind: RecordKind = 'feature',
  ) {
    const signal = new AbortController().signal;
    let showArchived = false;
    for (;;) {
      const all = features().list(ctx.cwd, {
        archived: true,
        kind,
        real: realOf(ctx.cwd),
      });
      if (!all.length) {
        toast(
          ctx,
          kind === 'issue'
            ? 'No issues in this project yet. Start one with /issue <description>.'
            : 'No features in this project yet. Start one with /feature <idea>.',
          'info',
        );
        return;
      }
      const archived = all.filter((item) => item.status === 'archived');
      const visible = showArchived
        ? all
        : all.filter((item) => item.status !== 'archived');
      const index = await pick(
        ctx,
        kind === 'issue' ? 'Issues' : 'Features',
        [
          ...visible.map(
            (item) =>
              `#${item.id} ${item.title} · ${item.stage} · ${item.status} · ${totalCost(item)}${item.closeReason ? ` · ${item.closeReason}` : ''}`,
          ),
          showArchived ? 'Hide archived' : `Show archived (${archived.length})`,
        ],
        signal,
      );
      if (index === undefined) {
        return;
      }
      if (index === visible.length) {
        showArchived = !showArchived;
        continue;
      }
      const chosen = visible[index];
      if (!chosen) {
        return;
      }
      const actions =
        chosen.status === 'archived'
          ? ['Unarchive', 'Costs by stage', 'Delete', 'Back']
          : chosen.status === 'done'
            ? ['Costs by stage', 'Delete', 'Back']
            : [
                'Resume',
                kind === 'issue' ? 'Cancel issue' : 'Archive',
                'Costs by stage',
                'Delete',
                'Back',
              ];
      const action = await pick(
        ctx,
        `#${chosen.id} ${chosen.title}`,
        actions,
        signal,
      );
      const label = action === undefined ? undefined : actions[action];
      if (label === 'Resume') {
        await resumeFeature(ctx, chosen.id, kind);
        return;
      }
      if (label === 'Costs by stage') {
        await showCosts(ctx, chosen, signal);
      } else if (label === 'Unarchive') {
        features().update(chosen.id, { status: 'paused', closeReason: null });
        render(ctx);
      } else if (label === 'Archive') {
        archiveFeature(ctx, chosen.id);
      } else if (label === 'Cancel issue') {
        await cancelIssue(ctx, chosen);
      } else if (label === 'Delete') {
        await removeFeature(ctx, chosen.id, kind);
      }
    }
  }

  async function dispatch(ctx: ExtensionCommandContext, args: string) {
    const command = parseFeatureArgs(args);
    switch (command.kind) {
      case 'start':
        await enter(ctx, '');
        return;
      case 'idea':
        await enter(ctx, command.text);
        return;
      case 'list':
        await listFeatures(ctx);
        return;
      case 'resume':
        if (command.id === undefined) {
          await enter(ctx, '');
        } else {
          await resumeFeature(ctx, command.id);
        }
        return;
      case 'implement':
        await handoff(ctx, command.id);
        return;
      case 'archive':
        archiveFeature(ctx, command.id);
        return;
      case 'delete':
        await removeFeature(ctx, command.id);
        return;
    }
  }

  async function dispatchIssue(ctx: ExtensionCommandContext, args: string) {
    const command = parseIssueArgs(args);
    switch (command.kind) {
      case 'start':
        await enter(ctx, '', 'issue');
        return;
      case 'idea':
        await enter(ctx, command.text, 'issue');
        return;
      case 'list':
        await listFeatures(ctx, 'issue');
        return;
      case 'resume':
        if (command.id === undefined) {
          await enter(ctx, '', 'issue');
        } else {
          await resumeFeature(ctx, command.id, 'issue');
        }
        return;
      case 'implement':
        await handoff(ctx, command.id, 'issue');
        return;
      case 'cancel': {
        const target = targetFeature(ctx, command.id, 'issue');
        if (target) {
          await cancelIssue(ctx, target);
        }
        return;
      }
      case 'delete':
        await removeFeature(ctx, command.id, 'issue');
        return;
    }
  }

  pi.registerCommand('feature', {
    description:
      'Idea → specs → plan → implement → verify: /feature [idea | list | resume | implement | archive | delete] [#N]',
    getArgumentCompletions: completeArgs([
      'list',
      'resume',
      'implement',
      'archive',
      'delete',
    ]),
    handler: (args, ctx) => dispatch(ctx, args),
  });
  pi.registerCommand('issue', {
    description:
      'Issue → isolate → plan → implement → verify → feedback → integrate: /issue [description | list | resume | implement | cancel | delete] [#N]',
    getArgumentCompletions: completeArgs([
      'list',
      'resume',
      'implement',
      'cancel',
      'delete',
    ]),
    handler: (args, ctx) => dispatchIssue(ctx, args),
  });
  pi.registerShortcut('ctrl+alt+p', {
    description: 'Open the feature flow',
    handler: (ctx) => enter(ctx, ''),
  });

  pi.on('session_start', (_event, ctx) => {
    unbind();
    try {
      const sessionId = ctx.sessionManager.getSessionId();
      const real = realOf(ctx.cwd);
      // An isolated issue binds only in its own worktree.
      const here = (item: Feature | undefined) =>
        item && (item.workspace === null || item.workspace === real)
          ? item
          : undefined;
      const pending = here(features().pendingHandoff(ctx.cwd, real));
      const inWorktree = features().byWorkspace(real);
      const claimed =
        inWorktree ??
        here(features().bySession(sessionId)) ??
        (pending && features().claimHandoff(pending.id) ? pending : undefined);
      if (!claimed || !bind(ctx, claimed)) {
        render(ctx);
        return;
      }
      if (claimed === inWorktree) {
        enterWorktree(ctx, claimed);
      }
    } catch (error) {
      toast(
        ctx,
        `Feature store unavailable: ${error instanceof Error ? error.message : 'unknown error'}`,
        'error',
      );
    }
  });
  pi.on('session_tree', (_event, ctx) => {
    dialog?.abort();
    dialog = undefined;
    epoch++;
    lastPin = undefined;
    render(ctx);
  });
  pi.on('session_shutdown', () => {
    unbind();
    store?.close();
    store = undefined;
  });

  pi.on('tool_call', ({ toolName }) => {
    // Stops a runaway issue; an unknown cost (telemetry off) does not block.
    if (bound?.kind === 'issue') {
      const spent = spentOn(bound);
      if (spent !== undefined && spent.cost > issueBudgetUsd) {
        return {
          block: true,
          terminate: true,
          reason: `Issue #${bound.id} reached its $${issueBudgetUsd} budget. Stop and report to the user.`,
        };
      }
    }
    // Issue runs hold repository access and shell access, so fetched content
    // must not reach them (lethal trifecta).
    if (
      bound?.kind === 'issue' &&
      (issueEgressTools.has(toolName) || toolName.startsWith('mcp__'))
    ) {
      return {
        block: true,
        reason:
          'Issue runs have no web or MCP access. Research in a separate /research session.',
      };
    }
    if (!bound || !stageSpecs[stageOf(bound)].readOnly) {
      return;
    }
    const definition = pi.getAllTools().find((tool) => tool.name === toolName);
    if (!isReadOnlyTool(toolName, definition?.sourceInfo)) {
      return {
        block: true,
        reason:
          'This feature stage is read-only. Accept the stage or choose Implement to enable tools.',
      };
    }
  });

  function contextFor(feature: Feature): string {
    const stage = stageOf(feature);
    if (stage === 'implement') {
      const rows = stepRows(feature);
      return [
        executionInstructions(
          rows.map((step) => step.title),
          rows.map((step) => step.status),
        ),
        gated(feature) ? acBlock(criteriaOf(feature), acResults(feature)) : '',
        section('Approved plan', artifact(feature, 'plan')),
        section(
          'Verification findings and fix steps',
          artifact(feature, 'verify'),
        ),
      ]
        .filter(Boolean)
        .join('\n\n');
    }
    if (!stageSpecs[stage].readOnly) {
      return '';
    }
    return [
      `[${kindLabel(feature.kind).toUpperCase()} #${feature.id} · ${stageSpecs[stage].label}]\nUse only these tools: ${readOnlyToolNames.join(', ')}; every other tool call is blocked. Do not edit files or run checks.`,
      section('Idea', artifact(feature, 'idea') || feature.idea),
      section('Issue', artifact(feature, 'issue')),
      section('Specs', artifact(feature, 'specs')),
      section('Proposal', artifact(feature, 'proposal')),
      section('Plan', artifact(feature, 'plan')),
      section('Outcome', artifact(feature, 'outcome')),
    ]
      .filter(Boolean)
      .join('\n\n');
  }

  pi.on('before_agent_start', (event) => {
    const current = bound;
    if (!current) {
      return;
    }
    const content = contextFor(current);
    if (content) {
      // A named system-prompt section: visible to the model and to /doctor,
      // unlike a hidden message.
      event.systemPromptOptions.sections.feature = content;
    }
  });

  pi.on('context', ({ messages }) => {
    const typeOf = (message: object) =>
      'customType' in message ? message.customType : undefined;
    const last = messages.findLastIndex(
      (message) => typeOf(message) === CONTEXT,
    );
    return {
      messages: messages.filter(
        (message, index) =>
          typeOf(message) !== CONTEXT ||
          (bound !== undefined && index === last),
      ),
    };
  });

  // AC results count only from runs that ran bash, stamped with the HEAD
  // they were checked against.
  function recordResults(
    ctx: ExtensionContext,
    feature: Feature,
    messages: ReadonlyArray<RunMessage>,
  ) {
    if (!gated(feature)) {
      return;
    }
    const markers = messages.flatMap((message) =>
      message.role === 'assistant' ? parseMarkers(textOf(message)) : [],
    );
    if (!markers.length) {
      return;
    }
    const bashRuns = messages.filter(
      (message) => message.role === 'toolResult' && message.toolName === 'bash',
    );
    // pi sets isError on a bash result whose exit code is not 0.
    const passingRun = bashRuns.some((message) => message.isError !== true);
    if (!passingRun) {
      toast(
        ctx,
        bashRuns.length
          ? 'AC PASS needs a bash check that exits 0 in this turn.'
          : 'AC results need a check run in this turn.',
        'warning',
      );
    }
    const accepted = passingRun
      ? markers
      : markers.filter((marker) => marker.result === 'FAIL');
    if (!accepted.length) {
      return;
    }
    const merged = mergeResults(
      acResults(feature),
      accepted,
      criteriaOf(feature),
      headSync(feature.workspace ?? ctx.cwd),
      Date.now(),
    );
    features().addArtifact(feature.id, 'ac', JSON.stringify(merged));
    mirrorIssue(ctx, feature);
    void backlogResults(
      ctx,
      feature,
      merged,
      accepted
        .map((entry) => `AC-${entry.n} ${entry.result}: ${entry.evidence}`)
        .join('\n'),
    );
  }

  function checksOf(feature: Feature): Array<Check> {
    return checks(artifact(feature, 'issue'));
  }

  // Gate results come only from pi's bash tool messages for the listed checks,
  // so the model's own PASS text never counts.
  function recordCheckRuns(
    ctx: ExtensionContext,
    feature: Feature,
    messages: ReadonlyArray<RunMessage>,
    list: ReadonlyArray<Check>,
  ) {
    roundRuns = collectRuns(messages, list);
    const rev = headSync(feature.workspace ?? ctx.cwd);
    const merged = mergeResults(
      acResults(feature),
      runMarkers(roundRuns),
      criteriaOf(feature),
      rev,
      Date.now(),
    );
    features().addArtifact(feature.id, 'ac', JSON.stringify(merged));
    mirrorIssue(ctx, feature);
    void backlogResults(ctx, feature, merged, evidenceNotes(roundRuns, rev));
  }

  // A check the model skipped gets one more request. Failing checks keep their
  // compacted report for the fix path, which the gate already routes to.
  pi.on('agent_before_settle', (event) => {
    const current = bound;
    if (
      !current ||
      !checking ||
      stageOf(current) !== 'integrate' ||
      !gated(current)
    ) {
      return;
    }
    const list = checksOf(current);
    const missing = list.filter(
      (check) => !roundRuns.some((run) => run.n === check.n),
    );
    if (missing.length && checkRounds < maxVerifyAttempts) {
      checkRounds++;
      return {
        entries: [
          ...event.entries,
          {
            type: 'custom_message',
            customType: 'feature-checks',
            content: `Run each check with bash exactly as written, then stop and do not edit files: ${missing
              .map((check) => `AC-${check.n} \`${check.command}\``)
              .join('; ')}.`,
            display: true,
          },
        ],
        continue: true,
      };
    }
    if (roundRuns.some((run) => !passedRun(run))) {
      features().addArtifact(
        current.id,
        'verify',
        failureReport(roundRuns, checkRounds),
      );
    }
  });

  pi.on('agent_start', () => {
    runText = '';
    progressed = false;
  });

  pi.on('agent_end', ({ messages }, ctx) => {
    const current = bound;
    if (!current) {
      return;
    }
    if (stageOf(current) === 'integrate' && checking) {
      const list = checksOf(current);
      if (gated(current) && list.length) {
        recordCheckRuns(ctx, current, messages, list);
      } else {
        recordResults(ctx, current, messages);
      }
      return;
    }
    if (stageOf(current) === 'implement') {
      recordResults(ctx, current, messages);
      let next = statuses;
      for (const message of messages) {
        if (message.role === 'assistant') {
          next = applyMarkers(next, textOf(message));
        }
      }
      let changed = false;
      next.forEach((status, index) => {
        if (status !== statuses[index]) {
          features().setStepStatus(current.id, index + 1, status);
          progressed = true;
          changed = true;
        }
      });
      statuses = next;
      if (changed) {
        void mirror(ctx, current);
      }
      render(ctx);
      return;
    }
    const last = messages.at(-1);
    runText =
      last?.role === 'assistant' && last.stopReason === 'stop'
        ? textOf(last)
        : '';
  });

  pi.on('agent_settled', ({ aborted }, ctx) => {
    const wasExpecting = expecting;
    const wasChecking = checking;
    checking = false;
    const text = runText;
    expecting = false;
    runText = '';
    const current = bound;
    if (!current || aborted || ctx.hasPendingMessages()) {
      return;
    }
    const stage = stageOf(current);
    if (stage === 'integrate' && wasChecking) {
      void completeIntegrate(ctx, current);
      return;
    }
    if (stage === 'implement') {
      if (isFinished(statuses)) {
        const next = transition(current.kind, 'implement', 'accept');
        if (next) {
          const updated = enterStage(ctx, current, next);
          void runStage(ctx, updated, next);
        }
        return;
      }
      const madeProgress = progressed;
      progressed = false;
      if (madeProgress && !statuses.includes('blocked')) {
        pi.sendUserMessage(resume);
        return;
      }
      void decide(ctx);
      return;
    }
    if (!wasExpecting) {
      return;
    }
    const spec = stageSpecs[stage];
    if (spec.artifact && text.trim()) {
      features().addArtifact(current.id, spec.artifact, text);
      void mirror(ctx, current);
      if (
        stage === 'verify' &&
        gated(current) &&
        !evidenceGate(acResults(current), criteriaOf(current)) &&
        /^#{1,6}\s*Verdict\b[\s\S]*\bACCEPT\b/mu.test(text)
      ) {
        toast(ctx, 'Stored evidence does not support ACCEPT.', 'warning');
      }
    }
    void decide(ctx);
  });
}
