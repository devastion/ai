import { describe, expect, it } from 'vitest';

import {
  branchName,
  expandRoot,
  nameFromDir,
  resumeCommand,
  validateName,
  worktreeDir,
  worktreeRoot,
} from '../src/names.ts';

describe('validateName', () => {
  it('accepts kebab-case names', () => {
    expect(validateName('auth-fix', [])).toBeUndefined();
    expect(validateName('a', [])).toBeUndefined();
    expect(validateName('fix-2', [])).toBeUndefined();
  });

  it('refuses names that are not kebab-case', () => {
    for (const name of ['Auth Fix', 'Auth-Fix', 'auth_fix', '-a', 'a-', 'a--b', 'a/b', '..']) {
      expect(validateName(name, [])).toContain('kebab-case');
    }
  });

  it('refuses empty and too long names', () => {
    expect(validateName('', [])).toContain('1-40');
    expect(validateName('a'.repeat(41), [])).toContain('1-40');
    expect(validateName('a'.repeat(40), [])).toBeUndefined();
  });

  it('refuses a name that exists', () => {
    expect(validateName('auth-fix', ['auth-fix'])).toContain('already exists');
  });
});

describe('paths', () => {
  it('puts worktrees next to the repo by default', () => {
    expect(worktreeRoot('/work/proj', '')).toBe('/work/proj.worktrees');
    expect(worktreeRoot('/work/proj', '/elsewhere')).toBe('/elsewhere');
    expect(worktreeDir('/work/proj.worktrees', 'x')).toBe('/work/proj.worktrees/x');
  });

  it('expands ~ in the root and requires an absolute path', () => {
    expect(expandRoot('~/wt', '/home/u')).toBe('/home/u/wt');
    expect(expandRoot('~', '/home/u')).toBe('/home/u');
    expect(expandRoot('/abs/wt/', '/home/u')).toBe('/abs/wt');
    expect(expandRoot('rel/wt', '/home/u')).toBeUndefined();
    expect(expandRoot('~other/wt', '/home/u')).toBeUndefined();
  });

  it('builds branch names and reads names back', () => {
    expect(branchName('wt/', 'x')).toBe('wt/x');
    expect(nameFromDir('/r', '/r/x')).toBe('x');
    expect(nameFromDir('/r', '/other/x')).toBeUndefined();
    expect(nameFromDir('/r', '/r/x/y')).toBeUndefined();
  });

  it('quotes the resume command only when needed', () => {
    expect(resumeCommand('/a/b')).toBe('cd /a/b && pi');
    expect(resumeCommand('/a b/c')).toBe("cd '/a b/c' && pi");
  });
});
