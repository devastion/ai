// Options of @devastion/safety-gate: key "safety-gate" in the extensions config file. Imports TypeBox and types only,
// never Pi: the build loads this file to validate apps/agents/agent.config.ts and to generate extensions.schema.json.
// A project file can only tighten these options (src/merge.ts).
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
          'Extra protected paths for read, write, edit and grep, and for paths in bash commands. Rules from every layer apply.',
      },
    ),
    commandTools: Type.Record(Type.String(), Type.String(), {
      default: { process: 'command' },
      description:
        'Other tools whose input holds a shell command, checked like bash: tool name -> the input field. The default covers the process tool of the tools extension (its start action). A project file can add tools, not change or remove them.',
    }),
    tools: Type.Record(Type.String(), restriction, {
      default: {},
      description:
        'Other tools (such as MCP tools) by name -> the action for every call. A project file can only make an action stricter.',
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
