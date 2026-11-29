// oxlint-disable max-nested-calls -- the builder DSL nests by design
import { code, ol, p, section, table, ul } from '@devastion/pi-lib';
import type { Doc, Section } from '@devastion/pi-lib';

import { skillDoc } from '../../../config.ts';

function defaultsSection(): Section {
  return section(
    'Defaults',
    ul([
      `Without a stated target for a new script, use ${code('#!/usr/bin/env bash')} and, on the second line, ${code('set -euo pipefail')}. State the choice. Use POSIX sh when the target has no bash.`,
      `Lint with ${code('shellcheck <file>')}. Format with ${code('shfmt -w <file>')} if it is installed.`,
      'Escape hatch: rewrite in Python when the threshold below is met.',
      'Never change the shebang of an existing file without asking. Report a mismatch between shebang and code instead.',
    ]),
  );
}

function determineTheDialectSection(): Section {
  return section(
    '1. Determine the dialect',
    p('Use the first rule that gives an answer.'),
    ol(['The user names the dialect or the target shell.', 'The shebang of the file:']),
    table(
      ['Shebang', 'Dialect'],
      [
        [
          `${code('#!/bin/sh')}, ${code('#!/usr/bin/env sh')}, ${code('#!/bin/dash')}, ${code('#!/bin/ash')}`,
          'POSIX sh',
        ],
        [code('#!/bin/bash'), 'bash. Use bash 3.2 rules if macOS is a target.'],
        [
          code('#!/usr/bin/env bash'),
          'bash. Use bash 3.2 rules if macOS is a target and the project does not document bash 4 or later.',
        ],
        [`${code('#!/usr/bin/env zsh')}, ${code('#!/bin/zsh')}`, 'zsh'],
      ],
      { compact: true },
    ),
    p('3. The file name:'),
    table(
      ['File', 'Dialect'],
      [
        [`${code('*.sh')} without a shebang`, 'POSIX sh'],
        [code('*.bash'), 'bash 5.3 rules, unless rule 4 says macOS'],
        [`${code('*.zsh')}, ${code('*.zsh-theme')}`, 'zsh'],
        [
          `${code('.zshenv')}, ${code('.zprofile')}, ${code('.zshrc')}, ${code('.zlogin')}, ${code('.zlogout')}`,
          `zsh configuration. Also load the ${code('zsh-config')} skill.`,
        ],
        [`${code('.bashrc')}, ${code('.bash_profile')}`, 'bash, interactive configuration'],
        [code('.profile'), 'POSIX sh'],
        [code('*.ab'), `Amber, not shell. Use the ${code('amber')} skill.`],
      ],
      { compact: true },
    ),
    p(`4. Project context: ${code('.editorconfig')} (${code('shell_variant')}), ${code('.shellcheckrc')} (${code('shell=')}), CI images, existing scripts, a documented minimum bash version.
5. Still unclear: for a new script use the Defaults. For an existing file ask one question. Never guess between bash 3.2 and bash 5.3.`),
    p(
      `If the shebang and the code disagree (for example ${code('#!/bin/sh')} with ${code('[[ ]]')}), report the mismatch and ask before you change the shebang.`,
    ),
  );
}

function loadTheStandardSection(): Section {
  return section(
    '2. Load the standard',
    p('Read the reference for the dialect before you write code. Read only what the task needs.'),
    table(
      ['Dialect', 'Read'],
      [
        ['POSIX sh', code('references/posix-sh.md')],
        ['bash 5.3', code('references/bash-5.3.md')],
        [
          `bash 3.2 (macOS ${code('/bin/bash')})`,
          `${code('references/bash-3.2.md')}, then ${code('references/bash-5.3.md')} for shared style rules`,
        ],
        ['zsh 5.9', code('references/zsh-5.9.md')],
      ],
      { compact: true },
    ),
    p('Also read:'),
    ul([
      `${code('references/dialect-matrix.md')} when porting or when a feature's availability is unclear.`,
      `${code('references/gotchas.md')} when reviewing or debugging.`,
      `${code('references/tooling.md')} when running or recommending linters, formatters or tests.`,
    ]),
  );
}

