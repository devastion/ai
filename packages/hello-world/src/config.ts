// Options of /hello (key "hello-world" in the extensions config file). Imports TypeBox and types only, never Pi: the build loads
// this file to validate agent.config.ts and to generate extensions.schema.json.
import { Type } from 'typebox';
import type { Static } from 'typebox';

export const name = 'hello-world';

export const schema = Type.Object(
  {
    greeting: Type.String({
      default: 'Hello',
      description:
        'The first word of the /hello reply: "<greeting> from <app>".',
    }),
    showPaths: Type.Boolean({
      default: true,
      description:
        'Whether "/hello paths" lists the resolved user directories.',
    }),
  },
  { additionalProperties: false },
);

declare module '@devastion/config' {
  interface ExtensionConfigs {
    'hello-world': Static<typeof schema>;
  }
}
