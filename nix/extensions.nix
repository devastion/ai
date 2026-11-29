# The extensions with what they import, laid out for `pi-bolt` to bundle or to load from files:
#   $out/plugins.ts                       manifest of every extension (used by pi-bolt.nix)
#   $out/extensions/<name>/{index.ts,src} one folder per extension
#   $out/packages/pi-lib                  @devastion/pi-lib
#   $out/node_modules/{@devastion/pi-lib,yaml}
{
  pkgs,
  src,
  yaml,
}:
pkgs.runCommandLocal "pi-bolt-extensions" { inherit src; } ''
  mkdir -p "$out/extensions" "$out/packages" "$out/node_modules/@devastion"
  for dir in "$src"/agent/extensions/*/; do
    name=$(basename "$dir")
    mkdir "$out/extensions/$name"
    cp -r "$dir/index.ts" "$dir/src" "$out/extensions/$name/"
  done
  cp -r "$src/agent/packages/lib" "$out/packages/pi-lib"
  ln -s ../../packages/pi-lib "$out/node_modules/@devastion/pi-lib"
  cp -r ${yaml} "$out/node_modules/yaml"

  {
    echo 'import type { InlineExtension } from "@earendil-works/pi-coding-agent";'
    for dir in "$out"/extensions/*/; do
      name=$(basename "$dir")
      echo "import ext_''${name//-/_} from \"./extensions/$name/index.ts\";"
    done
    echo 'const plugins: InlineExtension[] = ['
    for dir in "$out"/extensions/*/; do
      name=$(basename "$dir")
      echo "	{ name: \"$name\", factory: ext_''${name//-/_} },"
    done
    echo '];'
    echo 'export default plugins;'
  } > "$out/plugins.ts"
''
