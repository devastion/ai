# The generated agent-directory tree (`dist/`), installed to $out/share/pi-bolt.
# `pnpm run transpile` needs only Node, `yaml` and the `@devastion/pi-lib` link, so no pnpm fetch is needed.
{
  pkgs,
  src,
  yaml,
}:
pkgs.stdenvNoCC.mkDerivation {
  pname = "pi-bolt-config";
  version = "0.0.0";
  inherit src;
  nativeBuildInputs = [ pkgs.nodejs_latest ];
  dontConfigure = true;
  # Keep `#!/usr/bin/env bash` in skill scripts, as in dist/.
  dontFixup = true;
  buildPhase = ''
    runHook preBuild
    mkdir -p node_modules/@devastion
    ln -s "$PWD/agent/packages/lib" node_modules/@devastion/pi-lib
    cp -r ${yaml} node_modules/yaml
    node scripts/transpile.ts
    runHook postBuild
  '';
  installPhase = ''
    runHook preInstall
    mkdir -p "$out/share/pi-bolt"
    cp -r dist/. "$out/share/pi-bolt/"
    runHook postInstall
  '';
}
