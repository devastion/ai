export interface DomainDefinition {
  name: string;
  requires: ReadonlyArray<string>;
}

export const domains = [
  { name: 'career', requires: ['design', 'writing'] },
  { name: 'code', requires: [] },
  { name: 'debugging', requires: ['code', 'testing'] },
  { name: 'design', requires: [] },
  { name: 'git', requires: [] },
  { name: 'growth', requires: [] },
  { name: 'harness', requires: ['testing'] },
  { name: 'product', requires: [] },
  { name: 'research', requires: ['code'] },
  { name: 'sessions', requires: [] },
  { name: 'testing', requires: ['code', 'git'] },
  { name: 'writing', requires: [] },
] as const satisfies ReadonlyArray<DomainDefinition>;

type DomainName = (typeof domains)[number]['name'];

export const enabledDomains = [
  'code',
  'debugging',
  'design',
  'git',
  'harness',
  'product',
  'research',
  'sessions',
  'testing',
  'writing',
] as const satisfies ReadonlyArray<DomainName>;
