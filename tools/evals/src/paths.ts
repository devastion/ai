import { resolve } from 'node:path';

export function userPath(path: string): string {
  return resolve(
    process.env.INIT_CWD ?? process.env.PWD ?? process.cwd(),
    path,
  );
}
