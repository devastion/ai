import { Chart, registerables } from 'chart.js';
import type { HistoryEntry } from '../../../../tools/evals/src/history.ts';

Chart.register(...registerables);

export function drawTrend(
  canvas: HTMLCanvasElement,
  entries: ReadonlyArray<HistoryEntry>,
): Chart {
  return new Chart(canvas, {
    type: 'line',
    data: {
      labels: entries.map((entry) => entry.date.slice(0, 10)),
      datasets: [
        {
          label: 'with skill',
          data: entries.map((e) => e.variants.with_skill.passRate.mean),
        },
        {
          label: 'without skill',
          data: entries.map((e) => e.variants.without_skill.passRate.mean),
        },
      ],
    },
    options: {
      scales: { y: { min: 0, max: 1 } },
      maintainAspectRatio: false,
    },
  });
}
