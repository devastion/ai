<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import type { HistoryEntry } from '../../../../tools/evals/src/history.ts';

const props = defineProps<{ entries: Array<HistoryEntry> }>();

const canvas = ref<HTMLCanvasElement | null>(null);
let chart: { destroy: () => void } | undefined;

const percent = (value: number): string => `${(value * 100).toFixed(0)}%`;
const signed = (value: number): string =>
  `${value >= 0 ? '+' : '-'}${Math.abs(value * 100).toFixed(0)} pp`;

const rows = computed(() =>
  props.entries.map((entry, index) => {
    const previous = props.entries[index - 1];
    const withSkill = entry.variants.with_skill;
    const withoutSkill = entry.variants.without_skill;
    const hasCases = Object.keys(withSkill.cases).length > 0;
    const casesChanged =
      previous !== undefined && previous.evalsHash !== entry.evalsHash;
    const change =
      previous && hasCases
        ? withSkill.passRate.mean - previous.variants.with_skill.passRate.mean
        : undefined;
    return {
      key: entry.runId,
      date: entry.date.slice(0, 10),
      sha: entry.dirty ? `${entry.sha}+` : entry.sha,
      hasCases,
      passRate: percent(withSkill.passRate.mean),
      change: change === undefined || casesChanged ? '' : signed(change),
      improvement: hasCases
        ? signed(withSkill.passRate.mean - withoutSkill.passRate.mean)
        : '',
      tokens: Math.round(withSkill.tokens.mean).toLocaleString('en-US'),
      cost: `$${(withSkill.cost + withoutSkill.cost).toFixed(2)}`,
      note: casesChanged
        ? 'cases changed'
        : change !== undefined && change < 0
          ? 'regression'
          : '',
    };
  }),
);

const hasChart = computed(() => rows.value.some((row) => row.hasCases));

onMounted(async () => {
  if (!canvas.value || !hasChart.value) {
    return;
  }
  const { drawTrend } = await import('./trend-chart.ts');
  chart = drawTrend(canvas.value, props.entries);
});

onBeforeUnmount(() => {
  chart?.destroy();
});
</script>

<template>
  <div class="eval-trend">
    <div v-if="hasChart" class="eval-trend-chart">
      <canvas ref="canvas" />
    </div>
    <p v-else>No quality cases ran in these entries.</p>
    <table>
      <thead>
        <tr>
          <th>Date</th>
          <th>Commit</th>
          <th>Pass rate</th>
          <th>Change</th>
          <th>Over baseline</th>
          <th>Tokens</th>
          <th>Cost</th>
          <th>Note</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in rows" :key="row.key">
          <td>{{ row.date }}</td>
          <td>{{ row.sha }}</td>
          <td>{{ row.hasCases ? row.passRate : '' }}</td>
          <td>{{ row.change }}</td>
          <td>{{ row.improvement }}</td>
          <td>{{ row.hasCases ? row.tokens : '' }}</td>
          <td>{{ row.cost }}</td>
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
