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

  pi.on('tool_call', ({ toolName, input }) => {
    if (
      (toolName === 'write' || toolName === 'edit') &&
      redactionMarker.test(JSON.stringify(input))
    ) {
      return {
        block: true,
        reason: 'Edit contains a redaction marker. Modify only unmasked lines.',
      };
    }
  });

  pi.on('tool_result', ({ toolName, content, details, structuredContent }) => {
    try {
      if (toolName === 'grep') {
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
      message.role === 'user' ||
      message.role === 'custom' ||
      message.role === 'toolResult'
    ) {
      try {
        return { message: redactData(message) };
      } catch {
        return {
          message: {
            ...message,
            content: [{ type: 'text', text: withheld }],
            details: {},
          },
        };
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
