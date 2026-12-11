import { Type } from 'typebox';
import { describe, expect, it } from 'vite-plus/test';
import { ConfigError, resolveAgents } from '../src/resolve.ts';
import type { ResolveContext } from '../src/resolve.ts';
import type { JsonObject, JsonValue } from '../src/merge.ts';

const context: ResolveContext = {
  available: new Set([
    '@acme/greeter',
    '@acme/no-schema',
    '@other/tool',
    'leftpad',
  ]),
  schemas: new Map([
    [
      'greeter',
      Type.Object({
        greeting: Type.String({ default: 'Hello' }),
        loud: Type.Boolean({ default: false }),
        limits: Type.Object(
          { depth: Type.Number({ default: 1 }) },
          { default: {} },
        ),
      }),
    ],
  ]),
};

function config(overrides: JsonObject = {}): JsonObject {
  return {
    scope: '@acme',
    defaults: { extensions: ['greeter'] },
    agents: [{ name: 'alpha', configDir: '.alpha' }],
    ...overrides,
  };
}

function withAgents(...agents: Array<JsonValue>): JsonObject {
  return config({ agents });
}

function withDefaults(defaults: JsonObject): JsonObject {
  return config({
    defaults: { extensions: ['greeter'], ...defaults },
  });
}

function errorField(value: JsonValue): string {
  try {
    resolveAgents(value, context);
  } catch (error) {
    if (error instanceof ConfigError) {
      return error.field;
    }
    throw error;
  }
  throw new Error('resolved without an error');
}

describe('merging agents over the defaults', () => {
  it('replaces extensions instead of merging them', () => {
    const [agent] = resolveAgents(
      withAgents({
        name: 'alpha',
        configDir: '.alpha',
        extensions: ['npm:leftpad'],
      }),
      context,
    );
    expect(agent.extensions.map((e) => e.packageName)).toEqual(['leftpad']);
  });

  it('uses the defaults when an agent sets none', () => {
    const [agent] = resolveAgents(config(), context);
    expect(agent.extensions.map((e) => e.packageName)).toEqual([
      '@acme/greeter',
    ]);
  });

  it('deep-merges settings, with arrays replacing', () => {
    const [agent] = resolveAgents(
      config({
        defaults: {
          extensions: [],
          settings: { theme: 'dark', ui: { a: 1, b: 2 }, list: [1, 2] },
        },
        agents: [
          {
            name: 'alpha',
            configDir: '.alpha',
            settings: { ui: { b: 3 }, list: [9] },
          },
        ],
      }),
      context,
    );
    expect(agent.settings).toEqual({
      theme: 'dark',
      ui: { a: 1, b: 3 },
      list: [9],
    });
  });

  it('merges keybindings by action, an agent’s keys replacing the default’s', () => {
    const [agent] = resolveAgents(
      config({
        defaults: {
          extensions: [],
          keybindings: {
            'tui.select.up': ['up', 'ctrl+k'],
            'app.exit': 'ctrl+d',
          },
        },
        agents: [
          {
            name: 'alpha',
            configDir: '.alpha',
            keybindings: { 'tui.select.up': 'ctrl+p' },
          },
        ],
      }),
      context,
    );
    expect(agent.keybindings).toEqual({
      'tui.select.up': 'ctrl+p',
      'app.exit': 'ctrl+d',
    });
  });

  it('ships no keybindings when the config sets none', () => {
    const [agent] = resolveAgents(config(), context);
    expect(agent.keybindings).toEqual({});
  });

  it('layers extension settings over schema defaults and records only what the config sets', () => {
    const [agent] = resolveAgents(
      config({
        defaults: {
          extensions: ['greeter'],
          extensionSettings: { greeter: { greeting: 'Hi', loud: true } },
        },
        agents: [
          {
            name: 'alpha',
            configDir: '.alpha',
            extensionSettings: { greeter: { greeting: 'Yo' } },
          },
        ],
      }),
      context,
    );
    expect(agent.extensionSettings).toEqual({
      greeter: { greeting: 'Yo', loud: true, limits: { depth: 1 } },
    });
    expect(agent.extensionOverrides).toEqual({
      greeter: { greeting: 'Yo', loud: true },
    });
  });

  it('leaves extensionOverrides empty when the config sets nothing', () => {
    const [agent] = resolveAgents(config(), context);
    expect(agent.extensionSettings.greeter).toEqual({
      greeting: 'Hello',
      loud: false,
      limits: { depth: 1 },
    });
    expect(agent.extensionOverrides).toEqual({});
  });
});

