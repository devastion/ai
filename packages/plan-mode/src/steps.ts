// The numbered steps of a plan in an assistant message: the list under the last "Plan:" header.

function clean(step: string): string {
  return step
    .replaceAll(/\*\*([^*]+)\*\*/g, '$1')
    .replaceAll(/\s+/g, ' ')
    .trim();
}

export function extractSteps(message: string): Array<string> {
  const headers = [...message.matchAll(/^[ \t]*\*{0,2}Plan:\*{0,2}[ \t]*$/gim)];
  const last = headers.at(-1);
  if (last === undefined) {
    return [];
  }
  const steps: Array<string> = [];
  const lines = message.slice(last.index + last[0].length).split('\n');
  for (const line of lines) {
    const numbered = /^\s*\d+[.)]\s+(.+)$/.exec(line);
    if (numbered?.[1] !== undefined) {
      const step = clean(numbered[1]);
      if (step !== '') {
        steps.push(step);
      }
    } else if (line.trim() !== '' && !/^\s/.test(line) && steps.length > 0) {
      break;
    }
  }
  return steps;
}
