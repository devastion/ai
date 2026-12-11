// The safety gate: checks every tool call (nested ones from codemode included) against its rules before it runs, and
// blocks it or asks the user. The user's own `!` commands are not checked. Rules: src/rules.ts; options: src/config.ts.
import { join } from 'node:path';
import { defineExtensionConfig } from '@devastion/config/extension';
import { CONFIG_DIR_NAME, getConfigDir } from '@earendil-works/pi-coding-agent';
import type {
  ExtensionAPI,
  ExtensionContext,
} from '@earendil-works/pi-coding-agent';
import { name, schema } from './config.ts';
import { compileRules, evaluate } from './gate.ts';
import type { Match } from './gate.ts';
import { tightenProject } from './merge.ts';

const ALLOW_ONCE = 'Allow once';
const ALLOW_SESSION = 'Allow this exact call for the session';
const BLOCK = 'Block';

function describe(matches: ReadonlyArray<Match>): string {
  return matches
    .map((m) => `- ${m.subject}: ${m.reason} (rule ${m.ruleId})`)
    .join('\n');
}

function blockedReason(
  matches: ReadonlyArray<Match>,
  why: string,
  next: string,
): string {
  return `Blocked by the safety gate: ${why}.\n${describe(matches)}\n${next}`;
}

export default function safetyGate(pi: ExtensionAPI): void {
  const config = defineExtensionConfig(pi, {
    name,
    schema,
    mergeProject: tightenProject,
  });
  // "<rule id>\0<subject>" the user allowed for this session; never written to disk.
  const sessionAllows = new Set<string>();
  pi.on('session_start', () => {
    sessionAllows.clear();
  });

  pi.on('tool_call', async (event, ctx: ExtensionContext) => {
    const options = config.get();
    if (!options.enabled) {
      return undefined;
    }
    const pathContext = {
      configDir: getConfigDir(),
      projectConfigDir: join(ctx.cwd, CONFIG_DIR_NAME),
    };
    const rules = compileRules(options, pathContext);
    const decision = evaluate(
      rules,
      { ...pathContext, cwd: ctx.cwd },
      event.toolName,
      (field) => {
        const value: unknown = Object.getOwnPropertyDescriptor(
          event.input,
          field,
        )?.value;
        return typeof value === 'string' ? value : undefined;
      },
    );
    if (decision.action === 'allow') {
      return undefined;
    }
    if (decision.action === 'block') {
      const blocking = decision.matches.filter((m) => m.action === 'block');
      return {
        block: true,
        reason: blockedReason(
          blocking,
          'this call is never allowed',
          'Do not retry it or work around it. Use a safer alternative, or ask the user to run it themselves.',
        ),
      };
    }
    const pending = decision.matches.filter(
      (m) =>
        m.action === 'ask' && !sessionAllows.has(`${m.ruleId}\0${m.subject}`),
    );
    if (pending.length === 0) {
      return undefined;
    }
    if (!ctx.hasUI) {
      return {
        block: true,
        reason: blockedReason(
          pending,
          "this call needs the user's confirmation and no user is available in this mode",
          `Continue without it and tell the user what you skipped. The user can allow it with "actions": {"<rule id>": "allow"} under "${name}" in their extensions config file.`,
        ),
      };
    }
    // For extensions that tell the user something waits for them (status bar, notifications).
    pi.events.emit('user:blocked', {
      source: name,
      summary: `${event.toolName}: ${pending.map((m) => m.reason).join('; ')}`,
    });
    const choice = await ctx.ui.select(
      `The safety gate needs your confirmation for ${event.toolName}:\n${describe(pending)}`,
      [ALLOW_ONCE, ALLOW_SESSION, BLOCK],
    );
    if (choice === ALLOW_SESSION) {
      for (const m of pending) {
        sessionAllows.add(`${m.ruleId}\0${m.subject}`);
      }
      return undefined;
    }
    if (choice === ALLOW_ONCE) {
      return undefined;
    }
    return {
      block: true,
      reason: blockedReason(
        pending,
        'the user declined this call',
        'Do not retry it. Ask the user how to proceed, or use a safer alternative.',
      ),
    };
  });
}
