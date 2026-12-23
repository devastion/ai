{
  description = "ai: Dimitar's Personal Resources and the CLI that builds them";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixpkgs-unstable";

  outputs =
    { self, nixpkgs }:
    let
      inherit (nixpkgs) lib;
      systems = builtins.attrNames (import ./nix/pnpm-targets.nix);
      forAllSystems = f: lib.genAttrs systems (system: f nixpkgs.legacyPackages.${system});
      pnpmFor = pkgs: pkgs.callPackage ./nix/pnpm.nix { };
    in
    {
      packages = forAllSystems (
        pkgs:
        let
          ai = pkgs.callPackage ./nix/package.nix {
            pnpm = pnpmFor pkgs;
            version = "0-unstable-${self.lastModifiedDate or "19700101000000"}";
          };
          # One `ai build`; the marketplace and Codex files are its other outputs.
          dist = pkgs.callPackage ./nix/dist.nix { inherit ai; };
        in
        {
          inherit ai;
          default = ai;
          # Override `domains` for a subset: pi.override { domains = [ "code" ]; }.
          pi = dist;
          inherit (dist) marketplace codex;
        }
      );

      # Dimitar's instructions: AGENTS.md, and the personal rules appended to the
      # Agent's default working rules (APPEND_SYSTEM.md).
      instructions = {
        # Own store paths, so they change only with their text.
        context = builtins.path {
          path = ./instructions/AGENTS.md;
          name = "AGENTS.md";
        };
        appendSystem = builtins.path {
          path = ./instructions/APPEND_SYSTEM.md;
          name = "APPEND_SYSTEM.md";
        };
      };

      checks = forAllSystems (
        pkgs:
        let
          packages = self.packages.${pkgs.stdenv.hostPlatform.system};
        in
        {
          inherit (packages)
            ai
            pi
            marketplace
            codex
            ;
          pi-subset = packages.pi.override { domains = [ "debugging" ]; };
        }
      );

      devShells = forAllSystems (pkgs: {
        default = pkgs.mkShell {
          packages = [
            pkgs.nodejs_26
            (pnpmFor pkgs)
            pkgs.nixfmt
          ];
        };
      });

      formatter = forAllSystems (pkgs: pkgs.nixfmt);
    };
}
