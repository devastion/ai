export function parseArgs(argv) {
  const options = { out: undefined };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--out') {
      options.out = argv[i + 1];
      i += 1;
    }
  }
  return options;
}
