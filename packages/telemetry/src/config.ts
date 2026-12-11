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
    content: Type.Object(
      {
        capture: Type.Union(
          [
            Type.Literal(''),
            Type.Literal('NO_CONTENT'),
            Type.Literal('SPAN_ONLY'),
            Type.Literal('EVENT_ONLY'),
            Type.Literal('SPAN_AND_EVENT'),
          ],
          {
            default: '',
            description:
              'Which signals carry prompts, replies and tool content: NO_CONTENT, SPAN_ONLY (spans), EVENT_ONLY (log events) or SPAN_AND_EVENT. Empty: OTEL_INSTRUMENTATION_GENAI_CAPTURE_CONTENT, else NO_CONTENT. A project file can only set NO_CONTENT.',
          },
        ),
        maxLength: Type.Integer({
          minimum: 1,
          default: 16_384,
          description:
            'Longest captured text in characters, counted per message part, per tool argument string and per tool result text part; longer text is cut. A project file can only lower it.',
        }),
      },
      {
        additionalProperties: false,
        default: {},
        description: 'Content capture. Off unless capture is set.',
      },
    ),
    otlp: Type.Object(
      {
        enabled: Type.Boolean({
          default: true,
          description:
            'Whether anything (traces, metrics, logs) is exported when an endpoint is set. A project file can only turn it off.',
        }),
        metrics: Type.Boolean({
          default: true,
          description:
            'Whether metrics are exported when an endpoint is set. A project file can only turn it off.',
        }),
        logs: Type.Boolean({
          default: true,
          description:
            'Whether content log events are exported when an endpoint is set and content capture includes events. A project file can only turn it off.',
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
