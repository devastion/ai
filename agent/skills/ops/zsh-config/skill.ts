import { code, ol, p, section, table, ul } from '@devastion/pi-lib';
import type { Doc, Section } from '@devastion/pi-lib';

import { skillDoc } from '../../../config.ts';

function pointersSection(): Section {
  return section(
    'Pointers',
    table(
      ['Focus', 'Mode', 'Default target', 'Reference'],
      [
        [
          code('profile'),
          'read-only',
          "the user's own startup files",
          code('references/profile.md'),
        ],
      ],
      { compact: true },
    ),
    p('With no focus, follow sections 1 to 8 and change the configuration.'),
  );
}

function inspectBeforeChangingSection(): Section {
  return section(
    '1. Inspect before changing',
    ol([
      `Find the active configuration directory: ${code(`print -r -- \${ZDOTDIR:-$HOME}`)} in the
user's shell, and look for a ${code('ZDOTDIR')} assignment in ${code('~/.zshenv')} and ${code('/etc/zshenv')}.`,
      `Read all startup files in order (section 2). Include system files
(${code('/etc/zshenv')}, ${code('/etc/zprofile')}, ${code('/etc/zshrc')}) because they run first.`,
      `Check whether Nix manages the files (symlinks into ${code('/nix/store')}, or a home-manager
or nix-darwin configuration). If so, change the Nix configuration, not the generated
files. Read ${code('references/nix-home-manager.md')}.`,
      `Find every ${code('compinit')} call. More than one call is a defect.`,
    ]),
  );
}

function startupOrderSection(): Section {
  return section(
    '2. Startup order',
    table(
      ['File', 'Read by', 'Content'],
      [
        [
          code('.zshenv'),
          'Every zsh, including scripts',
          'Environment variables only. No output. No subprocesses.',
        ],
        [code('.zprofile'), 'Login shells', code('PATH')],
        [
          code('.zshrc'),
          'Interactive shells',
          'Options, completion, keys, aliases, prompt, plugins',
        ],
        [code('.zlogin'), `Login shells, after ${code('.zshrc')}`, 'Rarely needed'],
        [code('.zlogout'), 'Login shells, on exit', 'Cleanup'],
      ],
      { compact: true },
    ),
    ul([
      `zsh reads ${code(`\${ZDOTDIR:-$HOME}/.zshenv`)} first. If ${code('~/.zshenv')} sets ${code('ZDOTDIR')}, the later
files come from the new directory. zsh does not read ${code('$ZDOTDIR/.zshenv')} automatically.
The bootstrap must source it.`,
      `macOS: ${code('/etc/zprofile')} runs ${code('path_helper')}, which reorders ${code('PATH')} after ${code('.zshenv')}.
Set ${code('PATH')} in ${code('.zprofile')}.`,
      `macOS: ${code('/etc/zshrc')} sets ${code('HISTFILE')} before the user's ${code('.zshrc')}. Set ${code('HISTFILE')} explicitly.`,
      'macOS Terminal.app opens a login shell for every window.',
    ]),
  );
}

function layoutSection(): Section {
  return section(
    '3. Layout',
    p(`Use the XDG layout in ${code('references/zdotdir-layout.md')}:`),
    ul([
      `${code('~/.zshenv')} holds only the bootstrap (XDG variables, ${code('ZDOTDIR')}, source ${code('$ZDOTDIR/.zshenv')}).`,
      `${code('$ZDOTDIR')} (${code('$XDG_CONFIG_HOME/zsh')}) holds the startup files, ${code('conf.d/')}, ${code('functions/')},
${code('completions/')}, and a gitignored ${code('local.zsh')}.`,
      `Generated files go outside the repository: cache in ${code('$XDG_CACHE_HOME/zsh')}, history in
${code('$XDG_STATE_HOME/zsh/history')}, plugin clones in ${code('$XDG_DATA_HOME/zsh/plugins')}.`,
    ]),
    p(`When a user has a single large ${code('.zshrc')}, propose the split before moving code.
Move code in small steps. Keep the shell usable after each step.`),
  );
}