function workflowSection(): Section {
  return section(
    'Workflow',
    ol([
      'Determine the dialect (section 1) and read its reference (section 2).',
      `Write or edit the code with a ${code('main')} function and a final ${code('main "$@"')}.`,
      `Run the syntax check of the target shell (${code('sh -n')}, ${code('dash -n')}, ${code('bash -n')}, ${code('zsh -n')}), then ${code('shellcheck')} for sh and bash, and ${code('shfmt -d')} when the project uses it. See ${code('references/tooling.md')}.`,
      'Fix every finding. Run again. Continue only at zero findings.',
      'Run the script on a failing input and confirm a nonzero exit and a message on stderr.',
      'Report which checks ran, which passed and which tools were missing. State which code was not executed.',
    ]),
    section(
      'Structure',
      ul([
        `Cleanup: ${code('tmp=$(mktemp -d)')} then ${code('trap \'rm -rf "$tmp"\' EXIT')}. Set the trap right after creating the resource.`,
        `Arguments: validate ${code('$#')} first, print usage to stderr, exit 2. Print usage to stdout for ${code('-h')}.`,
        `Commands with variable parts use an array in bash and zsh: ${code(`args=(--flag "$value"); cmd "\${args[@]}"`)}. Never build a command in a string and expand it unquoted or pass it to ${code('eval')}.`,
        `Errors: ${code(String.raw`printf '%s: message\n' "$0" >&2`)}, then exit nonzero. Exit 0 for success, 1 for a general failure, 2 for wrong usage.`,
        'One responsibility per short function. A partly downloaded script then cannot run partial commands.',
      ]),
    ),
  );
}

function universalRulesSection(): Section {
  return section(
    '3. Universal rules',
    p('These rules apply to every dialect. The dialect references add to them.'),
    section(
      'Quoting and expansion',
      ul([
        `Quote every expansion: ${code('"$var"')}, ${code('"$(cmd)"')}, ${code('"$@"')}. The zsh reference describes the only exceptions.`,
        `Put ${code('--')} before operands that come from variables: ${code('rm -- "$file"')}.`,
        `Never parse ${code('ls')} output. Use globs, or ${code('find')} with ${code('-exec')} or ${code('-print0')}.`,
        `Use ${code('$(...)')}, never backticks.`,
      ]),
    ),
    section(
      'Output',
      ul([
        `Use ${code(String.raw`printf '%s\n' "$x"`)} in sh and bash, ${code('print -r -- "$x"')} in zsh. Do not use ${code('echo')} for data.`,
        'Send diagnostics to stderr. Prefix them with the script name.',
      ]),
    ),
    section(
      'Variables and naming',
      ul([
        `${code('lower_snake_case')} for functions and local variables. ${code('UPPER_SNAKE_CASE')} only for exported variables and constants.`,
        `Make constants read-only (${code('readonly')}, ${code('declare -r')}, ${code('typeset -r')}). Declare function variables local where the dialect supports it.`,
        `Never use a name that the shell reserves (${code('PATH')}, ${code('IFS')}, ${code('path')} in zsh, ${code('status')} in zsh).`,
      ]),
    ),
    section(
      'Errors and cleanup',
      ul([
        'Enable the strict mode that the dialect reference defines.',
        `Do not rely on ${code('set -e')} alone. Check the exit status of commands whose failure matters.`,
        `Create temporary files with ${code('mktemp')}. Remove them in a trap.`,
        `Check ${code('cd')} with ${code('|| exit')} (or ${code('|| return')} in functions).`,
      ]),
    ),
    section(
      'Security',
      ul([
        `Never run ${code('eval')} on input that the script does not control.`,
        'Validate every external input at the top of the script: arguments, environment, file contents.',
        'Never write credentials into scripts. Read them from the environment or a secrets tool.',
        `Do not pipe downloads into a shell (${code('curl ... | sh')}). Download, verify, then run.`,
        `Use ${code('umask 077')} before creating files that hold sensitive data.`,
        `Use absolute paths or ${code('command -v')} checks for tools when the script runs with elevated privileges.`,
      ]),
    ),
    section(
      'Style',
      ul([
        `Follow the project's configuration first: ${code('.editorconfig')}, ${code('shfmt')} flags, existing scripts.`,
        `Without configuration, indent with 2 spaces and put ${code('then')} and ${code('do')} on the line of ${code('if')}, ${code('for')}, ${code('while')}.`,
        'Write comments that explain why, not what. Keep lines under 100 characters.',
      ]),
    ),
    section(
      'Switch to Python when any holds',
      ul([
        `You need associative data beyond one flat map, or nested data such as JSON you transform (not just pass to ${code('jq')}).`,
        'The script exceeds about 100 lines of logic.',
        'It needs arithmetic beyond integers, date handling, or retry and timeout logic.',
        'It needs unit tests.',
      ]),
      p('State the reason. Do not convert an existing script without agreement.'),
    ),
  );
}

