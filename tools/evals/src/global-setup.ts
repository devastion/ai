export function setup(): void {
  process.env.EVAL_RUN_ID ??= new Date().toISOString().replaceAll(/[:.]/g, '-');
}
