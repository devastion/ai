export type Tool = 'edit' | 'write';

/** How a tracked file relates to the disk now; `untracked` also covers files too big to track. */
export type FileState = 'untracked' | 'unchanged' | 'bash' | 'outside';

export type Input = {
  readonly tool: Tool;
  readonly path: string;
  readonly state: FileState;
  readonly requireReadBeforeWrite: boolean;
  /** When the agent last read or wrote the file, epoch ms. */
  readonly recordedAt: number;
  /** The agent's `bash` command that changed the file. */
  readonly bashCommand: string;
};

export type Decision =
  | { readonly block: false }
  | { readonly block: true; readonly reason: string };

const COMMAND_CHARS = 80;
const TWO_DIGITS = 2;
const ALLOW: Decision = { block: false };

function pad(value: number): string {
  return String(value).padStart(TWO_DIGITS, '0');
}

export function formatTime(epochMs: number): string {
  const date = new Date(epochMs);
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function outside(input: Input): Decision {
  return {
    block: true,
    reason: `${input.path} changed outside this session since you last read it (at ${formatTime(input.recordedAt)}). Re-read it before editing; someone may have edited it.`,
  };
}

/** The table of edit-safety spec §4, for a file that exists. */
export function decide(input: Input): Decision {
  switch (input.state) {
    case 'unchanged': {
      return ALLOW;
    }
    case 'untracked': {
      return input.tool === 'write' && input.requireReadBeforeWrite
        ? {
            block: true,
            reason: `Read ${input.path} before overwriting it; it exists and you haven't read it in this session.`,
          }
        : ALLOW;
    }
    case 'bash': {
      return input.tool === 'edit'
        ? ALLOW
        : {
            block: true,
            reason: `${input.path} was changed by your command (\`${input.bashCommand.slice(0, COMMAND_CHARS)}\`) after you last read it. Re-read it before overwriting.`,
          };
    }
    case 'outside': {
      return outside(input);
    }
    default: {
      throw new Error('unreachable file state');
    }
  }
}