describe('extension references', () => {
  it('resolves short, scoped and npm: references', () => {
    const [agent] = resolveAgents(
      withDefaults({ extensions: ['greeter', '@other/tool', 'npm:leftpad'] }),
      context,
    );
    expect(agent.extensions).toEqual([
      {
        ref: 'greeter',
        packageName: '@acme/greeter',
        firstParty: true,
        configName: 'greeter',
      },
      { ref: '@other/tool', packageName: '@other/tool', firstParty: false },
      { ref: 'npm:leftpad', packageName: 'leftpad', firstParty: false },
    ]);
  });

  it('treats a scoped reference in the own scope as first-party', () => {
    const [agent] = resolveAgents(
      withDefaults({ extensions: ['@acme/greeter'] }),
      context,
    );
    expect(agent.extensions[0]).toMatchObject({
      firstParty: true,
      configName: 'greeter',
    });
  });

  it.each([
    ['a malformed reference', 'Not_A_Ref'],
    ['an npm: reference to a scoped package', 'npm:@other/tool'],
    ['a package the plugins package does not depend on', 'missing'],
    ['a first-party package without a config schema', 'no-schema'],
  ])('rejects %s', (_label, ref) => {
    expect(errorField(withDefaults({ extensions: [ref] }))).toBe(
      'defaults.extensions[0]',
    );
  });

  it('rejects a non-string reference', () => {
    expect(errorField(withDefaults({ extensions: [1] }))).toBe(
      'defaults.extensions[0]',
    );
  });

  it('rejects an extension listed twice, at its second entry', () => {
    expect(
      errorField(
        withAgents({
          name: 'alpha',
          configDir: '.alpha',
          extensions: ['greeter', '@acme/greeter'],
        }),
      ),
    ).toBe('agents[0].extensions[1]');
  });

  it('reports a duplicate from the defaults at the defaults', () => {
    expect(
      errorField(withDefaults({ extensions: ['npm:leftpad', 'npm:leftpad'] })),
    ).toBe('defaults.extensions[1]');
  });
});

describe('agent identity', () => {
  it.each([
    ['not kebab-case', 'Alpha'],
    ['a trailing hyphen', 'alpha-'],
    ['not a string', 1],
    ['upstream Pi’s name', 'pi'],
  ])('rejects a name that is %s', (_label, name) => {
    expect(errorField(withAgents({ name, configDir: '.alpha' }))).toBe(
      'agents[0].name',
    );
  });

  it('rejects a name used twice', () => {
    expect(
      errorField(
        withAgents(
          { name: 'alpha', configDir: '.alpha' },
          { name: 'alpha', configDir: '.beta' },
        ),
      ),
    ).toBe('agents[1].name');
  });

  it.each([
    ['no leading dot', 'alpha'],
    ['only a dot', '.'],
    ['a parent directory', '..'],
    ['a slash', '.a/b'],
    ['a backslash', String.raw`.a\b`],
    ['upstream Pi’s directory', '.pi'],
  ])('rejects a configDir with %s', (_label, configDir) => {
    expect(errorField(withAgents({ name: 'alpha', configDir }))).toBe(
      'agents[0].configDir',
    );
  });

  it('rejects a configDir used twice', () => {
    expect(
      errorField(
        withAgents(
          { name: 'alpha', configDir: '.same' },
          { name: 'beta', configDir: '.same' },
        ),
      ),
    ).toBe('agents[1].configDir');
  });

  it('derives the XDG name and the agent-dir variable', () => {
    const [agent] = resolveAgents(
      withAgents({ name: 'my-agent', configDir: '.my-agent' }),
      context,
    );
    expect(agent).toMatchObject({
      xdgName: 'my-agent',
      envAgentDir: 'MY-AGENT_CODING_AGENT_DIR',
    });
  });
});

describe('errors name the field', () => {
  it.each<[string, JsonObject, string]>([
    ['the root', config({ extra: 1 }), 'config.extra'],
    ['defaults', withDefaults({ extra: 1 }), 'defaults.extra'],
    [
      'an agent',
      withAgents({ name: 'alpha', configDir: '.alpha', extra: 1 }),
      'agents[0].extra',
    ],
  ])('reports an unknown key in %s', (_label, value, field) => {
    expect(errorField(value)).toBe(field);
  });

  it('rejects extension settings for an extension the agent does not ship', () => {
    expect(
      errorField(
        withAgents({
          name: 'alpha',
          configDir: '.alpha',
          extensions: ['npm:leftpad'],
          extensionSettings: { greeter: { greeting: 'Hi' } },
        }),
      ),
    ).toBe('agents[0].extensionSettings.greeter');
  });

  it('rejects default extension settings for an extension without a schema', () => {
    expect(errorField(withDefaults({ extensionSettings: { nope: {} } }))).toBe(
      'defaults.extensionSettings.nope',
    );
  });

  it('reports the nested path of a schema violation', () => {
    expect(
      errorField(
        withDefaults({
          extensionSettings: { greeter: { limits: { depth: 'deep' } } },
        }),
      ),
    ).toBe('defaults.extensionSettings.greeter.limits.depth');
  });

  it('reports a schema violation in an agent’s extension settings', () => {
    expect(
      errorField(
        withAgents({
          name: 'alpha',
          configDir: '.alpha',
          extensionSettings: { greeter: { greeting: 1 } },
        }),
      ),
    ).toBe('agents[0].extensionSettings.greeter.greeting');
  });

  it.each<[string, JsonValue]>([
    ['a number', 1],
    ['an array holding a number', ['up', 1]],
    ['an object', { key: 'up' }],
  ])('rejects keys given as %s', (_label, keys) => {
    expect(
      errorField(withDefaults({ keybindings: { 'tui.select.up': keys } })),
    ).toBe('defaults.keybindings.tui.select.up');
  });

  it('rejects keybindings that are not an object', () => {
    expect(
      errorField(
        withAgents({ name: 'alpha', configDir: '.alpha', keybindings: [] }),
      ),
    ).toBe('agents[0].keybindings');
  });

  it('rejects an empty agents list', () => {
    expect(errorField(config({ agents: [] }))).toBe('agents');
  });

  it.each([['acme'], ['@'], ['@Acme'], [1]])(
    'rejects the scope %j',
    (scope) => {
      expect(errorField(config({ scope }))).toBe('scope');
    },
  );

  it('prefixes the message with the field', () => {
    expect(() => resolveAgents(config({ agents: [] }), context)).toThrow(
      /^agents: /,
    );
  });
});
