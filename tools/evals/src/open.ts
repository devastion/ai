import { spawn } from 'node:child_process';

const OPENERS: Partial<Record<NodeJS.Platform, string>> = {
  darwin: 'open',
  linux: 'xdg-open',
};

export function openInBrowser(target: string): void {
  const opener = OPENERS[process.platform];
  if (opener === undefined) {
    return;
  }
  const child = spawn(opener, [target], { stdio: 'ignore', detached: true });
  child.on('error', () => {});
  child.unref();
}
