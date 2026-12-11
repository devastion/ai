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
    defaults: { runtime: 'pi-bolt', extensions: ['greeter'] },
    agents: [{ name: 'alpha', configDir: '.alpha' }],
    ...overrides,
  };
}

function withAgents(...agents: Array<JsonValue>): JsonObject {
  return config({ agents });
}

function withDefaults(defaults: JsonObject): JsonObject {
  return config({
    defaults: { runtime: 'pi-bolt', extensions: ['greeter'], ...defaults },
  });
}

/** The `field` of the ConfigError that resolving `value` throws. */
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
  it('replaces runtime and extensions instead of merging them', () => {
    const [agent] = resolveAgents(
      withAgents({
        name: 'alpha',
        configDir: '.alpha',
        runtime: 'pi',
        extensions: ['npm:leftpad'],
      }),
      context,
    );
    expect(agent.runtime).toBe('pi');
    expect(agent.extensions.map((e) => e.packageName)).toEqual(['leftpad']);
  });

  it('uses the defaults when an agent sets neither', () => {
    const [agent] = resolveAgents(config(), context);
    expect(agent.runtime).toBe('pi-bolt');
    expect(agent.extensions.map((e) => e.packageName)).toEqual([
      '@acme/greeter',
    ]);
  });

  it('deep-merges settings, with arrays replacing', () => {
    const [agent] = resolveAgents(
      config({
        defaults: {
          runtime: 'pi-bolt',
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

  it('layers extension settings over schema defaults and records only what the config sets', () => {
    const [agent] = resolveAgents(
      config({
        defaults: {
          runtime: 'pi-bolt',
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

  it('rejects an empty agents list', () => {
    expect(errorField(config({ agents: [] }))).toBe('agents');
  });

  it.each([['acme'], ['@'], ['@Acme'], [1]])(
    'rejects the scope %j',
    (scope) => {
      expect(errorField(config({ scope }))).toBe('scope');
    },
  );

  it('rejects an unknown runtime', () => {
    expect(errorField(withDefaults({ runtime: 'node' }))).toBe(
      'defaults.runtime',
    );
    expect(
      errorField(
        withAgents({ name: 'alpha', configDir: '.alpha', runtime: 'node' }),
      ),
    ).toBe('agents[0].runtime');
  });

  it('prefixes the message with the field', () => {
    expect(() => resolveAgents(config({ agents: [] }), context)).toThrow(
      /^agents: /,
    );
  });
});
