import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

import {
  checklistQuery,
  exportMarkdown,
  label,
  qaCommand,
  resetOnBranch,
} from '../lib/command.ts';

const usage = `Usage: /qa-session start <title> | add <scenario> | summary | export <new.md>
/qa-session pass|fail|blocked|pending <id> [observation]
Starting again or changing branch clears this in-memory checklist.`;
const statuses = {
  pass: 'passed',
  fail: 'failed',
  blocked: 'blocked',
  pending: 'pending',
} as const;
type Item = { scenario: string; status: keyof typeof statuses; note: string };

export default function qaSession(pi: ExtensionAPI) {
  let title = '';
  const items: Array<Item> = [];
  resetOnBranch(pi, () => {
    title = '';
    items.length = 0;
  });
  function rows() {
    return items.map(
      ({ scenario, status, note }, i) =>
        `${i + 1}. ${statuses[status]} · ${scenario}${note ? ` — ${note}` : ''}`,
    );
  }
  const off = pi.events.on(checklistQuery, (reply) => {
    if (typeof reply === 'function') {
      Reflect.apply(reply, undefined, [
        rows().map((row) => `${title} · ${row}`),
      ]);
    }
  });
  pi.on('session_shutdown', off);
  qaCommand(
    pi,
    'qa-session',
    'Track a manual QA checklist in memory and export Markdown',
    (args, ctx) => {
      const [action, ...rest] = args.split(/ +/u);
      const value = rest.join(' ');
      if (action === 'start' && value) {
        title = label(pi, value);
        items.length = 0;
        return `Started ${title}. Add a scenario with /qa-session add <scenario>.`;
      }
      if (!title) {
        return usage;
      }
      if (action === 'add' && value) {
        if (items.length >= 100) {
          return 'Checklist full (100 items). Export before starting again.';
        }
        items.push({ scenario: label(pi, value), status: 'pending', note: '' });
        return `Added item ${items.length}.`;
      }
      if (
        action === 'pass' ||
        action === 'fail' ||
        action === 'blocked' ||
        action === 'pending'
      ) {
        const id = rest.shift() ?? '';
        const item = items[Number(id) - 1];
        if (!/^[1-9]\d*$/u.test(id) || !item) {
          return 'Choose an existing item number from /qa-session summary.';
        }
        item.status = action;
        item.note = label(pi, rest.join(' '));
        return `Item ${id} · ${statuses[action]}`;
      }
      if (
        ((!action || action === 'summary') && !value) ||
        (action === 'export' && value)
      ) {
        const counts = Object.entries(statuses).map(
          ([key, status]) =>
            `${items.filter((item) => item.status === key).length} ${status}`,
        );
        const text = [
          '# Manual QA',
          '',
          `    ${label(pi, title)}`,
          '',
          counts.join(' · '),
          '',
          ...rows().map((row) => `    ${label(pi, row)}`),
        ].join('\n');
        if (action === 'export') {
          exportMarkdown(ctx, value, text);
          return;
        }
        return text;
      }
      return usage;
    },
  );
}
