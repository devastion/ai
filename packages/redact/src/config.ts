import { Type } from 'typebox';
import type { Static } from 'typebox';

export const name = 'redact';

export const schema = Type.Object(
  {
    enabled: Type.Boolean({
      default: true,
      description:
        'Whether secrets are redacted from tool results, the output of your ! commands, model requests and summaries, and writes of the redaction marker are blocked. A project file cannot turn it off.',
    }),
    patterns: Type.Array(
      Type.Object(
        {
          kind: Type.String({
            pattern: String.raw`^[\w .:-]+$`,
            description:
              'What the secret is, shown in its marker: [REDACTED:<kind>]. Letters, digits, spaces and _ . : - only.',
          }),
          pattern: Type.String({
            minLength: 1,
            description:
              'A regular expression (JavaScript syntax) matching the secret. When it has a named group "secret", only that group is replaced.',
          }),
        },
        { additionalProperties: false },
      ),
      {
        default: [],
        description:
          'Extra secrets to redact, besides the built-in token formats and the values of secret-named environment variables. A project file can add patterns, not remove them.',
      },
    ),
  },
  { additionalProperties: false },
);

export type RedactOptions = Static<typeof schema>;

declare module '@devastion/config' {
  interface ExtensionConfigs {
    redact: Static<typeof schema>;
  }
}
