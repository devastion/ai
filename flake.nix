{
  description = "TypeScript development environment and Pi-Bolt packaging for @devastion/ai";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";

  outputs =
    { self, nixpkgs, ... }:
    let
      systems = [
        "aarch64-darwin"
        "x86_64-linux"
      ];
      forEachSystem =
        f: nixpkgs.lib.genAttrs systems (system: f { pkgs = import nixpkgs { inherit system; }; });

      yamlFor =
        pkgs:
        pkgs.fetchzip {
          url = "https://registry.npmjs.org/yaml/-/yaml-2.9.1.tgz";
          hash = "sha256-1lYDT0Bi5ecchTe6Ll2S0N/Sc/cGR16XTQ0LYVb1tFk=";
        };

      runtimeHashes = {
        aarch64-darwin = "sha256-ad0S3DiYGmC1tb2sbILlJGQQGR4RBnVrsLa1BuJoqyY=";
      };
    in
    {
      devShells = forEachSystem (
        { pkgs }:
        let
          devPackages = with pkgs; [
            nodejs_latest
            pnpm
          ];
          piBolt = self.packages.${pkgs.stdenv.hostPlatform.system}.pi-bolt or null;
        in
        {
          default = pkgs.mkShellNoCC { packages = devPackages; };

          # Runs pi from this checkout: `nix develop .#pi -c pi-bolt` at the repo root.
          # The agent directory is the checkout's `dist/`, so agents, prompts and skills come from
          # the repo and not from the installed Home Manager generation.
          pi = pkgs.mkShellNoCC {
            packages = devPackages ++ pkgs.lib.optional (piBolt != null) piBolt;
            shellHook = ''
              if [ ! -f package.json ] || [ ! -d agent ]; then
                echo "pi shell: run it from the repository root" >&2
              else
                ${pkgs.lib.optionalString (piBolt == null) ''
                  echo "pi shell: no pi-bolt build for ${pkgs.stdenv.hostPlatform.system}; using pi from PATH" >&2
                ''}
                if [ -d node_modules ]; then
                  node scripts/transpile.ts || echo "pi shell: transpile failed, dist/ may be stale" >&2
                else
                  echo "pi shell: run 'pnpm install' first, dist/ may be stale" >&2
                fi
                # Credentials and model lists are not generated; reuse the installed ones.
                mkdir -p dist
                real="''${HOME}/.config/pi/agent"
                for f in auth.json models.json; do
                  if [ -e "$real/$f" ] && [ ! -e "dist/$f" ]; then
                    ln -s "$real/$f" "dist/$f"
                  fi
                done
                export PI_CODING_AGENT_DIR="$PWD/dist"
              fi
            '';
          };
        }
      );

      packages = forEachSystem (
        { pkgs }:
        let
          yaml = yamlFor pkgs;
          extensions = import ./nix/extensions.nix {
            inherit pkgs yaml;
            src = self;
          };
        in
        {
          pi-bolt-config = import ./nix/config.nix {
            inherit pkgs yaml;
            src = self;
          };
          pi-bolt-extensions = extensions;
        }
        // nixpkgs.lib.optionalAttrs (builtins.hasAttr pkgs.stdenv.hostPlatform.system runtimeHashes) {
          pi-bolt = import ./nix/pi-bolt.nix { inherit pkgs extensions runtimeHashes; };
        }
      );

      checks = forEachSystem (
        { pkgs }: {
          inherit (self.packages.${pkgs.stdenv.hostPlatform.system}) pi-bolt-config pi-bolt-extensions;
        }
      );

      homeManagerModules.pi-bolt = import ./nix/home-manager.nix self;

      formatter = forEachSystem ({ pkgs }: pkgs.nixfmt);
    };
}
