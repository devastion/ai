// Model aliases: a definition names `fast` or `strong`, or a literal "provider/model"; the user maps the aliases in the
// extension's options.
export interface ModelAliases {
  fast?: string | undefined;
  strong?: string | undefined;
}

/**
 * The `--model` value for a Subagent: the literal model, the mapped alias, or the session's current model when the
 * definition names none or its alias is unmapped. Undefined: pass no flag, so the child uses its own default.
 */
export function resolveModel(
  definitionModel: string | undefined,
  aliases: ModelAliases,
  sessionModel: string | undefined,
): string | undefined {
  if (definitionModel === 'fast' || definitionModel === 'strong') {
    return aliases[definitionModel] ?? sessionModel;
  }
  return definitionModel ?? sessionModel;
}
