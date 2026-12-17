type Choices = ReadonlyArray<string>;

export function completeArgs(
  choices: Choices | ((args: Array<string>) => Choices),
) {
  return (prefix: string) => {
    const head = prefix.slice(0, prefix.lastIndexOf(' ') + 1);
    const word = prefix.slice(head.length);
    const args = head.trim().split(/\s+/u).filter(Boolean);
    const options =
      typeof choices === 'function'
        ? choices(args)
        : args.length
          ? []
          : choices;
    const items = options
      .filter((option) => option.startsWith(word))
      .map((label) => ({ value: head + label, label }));
    return items.length ? items : null;
  };
}
