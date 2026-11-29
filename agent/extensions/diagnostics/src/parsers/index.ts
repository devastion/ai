import type { Parser, ParserId } from '../diagnostic.ts';
import { parseEslint } from './eslint.ts';
import { parseGnu } from './gnu.ts';
import { parsePyright } from './pyright.ts';
import { parseRuff } from './ruff.ts';
import { parseTsc } from './tsc.ts';

export const PARSERS: Readonly<Record<ParserId, Parser>> = {
  tsc: parseTsc,
  'ruff-json': parseRuff,
  'pyright-json': parsePyright,
  'eslint-json': parseEslint,
  gnu: parseGnu,
};
