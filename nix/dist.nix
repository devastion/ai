# One `ai build` target as its own package: `pi`, `marketplace` or `codex`.
# `domains` picks the Domains of the pi package (their `requires` are added);
# empty means every Domain. The marketplace and Codex files always hold every Domain.
{
  lib,
  runCommand,
  nodejs_26,
  ai,
  target,
  domains ? [ ],
}:
assert lib.elem target [
  "pi"
  "marketplace"
  "codex"
];
runCommand "ai-${target}"
  {
    passthru = { inherit domains; };
    meta = {
      description = "The ${target} output of ai build";
      inherit (ai.meta) license platforms;
    };
  }
  ''
    # The CLI writes dist/ next to its own sources, so build in a writable copy.
    cp -r --no-preserve=mode ${ai}/lib/ai root
    ${lib.getExe nodejs_26} root/apps/ai/cli.ts build ${lib.escapeShellArgs domains} >&2
    cp -r root/dist/${target} "$out"
  ''
