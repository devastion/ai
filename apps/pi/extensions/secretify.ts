import { asRecord } from '@devastion/shared/json';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

import { privatePath } from '../lib/path.ts';
import {
  installMask,
  redactData as sanitize,
  redactionMarker,
} from '../lib/secrets.ts';

const withheld = '[REDACTED:UNREADABLE]';

export default function secretify(pi: ExtensionAPI) {
  const { mask: redact, close } = installMask(pi.events);
  const redactData = <T>(data: T) => sanitize(data, redact);
  pi.on('session_shutdown', close);
  pi.on('input', ({ text }) => {
    const masked = redact(text);
    if (masked !== text) {
      return { action: 'transform', text: masked };
    }
  });

  pi.on('before_agent_start', ({ systemPromptOptions }) => {
    if (systemPromptOptions.forceSystemPrompt) {
      systemPromptOptions.forceSystemPrompt = redact(
        systemPromptOptions.forceSystemPrompt,
      );
    }
  });

  pi.on('tool_call', ({ input }) => {
    try {
      const serialized = JSON.stringify(input);
      if (
        !redactionMarker.test(serialized) &&
        JSON.stringify(redactData(input)) === serialized
      ) {
        return;
      }
    } catch {
      return { block: true, reason: 'Cannot safely inspect tool arguments.' };
    }
    return {
      block: true,
      reason:
        'Tool arguments contain sensitive or masked values. Use only unmasked input.',
    };
  });

  pi.on('tool_result', ({ toolName, content, details, structuredContent }) => {
    try {
      if (toolName === 'grep') {
        // Pi duplicates the unfiltered text in byte-truncation metadata.
        const info = asRecord(details);
        const truncation = asRecord(info?.truncation);
        if (truncation && 'content' in truncation) {
          const counts = { ...truncation };
          delete counts.content;
          details = { ...info, truncation: counts };
        }
        content = content.map((part) =>
          part.type === 'text'
            ? {
                ...part,
                text: part.text
                  .split('\n')
                  .map((line) => {
                    const path = /^(.*?)(?::\d+: |-\d+- )/u.exec(line)?.[1];
                    return path && privatePath(path)
                      ? '[REDACTED:PRIVATE_PATH]'
                      : line;
                  })
                  .join('\n'),
              }
            : part,
        );
      }
      return redactData({ content, details, structuredContent });
    } catch {
      return {
        content: [{ type: 'text', text: withheld }],
        details: {},
        isError: true,
      };
    }
  });

  pi.on('message_end', ({ message }) => {
    if (
      message.role === 'assistant' ||
      message.role === 'user' ||
      message.role === 'custom' ||
      message.role === 'toolResult'
    ) {
      try {
        const masked = redactData(message);
        if (message.role === 'assistant' && masked.role === 'assistant') {
          for (const [index, part] of masked.content.entries()) {
            const source = message.content[index];
            if (part.type === 'toolCall' && source?.type === 'toolCall') {
              part.id = source.id;
              if (source.thoughtSignature !== undefined) {
                part.thoughtSignature = source.thoughtSignature;
              }
              if (
                JSON.stringify(part.arguments) !==
                JSON.stringify(source.arguments)
              ) {
                part.argumentsError = 'Sensitive arguments withheld.';
              }
            }
          }
        }
        return { message: masked };
      } catch {
        const { role, timestamp } = message;
        const content = [{ type: 'text' as const, text: withheld }];
        switch (role) {
          case 'toolResult':
            return {
              message: {
                role,
                timestamp,
                content,
                toolCallId: message.toolCallId,
                toolName: message.toolName,
                isError: true,
              },
            };
          case 'assistant':
            return {
              message: {
                role,
                timestamp,
                content,
                api: message.api,
                provider: message.provider,
                model: message.model,
                usage: message.usage,
                stopReason: 'error',
                errorMessage: withheld,
              },
            };
          case 'custom':
            return {
              message: {
                role,
                timestamp,
                content,
                customType: message.customType,
                display: message.display,
              },
            };
          case 'user':
            return { message: { role, timestamp, content } };
        }
      }
    }
  });

  pi.on('context_with_system', ({ messages }) => {
    try {
      return { messages: redactData(messages) };
    } catch {
      return {
        messages: [
          { role: 'system', content: withheld, timestamp: Date.now() },
        ],
      };
    }
  });

  pi.on('before_provider_request', ({ payload }) => {
    try {
      return redactData(payload);
    } catch {
      return {};
    }
  });

  pi.on('session_before_compact', ({ preparation, customInstructions }) => {
    try {
      if (
        customInstructions &&
        redact(customInstructions) !== customInstructions
      ) {
        return { cancel: true };
      }
      preparation.messagesToSummarize = redactData(
        preparation.messagesToSummarize,
      );
      preparation.turnPrefixMessages = redactData(
        preparation.turnPrefixMessages,
      );
      if (preparation.previousSummary) {
        preparation.previousSummary = redact(preparation.previousSummary);
      }
    } catch {
      return { cancel: true };
    }
  });

  pi.on('session_before_tree', ({ preparation }) => {
    if (!preparation.userWantsSummary) {
      return;
    }
    try {
      const entries = preparation.entriesToSummarize;
      entries.forEach((entry, index) => {
        entries[index] = redactData(entry);
      });
      if (preparation.customInstructions) {
        return { customInstructions: redact(preparation.customInstructions) };
      }
    } catch {
      return { cancel: true };
    }
  });
}