function pointersSection(): Section {
  return section(
    'Pointers',
    table(
      ['Focus', 'Mode', 'Default target', 'Reference'],
      [
        [code('new'), 'apply', 'none', code('references/new.md')],
        [code('port'), 'apply', 'none', code('references/port.md')],
        [
          code('review'),
          'read-only',
          'changed shell files in the branch',
          code('references/review.md'),
        ],
      ],
      { compact: true },
    ),
    p(
      `With no focus, use the Defaults, sections 1 to 3 and the Workflow. ${code('new')} starts from the templates ${code('templates/posix.sh')}, ${code('templates/bash.bash')}, ${code('templates/bash32.bash')} and ${code('templates/zsh.zsh')}.`,
    ),
  );
}

export const shellScript: Doc = skillDoc({
  name: 'shell-script',
  description:
    'Writes, ports and reviews shell scripts in the right dialect (POSIX sh, bash 5.3, macOS bash 3.2, zsh 5.9) so they pass shellcheck. Use when the user asks to write, scaffold, fix, port, convert, explain or review a shell script, bash, sh or zsh code, a CI script step or a wrapper script, or reports quoting, word splitting, bashism or cleanup bugs.',
  title: 'Shell Script',
  intro: [
    p(
      'Write shell that fails loudly, quotes correctly, cleans up after itself and matches the target dialect.',
    ),
  ],
  sections: [
    defaultsSection(),
    determineTheDialectSection(),
    loadTheStandardSection(),
    workflowSection(),
    universalRulesSection(),
    pointersSection(),
  ],
  validation: [
    p(
      `${code('shellcheck')} exits 0 with no disabled checks that you added without a reason, the syntax check passes, and the failing-input run exits nonzero.`,
    ),
  ],
  gotchas: [
    ul([
      `${code('set -e')} does not fire in ${code('if')} conditions, on the left of ${code('&&')} or ${code('||')}, or in a command substitution inside ${code('local x=$(cmd)')}. Declare first: ${code('local x; x=$(cmd)')}.`,
      `${code('set -u')} fails on an empty array in bash before 4.4. Use ${code(`\${arr[@]+"\${arr[@]}"}`)} if you must support it.`,
      `${code('cmd | head')} can fail with ${code('pipefail')} because of SIGPIPE.`,
      `${code('$(...)')} strips trailing newlines. ${code('for f in $(ls)')} and unquoted ${code('$var')} split on spaces. Use globs or ${code("find -print0 | while IFS= read -r -d '' f")}.`,
      `A pipe into ${code('while read')} runs in a subshell, so variables set inside are lost. Use ${code('done < <(cmd)')}.`,
      `Use ${code('[[ ]]')} in bash, and ${code('--')} before a variable that can start with a dash: ${code('rm -rf -- "$dir"')}.`,
      `Guard destructive expansions: ${code(`rm -rf "\${dir:?}/"*`)}.`,
      `${code('trap ... EXIT')} does not run on ${code('kill -9')}. Do not rely on it for locks without a stale-lock check.`,
      `Do not silence shellcheck with a blanket ${code('disable')}. Add a one-line directive for one finding, with the reason.`,
    ]),
  ],
});
