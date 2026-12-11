import { constants, cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, sep } from 'node:path';
import type { AgentInfo } from '@devastion/harness';

const copies = new Map<string, string>();

const outside =
  (dir: string) =>
  (path: string): boolean =>
    path !== dir && !path.startsWith(dir + sep);

export function agentWithSkill(
  agent: AgentInfo,
  skill: string,
  source?: string,
): AgentInfo {
  const key = [agent.bin, skill, source ?? ''].join('\0');
  let bin = copies.get(key);
  if (bin === undefined) {
    const dist = dirname(agent.bin);
    const root = mkdtempSync(join(tmpdir(), 'eval-agent-'));
    cpSync(dist, root, {
      recursive: true,
      mode: constants.COPYFILE_FICLONE,
      filter: outside(join(dist, 'skills', skill)),
    });
    if (source !== undefined) {
      cpSync(source, join(root, 'skills', skill), {
        recursive: true,
        filter: outside(join(source, 'evals')),
      });
    }
    bin = join(root, agent.name);
    copies.set(key, bin);
  }
  return { ...agent, bin };
}

export function removeAgentCopies(): void {
  for (const bin of copies.values()) {
    rmSync(dirname(bin), { recursive: true, force: true });
  }
  copies.clear();
}

process.on('exit', removeAgentCopies);
for (const [signal, code] of [
  ['SIGINT', 130],
  ['SIGTERM', 143],
] as const) {
  process.once(signal, () => process.exit(code));
}
