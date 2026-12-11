import { describe, expect, it } from 'vite-plus/test';
import {
  DEFAULT_CONFIG,
  buildRules,
  extractRules,
  parseConfig,
  parseVersion,
  repoPiSection,
} from '../prompt.ts';
import type { Config } from '../prompt.ts';

const BASH_RULE = 'Use bash for file operations like ls, rg, find';
const CONCISE_RULE = 'Be concise in your responses';
const PATHS_RULE = 'Show file paths clearly when working with files';

const config = (overrides: Partial<Config>): Config => ({
  ...DEFAULT_CONFIG,
  ...overrides,
});

describe('extractRules', () => {
  it('reads the rule bullets from the rendered prompt', () => {
    const prompt = `preamble\n\n<tools>\n- read\n</tools>\n\n<rules>\n- ${BASH_RULE}\n- line one\nline two\n- ${PATHS_RULE}\n</rules>\n\n<cwd>\n/repo\n</cwd>`;
    expect(extractRules(prompt)).toEqual([
      BASH_RULE,
      'line one\nline two',
      PATHS_RULE,
    ]);
  });

  it('returns undefined when the prompt has no rules section', () => {
    expect(extractRules('custom prompt')).toBeUndefined();
  });
});

describe('buildRules', () => {
  const noAdds = { addRules: [] };

  it('drops an unconditional rule', () => {
    expect(buildRules([CONCISE_RULE, PATHS_RULE], [], config(noAdds))).toBe(
      `- ${PATHS_RULE}`,
    );
  });

  it('drops a conditional rule only when one of its tools is selected', () => {
    const rules = [BASH_RULE, PATHS_RULE];
    expect(buildRules(rules, ['bash', 'fffind'], config(noAdds))).toBe(
      `- ${PATHS_RULE}`,
    );
    expect(buildRules(rules, ['bash', 'read'], config(noAdds))).toBe(
      `- ${BASH_RULE}\n- ${PATHS_RULE}`,
    );
  });

  it('keeps rule order, appends added rules and removes duplicates', () => {
    expect(
      buildRules(
        ['tool rule one', 'tool rule two', 'tool rule one'],
        [],
        config({ dropRules: [], addRules: ['added rule', 'tool rule two'] }),
      ),
    ).toBe('- tool rule one\n- tool rule two\n- added rule');
  });

  it('gives identical output for identical input', () => {
    const rules = [BASH_RULE, CONCISE_RULE, PATHS_RULE];
    expect(buildRules(rules, ['ffgrep'], DEFAULT_CONFIG)).toBe(
      buildRules([...rules], ['ffgrep'], DEFAULT_CONFIG),
    );
  });
});

describe('repoPiSection', () => {
  it('names the installed Pi, its version and the harness docs', () => {
    const section = repoPiSection('/repo/node_modules/pi', '1.9.1');
    expect(section).toContain('/repo/node_modules/pi');
    expect(section).toContain('Pi 1.9.1');
    expect(section).toContain('<docs>');
  });

  it('reads the version from package.json', () => {
    expect(parseVersion('{ "name": "pi", "version": "1.9.1" }')).toBe('1.9.1');
    expect(parseVersion('{ "name": "pi" }')).toBeUndefined();
  });

  it('asks for setup when Pi is not installed', () => {
    expect(repoPiSection('/repo/node_modules/pi', undefined)).toContain(
      'scripts/setup.sh',
    );
  });
});

describe('parseConfig', () => {
  it('uses the defaults when there is no config', () => {
    expect(parseConfig(undefined)).toEqual({ config: DEFAULT_CONFIG });
  });

  it('replaces only the keys the config sets', () => {
    expect(parseConfig('{ "repoPi": false }')).toEqual({
      config: config({ repoPi: false }),
    });
  });

  it.each([
    ['invalid JSON', '{'],
    ['a non-object', '[]'],
    ['a wrong repoPi type', '{ "repoPi": "yes" }'],
    ['a malformed drop rule', '{ "dropRules": [{ "whenTools": ["bash"] }] }'],
    ['a non-string added rule', '{ "addRules": [1] }'],
  ])('falls back to the defaults for %s', (_label, raw) => {
    const { config: parsed, error } = parseConfig(raw);
    expect(parsed).toBe(DEFAULT_CONFIG);
    expect(error).toBeTypeOf('string');
  });
});
