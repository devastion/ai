import type { ExtensionContext } from '@earendil-works/pi-coding-agent';

import type { Range } from './aggregate.ts';

const DAY_MS = 86_400_000;
const WEEK_DAYS = 7;
const MONTH_DAYS = 30;
const MAX_ARG_ECHO = 40;
const RANGES = new Set<string>(['today', 'week', 'month', 'session']);

function isRange(value: string): value is Range {
  return RANGES.has(value);
}

export function sinceFor(range: Range, now: Date): Date | undefined {
  switch (range) {
    case 'today': {
      return new Date(now.getFullYear(), now.getMonth(), now.getDate());
    }
    case 'week': {
      return new Date(now.getTime() - WEEK_DAYS * DAY_MS);
    }
    case 'month': {
      return new Date(now.getTime() - MONTH_DAYS * DAY_MS);
    }
    case 'session': {
      return undefined;
    }
    default: {
      return undefined;
    }
  }
}

function projectOf(word: string | undefined, currentProject: string): string | undefined {
  return word === 'all' ? undefined : (word ?? currentProject);
}

/** `/stats [range] [project]`, or `export`. `project` is `undefined` for `all`. */
export function parseStatsArgs(
  argText: string,
  currentProject: string,
): 'export' | { range: Range; project: string | undefined; unknownRange: string | undefined } {
  const words = argText.split(/\s+/u).filter((word) => word !== '');
  const [first, second] = words;
  if (first === 'export') {
    return 'export';
  }
  if (first !== undefined && isRange(first)) {
    return { range: first, project: projectOf(second, currentProject), unknownRange: undefined };
  }
  // `/stats foo bar`: `foo` is not a range, so it is reported and `bar` is the project.
  if (first !== undefined && second !== undefined) {
    const unknownRange = first.slice(0, MAX_ARG_ECHO);
    return { range: 'week', project: projectOf(second, currentProject), unknownRange };
  }
  return { range: 'week', project: projectOf(first, currentProject), unknownRange: undefined };
}

/** Shows text in the UI, or prints it when there is none (print / json mode). */
export function show(ctx: ExtensionContext, text: string, type: 'info' | 'warning'): void {
  if (ctx.hasUI) {
    ctx.ui.notify(text, type);
  } else {
    // oxlint-disable-next-line no-console -- no UI: stdout is the only output channel
    console.log(text);
  }
}
