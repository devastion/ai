import { defineExtensionConfig } from '@devastion/config/extension';
import { createLocalBashOperations } from '@earendil-works/pi-coding-agent';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { redactingOperations } from './bash.ts';
import { name, schema } from './config.ts';
import type { RedactOptions } from './config.ts';
import { tightenProject } from './merge.ts';
import {
  redactEntry,
  redactJson,
  redactMessage,
  redactMessages,
  redactParts,
  replaceInPlace,
} from './messages.ts';
import {
  BUILTIN_SECRETS,
  MARKER_PATTERN,
  compilePatterns,
  createRedact,
  envSecrets,
} from './secrets.ts';
import type { Redact } from './secrets.ts';

interface Redactor {
  redact: Redact;
  invalid: Array<string>;
}

function buildRedactor(patterns: RedactOptions['patterns']): Redactor {
  const { secrets, invalid } = compilePatterns(patterns);
  return {
    redact: createRedact([
      ...envSecrets(process.env),
      ...BUILTIN_SECRETS,
      ...secrets,
    ]),
    invalid,
  };
}

const WRITE_TOOLS = new Set(['write', 'edit']);

export default function redactExtension(pi: ExtensionAPI): void {
  const config = defineExtensionConfig(pi, {
    name,
    schema,
    mergeProject: tightenProject,
  });
  let redactor = buildRedactor(config.get().patterns);
  config.onChange((next) => {
    redactor = buildRedactor(next.patterns);
  });
  const active = (): Redact | undefined =>
    config.get().enabled ? redactor.redact : undefined;

  pi.on('session_start', (_event, ctx) => {
    if (redactor.invalid.length > 0) {
      ctx.ui.notify(
        `${name}: invalid patterns ignored: ${redactor.invalid.join(', ')}`,
        'warning',
      );
    }
  });

  pi.on('tool_call', (event) => {
    if (
      active() === undefined ||
      !WRITE_TOOLS.has(event.toolName) ||
      !MARKER_PATTERN.test(JSON.stringify(event.input))
    ) {
      return undefined;
    }
    return {
      block: true,
      reason:
        'Blocked: the new text contains a redaction marker ([REDACTED:…]). It stands for a secret you were not shown, so writing it would replace the real value in the file. Leave the lines with secrets unchanged, or ask the user to edit them.',
    };
  });

  pi.on('tool_result', (event) => {
    const redact = active();
    if (redact === undefined) {
      return undefined;
    }
    const content = redactParts(event.content, redact);
    const structured =
      event.structuredContent === undefined
        ? undefined
        : redactJson(event.structuredContent, redact);
    if (content === event.content && structured === event.structuredContent) {
      return undefined;
    }
    return {
      content,
      ...(structured !== undefined && { structuredContent: structured }),
    };
  });

  pi.on('user_bash', () => {
    if (active() === undefined) {
      return undefined;
    }
    return {
      operations: redactingOperations(
        createLocalBashOperations({ shellPath: pi.getSettings().shellPath }),
        () => redactor.redact,
      ),
    };
  });

  pi.on('context_with_system', (event) => {
    const redact = active();
    const messages =
      redact === undefined ? undefined : redactMessages(event.messages, redact);
    return messages === undefined ? undefined : { messages };
  });

  pi.on('session_before_compact', ({ preparation }) => {
    const redact = active();
    if (redact === undefined) {
      return undefined;
    }
    const redactOne = (message: Parameters<typeof redactMessage>[0]) =>
      redactMessage(message, redact);
    replaceInPlace(preparation.messagesToSummarize, redactOne);
    replaceInPlace(preparation.turnPrefixMessages, redactOne);
    if (preparation.previousSummary !== undefined) {
      preparation.previousSummary = redact(preparation.previousSummary);
    }
    return undefined;
  });

  pi.on('session_before_tree', ({ preparation }) => {
    const redact = active();
    if (redact !== undefined) {
      replaceInPlace(preparation.entriesToSummarize, (entry) =>
        redactEntry(entry, redact),
      );
    }
    return undefined;
  });
}
