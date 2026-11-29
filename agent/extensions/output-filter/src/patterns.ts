/** Default pattern lists. Pure data: no imports, no I/O (output-filter spec §4, §4.1, §3.2). */

/** Noise lines (output-filter spec §4.1). */
export const DEFAULT_NOISE: readonly RegExp[] = [
  // npm / pnpm / yarn
  /^\s*npm (?:WARN|warn) deprecated/u,
  /^\s*npm notice/u,
  /^\s*Progress: resolved/u,
  /^\s*Packages: \+/u,
  // Spinner frames only: a braille frame, or a lone `|`, `/`, `\` or `-` (a `- item` list line is text).
  /^\s*[⠁-⣿]\s/u,
  /^\s*[|/\\-]\s*$/u,
  // pip / uv
  /^\s*Downloading /u,
  /^\s*Collecting /u,
  /^\s*Using cached /u,
  /━+/u,
  /^\s*Resolved \d+ packages/u,
  /^\s*Prepared \d+ packages/u,
  // docker layer progress
  /^[0-9a-f]{12}: (?:Waiting|Downloading|Extracting|Pull complete|Verifying)/u,
  // generic progress bars
  /^\s*[%#=.█▉▊▋▌▍▎▏░▒▓■]+\s*$/u,
];

/** Protected lines: never removed by the noise or passing-line steps (output-filter spec §4). */
export const DEFAULT_KEEP: readonly RegExp[] = [
  /error/u,
  /Error/u,
  /ERR!/u,
  /FAIL/u,
  /failed/u,
  /✗/u,
  /×/u,
  /Traceback/u,
  /Exception/u,
  /panic/u,
  /warning:/u,
  /WARN(?!\s*deprecated)/u,
  // path:line:col
  // A file name with an extension, or a path with a slash: not a `12:34:56` timestamp.
  /[\w/\\-]+(?:\.[\w-]+)+:\d+:\d+/u,
  /(?:[\w.-]+[/\\])+[\w.-]*\w:\d+:\d+/u,
];

export const DEFAULT_PASS_LINES = /^\s*(?:✓|✔|PASS\b|ok \d+|\.\s*$)/u;

/** Commands whose output is file content or data (output-filter spec §3.2). */
export const DEFAULT_PASSTHROUGH: readonly string[] = [
  'cat',
  'head',
  'tail',
  'less',
  'sed',
  'awk',
  'jq',
  'yq',
  'diff',
];

/** `git` subcommands whose output is data; `log` counts only with `-p` or `--patch`. */
export const GIT_PASSTHROUGH: readonly string[] = ['show', 'diff', 'cat-file', 'blame'];
