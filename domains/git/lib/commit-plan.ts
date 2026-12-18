import { Type } from 'typebox';
import { Check } from 'typebox/value';

import { safeGitText as safeText } from './git-changes.ts';

const conventional = /^[a-z][a-z\d-]*(?:\([^()\s]+\))?!?: \S/u;
const repositoryPrefix = /^(?:\[[^\]\n]{1,24}\]|[A-Za-z][\w-]{0,19}:) /u;
const ticketSubject = /^(\[?)([A-Z][A-Z\d]{1,14})-\d+(\]?)(:? )/u;
const draftSchema = Type.Array(
  Type.Object(
    {
      ids: Type.Array(Type.Integer({ minimum: 1 }), { minItems: 1 }),
      subject: Type.String(),
      body: Type.Optional(Type.String()),
    },
    { additionalProperties: false },
  ),
  { minItems: 1 },
);
export type Style = 'imperative' | 'conventional';
type Convention = { style: Style | 'repository'; prefix?: string };
export type Commit = { message: string; changes: Array<Change> };
export type Change = {
  status: string;
  mode: string;
  oid: string;
  path: string;
  from: string | undefined;
};

function branchTicketPrefix(history: Array<string>, ref: string) {
  const [, open, project, close, separator] =
    history[0]?.match(ticketSubject) ?? [];
  if (
    !project ||
    Boolean(open) !== Boolean(close) ||
    !history.every(
      (subject) =>
        subject.match(ticketSubject)?.slice(1).join('') ===
        `${open}${project}${close}${separator}`,
    )
  ) {
    return undefined;
  }
  const tickets = new Set(
    Array.from(ref.matchAll(/\b([A-Z][A-Z\d]{1,14})-(\d+)\b/giu))
      .filter((ticket) => ticket[1]?.toUpperCase() === project)
      .map((ticket) => ticket[2]),
  );
  const [number] = tickets;
  if (number === undefined || tickets.size !== 1) {
    throw new Error(
      `The repository uses ${project} ticket prefixes, but the branch does not identify one ticket. Use a ticket-named branch or pass --imperative or --conventional.`,
    );
  }
  return `${open}${project}-${number}${close}${separator}`;
}

export function inferConvention(
  history: Array<string>,
  ref: string,
): Convention {
  if (history.length > 1) {
    if (history.every((subject) => conventional.test(subject))) {
      return { style: 'conventional' };
    }
    const ticket = branchTicketPrefix(history, ref);
    if (ticket) {
      return { style: 'repository', prefix: ticket };
    }
    const prefix = history[0]?.match(repositoryPrefix)?.[0];
    if (
      prefix &&
      safeText(prefix) === prefix &&
      history.every((subject) => subject.startsWith(prefix))
    ) {
      return { style: 'repository', prefix };
    }
  }
  return { style: 'imperative' };
}

const segmenter = new Intl.Segmenter();
const characters = (value: string) =>
  Array.from(segmenter.segment(value), ({ segment }) => segment);

function wrapBody(body: string) {
  return body
    .trim()
    .split('\n')
    .map((line) => {
      const lines: Array<string> = [];
      let row = '';
      for (const word of line.trim().split(/\s+/u)) {
        const letters = characters(word);
        if (row && characters(row).length + 1 + letters.length > 72) {
          lines.push(row);
          row = '';
        }
        while (letters.length > 72) {
          lines.push(letters.splice(0, 72).join(''));
        }
        row = [row, letters.join('')].filter(Boolean).join(' ');
      }
      return [...lines, row].join('\n');
    })
    .join('\n');
}

export function validatePlan(
  draft: unknown,
  changes: Array<Change>,
  atomic: boolean,
  convention: Convention,
): Array<Commit> {
  if (!Check(draftSchema, draft) || (!atomic && draft.length !== 1)) {
    throw new Error('The model returned an invalid commit proposal.');
  }
  const seen = new Set<number>();
  const plan = draft.map(({ ids, subject: rawSubject, body: rawBody }) => {
    const subject = rawSubject.trim();
    const length = characters(subject).length;
    if (
      length < 50 ||
      length > 72 ||
      subject.includes('\n') ||
      safeText(rawSubject) !== rawSubject
    ) {
      throw new Error(
        'The model did not return valid 50–72 character subjects.',
      );
    }
    if (
      (convention.style === 'conventional' && !conventional.test(subject)) ||
      (convention.style === 'imperative' &&
        (conventional.test(subject) ||
          repositoryPrefix.test(subject) ||
          ticketSubject.test(subject))) ||
      (convention.prefix && !subject.startsWith(convention.prefix))
    ) {
      throw new Error('The model did not follow the requested commit style.');
    }
    if (rawBody && safeText(rawBody) !== rawBody) {
      throw new Error('The model returned unsafe commit message text.');
    }
    const body = rawBody && wrapBody(rawBody);
    const group = ids.map((id) => {
      const change = changes[id - 1];
      if (!change || seen.has(id)) {
        throw new Error(
          'The proposal contains unknown or repeated staged files.',
        );
      }
      seen.add(id);
      return change;
    });
    return {
      message: body ? `${subject}\n\n${body}` : subject,
      changes: group,
    };
  });
  if (seen.size !== changes.length) {
    throw new Error('The proposal does not cover every staged file.');
  }
  return plan;
}
