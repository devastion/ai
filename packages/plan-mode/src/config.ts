import { Type } from 'typebox';
import type { Static } from 'typebox';

export const name = 'plan-mode';

export const schema = Type.Object(
  {
    enabled: Type.Boolean({
      default: true,
      description:
        'Whether the /plan command and --plan flag are available (takes effect on /reload).',
    }),
    tools: Type.Array(Type.String(), {
      default: [
        'read',
        'bash',
        'grep',
        'find',
        'ls',
        'question',
        'git_status',
        'git_diff',
        'git_log',
        'git_show',
        'git_blame',
        'git_branch',
        'ctx_search',
        'ctx_resume',
        'ffgrep',
        'fffind',
        'outline',
        'references',
        'web_enable',
        'web_search',
        'fetch_content',
        'get_search_content',
        'source_check',
      ],
      description:
        'The tools the model may use in plan mode; every other tool is deactivated and its calls are blocked. Tools that are not registered are skipped. bash runs only read-only commands. A project file can only remove tools.',
    }),
  },
  { additionalProperties: false },
);

export type PlanModeOptions = Static<typeof schema>;

declare module '@devastion/config' {
  interface ExtensionConfigs {
    'plan-mode': Static<typeof schema>;
  }
}
