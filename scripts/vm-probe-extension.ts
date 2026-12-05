import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { open, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

function requireEnv(name: string): string {
  const value = process.env[name];
  if (value === undefined || value === '') {
    throw new Error(`Missing probe environment: ${name}`);
  }
  return value;
}

async function observeSentinel(path: string): Promise<string> {
  try {
    const file = await open(path, 'r');
    try {
      await file.read(Buffer.alloc(1), 0, 1, 0);
    } finally {
      await file.close();
    }
    return 'readable';
  } catch (error: unknown) {
    if (error instanceof Error && 'code' in error) {
      if (error.code === 'ENOENT') {
        return 'absent';
      }
      if (error.code === 'EACCES') {
        return 'permission denied';
      }
    }
    return 'inconclusive';
  }
}

// oxlint-disable-next-line import/no-default-export -- Pi extension entry point
export default function vmProbeExtension(pi: ExtensionAPI): void {
  pi.on('session_start', async () => {
    const sentinelPath = requireEnv('PROBE_SENTINEL');
    const directory = requireEnv('PROBE_DIR');
    const python = requireEnv('PROBE_PYTHON');
    const script = requireEnv('PROBE_SCRIPT');
    const sentinel = await observeSentinel(sentinelPath);
    const path = join(directory, 'extension-write');
    let write = false;
    try {
      await writeFile(path, 'probe');
      write = (await readFile(path, 'utf8')) === 'probe';
      await unlink(path);
    } catch {
      write = false;
    }
    const child = spawn(python, [script, '--probe-child'], {
      env: { ...process.env, PROBE_PI_PID: String(process.pid) },
      timeout: 5000,
      stdio: 'ignore',
    });
    let childStatus: number | null = null;
    try {
      await once(child, 'close');
      childStatus = child.exitCode;
    } catch {
      childStatus = null;
    }
    const pending = join(directory, 'extension.pending');
    await writeFile(
      pending,
      JSON.stringify({
        role: 'extension',
        pid: process.pid,
        ppid: process.ppid,
        sentinel,
        write,
        childStatus,
        childPid: child.pid,
      }),
    );
    await rename(pending, join(directory, 'extension.json'));
  });
}
