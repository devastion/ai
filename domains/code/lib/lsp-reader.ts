import type { ChildProcessWithoutNullStreams } from 'node:child_process';

import { asRecord as record } from '@devastion/shared/json';
import * as rpc from 'vscode-jsonrpc/node';

const headerLimit = 8192;
const frameLimit = 4 * 1024 * 1024;
function isRpcMessage(value: unknown): value is rpc.Message {
  const envelope = record(value);
  return (
    typeof envelope?.method === 'string' ||
    (envelope !== undefined && 'id' in envelope)
  );
}

export class BoundedLspReader extends rpc.AbstractMessageReader {
  private buffer: Buffer = Buffer.alloc(0);
  private subscription?: rpc.Disposable;

  constructor(
    private readonly stdout: ChildProcessWithoutNullStreams['stdout'],
  ) {
    super();
  }

  listen(callback: rpc.DataCallback) {
    const receive = (chunk: Buffer) => {
      this.buffer = Buffer.concat([this.buffer, chunk]);
      try {
        while (this.subscription) {
          const header = this.buffer.indexOf('\r\n\r\n');
          if (header < 0 && this.buffer.length <= headerLimit) {
            return;
          }
          if (header < 0 || header > headerLimit) {
            throw new Error('Invalid LSP header');
          }
          const fields = this.buffer.subarray(0, header).toString('ascii');
          const length = Number(
            /^Content-Length: *(\d+)\r?$/im.exec(fields)?.[1],
          );
          if (
            !Number.isSafeInteger(length) ||
            length < 1 ||
            length > frameLimit
          ) {
            throw new Error('Invalid LSP frame length');
          }
          const end = header + 4 + length;
          if (this.buffer.length < end) {
            return;
          }
          const message: unknown = JSON.parse(
            this.buffer.toString('utf8', header + 4, end),
          );
          this.buffer = this.buffer.subarray(end);
          const envelope = record(message);
          if (
            envelope?.jsonrpc !== '2.0' ||
            ('result' in envelope && 'error' in envelope)
          ) {
            throw new Error('Invalid LSP message');
          }
          if (!isRpcMessage(message)) {
            throw new Error('Invalid LSP message');
          }
          callback(message);
        }
      } catch (error) {
        this.fireError(error);
      }
    };
    this.subscription = rpc.Disposable.create(() => {
      this.stdout.off('data', receive);
      this.subscription = undefined;
      this.buffer = Buffer.alloc(0);
    });
    this.stdout.on('data', receive);
    return this.subscription;
  }

  override dispose() {
    this.subscription?.dispose();
    super.dispose();
  }
}
