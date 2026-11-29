// oxlint-disable max-nested-calls -- the builder DSL nests by design
import { code, codeblock, item, ol, p, section, table, ul } from '@devastion/pi-lib';
import type { Doc, Section } from '@devastion/pi-lib';

import { skillDoc } from '../../../config.ts';

const whichFileToLoadRows: ReadonlyArray<readonly string[]> = [
  ['Any Amber code', `${code('references/language.md')}, ${code('references/error-handling.md')}`],
  [`Shell commands, ${code('$ ... $')}, ${code('sudo')}`, code('references/commands.md')],
  [
    `Builtins (${code('echo')}, ${code('cd')}, ${code('rm')}, ${code('ls')}, ${code('lines')}, ...)`,
    code('references/builtins.md'),
  ],
  [
    `Stdlib (${code('std/text')}, ${code('std/fs')}, ${code('std/env')}, ...)`,
    code('references/stdlib.md'),
  ],
  ['Tests', code('references/testing.md')],
  ['Build, targets, env vars, runtime dependencies', code('references/cli.md')],
  ['Review', `${code('references/review-checklist.md')}, ${code('templates/report.md')}`],
  ['Docs and compiler disagree', code('references/doc-inconsistencies.md')],
  ['A complete idiomatic program', code('assets/examples/backup-rotator.ab')],
];

function groundRulesSection(): Section {
  return section(
    'Ground rules',
    ol([
      `The compiler is the source of truth. The docs contain wrong examples. ${code('references/doc-inconsistencies.md')} lists them with the verified behavior. When a rule here conflicts with compiler output, follow the compiler and tell the user.`,
      `Run ${code('amber --version')} before validating. If the version is not ${code('0.6.x')}, tell the user that this skill may not apply.`,
      `Never claim a script compiles or passes tests unless you ran the compiler. If ${code('amber')} is not installed, say so and give the user the commands to run.`,
      'When you update a script, keep its existing style: naming, import style, main-block layout, comment density.',
      `Always pass ${code('--target')} explicitly. Without it, the compiler targets the shell it runs under, so output differs between machines.`,
    ]),
  );
}

function whichFileToLoadSection(): Section {
  return section(
    'Which file to load',
    table(['Task', 'Load'], whichFileToLoadRows, { compact: true }),
  );
}

function workflowsSection(): Section {
  return section(
    'Workflows',
    section(
      'Create a script',
      ol([
        item(
          'Ask only about things that change correctness:',
          ul([
            `Target shell: ${code('bash')} (= ${code('bash-4.3')}), ${code('bash-3.2')} (stock macOS Bash), ${code('zsh')}, or ${code('ksh')}.`,
            'Required external commands.',
            'Whether root is needed.',
            'Script arguments.',
          ]),
        ),
        `Copy ${code('templates/script.ab')} for an executable script, or ${code('templates/library.ab')} for an importable module.`,
        `Keep this order in the file: shebang, imports, ${code('pub')} constants, functions, ${code('test')} blocks, ${code('main')} block.`,
        `Put executable logic in ${code('main')}. Code outside ${code('main')} also runs when another file imports this one.`,
        `Declare a type for every parameter and every return type. A failable function's return type ends in ${code('?')}.`,
        `Handle every failable call (see ${code('references/error-handling.md')}). Prefer ${code('?')} or a ${code('failed')} block. Use ${code('trust')} only with a comment that says why failure is acceptable.`,
        `Use a builtin or stdlib function when one exists, instead of a raw ${code('$ ... $')} command.`,
        `Validate with ${code('scripts/validate-script.ts')} (see "Validation").`,
        'Fix every error. Fix every warning, or write a comment that justifies it.',
      ]),
    ),
    section(
      'Review a script',
      ol([
        `Read the whole file. Run ${code('scripts/validate-script.ts')} if ${code('amber')} is available. Report compiler output first.`,
        `Go through ${code('references/review-checklist.md')}.`,
        item(
          `Write the report in the format of ${code('templates/report.md')}. Severities:`,
          ul([
            '**error**: does not compile on 0.6.0-alpha, or produces wrong behavior.',
            '**risk**: silent failure, injection, data loss, or a portability problem.',
            '**style**: compiler warnings and idioms.',
          ]),
        ),
        'Separate confirmed defects (compiler output, clear rule violations) from suspected defects (behavior you could not run).',
        `If the user asks, compile the script and inspect the generated shell code for unquoted expansions and external dependencies (${code('bc')}, ${code('sed')}, ${code('curl')}).`,
      ]),
    ),
    section(
      'Update a script',
      ol([
        'Read the file and the code that calls the parts you will change.',
        'Make the requested change with the smallest diff.',
        `Do not change public signatures (${code('pub fun')}, ${code('pub const')}) unless the user approves it.`,
        `Re-run ${code('scripts/validate-script.ts')}.`,
      ]),
    ),
  );
}

