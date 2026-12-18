import { join, resolve } from 'node:path';

export const workspaceRoot = resolve(import.meta.dirname, '../../..');
export const outputSegments = ['dist', 'agent'] as const;
export const agentExportDir = join(workspaceRoot, ...outputSegments);
