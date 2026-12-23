# One `ai build` with an output per target: `out` (the pi package),
# `marketplace` and `codex`, so the marketplace and the Codex files always come
# from the same build. `domains` picks the Domains of the pi package (their
# `requires` are added); empty means every Domain. The marketplace and Codex
# files always hold every Domain.
{
  lib,
  runCommand,
  nodejs_26,
  ai,
  domains ? [ ],
}:
runCommand "ai-dist"
  {
    outputs = [
      "out"
      "marketplace"
      "codex"
    ];
    passthru = { inherit domains; };
    meta = {
      description = "The ai build outputs: the pi package, the marketplace and the Codex files";
      inherit (ai.meta) license platforms;
    };
  }
  ''
    # The CLI writes dist/ next to its own sources, so build in a writable copy.
    cp -r --no-preserve=mode ${ai}/lib/ai root
    ${lib.getExe nodejs_26} root/apps/ai/cli.ts build ${lib.escapeShellArgs domains} >&2
    cp -r root/dist/pi "$out"
    cp -r root/dist/marketplace "$marketplace"
    cp -r root/dist/codex "$codex"
  ''
