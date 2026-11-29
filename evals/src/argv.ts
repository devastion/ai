// Pure: builds pi command lines and prompts. No imports, no I/O.

export type Mode = 'with_skill' | 'without_skill';
export type ExtensionsOption = 'none' | 'default' | readonly string[];

export type ArgvOptions = {
  model: string;
  /** Extension paths must already be absolute: pi runs in a temp workspace. */
  extensions: ExtensionsOption;
  thinking?: string | undefined;
  extraArgs: readonly string[];
};

export function buildArgv(
  mode: Mode,
  skillDir: string | undefined,
  options: ArgvOptions,
): string[] {
  // --no-skills in both modes: the baseline must not discover skills, and the
  // with_skill run must load only the skill under test.
  // VERIFY (spec §10 Q3): explicit --skill still loads when discovery is off.
  const argv = ['--mode', 'json', '--no-session', '--model', options.model, '--no-skills'];
  if (mode === 'with_skill') {
    if (skillDir === undefined || skillDir === '') {
      throw new Error('buildArgv: with_skill requires a skill directory');
    }
    argv.push('--skill', skillDir);
  }
  if (options.extensions === 'none') {
    argv.push('--no-extensions');
  } else if (options.extensions !== 'default') {
    argv.push('--no-extensions');
    for (const extension of options.extensions) {
      argv.push('-e', extension);
    }
  }
  // VERIFY: flag name in pi 1.7.0; fallback is the `--model <m>:<level>` suffix.
  if (options.thinking !== undefined) {
    argv.push('--thinking', options.thinking);
  }
  argv.push(...options.extraArgs);
  return argv;
}

export function buildJudgeArgv(model: string, extraArgs: readonly string[] = []): string[] {
  return [
    '--print',
    '--no-session',
    '--no-tools',
    '--no-skills',
    '--no-extensions',
    '--model',
    model,
    ...extraArgs,
  ];
}

/**
 * The prompt goes to pi on stdin, never as an argument, so a leading `@` or `/`
 * in the eval prompt is not read as a file include or command.
 */
export function buildPrompt(
  user: string,
  mode: Mode,
  skillName: string | undefined,
  invocation: 'discover' | 'force',
): string {
  if (
    mode === 'with_skill' &&
    invocation === 'force' &&
    skillName !== undefined &&
    skillName !== ''
  ) {
    return `/skill:${skillName} ${user}`;
  }
  return user;
}

const SKILL_NAME = /^<skill name="(?<name>[^"]+)">/u;

/** Upstream sets `system` only in with_skill mode, starting with `<skill name="…">`. */
export function parseSkillName(system: string): string | undefined {
  return SKILL_NAME.exec(system)?.groups?.['name'];
}
