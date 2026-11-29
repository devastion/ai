import type { PiTasksConfig } from './types/tasks-config.ts';

// session-global keeps task files out of repositories. autoCascade stays off: no flow sets
// `agentType`, and a cascade would start background agents that bypass the verifier retry.
export const tasksConfig: PiTasksConfig = {
  taskScope: 'session-global',
  maxVisible: 5,
  sortOrder: 'status',
  hiddenAt: 'bottom',
  autoClearCompleted: 'on_list_complete',
  collapseCompleted: true,
  autoCascade: false,
};
