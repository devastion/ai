import { Type } from 'typebox';
import type { Static } from 'typebox';

export const name = 'telemetry';

export const schema = Type.Object(
  {
    enabled: Type.Boolean({
      default: true,
      description:
        'Whether Telemetry is recorded. A project file can only turn it off.',
    }),
    retentionDays: Type.Integer({
      minimum: 0,
      default: 30,
      description:
        'Delete local Telemetry files older than this many days at startup. 0 keeps them forever. Ignored in a project file.',
    }),
    otlp: Type.Object(
      {
        enabled: Type.Boolean({
          default: true,
          description:
            'Whether traces are exported when an endpoint is set. A project file can only turn it off.',
        }),
        endpoint: Type.String({
          default: '',
          description:
            'OTLP/HTTP base URL; traces go to <endpoint>/v1/traces. Empty: OTEL_EXPORTER_OTLP_ENDPOINT, else no export. Ignored in a project file.',
        }),
        headers: Type.Record(Type.String(), Type.String(), {
          default: {},
          description:
            'HTTP headers sent with each export, added to OTEL_EXPORTER_OTLP_HEADERS (these win). Keep tokens in the environment variable. Ignored in a project file.',
        }),
      },
      {
        additionalProperties: false,
        default: {},
        description: 'Trace export over OTLP/HTTP JSON.',
      },
    ),
  },
  { additionalProperties: false },
);

export type TelemetryOptions = Static<typeof schema>;

declare module '@devastion/config' {
  interface ExtensionConfigs {
    telemetry: Static<typeof schema>;
  }
}
