// Adds an extension to apps/agents/agent.config.ts: to `defaults.extensions`, or with --agent to those agents'
// `extensions` (an agent without its own list gets a copy of the defaults plus the new one). Edits the parsed syntax tree
// (oxc), never with regular expressions, then formats the file with `vp fmt`. When the config is not a shape it can
// edit safely (spreads, computed keys, variables), it changes nothing, prints the edit to make by hand and exits 3.
// Usage: node apps/agents/scripts/edit-config.ts --extension <ref> [--agent <name>]...
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { relative } from 'node:path';
import { parseSync } from 'vite-plus';
import { parseArgs, ROOT, runMain, ScriptError } from './cli.ts';
import { CONFIG_FILE } from './resolve-config.ts';

type ChildKey = 'key' | 'value' | 'expression' | 'declaration';
type ListKey = 'properties' | 'elements' | 'arguments' | 'body';
const CHILD_KEYS: ReadonlyArray<ChildKey> = [
  'key',
  'value',
  'expression',
  'declaration',
];
const LIST_KEYS: ReadonlyArray<ListKey> = [
  'properties',
  'elements',
  'arguments',
  'body',
];

/** The parts of an ESTree node this script reads, copied out of the parser's tree. */
interface Node {
  type: string;
  start: number;
  end: number;
  /** Identifier name. */
  name?: string;
  /** String literal value. */
  text?: string;
  computed?: boolean;
  children: Partial<Record<ChildKey, Node>>;
  /** `undefined` entries are holes (`[a, , b]`). */
  lists: Partial<Record<ListKey, Array<Node | undefined>>>;
}

class Unsafe extends Error {
  override name = 'Unsafe';
}

function toNode(value: unknown): Node | undefined {
  if (
    typeof value !== 'object' ||
    value === null ||
    !('type' in value) ||
    typeof value.type !== 'string' ||
    !('start' in value) ||
    typeof value.start !== 'number' ||
    !('end' in value) ||
    typeof value.end !== 'number'
  ) {
    return undefined;
  }
  const node: Node = {
    type: value.type,
    start: value.start,
    end: value.end,
    children: {},
    lists: {},
  };
  if ('name' in value && typeof value.name === 'string') {
    node.name = value.name;
  }
  if (
    value.type === 'Literal' &&
    'value' in value &&
    typeof value.value === 'string'
  ) {
    node.text = value.value;
  }
  if ('computed' in value && typeof value.computed === 'boolean') {
    node.computed = value.computed;
  }
  const entries = new Map<string, unknown>(Object.entries(value));
  for (const key of CHILD_KEYS) {
    const childNode = toNode(entries.get(key));
    if (childNode) {
      node.children[key] = childNode;
    }
  }
  for (const key of LIST_KEYS) {
    const list = entries.get(key);
    if (Array.isArray(list)) {
      node.lists[key] = list.map((item: unknown) => toNode(item));
    }
  }
  return node;
}

function child(node: Node, name: ChildKey): Node {
  const value = node.children[name];
  if (!value) {
    throw new Unsafe(`${node.type} has no ${name}`);
  }
  return value;
}

function children(node: Node, name: ListKey): Array<Node> {
  const value = node.lists[name];
  if (!value) {
    throw new Unsafe(`${node.type} has no ${name} list`);
  }
  return value.map((item) => {
    if (!item) {
      throw new Unsafe(`a hole or unsupported entry in ${node.type}.${name}`);
    }
    return item;
  });
}

/** `x as const`, `x satisfies T`, `(x)` → `x`. */
function unwrap(node: Node): Node {
  if (
    node.type === 'TSAsExpression' ||
    node.type === 'TSSatisfiesExpression' ||
    node.type === 'ParenthesizedExpression'
  ) {
    return unwrap(child(node, 'expression'));
  }
  return node;
}

function stringValue(node: Node): string | undefined {
  return node.text;
}

function propertyName(node: Node): string {
  if (node.type !== 'Property' || node.computed === true) {
    throw new Unsafe(`a ${node.type} in an object literal`);
  }
  const key = child(node, 'key');
  if (key.type === 'Identifier' && key.name !== undefined) {
    return key.name;
  }
  const literal = stringValue(key);
  if (literal === undefined) {
    throw new Unsafe('a property key that is not a name');
  }
  return literal;
}

/** The value of property `name` in an object literal, or undefined. */
function property(object: Node, name: string): Node | undefined {
  if (object.type !== 'ObjectExpression') {
    throw new Unsafe(`expected an object literal, found ${object.type}`);
  }
  const found = children(object, 'properties').find(
    (prop) => propertyName(prop) === name,
  );
  return found === undefined ? undefined : unwrap(child(found, 'value'));
}

