import { StringDecoder } from 'node:string_decoder';
import type { BashOperations } from '@earendil-works/pi-coding-agent';
import type { Redact } from './secrets.ts';

const MAX_PENDING = 64 * 1024;

function cutPoint(text: string): number {
  const lineEnd = text.lastIndexOf('\n') + 1;
  const open = text.lastIndexOf('-----BEGIN ');
  if (open === -1 || text.includes('-----END ', open)) {
    return lineEnd;
  }
  return Math.min(lineEnd, text.lastIndexOf('\n', open) + 1);
}

export function redactingOperations(
  operations: BashOperations,
  redact: () => Redact,
): BashOperations {
  return {
    exec: async (command, cwd, options) => {
      const decoder = new StringDecoder('utf8');
      let pending = '';
      const emit = (text: string): void => {
        if (text !== '') {
          options.onData(Buffer.from(redact()(text)));
        }
      };
      try {
        return await operations.exec(command, cwd, {
          ...options,
          onData: (data) => {
            pending += decoder.write(data);
            const cut =
              pending.length > MAX_PENDING ? pending.length : cutPoint(pending);
            emit(pending.slice(0, cut));
            pending = pending.slice(cut);
          },
        });
      } finally {
        emit(pending + decoder.end());
      }
    },
  };
}
