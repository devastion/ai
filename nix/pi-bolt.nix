# Pi-Bolt with this repo's extensions compiled in as `builtin:<name>` (manifest build, docs/PLUGINS.md).
# They do not depend on any installed path, so they load with an empty agent directory.
{
  pkgs,
  extensions,
  version ? "1.4.0",
  runtimeHashes,
  # Matches the `-jit` release the machine runs today; `false` is the smaller default build.
  jit ? true,
}:
let
  inherit (pkgs) lib stdenv;
  platform = if stdenv.hostPlatform.isDarwin then "darwin" else "linux";
  arch = if stdenv.hostPlatform.isAarch64 then "arm64" else "x64";
  runtimeName = "pi-bolt-runtime-${platform}-${arch}";
  runtime = pkgs.fetchurl {
    url = "https://github.com/opensec-git/Pi-Bolt/releases/download/bolt-v${version}/${runtimeName}.tar.gz";
    hash = runtimeHashes.${stdenv.hostPlatform.system};
  };
  src = pkgs.fetchFromGitHub {
    owner = "opensec-git";
    repo = "Pi-Bolt";
    rev = "bolt-v${version}";
    hash = "sha256-USvSg7UzGeqc3mI0WZPSetwJ+FXPInVqJyAHug/Rd5M=";
  };
in
stdenv.mkDerivation {
  pname = "pi-bolt";
  inherit version src;
  npmDeps = pkgs.fetchNpmDeps {
    inherit src;
    name = "pi-bolt-${version}-npm-deps";
    hash = "sha256-MPYCVm+tvktQIz5awkufdzJtAIzXLZ3ODUgnEhXKHpU=";
  };
  nativeBuildInputs = [
    pkgs.nodejs_latest
    pkgs.python3
    pkgs.rsync
    pkgs.makeWrapper
    pkgs.xcbuild
  ];
  dontConfigure = true;
  buildPhase = ''
    runHook preBuild
    # npmConfigHook would run install scripts (canvas needs pkg-config); prepare-pi.sh skips them too.
    export HOME="$TMPDIR"
    cp -r ${"$"}{npmDeps} "$TMPDIR/npm-cache"
    chmod -R u+w "$TMPDIR/npm-cache"
    npm ci --ignore-scripts --offline --cache "$TMPDIR/npm-cache" --no-audit --no-fund
    # The darwin sandbox forbids /usr/bin/env.
    patchShebangs --build node_modules scripts
    npm run build:offline

    mkdir -p .work/runtime
    tar -xzf ${runtime} -C "$TMPDIR"
    install -m 755 "$TMPDIR/${runtimeName}/bun" .work/runtime/bun

    cp -rL ${extensions} "$TMPDIR/plugins"
    chmod -R u+w "$TMPDIR/plugins"
    # The standalone binary has no importable Pi package at runtime; bundle its own renderers.
    cat > "$TMPDIR/plugins/extensions/tool-renderer/index.ts" <<'EOF'
    import { createAllToolRenderers } from '../../../../dist/core/tools/renderers/index.js';
    import { createToolRendererExtension } from './src/index.ts';

    export default createToolRendererExtension({
      loadBuiltIns: async () => createAllToolRenderers(),
    });
    EOF
    scripts/build-pi.sh --plugins "$TMPDIR/plugins/plugins.ts" --jit ${if jit then "on" else "off"} --out "$TMPDIR/out"
    runHook postBuild
  '';
  installPhase = ''
    runHook preInstall
    mkdir -p "$out/libexec" "$out/bin"
    cp -r "$TMPDIR/out" "$out/libexec/pi-bolt"
    # `pi` is a second name for the same program, so Home Manager's `programs.pi-coding-agent` can wrap it.
    for name in pi-bolt pi; do
      makeWrapper "$out/libexec/pi-bolt/pi" "$out/bin/$name" \
        --prefix PATH : ${
          lib.makeBinPath [
            pkgs.ripgrep
            pkgs.fd
          ]
        } \
        --set-default PI_SKIP_VERSION_CHECK 1 \
        --set-default PI_TELEMETRY 0
    done
    runHook postInstall
  '';
  dontFixup = true;
  # build-pi.sh records the hot pages of pi-bin with a fake model on a localhost port.
  __darwinAllowLocalNetworking = true;
  meta = {
    description = "Pi-Bolt with the @devastion/ai extensions compiled in";
    homepage = "https://github.com/opensec-git/Pi-Bolt";
    mainProgram = "pi";
    platforms = [ "aarch64-darwin" ];
  };
}