function configObject(source: string): Node {
  const program = toNode(
    parseSync(CONFIG_FILE, source, { lang: 'ts' }).program,
  );
  if (!program) {
    throw new Unsafe('no program');
  }
  const exported = children(program, 'body').find(
    (statement) => statement.type === 'ExportDefaultDeclaration',
  );
  if (!exported) {
    throw new Unsafe('no export default');
  }
  let value = unwrap(child(exported, 'declaration'));
  if (value.type === 'CallExpression') {
    const [first] = children(value, 'arguments');
    if (!first) {
      throw new Unsafe('defineConfig() without an argument');
    }
    value = unwrap(first);
  }
  return value;
}

function arrayStrings(array: Node): Array<string> {
  if (array.type !== 'ArrayExpression') {
    throw new Unsafe(`extensions is a ${array.type}, not an array literal`);
  }
  return children(array, 'elements').map((element) => {
    const value = stringValue(element);
    if (value === undefined) {
      throw new Unsafe(`an extensions entry that is a ${element.type}`);
    }
    return value;
  });
}

interface Insert {
  at: number;
  text: string;
}

/** Text that appends `ref` to an array literal. */
function append(array: Node, ref: string): Insert | undefined {
  if (arrayStrings(array).includes(ref)) {
    return undefined;
  }
  const elements = children(array, 'elements');
  const last = elements.at(-1);
  const quoted = `'${ref}'`;
  return last
    ? { at: last.end, text: `, ${quoted}` }
    : { at: array.start + 1, text: quoted };
}

function plan(
  source: string,
  ref: string,
  agents: ReadonlyArray<string>,
): Array<Insert> {
  const config = configObject(source);
  const defaults = property(config, 'defaults');
  const defaultExtensions = defaults && property(defaults, 'extensions');
  if (!defaultExtensions) {
    throw new Unsafe('no defaults.extensions');
  }
  if (agents.length === 0) {
    const insert = append(defaultExtensions, ref);
    return insert ? [insert] : [];
  }
  const list = property(config, 'agents');
  if (list?.type !== 'ArrayExpression') {
    throw new Unsafe('agents is not an array literal');
  }
  const inserts: Array<Insert> = [];
  for (const name of agents) {
    const agent = children(list, 'elements')
      .map((element) => unwrap(element))
      .find((element) => {
        const value = property(element, 'name');
        return value !== undefined && stringValue(value) === name;
      });
    if (!agent) {
      throw new ScriptError(`no agent named "${name}" in agent.config.ts`, 2);
    }
    const own = property(agent, 'extensions');
    if (own) {
      const insert = append(own, ref);
      if (insert) {
        inserts.push(insert);
      }
      continue;
    }
    const copy = [...arrayStrings(defaultExtensions), ref]
      .map((item) => `'${item}'`)
      .join(', ');
    const nameProperty = children(agent, 'properties').find(
      (prop) => propertyName(prop) === 'name',
    )!;
    inserts.push({ at: nameProperty.end, text: `, extensions: [${copy}]` });
  }
  return inserts;
}

function manual(
  ref: string,
  agents: ReadonlyArray<string>,
  reason: string,
): never {
  const where =
    agents.length === 0
      ? '`defaults.extensions`'
      : agents
          .map(
            (name) =>
              `the \`extensions\` of agent "${name}" (a copy of the defaults if it has none)`,
          )
          .join(', ');
  console.error(
    `${relative(ROOT, CONFIG_FILE)} is not a shape this script edits safely (${reason}).\nEdit it by hand: add '${ref}' to ${where}.`,
  );
  process.exit(3);
}

runMain(() => {
  const usage = 'usage: edit-config.ts --extension <ref> [--agent <name>]...';
  const { values } = parseArgs(usage, {
    options: {
      extension: { type: 'string' },
      agent: { type: 'string', multiple: true, default: [] },
    },
  });
  const ref = values.extension;
  if (ref === undefined) {
    throw new ScriptError(usage, 2);
  }
  const agents = values.agent;
  const source = readFileSync(CONFIG_FILE, 'utf8');
  let inserts: Array<Insert>;
  try {
    inserts = plan(source, ref, agents);
  } catch (error) {
    if (
      typeof error === 'object' &&
      error !== null &&
      'name' in error &&
      error.name === 'Unsafe'
    ) {
      manual(
        ref,
        agents,
        'message' in error ? String(error.message) : 'unsupported shape',
      );
    }
    throw error;
  }
  if (inserts.length === 0) {
    process.stdout.write(`${ref} is already listed\n`);
    return;
  }
  let edited = source;
  for (const insert of inserts.toSorted((a, b) => b.at - a.at)) {
    edited = edited.slice(0, insert.at) + insert.text + edited.slice(insert.at);
  }
  writeFileSync(CONFIG_FILE, edited);
  execFileSync('vp', ['fmt', CONFIG_FILE], { cwd: ROOT, stdio: 'ignore' });
  process.stdout.write(`added ${ref} to ${relative(ROOT, CONFIG_FILE)}\n`);
});
