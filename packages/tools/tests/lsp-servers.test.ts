import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import type { LspOptions } from '../src/config.ts';
import { resolveServer } from '../src/lsp/servers.ts';

function tool(directory: string, name: string, output: string): void {
  mkdirSync(directory, { recursive: true });
  const file = join(directory, name);
  writeFileSync(file, `#!/bin/sh\necho "${output}"\n`);
  chmodSync(file, 0o755);
}

function options(): LspOptions {
  return {
    enabled: true,
    idleTimeoutSeconds: 300,
    waitMs: 1500,
    pythonServer: 'auto',
    envAllowlist: [],
    servers: {},
  };
}

describe('TypeScript server choice', () => {
  it('prefers a TypeScript 7 tsc on PATH over typescript-language-server', () => {
    const bin = mkdtempSync(join(process.env.TMPDIR ?? '/tmp', 'lsp-bin-'));
    tool(bin, 'tsc', 'Version 7.0.2');
    tool(bin, 'typescript-language-server', 'unused');
    const root = mkdtempSync(join(process.env.TMPDIR ?? '/tmp', 'lsp-root-'));
    const spec = resolveServer('typescript', root, {
      options: options(),
      env: { PATH: bin },
      trusted: true,
    });
    expect(spec.command).toBe(join(bin, 'tsc'));
    expect(spec.args).toEqual(['--lsp', '--stdio']);
    expect(spec.backend).toBe('tsc --lsp');
  });

  it('falls back to tsc --lsp --stdio and names tsc when no TypeScript server is found', () => {
    const bin = mkdtempSync(join(process.env.TMPDIR ?? '/tmp', 'lsp-empty-'));
    const root = mkdtempSync(join(process.env.TMPDIR ?? '/tmp', 'lsp-root-'));
    const spec = resolveServer('typescript', root, {
      options: options(),
      env: { PATH: bin },
      trusted: true,
    });
    expect(spec.command).toBe('tsc');
    expect(spec.args).toEqual(['--lsp', '--stdio']);
    expect(spec.hint).toContain('tsc --lsp --stdio');
  });
});

describe('project-local servers and project trust', () => {
  it('uses a project-local server only in a trusted project', () => {
    const bin = mkdtempSync(join(process.env.TMPDIR ?? '/tmp', 'lsp-bin-'));
    tool(bin, 'typescript-language-server', 'unused');
    const root = mkdtempSync(join(process.env.TMPDIR ?? '/tmp', 'lsp-root-'));
    const local = join(root, 'node_modules', '.bin');
    tool(local, 'typescript-language-server', 'unused');
    const resolve = (trusted: boolean): string =>
      resolveServer('typescript', root, {
        options: options(),
        env: { PATH: bin },
        trusted,
      }).command;
    expect(resolve(true)).toBe(join(local, 'typescript-language-server'));
    expect(resolve(false)).toBe(join(bin, 'typescript-language-server'));
  });

  it('skips a project .venv Python server in an untrusted project', () => {
    const bin = mkdtempSync(join(process.env.TMPDIR ?? '/tmp', 'lsp-empty-'));
    const root = mkdtempSync(join(process.env.TMPDIR ?? '/tmp', 'lsp-root-'));
    const venv = join(root, '.venv', 'bin');
    tool(venv, 'pylsp', 'unused');
    const resolve = (trusted: boolean): string =>
      resolveServer('python', root, {
        options: options(),
        env: { PATH: bin },
        trusted,
      }).command;
    expect(resolve(true)).toBe(join(venv, 'pylsp'));
    expect(resolve(false)).toBe('pylsp');
  });

  it('skips a project-local server for other languages in an untrusted project', () => {
    const root = mkdtempSync(join(process.env.TMPDIR ?? '/tmp', 'lsp-root-'));
    const local = join(root, 'node_modules', '.bin');
    tool(local, 'svelteserver', 'unused');
    const resolve = (trusted: boolean): string =>
      resolveServer('svelte', root, {
        options: options(),
        env: { PATH: '' },
        trusted,
      }).command;
    expect(resolve(true)).toBe(join(local, 'svelteserver'));
    expect(resolve(false)).toBe('svelteserver');
  });
});
