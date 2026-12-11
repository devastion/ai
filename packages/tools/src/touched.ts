import type {
  ExtensionAPI,
  ExtensionContext,
} from '@earendil-works/pi-coding-agent';
import { normalizePath } from './diagnostics/targets.ts';

const TOUCHED_ENTRY = 'tools-diagnostics-touched';

export function trackTouched(pi: ExtensionAPI): ReadonlySet<string> {
  const touched = new Set<string>();

  const rebuild = (ctx: ExtensionContext): void => {
    touched.clear();
    for (const entry of ctx.sessionManager.getBranch()) {
      if (entry.type === 'custom' && entry.customType === TOUCHED_ENTRY) {
        const data: unknown = entry.data;
        if (
          typeof data === 'object' &&
          data !== null &&
          'path' in data &&
          typeof data.path === 'string'
        ) {
          touched.add(data.path);
        }
      }
    }
  };
  pi.on('session_start', (_event, ctx) => {
    rebuild(ctx);
  });
  pi.on('session_tree', (_event, ctx) => {
    rebuild(ctx);
  });
  pi.on('tool_result', (event, ctx) => {
    if (
      (event.toolName !== 'write' && event.toolName !== 'edit') ||
      event.isError
    ) {
      return undefined;
    }
    const path: unknown = event.input.path;
    if (typeof path === 'string') {
      const absolute = normalizePath(path, ctx.cwd);
      if (!touched.has(absolute)) {
        touched.add(absolute);
        pi.appendEntry(TOUCHED_ENTRY, { path: absolute });
      }
    }
    return undefined;
  });
  return touched;
}
