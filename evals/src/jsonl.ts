// Pure: splits a UTF-8 byte stream into JSONL records. No imports, no I/O.
//
// Splits on LF only. node:readline also breaks on U+2028/U+2029, which are
// legal unescaped inside JSON strings, so it must not be used here.

export type LineSplitter = {
  push: (chunk: Uint8Array) => void;
  /** Flushes a final record that has no trailing LF. */
  end: () => void;
};

export function createLineSplitter(onLine: (line: string) => void): LineSplitter {
  const decoder = new TextDecoder('utf-8');
  let buffer = '';

  function emit(raw: string): void {
    const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
    if (line.length > 0) {
      onLine(line);
    }
  }

  function drain(): void {
    let index = buffer.indexOf('\n');
    while (index !== -1) {
      emit(buffer.slice(0, index));
      buffer = buffer.slice(index + 1);
      index = buffer.indexOf('\n');
    }
  }

  return {
    push(chunk) {
      buffer += decoder.decode(chunk, { stream: true });
      drain();
    },
    end() {
      buffer += decoder.decode();
      drain();
      if (buffer.length > 0) {
        emit(buffer);
      }
      buffer = '';
    },
  };
}
