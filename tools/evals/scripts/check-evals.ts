#!/usr/bin/env node
import { join } from 'node:path';
import { ROOT } from '@devastion/harness';
import { loadSkillEvals } from '../src/skill-cases.ts';

try {
  const loaded = loadSkillEvals(join(ROOT, 'skills'));
  const cases = loaded.reduce((sum, item) => sum + item.cases.length, 0);
  const triggers = loaded.reduce((sum, item) => sum + item.triggers.length, 0);
  process.stdout.write(
    `${loaded.length} skills, ${cases} cases, ${triggers} trigger queries\n`,
  );
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
