import { subagentDrain } from '@devastion/shared/events';
import type {
  ExtensionAPI,
  ExtensionContext,
} from '@earendil-works/pi-coding-agent';
import { Type } from 'typebox';
import { Check } from 'typebox/value';

import { playbookReview } from '../../lib/events.ts';
import type { PlaybookReviewRequest } from '../../lib/events.ts';
import { validAgentName } from '../../lib/subagent-agents.ts';
import { createRunner, errorText, maxTaskBytes, maxTasks } from './runner.ts';

const fields = {
  agent: Type.String({ minLength: 1, maxLength: 64 }),
  task: Type.String({ minLength: 1, maxLength: maxTaskBytes }),
};
const batch = Type.Array(Type.Object(fields, { additionalProperties: false }), {
  minItems: 1,
  maxItems: maxTasks,
});
const parameters = Type.Object(
  {
    agent: Type.Optional(fields.agent),
    task: Type.Optional(fields.task),
    tasks: Type.Optional(batch),
    chain: Type.Optional(batch),
  },
  { additionalProperties: false },
);

export default function subagents(pi: ExtensionAPI): void {
  const runner = createRunner(pi.events, {
    appendUsage: (record) => pi.appendUsage(record),
  });
  let context: ExtensionContext | undefined;
  pi.on('session_start', (_event, ctx) => {
    context = ctx;
  });
  const unsubscribe = pi.events.on(playbookReview, (data) => {
    if (!data || typeof data !== 'object') {
      return;
    }
    const request = data as Partial<PlaybookReviewRequest>;
    if (request.result) {
      return;
    }
    const { agents, readOnly, task, signal } = request;
    try {
      if (
        !Array.isArray(agents) ||
        !agents.length ||
        agents.length > maxTasks ||
        !agents.every(validAgentName) ||
        typeof readOnly !== 'boolean' ||
        typeof task !== 'string' ||
        !(signal instanceof AbortSignal)
      ) {
        throw new Error('Playbook needs one to eight local agents and a task.');
      }
      if (!context) {
        throw new Error('No active Pi session for delegation.');
      }
      const tasks = agents.map((agent) => ({ agent, task, review: readOnly }));
      request.result = runner.start(
        tasks.length === 1 ? 'single' : 'parallel',
        tasks,
        context,
        signal,
      ).done;
    } catch (error) {
      request.result = Promise.reject(new Error(errorText(error)));
    }
  });
  const offDrain = pi.events.on(subagentDrain, (reply) => {
    if (typeof reply === 'function') {
      Reflect.apply(reply, undefined, [runner.shutdown()]);
    }
  });
  pi.on('session_shutdown', async () => {
    context = undefined;
    unsubscribe();
    await runner.shutdown();
    offDrain();
  });
  pi.registerTool({
    name: 'subagent',
    label: 'Subagent',
    description:
      'Delegate a self-contained brief to a fresh local Pi child. Use agent + task, tasks for parallel work, or chain for ordered steps with optional {previous} text. Bundled agents: architect, comment-sicko, critic, eval-analyst, explorer, historian, investigator, reviewer, security-reviewer, source-researcher, test-designer, verifier.',
    parameters,
    async execute(id, input, signal, _update, ctx) {
      if (!Check(parameters, input)) {
        throw new Error('Invalid subagent input.');
      }
      const { agent, task, tasks, chain } = input;
      const single = agent !== undefined || task !== undefined;
      const modes =
        Number(single) +
        Number(tasks !== undefined) +
        Number(chain !== undefined);
      if (
        modes !== 1 ||
        (single && (agent === undefined || task === undefined))
      ) {
        throw new Error(
          'Provide exactly one mode: agent + task, tasks, or chain.',
        );
      }
      let mode: 'single' | 'parallel' | 'chain' = 'single';
      if (chain) {
        mode = 'chain';
      } else if (tasks) {
        mode = 'parallel';
      }
      const direct =
        agent !== undefined && task !== undefined ? [{ agent, task }] : [];
      const delegation = chain ?? tasks ?? direct;
      const results = await runner.start(
        mode,
        delegation,
        ctx,
        signal ?? ctx.signal,
        id,
      ).done;
      return {
        content: results.map((result, index) => ({
          type: 'text' as const,
          text: `${index + 1}. ${result.agent} (${result.status})\n${result.status === 'ok' ? result.text : result.error}`,
        })),
        details: results.map(({ agent: name, status }) => ({
          agent: name,
          status,
        })),
        isError: results.some((result) => result.status === 'error'),
      };
    },
  });
}
