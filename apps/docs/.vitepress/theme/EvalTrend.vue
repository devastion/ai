<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import type {
  ConfigurationSummary,
  HistoryEntry,
  Score,
} from '../../../../tools/evals/src/history.ts';

const props = defineProps<{ entries: Array<HistoryEntry> }>();

const PRIMARY = 'with_skill';

const canvas = ref<HTMLCanvasElement | null>(null);
let chart: { destroy: () => void } | undefined;

const percent = (value: number): string => `${(value * 100).toFixed(0)}%`;
const signed = (value: number): string =>
  `${value >= 0 ? '+' : '-'}${Math.abs(value * 100).toFixed(0)} pp`;
const score = (value: Score): string =>
  `${value.passed}/${value.total}${value.total > 0 ? ` (${percent(value.passed / value.total)})` : ''}`;
const sha = (entry: HistoryEntry): string =>
  entry.dirty ? `${entry.sha}+` : entry.sha;

const benchmarks = computed(() =>
  props.entries.filter((entry) => entry.benchmark !== undefined),
);
const triggerEntries = computed(() =>
  props.entries.filter((entry) => entry.triggers !== undefined),
);

function primaryOf(entry: HistoryEntry): ConfigurationSummary | undefined {
  return entry.benchmark?.configurations[PRIMARY];
}

function baselineOf(entry: HistoryEntry): ConfigurationSummary | undefined {
  const baseline = entry.benchmark?.baseline;
  return baseline ? entry.benchmark?.configurations[baseline] : undefined;
}

const rows = computed(() =>
  benchmarks.value.map((entry, index) => {
    const previous = benchmarks.value[index - 1];
    const primary = primaryOf(entry);
    const baseline = baselineOf(entry);
    const previousPrimary = previous ? primaryOf(previous) : undefined;
    const casesChanged =
      previous !== undefined && previous.evalsHash !== entry.evalsHash;
    const change =
      primary && previousPrimary
        ? primary.pass_rate.mean - previousPrimary.pass_rate.mean
        : undefined;
    const cost = Object.values(entry.benchmark?.configurations ?? {}).reduce(
      (sum, summary) => sum + summary.cost,
      0,
    );
    return {
      key: entry.date,
      date: entry.date.slice(0, 10),
      sha: sha(entry),
      passRate: primary
        ? `${percent(primary.pass_rate.mean)} ± ${percent(primary.pass_rate.stddev)}`
        : '',
      change: change === undefined || casesChanged ? '' : signed(change),
      overBaseline:
        primary && baseline
          ? `${signed(primary.pass_rate.mean - baseline.pass_rate.mean)} (${entry.benchmark?.baseline})`
          : '',
      time: primary ? `${primary.time_seconds.mean.toFixed(1)}s` : '',
      tokens: primary
        ? Math.round(primary.tokens.mean).toLocaleString('en-US')
        : '',
      cost: `$${cost.toFixed(2)}`,
      note: casesChanged
        ? 'cases changed'
        : change !== undefined && change < 0
          ? 'regression'
          : '',
    };
  }),
);

const triggerRows = computed(() =>
  triggerEntries.value.map((entry, index) => {
    const previous = triggerEntries.value[index - 1];
    return {
      key: entry.date,
      date: entry.date.slice(0, 10),
      sha: sha(entry),
      train: entry.triggers ? score(entry.triggers.train) : '',
      validation: entry.triggers ? score(entry.triggers.validation) : '',
      note:
        previous !== undefined && previous.skillHash !== entry.skillHash
          ? 'skill changed'
          : '',
    };
  }),
);

onMounted(async () => {
  if (!canvas.value || benchmarks.value.length === 0) {
    return;
  }
  const { drawTrend } = await import('./trend-chart.ts');
  chart = drawTrend(canvas.value, benchmarks.value);
});

onBeforeUnmount(() => {
  chart?.destroy();
});
</script>

<template>
  <div class="eval-trend">
    <template v-if="rows.length > 0">
      <div class="eval-trend-chart">
        <canvas ref="canvas" />
      </div>
      <table>
        <thead>
          <tr>
            <th>Date</th>
            <th>Commit</th>
            <th>Pass rate</th>
            <th>Change</th>
            <th>Over baseline</th>
            <th>Time</th>
            <th>Tokens</th>
            <th>Cost</th>
            <th>Note</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in rows" :key="row.key">
            <td>{{ row.date }}</td>
            <td>{{ row.sha }}</td>
            <td>{{ row.passRate }}</td>
            <td>{{ row.change }}</td>
            <td>{{ row.overBaseline }}</td>
            <td>{{ row.time }}</td>
            <td>{{ row.tokens }}</td>
            <td>{{ row.cost }}</td>
            <td>{{ row.note }}</td>
          </tr>
        </tbody>
      </table>
    </template>
    <p v-else>No benchmark ran in these entries.</p>
    <table v-if="triggerRows.length > 0">
      <thead>
        <tr>
          <th>Date</th>
          <th>Commit</th>
          <th>Triggers (train)</th>
          <th>Triggers (validation)</th>
          <th>Note</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in triggerRows" :key="row.key">
          <td>{{ row.date }}</td>
          <td>{{ row.sha }}</td>
          <td>{{ row.train }}</td>
          <td>{{ row.validation }}</td>
          <td>{{ row.note }}</td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<style scoped>
.eval-trend-chart {
  position: relative;
  height: 220px;
}
</style>
