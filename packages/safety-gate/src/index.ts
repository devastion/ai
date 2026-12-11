import { join } from 'node:path';
import { defineExtensionConfig } from '@devastion/config/extension';
import { createDialogs } from '@devastion/ui/dialogs';
import { CONFIG_DIR_NAME, getConfigDir } from '@earendil-works/pi-coding-agent';
import type {
  ExtensionAPI,
  ExtensionContext,
} from '@earendil-works/pi-coding-agent';
import { name, schema } from './config.ts';
import { compileRules, evaluate, invalidCommandRules } from './gate.ts';
import type { Match } from './gate.ts';
import { tightenProject } from './merge.ts';

const CHOICES = [
  { value: 'once', label: 'Allow once' },
  { value: 'session', label: 'Allow this exact call for the session' },
  { value: 'block', label: 'Block' },
] as const;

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
  const dialogs = createDialogs(pi, name);
  const sessionAllows = new Set<string>();
  pi.on('session_start', (_event, ctx) => {
    sessionAllows.clear();
    const invalid = invalidCommandRules(config.get());
    if (invalid.length > 0) {
      ctx.ui.notify(
        `${name}: commandRules with an invalid pattern match every command: ${invalid.join(', ')}`,
        'warning',
      );
    }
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
        if (typeof value === 'string') {
          return value;
        }
        return Array.isArray(value)
          ? value.filter((item) => typeof item === 'string')
          : undefined;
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
    const picked = await dialogs.select(ctx, {
      title: `The safety gate needs your confirmation for ${event.toolName}`,
      body: describe(pending),
      summary: `${event.toolName}: ${pending.map((m) => m.reason).join('; ')}`,
      options: CHOICES,
    });
    const choice = picked && 'value' in picked ? picked.value : undefined;
    if (choice === 'session') {
      for (const m of pending) {
        sessionAllows.add(`${m.ruleId}\0${m.subject}`);
      }
      return undefined;
    }
    if (choice === 'once') {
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
