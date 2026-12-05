# Pi-Bolt with this repo's extensions compiled in as `builtin:<name>` (manifest build, docs/PLUGINS.md).
# They do not depend on any installed path, so they load with an empty agent directory.
{
  pkgs,
  release,
  repoSrc,
  # Matches the `-jit` release the machine runs today; `false` is the smaller default build.
  jit ? true,
}:
let
  inherit (pkgs) lib stdenv;
  inherit (release) version;
  runtimePin = release.runtimes.${stdenv.hostPlatform.system};
  runtimeName = "pi-bolt-runtime-${runtimePin.platform}";
  repository = "https://github.com/${release.source.owner}/${release.source.repo}";
  runtime = pkgs.fetchurl {
    url = "${repository}/releases/download/bolt-v${version}/${runtimeName}.tar.gz";
    inherit (runtimePin) hash;
  };
  src = pkgs.fetchFromGitHub {
    inherit (release.source) owner repo hash;
    rev = release.source.revision;
  };
in
stdenv.mkDerivation {
  pname = "pi-bolt";
  inherit version src;
  npmDeps = pkgs.fetchNpmDeps {
    inherit src;
    name = "pi-bolt-${version}-npm-deps";
    hash = release.npmDepsHash;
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

    node ${repoSrc}/scripts/stage-pi-bolt.ts compiled "$PWD/node_modules/yaml" "$TMPDIR/plugins"
    chmod -R u+w "$TMPDIR/plugins"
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
  doInstallCheck = true;
  installCheckPhase = ''
    runHook preInstallCheck
    profile=$(mktemp -d)
    (
      cd "$profile"
      env -i HOME="$profile" PI_CODING_AGENT_DIR="$profile" PATH="$PATH" \
        "$out/bin/pi-bolt" doctor --offline > "$TMPDIR/pi-bolt-doctor.log"
    )
    sed -n 's/^  compiled in  *//p' "$TMPDIR/pi-bolt-doctor.log" | tr ',' '\n' | \
      sed 's/^ *//' > "$TMPDIR/pi-bolt-builtins"
    sed -n 's/^  { name: "\([^"]*\)", factory:.*/builtin:\1/p' "$TMPDIR/plugins/plugins.ts" > "$TMPDIR/pi-bolt-expected"
    test -s "$TMPDIR/pi-bolt-expected"
    while IFS= read -r expected; do
      if ! grep -Fxq "$expected" "$TMPDIR/pi-bolt-builtins"; then
        cat "$TMPDIR/pi-bolt-doctor.log" >&2
        echo "Missing compiled Pi-Bolt extension: $expected" >&2
        exit 1
      fi
    done < "$TMPDIR/pi-bolt-expected"
    runHook postInstallCheck
  '';
  dontFixup = true;
  # build-pi.sh records the hot pages of pi-bin with a fake model on a localhost port.
  __darwinAllowLocalNetworking = true;
  meta = {
    description = "Pi-Bolt with the @devastion/ai extensions compiled in";
    homepage = repository;
    mainProgram = "pi";
    platforms = [ "aarch64-darwin" ];
  };
}
