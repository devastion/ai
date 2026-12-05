/* oxlint-disable eslint/require-await, unicorn/no-useless-promise-resolve-reject, unicorn/no-await-expression-member, vitest/prefer-strict-equal -- test doubles and assertions favour readable cases over these style rules */
import { describe, expect, it } from 'vitest';

import { editorFromEnv } from '../src/detect/editor.ts';
import { detectOs, parseOsRelease } from '../src/detect/os.ts';
import { detectPiBolt, parseVersion } from '../src/detect/pibolt.ts';
import { ICONS } from '../src/editors.ts';
import { detectDeps } from './fake-pi.ts';

describe('parseOsRelease', () => {
  it('names NixOS with its icon', () => {
    expect(parseOsRelease('NAME=NixOS\nPRETTY_NAME="NixOS 24.11 (Vicuna)"\n')).toEqual({
      label: 'NixOS 24.11 (Vicuna)',
      icon: ICONS.nixos,
    });
  });

  it('gives other distros the Linux icon and strips single quotes', () => {
    expect(parseOsRelease('PRETTY_NAME="Ubuntu 24.04 LTS"').icon).toBe(ICONS.linux);
    expect(parseOsRelease("PRETTY_NAME='Alpine'").label).toBe('Alpine');
  });

  it('falls back to Linux without PRETTY_NAME', () => {
    expect(parseOsRelease('NAME=x\n').label).toBe('Linux');
  });
});

describe('editorFromEnv', () => {
  it('prefers the first word of VISUAL over EDITOR', () => {
    expect(editorFromEnv({ VISUAL: 'nvim -u NONE', EDITOR: 'vim' })?.label).toBe('NeoVim');
  });

  it('uses the basename of EDITOR when VISUAL is blank', () => {
    expect(editorFromEnv({ VISUAL: ' ', EDITOR: '/usr/bin/hx' })?.label).toBe('Helix');
  });

  it('keeps an unknown binary name with the generic icon', () => {
    expect(editorFromEnv({ EDITOR: 'micro' })).toEqual({ label: 'micro', icon: ICONS.editor });
    expect(editorFromEnv({ EDITOR: 'constructor' })?.label).toBe('constructor');
  });

  it('is undefined when nothing is set', () => {
    expect(editorFromEnv({})).toBeUndefined();
  });
});

describe('detectors', () => {
  it('reads the macOS version', async () => {
    const deps = detectDeps({ exec: async () => Promise.resolve({ stdout: '15.1\n', code: 0 }) });

    expect((await detectOs(deps))?.label).toBe('macOS 15.1');
  });

  it('keeps the bare macOS label when sw_vers fails or throws', async () => {
    expect((await detectOs(detectDeps()))?.label).toBe('macOS');

    const throwing = detectDeps({ exec: async () => Promise.reject(new Error('boom')) });

    expect((await detectOs(throwing))?.label).toBe('macOS');
  });

  it('reads os-release on Linux and falls back when it is missing', async () => {
    const ok = detectDeps({
      platform: 'linux',
      readFile: async () => Promise.resolve('PRETTY_NAME="NixOS 24.11"'),
    });

    expect((await detectOs(ok))?.icon).toBe(ICONS.nixos);
    expect((await detectOs(detectDeps({ platform: 'linux' })))?.label).toBe('Linux');
  });

  it('uses os.type and release elsewhere', async () => {
    await expect(detectOs(detectDeps({ platform: 'freebsd' }))).resolves.toEqual({
      label: 'Plan9 4',
      icon: ICONS.generic,
    });
  });

  it('extracts the Pi-Bolt version without confusing it with the pi version', () => {
    expect(parseVersion('1.7.0 (Pi-Bolt 1.4.0, darwin-arm64-jit, JIT on)')).toBe('1.4.0');
    expect(parseVersion('pi-bolt 1.4.0-rc.1+abc')).toBe('1.4.0-rc.1+abc');
    expect(parseVersion('1.7.0 (Pi-Bolt 1.4.0-rc.1+abc, darwin-arm64-jit, JIT on)')).toBe('1.4.0-rc.1+abc');
    expect(parseVersion('dependency 2.3.4 missing')).toBeUndefined();
    expect(parseVersion('error (Pi-Bolt 1.4.0, )')).toBeUndefined();
    expect(parseVersion('pi-bolt 1.4.0-rc..1')).toBeUndefined();
  });

  it('detects Pi-Bolt and omits it on any failure', async () => {
    const ok = detectDeps({ exec: async () => Promise.resolve({ stdout: 'pi-bolt 1.3.2\n', code: 0 }) });

    expect((await detectPiBolt(ok))?.label).toBe('Pi-Bolt 1.3.2');
    await expect(detectPiBolt(detectDeps())).resolves.toBeUndefined();

    const garbage = detectDeps({ exec: async () => Promise.resolve({ stdout: 'nope', code: 0 }) });

    await expect(detectPiBolt(garbage)).resolves.toBeUndefined();

    const throwing = detectDeps({ exec: async () => Promise.reject(new Error('ENOENT')) });

    await expect(detectPiBolt(throwing)).resolves.toBeUndefined();
  });
});
