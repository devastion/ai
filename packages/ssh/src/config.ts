import { Type } from 'typebox';
import type { Static } from 'typebox';

export const name = 'ssh';

export const schema = Type.Object(
  {
    enabled: Type.Boolean({
      default: true,
      description:
        'Whether the --ssh flag and the remote read, write, edit and bash tools are registered (takes effect on /reload).',
    }),
    localTools: Type.Array(Type.String(), {
      default: [
        'todo',
        'question',
        'tool_search',
        'web_enable',
        'web_search',
        'source_check',
        'fetch_content',
        'get_search_content',
      ],
      description:
        'Tools that may still run under --ssh, besides read, write, edit and bash; every other tool call is blocked because it would act on the local machine.',
    }),
  },
  { additionalProperties: false },
);

declare module '@devastion/config' {
  interface ExtensionConfigs {
    ssh: Static<typeof schema>;
  }
}
