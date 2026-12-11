export { repoInfo } from './availability.ts';
export type { RepoInfo, Unavailable } from './availability.ts';
export { RepoCache, fingerprint } from './cache.ts';
export type { CachedStatus } from './cache.ts';
export { runGit } from './run.ts';
export type { GitRun, RunOptions } from './run.ts';
export { operation } from './state.ts';
export type { OperationName } from './state.ts';
export {
  blame,
  branches,
  diffPatch,
  diffStat,
  linkedWorktrees,
  log,
  show,
  status,
} from './query.ts';
export type { Query, ShowResult } from './query.ts';
export type { BlameLine } from './parse/blame.ts';
export type { Branch } from './parse/branch.ts';
export type { Commit } from './parse/log.ts';
export type { FileStat } from './parse/numstat.ts';
export type { ChangeKind, FileChange, RepoStatus } from './parse/status.ts';
export type { LinkedWorktree } from './parse/worktrees.ts';
export {
  createWorktree,
  isRisky,
  layout,
  listTasks,
  parseWorktreeList,
  planCreate,
  removalRisk,
  removeWorktree,
  slugProblem,
} from './worktree.ts';
export type {
  CreatePlan,
  Layout,
  Refusal,
  RemovalRisk,
  TaskWorktree,
} from './worktree.ts';
export {
  stagePaths,
  unstagePaths,
  applyPatchToIndex,
  stagedStat,
  commitStaged,
  mergeFrom,
  continueOperation,
  abortOperation,
  isClean,
} from './write.ts';
export type { Outcome } from './write.ts';
export { landPlan, land } from './land.ts';
export type { LandPlan, LandRefusal } from './land.ts';
export {
  abortRebase,
  backupRef,
  continueRebase,
  latestBackup,
  makeBackup,
  rebaseOnto,
  rebasePlan,
  skipCurrent,
  undoRebase,
} from './rebase.ts';
export type { RebasePlan } from './rebase.ts';
export { conflictReport } from './conflicts.ts';
export type {
  ConflictReport,
  FileConflict,
  ConflictKind,
} from './conflicts.ts';
export { nextStep, taskState } from './task.ts';
export type { TaskState } from './task.ts';
export { recordBase, taskBase } from './worktree.ts';
export { bisect } from './bisect.ts';
export type {
  BisectRefusal,
  BisectReport,
  BisectStep,
  Probe,
  Verdict,
} from './bisect.ts';
