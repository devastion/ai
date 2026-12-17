import type {
  ExtensionAPI,
  ExtensionCommandContext,
} from '@earendil-works/pi-coding-agent';
import { SessionManager } from '@earendil-works/pi-coding-agent';

import { completeArgs } from '../../../apps/pi/lib/completions.ts';
import { isSshRouted } from '../../../apps/pi/lib/events.ts';
import { sessionMask } from '../../../apps/pi/lib/secrets.ts';
import { choose } from '../../../apps/pi/lib/ui/choose.ts';
import { displayLabel, inspectText } from '../../../apps/pi/lib/ui/index.ts';
import { toast } from '../../../apps/pi/lib/ui/toast.ts';

const usage = 'Usage: /brag [days] (1 to 730, default 90)';
const limit = 200;
const paste = 'Paste a request into the editor';

type Section = { rows: Array<string>; note?: string };

async function commits(
  pi: ExtensionAPI,
  cwd: string,
  days: number,
  clean: (text: string) => string,
  signal: AbortSignal,
): Promise<Section> {
  const git = (args: Array<string>) =>
    pi.exec('git', ['--no-pager', '-c', 'core.fsmonitor=false', ...args], {
      cwd,
      signal,
      timeout: 5000,
      maxBuffer: 512 * 1024,
    });
  const email = await git(['config', 'user.email']);
  const author = email.stdout.trim();
  if (email.code !== 0 || !author || author.includes('\n')) {
    return {
      rows: [],
      note: 'No Git user.email set, so commits were skipped.',
    };
  }
  const log = await git([
    'log',
    '--no-merges',
    '--fixed-strings',
    `--author=<${author}>`,
    `--since=${days}.days.ago`,
    '--date=short',
    '--format=%ad %h %s',
    `--max-count=${limit}`,
  ]);
  if (log.code !== 0 && !log.truncated) {
    return { rows: [], note: 'Not a Git repository, or git log failed.' };
  }
  const rows = log.stdout
    .split('\n')
    .filter(Boolean)
    .map((row) => clean(row));
  return {
    rows,
    note: log.truncated ? 'Git output was truncated.' : undefined,
  };
}

async function sessions(
  ctx: ExtensionCommandContext,
  days: number,
  clean: (text: string) => string,
  signal: AbortSignal,
): Promise<Section> {
  const manager = ctx.sessionManager;
  const directory = manager.getSessionDir();
  if (!directory) {
    return { rows: [], note: 'Session directory unavailable.' };
  }
  const since = Date.now() - days * 86_400_000;
  const current = manager.getSessionFile();
  const found = await SessionManager.list(
    ctx.cwd,
    directory,
    undefined,
    signal,
  );
  const rows = found
    .filter(
      (info) =>
        info.cwd === ctx.cwd &&
        info.path !== current &&
        info.modified.getTime() >= since,
    )
    .toSorted((a, b) => b.modified.getTime() - a.modified.getTime())
    .slice(0, limit)
    .map(
      (info) =>
        `${info.modified.toISOString().slice(0, 10)} ${clean(info.name || info.firstMessage) || 'Untitled'}`,
    );
  return { rows };
}

function section(title: string, { rows, note }: Section) {
  return [
    `## ${title}`,
    '',
    ...(rows.length ? rows.map((row) => `- ${row}`) : ['None found.']),
    ...(note ? ['', note] : []),
  ].join('\n');
}

export default function brag(pi: ExtensionAPI) {
  const lifetime = new AbortController();
  pi.on('session_shutdown', () => lifetime.abort());
  pi.registerCommand('brag', {
    description:
      'Collect your recent commits and Pi sessions here as raw evidence for a brag document',
    getArgumentCompletions: completeArgs(['30', '90', '180', '365']),
    async handler(args, ctx) {
      if (!ctx.hasUI) {
        process.stderr.write('/brag requires UI.\n');
        return;
      }
      const value = args.trim() || '90';
      const days = Number(value);
      if (!/^\d+$/.test(value) || days < 1 || days > 730) {
        toast(ctx, usage, 'warning');
        return;
      }
      if (!ctx.isProjectTrusted() || isSshRouted(pi.events)) {
        toast(ctx, '/brag requires a trusted local project.', 'warning');
        return;
      }
      const { mask } = sessionMask(pi.events);
      const clean = (text: string) =>
        mask(displayLabel(mask(text)))
          .replaceAll(/\s+/g, ' ')
          .slice(0, 160);
      const signal = AbortSignal.any([
        lifetime.signal,
        AbortSignal.timeout(15_000),
      ]);
      const [repo, history] = await Promise.all([
        commits(pi, ctx.cwd, days, clean, signal).catch(() => ({
          rows: [],
          note: 'Git history unavailable.',
        })),
        sessions(ctx, days, clean, signal).catch(() => ({
          rows: [],
          note: 'Sessions unavailable.',
        })),
      ]);
      if (lifetime.signal.aborted || !ctx.isProjectTrusted()) {
        return;
      }
      if (!repo.rows.length && !history.rows.length) {
        toast(
          ctx,
          [
            `No commits or sessions here in the last ${days} days.`,
            repo.note,
            history.note,
          ]
            .filter(Boolean)
            .join('\n'),
          'info',
        );
        return;
      }
      const report = [
        `# Work activity, last ${days} days`,
        '',
        'Activity only. Outcomes, my part and impact still need confirming.',
        '',
        section('Commits by my Git identity in this repository', repo),
        '',
        section('Pi sessions in this directory', history),
      ].join('\n');
      if (ctx.mode !== 'tui') {
        toast(ctx, report, 'info');
        return;
      }
      await inspectText(ctx, 'Brag evidence', report);
      const choice = await choose(ctx, 'Use this activity?', [paste, 'Close']);
      if (
        choice.kind !== 'choice' ||
        choice.values[0] !== 0 ||
        lifetime.signal.aborted ||
        !ctx.isProjectTrusted()
      ) {
        return;
      }
      ctx.ui.pasteToEditor(
        `Apply personal-positioning and add this activity to my evidence bank. Group it into themes, then ask me about outcomes and my part one item at a time. Do not infer results from commit subjects or session titles.\n\n${report}`,
      );
    },
  });
}
