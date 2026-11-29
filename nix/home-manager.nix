# Home-manager module: links the generated agent directory (dist/) into place with read-only store symlinks.
# Needs a Home Manager with `programs.pi-coding-agent`.
# Note: pi cannot write settings.json, so changes it makes at run time (last model, changelog version) are not kept.
self:
{
  config,
  lib,
  pkgs,
  ...
}:
let
  cfg = config.programs.pi-bolt;
  inherit (pkgs.stdenv.hostPlatform) system;
  share = "${cfg.config}/share/pi-bolt";

  files = [
    "settings.json"
    "keybindings.json"
    "pi-fff.json"
    "subagents.json"
    "presets.json"
    "tasks-config.json"
    "AGENTS.md"
    "APPEND_SYSTEM.md"
  ];

  # Without compiled-in extensions, pi loads them from the store through the `extensions` setting.
  extensionNames = builtins.attrNames (builtins.readDir "${self}/agent/extensions");
  extensionPaths = map (name: "${cfg.extensions}/extensions/${name}") extensionNames;
  runtimeSettings =
    pkgs.runCommandLocal "pi-bolt-settings.json" { nativeBuildInputs = [ pkgs.jq ]; }
      ''
        jq --argjson paths '${builtins.toJSON extensionPaths}' \
          '.extensions = ((.extensions // []) + $paths)' ${share}/settings.json > $out
      '';
  settingsSource = if cfg.compileExtensions then "${share}/settings.json" else runtimeSettings;

  dir = cfg.agentDir;
in
{
  options.programs.pi-bolt = {
    enable = lib.mkEnableOption "Pi-Bolt and the @devastion/ai agent configuration";

    package = lib.mkOption {
      type = lib.types.package;
      default = self.packages.${system}.pi-bolt;
      defaultText = lib.literalExpression "inputs.ai.packages.\${system}.pi-bolt";
      description = ''
        The Pi-Bolt package, with the `pi` and `pi-bolt` binaries. It becomes the default of
        `programs.pi-coding-agent.package`, so Home Manager's own module installs it (and wraps
        it for `programs.pi-coding-agent.extraPackages`). The default has the extensions compiled
        in. With `compileExtensions = false`, set this to a plain Pi-Bolt build instead.
        To use another package for the `pi` binary only, set `programs.pi-coding-agent.package`.
      '';
    };

    config = lib.mkOption {
      type = lib.types.package;
      default = self.packages.${system}.pi-bolt-config;
      defaultText = lib.literalExpression "inputs.ai.packages.\${system}.pi-bolt-config";
      description = "The generated agent directory (`dist/`), installed to `share/pi-bolt`.";
    };

    extensions = lib.mkOption {
      type = lib.types.package;
      default = self.packages.${system}.pi-bolt-extensions;
      defaultText = lib.literalExpression "inputs.ai.packages.\${system}.pi-bolt-extensions";
      description = "The extension sources, used when `compileExtensions` is false.";
    };

    compileExtensions = lib.mkOption {
      type = lib.types.bool;
      default = true;
      description = ''
        Use the compiled-in extensions of `package`. When false, pi loads the extension
        files from the store at run time (slower start, no compile step) and `package`
        must not have them compiled in.
      '';
    };

    agentDir = lib.mkOption {
      type = lib.types.str;
      default = ".config/pi/agent";
      description = "Agent directory, relative to the home directory.";
    };

    extraSkills = lib.mkOption {
      type = lib.types.attrsOf lib.types.path;
      default = { };
      example = lib.literalExpression "{ my-skill = ./skills/my-skill; }";
      description = "Extra skill directories, linked into `skills/<name>`.";
    };

    extraPrompts = lib.mkOption {
      type = lib.types.attrsOf lib.types.path;
      default = { };
      example = lib.literalExpression "{ review = ./prompts/review.md; }";
      description = "Extra prompt templates, linked into `prompts/<name>.md`.";
    };
  };

  config = lib.mkIf cfg.enable {
    # Home Manager's module installs the package and exports PI_CODING_AGENT_DIR.
    # Both are defaults, so `programs.pi-coding-agent.package` overrides the binary.
    programs.pi-coding-agent = {
      enable = true;
      package = lib.mkDefault cfg.package;
      configDir = lib.mkDefault "${config.home.homeDirectory}/${dir}";
    };

    # Pi's real inputs, set in the login shell as well as in the package wrapper (which only
    # sets defaults). PI_CODING_AGENT_DIR comes from `configDir` above. The session variables
    # (PI_MODEL, PI_SESSION_ID, ...) are outputs that pi injects into tool commands; do not set them.
    home.sessionVariables = {
      PI_SKIP_VERSION_CHECK = lib.mkDefault "1";
      PI_TELEMETRY = lib.mkDefault "0";
    };

    home.file = lib.mkMerge [
      (lib.genAttrs (map (name: "${dir}/${name}") files) (
        path:
        let
          name = lib.removePrefix "${dir}/" path;
        in
        {
          source = if name == "settings.json" then settingsSource else "${share}/${name}";
        }
      ))
      {
        "${dir}/agents" = {
          source = "${share}/agents";
          recursive = true;
        };
        "${dir}/prompts" = {
          source = "${share}/prompts";
          recursive = true;
        };
        "${dir}/skills" = {
          source = "${share}/skills";
          recursive = true;
        };
      }
      (lib.mapAttrs' (
        name: source: lib.nameValuePair "${dir}/skills/${name}" { inherit source; }
      ) cfg.extraSkills)
      (lib.mapAttrs' (
        name: source: lib.nameValuePair "${dir}/prompts/${name}.md" { inherit source; }
      ) cfg.extraPrompts)
    ];
  };
}
