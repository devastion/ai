import { Type } from 'typebox';
import type { Static } from 'typebox';

export const name = 'safety-gate';

const action = Type.Union(
  [Type.Literal('allow'), Type.Literal('ask'), Type.Literal('block')],
  {
    description:
      'allow: run the call; ask: run it only after the user confirms (blocked when no user is available, as in print mode); block: never run it.',
  },
);

const restriction = Type.Union([Type.Literal('ask'), Type.Literal('block')], {
  description:
    'ask: run the call only after the user confirms (blocked when no user is available); block: never run it.',
});

export const schema = Type.Object(
  {
    enabled: Type.Boolean({
      default: true,
      description:
        'Whether the safety gate checks tool calls. A project file cannot turn it off.',
    }),
    disabledRules: Type.Array(Type.String(), {
      default: [],
      description:
        'Ids of built-in rules to turn off (see the safety-gate docs page). Ignored in a project file.',
    }),
    actions: Type.Record(Type.String(), action, {
      default: {},
      description:
        'Built-in rule id -> the action replacing its default. A project file can only make an action stricter.',
    }),
    commandRules: Type.Array(
      Type.Object(
        {
          id: Type.String({
            description: 'A unique id, named in block reasons.',
          }),
          pattern: Type.String({
            description: String.raw`A regular expression (JavaScript syntax) tested against each simple command, with its words joined by single spaces after quote removal, e.g. "^terraform (apply|destroy)\b".`,
          }),
          action: restriction,
          reason: Type.String({
            description:
              'Why the command is restricted, shown to the model and the user.',
          }),
        },
        { additionalProperties: false },
      ),
      {
        default: [],
        description:
          'Extra rules for bash and powershell commands. Rules from every layer apply.',
      },
    ),
    pathRules: Type.Array(
      Type.Object(
        {
          id: Type.String({
            description: 'A unique id, named in block reasons.',
          }),
          glob: Type.String({
            description:
              'A glob: without "/" it matches file names at any depth ("*.sqlite"); otherwise the path relative to the working directory ("data/**"), or an absolute path. "**" spans directories.',
          }),
          access: Type.Union(
            [Type.Literal('read'), Type.Literal('write'), Type.Literal('any')],
            { description: 'Which accesses the rule restricts.' },
          ),
          action: restriction,
          reason: Type.String({
            description:
              'Why the path is restricted, shown to the model and the user.',
          }),
        },
        { additionalProperties: false },
      ),
      {
        default: [],
        description:
          'Extra protected paths for read, write, edit, grep and find, and for paths in bash commands. Rules from every layer apply.',
      },
    ),
    commandTools: Type.Record(Type.String(), Type.String(), {
      default: { process: 'command', terminal: 'input', ctx_batch: 'commands' },
      description:
        'Other tools whose input holds shell commands, checked like bash: tool name -> the input field (a command, or a list of commands each checked). The default covers the process tool of the tools extension (its start action), the terminal tool of the tmux extension (the program it starts and the text it types) and the ctx_batch tool of context-mode. A project file can add tools, not change or remove them.',
    }),
    codeTools: Type.Record(
      Type.String(),
      Type.Object(
        {
          code: Type.String({ description: 'The input field with the code.' }),
          language: Type.String({
            description: 'The input field naming the language of the code.',
          }),
          shell: Type.Array(Type.String(), {
            description:
              'Languages whose code is a shell command line, checked like bash.',
          }),
        },
        { additionalProperties: false },
      ),
      {
        default: {
          ctx_execute: {
            code: 'code',
            language: 'language',
            shell: ['shell', 'powershell'],
          },
        },
        description:
          'Other tools that run code in a language their input names: tool name -> its fields. Shell code is checked like bash; code in any other language needs confirmation (ask), since the gate cannot read it. The default covers the ctx_execute tool of context-mode. A project file can add tools, not change or remove them.',
      },
    ),
    pathTools: Type.Record(Type.String(), Type.Array(Type.String()), {
      default: {
        ctx_execute: ['file'],
        ctx_index: ['path'],
        ffgrep: ['path'],
        fffind: ['path'],
        'fff-multi-grep': ['constraints'],
        multi_grep: ['constraints'],
      },
      description:
        'Other tools that read files: tool name -> the input fields holding a path, checked like the path of read (a value with *, ? or [ is checked as a glob). The default covers the ctx_execute and ctx_index tools of context-mode and the ffgrep, fffind and fff-multi-grep tools of pi-fff (multi_grep in its override mode, where its grep and find replace the built-in ones). A project file can add tools, not change or remove them.',
    }),
    toolNameExclude: Type.Array(Type.String(), {
      default: [],
      description:
        'Tool names the destructive-tool-name rule skips. Ignored in a project file.',
    }),
    tools: Type.Record(Type.String(), restriction, {
      default: {},
      description:
        'Other tools (such as MCP tools) by name -> the action for every call. "allow" adds no check and exempts from no rule (use toolNameExclude for destructive-tool-name). A project file can only make an action stricter.',
    }),
  },
  { additionalProperties: false },
);

export type SafetyGateOptions = Static<typeof schema>;

declare module '@devastion/config' {
  interface ExtensionConfigs {
    'safety-gate': Static<typeof schema>;
  }
}
