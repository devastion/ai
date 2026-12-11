import { Chart, registerables } from 'chart.js';
import type { HistoryEntry } from '../../../../tools/evals/src/history.ts';

Chart.register(...registerables);

const PRIMARY = 'with_skill';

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
          data: entries.map(
            (e) => e.benchmark?.configurations[PRIMARY]?.pass_rate.mean ?? null,
          ),
        },
        {
          label: 'baseline',
          data: entries.map((e) => {
            const baseline = e.benchmark?.baseline;
            return baseline
              ? (e.benchmark?.configurations[baseline]?.pass_rate.mean ?? null)
              : null;
          }),
        },
      ],
    },
    options: {
      scales: { y: { min: 0, max: 1 } },
      maintainAspectRatio: false,
    },
  });
}