function loadOrderRulesSection(): Section {
  return section(
    '4. Load order rules',
    ol([
      `Add directories to ${code('fpath')} before ${code('compinit')}.`,
      `Call ${code('compinit')} exactly once. Use the daily-audit form in ${code('references/performance.md')}.`,
      `Load ${code('fzf-tab')} after ${code('compinit')} and before widget plugins.`,
      'Load the syntax-highlighting plugin last.',
      `Wrap helper variables of a ${code('conf.d')} file in an anonymous function: ${code('() { ... }')}.`,
    ]),
  );
}

function environmentVariablesSection(): Section {
  return section(
    '5. Environment variables',
    table(
      ['Variable', 'File'],
      [
        [
          `${code('XDG_CONFIG_HOME')}, ${code('XDG_CACHE_HOME')}, ${code('XDG_DATA_HOME')}, ${code('XDG_STATE_HOME')}, ${code('ZDOTDIR')}`,
          code('~/.zshenv'),
        ],
        [
          `${code('EDITOR')}, ${code('VISUAL')}, ${code('PAGER')}, ${code('LESSHISTFILE')}, ${code('SHELL_SESSIONS_DISABLE')} (macOS)`,
          code('$ZDOTDIR/.zshenv'),
        ],
        [code('PATH'), code('$ZDOTDIR/.zprofile')],
        [
          `${code('HISTFILE')}, ${code('HISTSIZE')}, ${code('SAVEHIST')} (not exported)`,
          code('conf.d/20-history.zsh'),
        ],
      ],
      { compact: true },
    ),
    ul([
      `Do not set ${code('XDG_RUNTIME_DIR')}. Linux sets it at login. On macOS it must never point to a
shared directory.`,
      `Keep ${code('.zshenv')} silent and fast. Scripts and ${code('ssh host cmd')} read it.`,
    ]),
  );
}

function performanceSection(): Section {
  return section(
    '6. Performance',
    ul([
      `Measure before optimizing. Use focus ${code('profile')} (${code('references/profile.md')}).`,
      `Apply the techniques in ${code('references/performance.md')}: one ${code('compinit')}, cached
${code('eval "$(tool init zsh)"')}, no subprocesses at startup, asynchronous prompt.`,
      'Do not recommend deferred loading as a first step. It reduces only the first-command lag.',
    ]),
  );
}

function pluginsSection(): Section {
  return section(
    '7. Plugins',
    ul([
      `Follow ${code('references/plugins.md')}. Recommend no framework and 3 to 5 plugins.`,
      'Pin every plugin to a commit. A plugin runs code in every shell.',
    ]),
  );
}

function verificationSection(): Section {
  return section(
    '8. Verification',
    ol([
      `Run ${code('zsh -n')} on every changed file.`,
      `Start a new shell with ${code('zsh -i -c exit')} and check that it prints no errors.`,
      `If ${code('zsh-bench')} is installed, compare before and after.`,
      'Tell the user to open a new terminal window to test the login shell path.',
    ]),
  );
}

export const zshConfig: Doc = skillDoc({
  name: 'zsh-config',
  description:
    'Creates, edits, reorganizes, debugs and profiles zsh startup configuration, covering .zshenv, .zprofile, .zshrc, ZDOTDIR layout, plugins, completion, prompts and home-manager programs.zsh options. Use when the user sets up or reorganizes a zshrc, moves zsh to ~/.config, asks which environment variables go where, or reports a slow shell start, compinit or plugin manager questions.',
  title: 'zsh Configuration',
  intro: [
    p(`Apply these rules when working on zsh startup files. For code style inside the files,
also apply the zsh standard of the ${code('shell-script')} skill (its zsh 5.9 reference).`),
  ],
  sections: [
    pointersSection(),
    inspectBeforeChangingSection(),
    startupOrderSection(),
    layoutSection(),
    loadOrderRulesSection(),
    environmentVariablesSection(),
    performanceSection(),
    pluginsSection(),
    verificationSection(),
  ],
});
