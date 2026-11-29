export type PromptTarget = { readonly host: string; readonly path: string };

// pi 1.7.0 renders the working directory as a `<cwd>` section; older prompts used a plain line.
const CWD_SECTION = /<cwd>\n[^\n]*\n<\/cwd>/u;
const CWD_LINE = /^Current working directory: .*$/mu;

export function cwdLine(target: PromptTarget): string {
  return `Current working directory: ${target.path} on ${target.host} (via SSH)`;
}

export function sshParagraph(host: string): string {
  return `You are connected to ${host} over SSH. read, write, edit, bash, ls and find run on ${host}; paths refer to ${host}'s filesystem. Local files are not accessible through these tools. The grep tool is unavailable; use rg or grep through bash.`;
}

/** Replaces the working-directory text and appends the SSH paragraph. Appends the line when none is found. */
export function rewritePrompt(prompt: string, target: PromptTarget): string {
  const line = cwdLine(target);
  let result: string;
  if (CWD_SECTION.test(prompt)) {
    result = prompt.replace(CWD_SECTION, () => `<cwd>\n${line}\n</cwd>`);
  } else if (CWD_LINE.test(prompt)) {
    result = prompt.replace(CWD_LINE, () => line);
  } else {
    result = `${prompt}\n\n${line}`;
  }
  return `${result}\n\n${sshParagraph(target.host)}`;
}
