interface DropRule {
  rule: string;
  whenTools?: Array<string>;
}

export interface Config {
  repoPi: boolean;
  dropRules: Array<DropRule>;
  addRules: Array<string>;
}

export const DEFAULT_CONFIG: Config = {
  repoPi: true,
  dropRules: [
    { rule: 'Be concise in your responses' },
    {
      rule: 'Use bash for file operations like ls, rg, find',
      whenTools: ['ffgrep', 'fffind'],
    },
  ],
  addRules: [
    'When project instructions conflict with the addendum, follow the project instructions',
  ],
};

export const PI_PACKAGE = 'node_modules/@earendil-works/pi-coding-agent';

const RULES_SECTION = /<rules>\n([\s\S]*?)\n<\/rules>/;

type Json = string | number | boolean | null | Array<Json> | JsonObject;
interface JsonObject {
  [key: string]: Json;
}

export type ParsedConfig =
  | { config: Config; error?: undefined }
  | { config: Config; error: string };

function isJson(value: unknown): value is Json {
  if (
    value === null ||
    ['string', 'number', 'boolean'].includes(typeof value)
  ) {
    return true;
  }
  if (Array.isArray(value)) {
    return value.every((item: unknown) => isJson(item));
  }
  return (
    typeof value === 'object' &&
    Object.values(value).every((item: unknown) => isJson(item))
  );
}

function isObject(value: Json | undefined): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isStringArray(value: Json | undefined): value is Array<string> {
  return (
    Array.isArray(value) && value.every((item) => typeof item === 'string')
  );
}

function toDropRule(value: Json): DropRule | undefined {
  if (!isObject(value) || typeof value.rule !== 'string') {
    return undefined;
  }
  const { rule, whenTools } = value;
  if (whenTools === undefined) {
    return { rule };
  }
  return isStringArray(whenTools) ? { rule, whenTools } : undefined;
}

function toDropRules(value: Json | undefined): Array<DropRule> | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const rules = value.flatMap((item) => toDropRule(item) ?? []);
  return rules.length === value.length ? rules : undefined;
}

function parseObject(text: string): JsonObject | string {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    return String(error);
  }
  return isJson(raw) && isObject(raw) ? raw : 'expected a JSON object';
}

const fallback = (error: string): ParsedConfig => ({
  config: DEFAULT_CONFIG,
  error,
});

export function parseConfig(text: string | undefined): ParsedConfig {
  if (text === undefined) {
    return { config: DEFAULT_CONFIG };
  }
  const parsed = parseObject(text);
  if (typeof parsed === 'string') {
    return fallback(parsed);
  }
  const { repoPi, dropRules, addRules } = parsed;
  if (repoPi !== undefined && typeof repoPi !== 'boolean') {
    return fallback('"repoPi" must be a boolean');
  }
  const parsedDropRules = toDropRules(dropRules);
  if (dropRules !== undefined && parsedDropRules === undefined) {
    return fallback('"dropRules" must be a list of { rule, whenTools? }');
  }
  if (addRules !== undefined && !isStringArray(addRules)) {
    return fallback('"addRules" must be a list of strings');
  }
  return {
    config: {
      repoPi: repoPi ?? DEFAULT_CONFIG.repoPi,
      dropRules: parsedDropRules ?? DEFAULT_CONFIG.dropRules,
      addRules: addRules ?? DEFAULT_CONFIG.addRules,
    },
  };
}

export function parseVersion(packageJson: string): string | undefined {
  const parsed = parseObject(packageJson);
  return typeof parsed === 'object' && typeof parsed.version === 'string'
    ? parsed.version
    : undefined;
}

export function extractRules(systemPrompt: string): Array<string> | undefined {
  const body = RULES_SECTION.exec(systemPrompt)?.[1];
  return body?.replace(/^- /, '').split('\n- ');
}

export function buildRules(
  rules: Array<string>,
  selectedTools: Array<string>,
  config: Config,
): string {
  const dropped = new Set(
    config.dropRules.flatMap(({ rule, whenTools }) =>
      !whenTools || whenTools.some((tool) => selectedTools.includes(tool))
        ? [rule]
        : [],
    ),
  );
  const kept = [...rules, ...config.addRules].flatMap((rule) => {
    const trimmed = rule.trim();
    return trimmed && !dropped.has(trimmed) ? [trimmed] : [];
  });
  return [...new Set(kept)].map((rule) => `- ${rule}`).join('\n');
}

export function repoPiSection(
  packageDir: string,
  version: string | undefined,
): string {
  if (version === undefined) {
    return `This repository builds agents from a patched Pi that is not installed yet: run scripts/setup.sh. Afterwards, for code in this repository, read ${packageDir} instead of the paths in <docs>.`;
  }
  return `This repository builds agents from Pi ${version}, installed at ${packageDir} and changed by the patches in patches/ (apps/docs/development/fork-patches.md). The paths in <docs> describe the Pi running this session. When you read or change code in this repository, read that installed copy (README.md, docs/, examples/, dist/) instead.`;
}
