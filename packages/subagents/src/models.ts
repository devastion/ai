export interface ModelAliases {
  fast?: string | undefined;
  strong?: string | undefined;
}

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

export function usableAliases(
  aliases: ModelAliases,
  usable: (model: string) => boolean,
): ModelAliases {
  return {
    ...(aliases.fast !== undefined &&
      usable(aliases.fast) && { fast: aliases.fast }),
    ...(aliases.strong !== undefined &&
      usable(aliases.strong) && { strong: aliases.strong }),
  };
}
