import { PassThrough } from 'node:stream';

import { expect, test, vi } from 'vitest';

import { BoundedLspReader } from './lsp-reader.ts';

test('LSP reader handles split UTF-8 frames, rejects oversized frames and detaches', () => {
  const input = new PassThrough();
  const reader = new BoundedLspReader(input);
  const error = vi.fn();
  const receive = vi.fn();
  reader.onError(error);
  reader.listen(receive);
  const value = { jsonrpc: '2.0', id: 1, result: '€' };
  const body = JSON.stringify(value);
  const frame = Buffer.from(
    `Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`,
  );
  input.write(frame.subarray(0, -3));
  expect(receive).not.toHaveBeenCalled();
  input.write(Buffer.concat([frame.subarray(-3), frame]));
  expect(receive).toHaveBeenCalledTimes(2);
  expect(receive).toHaveBeenCalledWith(value);
  input.write('Content-Length: 4194305\r\n\r\n');
  expect(error).toHaveBeenCalledTimes(1);
  reader.dispose();
  expect(input.listenerCount('data')).toBe(0);
  input.destroy();
});
