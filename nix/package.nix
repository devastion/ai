# The `ai` CLI: the workspace sources with production dependencies, run by Node.
# Its commands act on the tree they ship in, so a store copy can check and
# evaluate but not build; `ai build` runs in nix/dist.nix instead.
{
  lib,
  stdenv,
  nodejs_26,
  pnpm,
  pnpmConfigHook,
  fetchPnpmDeps,
  makeWrapper,
  version ? "unstable",
}:
let
  # node_modules comes from pnpmDeps, not the checkout.
  withoutModules = dir: lib.fileset.difference dir (lib.fileset.maybeMissing (dir + "/node_modules"));
  # Only the CLI and the workspaces it imports; the docs site is not part of it.
  pnpmWorkspaces = [ "@devastion/ai-cli..." ];
in
stdenv.mkDerivation (finalAttrs: {
  pname = "ai";
  inherit version;

  src = lib.fileset.toSource {
    root = ../.;
    fileset = lib.fileset.unions [
      (withoutModules ../apps/ai)
      (withoutModules ../packages/evals)
      (withoutModules ../packages/resources)
      ../domains
      ../package.json
      ../pnpm-lock.yaml
      ../pnpm-workspace.yaml
      ../tsconfig.json
    ];
  };

  pnpmDeps = fetchPnpmDeps {
    inherit (finalAttrs) pname version src;
    inherit pnpm pnpmWorkspaces;
    fetcherVersion = 5;
    hash = "sha256-haBS3+k0XIilOoo1psAYqKf6+KzACxz8PeJBdD0HmqU=";
  };

  inherit pnpmWorkspaces;
  env.pnpm_config_node_linker = "hoisted";
  dontBuild = true;
  dontStrip = true;

  nativeBuildInputs = [
    nodejs_26
    pnpm
    pnpmConfigHook
    makeWrapper
  ];

  installPhase = ''
    runHook preInstall
    # Reinstall without the root's development tools; prune keeps them.
    find . -name node_modules -prune -exec rm -rf {} +
    pnpm install --offline --frozen-lockfile --prod --ignore-scripts \
      --filter ${lib.escapeShellArgs pnpmWorkspaces}
    mkdir -p "$out/lib/ai"
    cp -a apps domains packages node_modules package.json "$out/lib/ai/"
    makeWrapper ${lib.getExe nodejs_26} "$out/bin/ai" \
      --add-flags "$out/lib/ai/apps/ai/cli.ts"
    runHook postInstall
  '';

  doInstallCheck = true;
  installCheckPhase = ''
    runHook preInstallCheck
    "$out/bin/ai" --help | grep -F 'Usage: ai <command>'
    runHook postInstallCheck
  '';

  meta = {
    description = "Builds, checks and evaluates Dimitar's Personal Resources";
    license = lib.licenses.mit;
    mainProgram = "ai";
    platforms = pnpm.meta.platforms;
  };
})
