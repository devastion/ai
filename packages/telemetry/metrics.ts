import type { Meter } from '@opentelemetry/api';

export const scope = 'pi.harness';

export function createMetrics(meter: Meter) {
  return {
    taskDuration: meter.createHistogram('harness.task.duration', { unit: 's' }),
    taskCompleted: meter.createCounter('harness.task.completed', {
      unit: '{task}',
    }),
    taskCost: meter.createHistogram('harness.task.cost', { unit: '{USD}' }),
    modelDuration: meter.createHistogram('pi.model.duration', { unit: 's' }),
    modelTokens: meter.createCounter('pi.model.tokens', { unit: '{token}' }),
    toolCalls: meter.createCounter('pi.tool.calls', { unit: '{call}' }),
    toolDuration: meter.createHistogram('pi.tool.duration', { unit: 's' }),
    activeSubagents: meter.createUpDownCounter('harness.subagent.active', {
      unit: '{subagent}',
    }),
  };
}
