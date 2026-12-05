# The distributable agent-directory tree, installed to $out/share/pi-bolt.
# Generation needs only Node, `yaml` and the `@devastion/pi-lib` link, so no pnpm fetch is needed.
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
    # The Nix build directory must be private and its ancestors protected from replacement.
    # The trusted-parent option is not safe for an untrusted, unsandboxed build path.
    node --input-type=module -e '
      import { join } from "node:path";
      import { transpile } from "./scripts/transpile.ts";
      const parent = process.env.NIX_BUILD_TOP;
      await transpile(join(parent, "pi-bolt-config"), undefined, {
        publish: true, trustedPublishParent: parent,
      });
    '
    runHook postBuild
  '';
  installPhase = ''
    runHook preInstall
    mkdir -p "$out/share/pi-bolt"
    cp -r "$NIX_BUILD_TOP/pi-bolt-config/." "$out/share/pi-bolt/"
    runHook postInstall
  '';
}
