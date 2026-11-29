import { stripVTControlCharacters } from 'node:util';

export type Frame = {
  readonly file: string;
  readonly line: number;
  readonly column: number | undefined;
};

const IGNORED = ['node_modules', 'site-packages', '<anonymous>'];
const MAX_FRAMES = 3;
const JS_FRAME = /^\s*at\s+(?:.*\()?(?<file>.+?):(?<line>\d+)(?::(?<column>\d+))?\)?\s*$/u;
const PY_FRAME = /^(?<file>\S+?\.py):(?<line>\d+):/u;
const FILE_URL = 'file://';

/** Makes a path relative to `root` when it lies inside it and drops a `file://` prefix. */
export function relativeTo(root: string, path: string): string {
  const plain = path.startsWith(FILE_URL) ? path.slice(FILE_URL.length) : path;
  const prefix = root.endsWith('/') ? root : `${root}/`;
  return plain.startsWith(prefix) ? plain.slice(prefix.length) : plain;
}

function isProjectFile(file: string): boolean {
  return !file.startsWith('node:') && !IGNORED.some((part) => file.includes(part));
}

function parseLine(line: string, root: string): Frame | undefined {
  const groups = (JS_FRAME.exec(line) ?? PY_FRAME.exec(line))?.groups;
  const { file, line: lineNumber, column } = groups ?? {};
  if (file === undefined || lineNumber === undefined || !isProjectFile(file)) {
    return undefined;
  }
  return {
    file: relativeTo(root, file),
    line: Number(lineNumber),
    column: column === undefined ? undefined : Number(column),
  };
}

/** Every project stack frame in `text`, in order. Frames in node_modules, `node:` and site-packages are dropped. */
export function parseFrames(text: string, root: string): Frame[] {
  return stripVTControlCharacters(text)
    .split('\n')
    .map((line) => parseLine(line, root))
    .filter((frame) => frame !== undefined);
}

export function frameText(frame: Frame): string {
  return `${frame.file}:${String(frame.line)}${frame.column === undefined ? '' : `:${String(frame.column)}`}`;
}

export function firstFrames(frames: readonly Frame[]): string[] {
  return frames.slice(0, MAX_FRAMES).map((frame) => frameText(frame));
}

/** The text before the first stack frame; the whole text when there is none. */
export function messageOf(text: string): string {
  const lines = stripVTControlCharacters(text).split('\n');
  const stackAt = lines.findIndex((line) => /^\s+at\s/u.test(line));
  const head = (stackAt === -1 ? lines : lines.slice(0, stackAt)).join('\n').trim();
  return head === '' ? text.trim() : head;
}
