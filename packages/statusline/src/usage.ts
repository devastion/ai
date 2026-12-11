import type {
  ExtensionContext,
  SessionEntry,
} from '@earendil-works/pi-coding-agent';

export interface UsageTotals {
  input: number;
  output: number;
  cost: number;
  promptCost: number;
}

interface UsageSource {
  input: number;
  output: number;
  cost: { total: number };
}

type BranchSource = Pick<
  ExtensionContext['sessionManager'],
  'getBranch' | 'getLeafId'
>;

function usageOf(entry: SessionEntry): UsageSource | undefined {
  switch (entry.type) {
    case 'message':
      return entry.message.role === 'assistant'
        ? entry.message.usage
        : undefined;
    case 'usage':
    case 'compaction':
    case 'branch_summary':
      return entry.usage;
    default:
      return undefined;
  }
}

function counted(value: number | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? value
    : 0;
}

function branchUsage(branch: ReadonlyArray<SessionEntry>): UsageTotals {
  const totals: UsageTotals = { input: 0, output: 0, cost: 0, promptCost: 0 };
  for (const entry of branch) {
    if (entry.type === 'message' && entry.message.role === 'user') {
      totals.promptCost = 0;
    }
    const usage = usageOf(entry);
    if (usage) {
      totals.input += counted(usage.input);
      totals.output += counted(usage.output);
      const cost = counted(usage.cost.total);
      totals.cost += cost;
      totals.promptCost += cost;
    }
  }
  return totals;
}

export function usageReader(): (session: BranchSource) => UsageTotals {
  let cached: { leaf: string | null; totals: UsageTotals } | undefined;
  return (session) => {
    const leaf = session.getLeafId();
    if (cached?.leaf !== leaf) {
      cached = { leaf, totals: branchUsage(session.getBranch()) };
    }
    return cached.totals;
  };
}