function validationSection(): Section {
  return section(
    'Validation',
    codeblock(
      `node scripts/validate-script.ts path/to/script.ab                 # default target: bash-4.3
node scripts/validate-script.ts --target bash-3.2 path/to/script.ab
node scripts/validate-script.ts --target bash --target zsh path/to/script.ab`,
      'sh',
    ),
    p(
      `The path is relative to this skill's directory. The script runs ${code('amber check')}, then ${code('amber build')} for each target, then ${code('shellcheck')} on each output (if installed), then ${code('amber test')} (if the file has ${code('test')} blocks). It names each missing tool and exits non-zero if any step fails. ${code('--strict')} also fails on compiler warnings and ShellCheck findings. ${code('--keep')} keeps the generated scripts for inspection.`,
    ),
    p('Manual equivalent:'),
    codeblock(
      `amber check --target bash script.ab
amber build --target bash script.ab script.sh
shellcheck script.sh
amber test script.ab`,
      'sh',
    ),
  );
}

function rulesMostOftenBrokenSection(): Section {
  return section(
    'Rules most often broken',
    ul([
      `Builtins need parentheses: ${code('echo("x")')}, ${code('exit(1)')}.`,
      `A failable call needs ${code('?')}, ${code('failed')}, ${code('succeeded')}, ${code('exited')}, or ${code('trust')}. You cannot combine ${code('trust')} and ${code('?')}.`,
      `Interpolation in commands is **not** quoted. Write ${code('$ rm "{path}" $')}, not ${code('$ rm {path} $')}.`,
      `${code('as')} does not convert values at runtime. Use ${code('parse_int')} / ${code('parse_num')} for ${code('Text')}, and ${code('math_floor')} / ${code('math_round')} for ${code('Num')} to ${code('Int')}.`,
      `${code('Text + Int')} is an error. Use interpolation: ${code('"count: {n}"')}.`,
      `In ${code('test')} blocks, write ${code('assert(...)?')}. Without ${code('?')}, a failed assertion is ignored.`,
      `Same-scope redeclaration is an error. Reassign without ${code('let')}.`,
      `An out-of-bounds array index stops the script. Check ${code('len(arr)')} first.`,
    ]),
  );
}

export const amber: Doc = skillDoc({
  name: 'amber',
  description:
    'Creates, reviews and updates Amber (amber-lang, .ab) scripts that compile to Bash, Zsh or Ksh. Covers Amber 0.6.0-alpha syntax, failure handling, builtins, stdlib and the CLI. Use when the user asks to write, fix, review or compile a .ab file or an Amber script, or mentions amber-lang.',
  title: 'Amber (amber-lang) 0.6.0-alpha',
  intro: [
    p(
      `Amber is a statically typed language that compiles to shell scripts. Source files use the ${code('.ab')} extension. This skill targets **Amber 0.6.0-alpha only**. Every rule in this skill was checked against the compiler source at the ${code('0.6.0-alpha')} tag, not only the docs.`,
    ),
    ul([
      'Docs: https://docs.amber-lang.com/0.6.0-alpha',
      'Source: https://github.com/amber-lang/amber/tree/0.6.0-alpha',
    ]),
  ],
  sections: [
    groundRulesSection(),
    whichFileToLoadSection(),
    workflowsSection(),
    validationSection(),
    rulesMostOftenBrokenSection(),
  ],
  gotchas: [
    ul([
      `The files in ${code('templates/')} and ${code('assets/examples/')} have never been compiled. Run ${code('scripts/validate-script.ts')} on them before you trust them, and fix what the compiler reports.`,
      `For hand-written shell (${code('.sh')}, bash, zsh), use the ${code('shell-script')} skill. A ${code('.ab')} file stays with this skill.`,
    ]),
  ],
});
