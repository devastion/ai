import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

/**
 * Example extension: shows the git branch in the footer.
 * For anything with tools, state or tests, start from templates/extension/ instead.
 */
export default function (pi: ExtensionAPI) {
  pi.on('session_start', async (_event, ctx) => {
    const r = await pi.exec('git', ['branch', '--show-current'], { timeout: 2000 });
    ctx.ui.setStatus(
      'git-branch',
      r.code === 0 && r.stdout.trim() ? `⎇ ${r.stdout.trim()}` : undefined,
    );
  });
}
