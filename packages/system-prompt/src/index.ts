import { defineExtensionConfig } from '@devastion/config/extension';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { name, schema } from './config.ts';
import { buildRules, extractRules } from './rules.ts';

export default function systemPrompt(pi: ExtensionAPI): void {
  const config = defineExtensionConfig(pi, { name, schema });

  pi.on('before_agent_start', (event) => {
    const rules = extractRules(event.systemPrompt);
    if (rules) {
      const options = event.systemPromptOptions;
      options.sections.rules = buildRules(
        rules,
        options.selectedTools,
        config.get(),
      );
    }
    return undefined;
  });
}
