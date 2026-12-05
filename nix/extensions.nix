# The extensions with what they import, laid out for Pi to load from files:
#   $out/plugins.ts                       manifest of every extension
#   $out/extensions/<name>/{index.ts,src} one folder per extension
#   $out/packages/pi-lib                  @devastion/pi-lib
#   $out/node_modules/{@devastion/pi-lib,yaml}
{
  pkgs,
  src,
  yaml,
}:
pkgs.runCommandLocal "pi-bolt-extensions"
  {
    inherit src;
    nativeBuildInputs = [ pkgs.nodejs_latest ];
  }
  ''
    node "$src/scripts/stage-pi-bolt.ts" files ${yaml} "$out"
  ''
