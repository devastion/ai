/* oxlint-disable unicorn/no-null -- pi's getArgumentCompletions contract uses null for "no suggestions" */
export type SubcommandItem = { readonly value: string; readonly description?: string };

export type SubcommandCompletion = { value: string; label: string; description?: string };

/**
 * Completes the first word of a command's arguments. Returns null once the user has typed a
 * space (a subcommand argument follows) or nothing matches, so pi shows no list.
 */
export function completeSubcommands(
  items: readonly SubcommandItem[],
  prefix: string,
): SubcommandCompletion[] | null {
  if (/\s/u.test(prefix)) {
    return null;
  }
  const matches = items
    .filter((item) => item.value.startsWith(prefix))
    .map((item): SubcommandCompletion => {
      const entry: SubcommandCompletion = { value: item.value, label: item.value };
      if (item.description !== undefined) {
        entry.description = item.description;
      }
      return entry;
    });
  return matches.length > 0 ? matches : null;
}
