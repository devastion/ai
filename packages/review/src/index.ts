import { defineExtensionConfig } from '@devastion/config/extension';
import { createDialogs } from '@devastion/ui/dialogs';
import type { Choice, Picked } from '@devastion/ui/dialogs';
import { statusText } from '@devastion/ui/display';
import type {
  ExtensionAPI,
  ExtensionCommandContext,
  ExtensionContext,
} from '@earendil-works/pi-coding-agent';
import { name, schema } from './config.ts';
import {
  checkoutPr,
  commitTitle,
  currentBranch,
  defaultBranch,
  isDirty,
  isRepo,
  localBranches,
  mergeBase,
  prInfo,
  recentCommits,
  switchTo,
} from './git.ts';
import type { Exec } from './git.ts';
import {
  defaultKind,
  parseArgs,
  parsePrNumber,
  targetSentence,
} from './target.ts';
import type { Facts, Kind, Target } from './target.ts';

const SESSION_ENTRY = 'review-session';
const END_ENTRY = 'review-end';
const WIDGET = 'review';
const SKILL_COMMAND = 'skill:review';
const TRIAGE_COMMAND = 'skill:review-triage';
const KINDS: ReadonlyArray<Kind> = ['uncommitted', 'branch', 'commit', 'pr'];

const KIND_CHOICES: Record<Kind, Choice<Kind>> = {
  uncommitted: {
    value: 'uncommitted',
    label: 'Uncommitted changes',
    description: 'staged, unstaged and untracked, against HEAD',
  },
  branch: {
    value: 'branch',
    label: 'Branch',
    description: 'this branch against another local branch',
  },
  commit: {
    value: 'commit',
    label: 'Commit',
    description: 'one of the last 20 commits',
  },
  pr: {
    value: 'pr',
    label: 'Pull request',
    description: 'check out a GitHub pull request and review it',
  },
};

type EndChoice = 'return' | 'summary' | 'fix';

const END_CHOICES: ReadonlyArray<Choice<EndChoice>> = [
  { value: 'return', label: 'Return' },
  { value: 'summary', label: 'Return with a summary' },
  { value: 'fix', label: 'Return and fix the findings' },
];

const SUMMARY_PROMPT =
  'Summarize this review for the conversation you return to. Use these sections: Target (what was reviewed, and the git command that showed it), Verdict (one line: whether the change can ship, and what blocks it), Findings (P0 blocking, then P1 should fix, then P2–P3 nit; each with its priority, path:line, why it matters and the fix), and Not checked (what the review did not cover). Keep it short and factual, and add no findings the review did not make.';

const TRIAGE_PROMPT = `/${TRIAGE_COMMAND} the findings of the review above: verify each one, then let me pick what to fix.`;

const FIX_PROMPT =
  "Fix the review findings: the P0 (blocking) ones first, then the P1 (should fix) ones. Explain any finding you skip and why. Run the project's checks, then report what you changed and the results.";

interface ReviewSession {
  originId: string | null;
  originBranch: string | null;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}

function isReviewSession(value: unknown): value is ReviewSession {
  return (
    typeof value === 'object' &&
    value !== null &&
    'originId' in value &&
    isNullableString(value.originId) &&
    'originBranch' in value &&
    isNullableString(value.originBranch)
  );
}

function activeSession(
  ctx: Pick<ExtensionContext, 'sessionManager'>,
): ReviewSession | undefined {
  let session: ReviewSession | undefined;
  for (const entry of ctx.sessionManager.getBranch()) {
    if (entry.type !== 'custom') {
      continue;
    }
    if (entry.customType === END_ENTRY) {
      session = undefined;
    } else if (
      entry.customType === SESSION_ENTRY &&
      isReviewSession(entry.data)
    ) {
      session = entry.data;
    }
  }
  return session;
}

function showWidget(ctx: ExtensionContext): void {
  if (!ctx.hasUI) {
    return;
  }
  ctx.ui.setWidget(
    WIDGET,
    activeSession(ctx) === undefined
      ? undefined
      : [statusText(ctx.ui.theme, 'Review session · /end-review to return')],
  );
}

function pickValue<V extends string>(
  picked: Picked<V> | undefined,
): V | undefined {
  return picked !== undefined && 'value' in picked ? picked.value : undefined;
}

async function guarded(
  ctx: ExtensionCommandContext,
  run: () => Promise<void>,
): Promise<void> {
  try {
    await run();
  } catch (error) {
    ctx.ui.notify(errorMessage(error), 'error');
  }
}

function followUpPrompt(
  choice: EndChoice,
  inPlace: boolean,
  triage: boolean,
): string | undefined {
  if (choice === 'fix') {
    return triage ? TRIAGE_PROMPT : FIX_PROMPT;
  }
  if (choice === 'summary' && inPlace) {
    return SUMMARY_PROMPT;
  }
  return undefined;
}

export default function review(pi: ExtensionAPI): void {
  const config = defineExtensionConfig(pi, { name, schema });
  if (!config.get().enabled) {
    return;
  }
  const dialogs = createDialogs(pi, name);
  const exec: Exec = (command, args, options) =>
    pi.exec(command, args, options);

  async function refusal(
    ctx: ExtensionCommandContext,
  ): Promise<string | undefined> {
    if (!pi.getCommands().some((command) => command.name === SKILL_COMMAND)) {
      return 'The review skill is not loaded.';
    }
    if (!(await isRepo(exec, ctx.cwd))) {
      return 'Review needs a git repository.';
    }
    if (!ctx.isIdle()) {
      return 'Wait for the agent to finish before /review.';
    }
    if (activeSession(ctx) !== undefined) {
      return 'A review session is already active: /end-review first.';
    }
    return undefined;
  }

  async function branchTarget(
    ctx: ExtensionCommandContext,
    current: string | null,
    base: string,
  ): Promise<Target | undefined> {
    const others = (await localBranches(exec, ctx.cwd)).filter(
      (branch) => branch !== current,
    );
    const ordered = others.includes(base)
      ? [base, ...others.filter((branch) => branch !== base)]
      : others;
    if (ordered.length === 0) {
      ctx.ui.notify('No other local branch to review against.', 'warning');
      return undefined;
    }
    const picked = pickValue(
      await dialogs.select(ctx, {
        title: 'Review against which branch?',
        options: ordered.map((branch) => ({ value: branch, label: branch })),
      }),
    );
    return picked === undefined ? undefined : { kind: 'branch', base: picked };
  }

  async function commitTarget(
    ctx: ExtensionCommandContext,
  ): Promise<Target | undefined> {
    const commits = await recentCommits(exec, ctx.cwd);
    if (commits.length === 0) {
      ctx.ui.notify('No commits to review.', 'warning');
      return undefined;
    }
    const sha = pickValue(
      await dialogs.select(ctx, {
        title: 'Review which commit?',
        options: commits.map((commit) => ({
          value: commit.sha,
          label: `${commit.sha.slice(0, 7)} ${commit.title}`,
        })),
      }),
    );
    return sha === undefined ? undefined : { kind: 'commit', sha };
  }

  async function prTarget(
    ctx: ExtensionCommandContext,
  ): Promise<Target | undefined> {
    const answer = await dialogs.input(ctx, {
      title: 'Pull request number or URL',
    });
    if (answer === undefined) {
      return undefined;
    }
    const number = parsePrNumber(answer.trim());
    if (number === undefined) {
      ctx.ui.notify(`Not a pull request number or URL: ${answer}`, 'error');
      return undefined;
    }
    return { kind: 'pr', number };
  }

  async function chooseTarget(
    ctx: ExtensionCommandContext,
  ): Promise<Target | undefined> {
    const branch = await currentBranch(exec, ctx.cwd);
    const base = await defaultBranch(exec, ctx.cwd);
    const first = defaultKind({
      dirty: await isDirty(exec, ctx.cwd, true),
      branch,
      defaultBranch: base,
    });
    const kind = pickValue(
      await dialogs.select(ctx, {
        title: 'Review what?',
        options: [first, ...KINDS.filter((k) => k !== first)].map(
          (k) => KIND_CHOICES[k],
        ),
      }),
    );
    switch (kind) {
      case undefined:
        return undefined;
      case 'uncommitted':
        return { kind: 'uncommitted' };
      case 'branch':
        return branchTarget(ctx, branch, base);
      case 'commit':
        return commitTarget(ctx);
      case 'pr':
        return prTarget(ctx);
    }
  }

  async function preparePr(
    ctx: ExtensionCommandContext,
    number: number,
  ): Promise<Facts | undefined> {
    const info = await prInfo(exec, ctx.cwd, number);
    if (await isDirty(exec, ctx.cwd, false)) {
      ctx.ui.notify(
        'Commit or stash the changes to tracked files before reviewing a pull request.',
        'warning',
      );
      return undefined;
    }
    const approved = await dialogs.confirm(ctx, {
      title: `Check out PR #${number} (${info.head})?`,
    });
    if (!approved) {
      return undefined;
    }
    await checkoutPr(exec, ctx.cwd, number);
    return {
      title: info.title,
      head: info.head,
      base: info.base,
      mergeBase: await mergeBase(exec, ctx.cwd, info.base),
    };
  }

  async function prepare(
    ctx: ExtensionCommandContext,
    target: Target,
  ): Promise<Facts | undefined> {
    switch (target.kind) {
      case 'uncommitted':
        return {};
      case 'branch':
        return { mergeBase: await mergeBase(exec, ctx.cwd, target.base) };
      case 'commit':
        return { title: await commitTitle(exec, ctx.cwd, target.sha) };
      case 'pr':
        return preparePr(ctx, target.number);
    }
  }

  async function startReview(
    args: string,
    ctx: ExtensionCommandContext,
  ): Promise<void> {
    const parsed = parseArgs(args);
    if ('error' in parsed) {
      ctx.ui.notify(parsed.error, 'error');
      return;
    }
    const refused = await refusal(ctx);
    if (refused !== undefined) {
      ctx.ui.notify(refused, 'warning');
      return;
    }
    const target = parsed.target ?? (await chooseTarget(ctx));
    if (target === undefined) {
      return;
    }
    const originBranch = await currentBranch(exec, ctx.cwd);
    const facts = await prepare(ctx, target);
    if (facts === undefined) {
      return;
    }
    const sentence = targetSentence(target, facts);
    await ctx.waitForIdle();
    const [first] = ctx.sessionManager.getEntries();
    const originId =
      first === undefined ? null : ctx.sessionManager.getLeafId();
    if (first !== undefined && originId !== null) {
      await ctx.navigateTree(first.id, { summarize: false, label: 'review' });
      ctx.ui.setEditorText('');
    }
    pi.appendEntry(SESSION_ENTRY, { originId, originBranch });
    showWidget(ctx);
    const instruction = parsed.extra
      ? `${sentence}\n\n${parsed.extra}`
      : sentence;
    pi.sendUserMessage(`/skill:review ${instruction}`, {
      expandPromptTemplates: true,
    });
  }

  async function offerSwitchBack(
    ctx: ExtensionCommandContext,
    originBranch: string | null,
  ): Promise<void> {
    if (
      originBranch === null ||
      (await currentBranch(exec, ctx.cwd)) === originBranch
    ) {
      return;
    }
    if (await isDirty(exec, ctx.cwd, true)) {
      return;
    }
    const confirmed = await dialogs.confirm(ctx, {
      title: `Switch back to ${originBranch}?`,
      body: `git switch ${originBranch}`,
    });
    if (confirmed) {
      await switchTo(exec, ctx.cwd, originBranch);
    }
  }

  async function endReview(ctx: ExtensionCommandContext): Promise<void> {
    if (!ctx.isIdle()) {
      ctx.ui.notify(
        'Wait for the agent to finish before /end-review.',
        'warning',
      );
      return;
    }
    const session = activeSession(ctx);
    if (session === undefined) {
      ctx.ui.notify('No review session to end.', 'info');
      return;
    }
    const choice = pickValue(
      await dialogs.select(ctx, {
        title: 'End the review',
        options: END_CHOICES,
      }),
    );
    if (choice === undefined) {
      return;
    }
    await ctx.waitForIdle();
    const { originId, originBranch } = session;
    if (originId === null) {
      pi.appendEntry(END_ENTRY);
    } else {
      await ctx.navigateTree(
        originId,
        choice === 'return'
          ? { summarize: false }
          : {
              summarize: true,
              customInstructions: SUMMARY_PROMPT,
              replaceInstructions: true,
            },
      );
    }
    await offerSwitchBack(ctx, originBranch);
    const followUp = followUpPrompt(
      choice,
      originId === null,
      pi.getCommands().some((command) => command.name === TRIAGE_COMMAND),
    );
    if (followUp !== undefined) {
      pi.sendUserMessage(followUp);
    }
  }

  pi.on('session_start', (_event, ctx) => {
    showWidget(ctx);
  });
  pi.on('session_tree', (_event, ctx) => {
    showWidget(ctx);
  });

  pi.registerCommand('review', {
    description:
      'Review uncommitted changes, a branch, a commit or a pull request in a branch of its own',
    handler: (args, ctx) => guarded(ctx, () => startReview(args, ctx)),
  });
  pi.registerCommand('end-review', {
    description: 'Return from the review session',
    handler: (_args, ctx) => guarded(ctx, () => endReview(ctx)),
  });
}
