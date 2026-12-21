/speckit.constitution Create the constitution for `agent`: a rewrite of `@devastion/pi` as a standalone repository that contains only agent logic, meaning Pi extensions and the libraries they share. It ships as a Nix flake with a Home Manager module, `programs.devastion.agent`, which installs and configures Pi the same way `programs.pi-coding-agent` does. The constitution states what the product must deliver and which libraries it must use. It MUST NOT prescribe internal architecture (layering, folder layout, dependency direction, design patterns); each feature's plan decides that. Use semantic versioning for the constitution itself (start at 1.0.0). Each principle must say MUST, SHOULD or MAY and give its rationale.

## Core principles

### I. Agent logic, not a resource catalogue
- The repository delivers behaviour: extensions (commands, tools, shortcuts, overlays, workflows, event handlers) and the libraries they share.
- It bundles only essential skills, prompts and subagents: those an extension cannot work without, or that define the default workflow. Each bundled resource needs a written reason in its spec. Everything else is the user's to supply through module options.
- Bundled resources MUST be overridable or disableable by the user, by name, without forking the repository.
- Personal preferences (instructions, model choices, themes, providers, domain skills) do not ship as defaults. They belong in the user's Nix configuration.

### II. Configured through Nix, like `programs.pi-coding-agent`
- `programs.devastion.agent` MUST offer the same options as Home Manager's `programs.pi-coding-agent`, with the same names, types, defaults and meaning: `enable`, `package`, `extraPackages`, `configDir`, `mutableSettings`, `settings`, `keybindings`, `models`, `context` and `appendSystem`. Someone who knows that module can use this one without reading new docs.
- It adds options for what the agent itself provides: `skills`, `prompts` and `agents` (subagents), each an attribute set from name to inline text or a path, written under `configDir`. Any further option needs a spec.
- Each option has a type, a default, an example and a description, and is visible in the generated option docs.
- It behaves like the upstream module:
  - files go to the same locations under `configDir` (default `~/.pi/agent`);
  - `PI_CODING_AGENT_DIR` is exported only when `configDir` differs from the default;
  - empty values write nothing;
  - generated files are immutable unless `mutableSettings` is enabled, and then declared values merge into `settings.json` the same way upstream does;
  - `appendSystem` and `context` accept inline text or a path, and a project-local `.pi/APPEND_SYSTEM.md` still takes precedence.
- Enabling the module is enough for the agent's extensions to load. Users never add the agent's own package to `settings.packages` or link files by hand.
- User settings win over the agent's defaults, and the merge rules are documented.
- The module MUST NOT manage credentials (`auth.json`, API keys) or put secrets in the Nix store. Docs show how to supply keys through the environment or Pi's own login.
- Enabling both `programs.devastion.agent` and `programs.pi-coding-agent` MUST NOT cause silent file collisions. Either the two compose, or evaluation fails with an assertion that names the conflicting option.
- Pi itself comes from nixpkgs (`pkgs.pi-coding-agent`) or `package`. The agent package's `@earendil-works/pi-*` versions MUST match the Pi version it runs with, and a mismatch is reported at evaluation or startup.

### III. Consistent interface through the shared UI library (NON-NEGOTIABLE)
- Every feature that shows anything in the terminal MUST use the shared UI library `[@scope/ui]`, so all features look and behave the same.
- A feature that needs something the library lacks adds it to the library instead of building a one-off.
- Every feature MUST work in narrow terminals, with ASCII-only fonts and with the user's remapped keybindings.
- The UI library is part of the public output, so the user's own extensions can use it and match the agent's look.

### IV. Reuse shared capabilities
- Features MUST use the shared library `[@scope/shared]` for what it already provides (secret redaction, path checks, JSON handling, events, completions). They MUST NOT reimplement it.
- A capability useful to more than one feature moves to the shared library.
- The shared library and the event-bus channels are a public contract for user extensions: documented, versioned, never changed silently.

### V. Built on Pi and TypeBox
- Features integrate with Pi only through the public APIs of `@earendil-works/pi-coding-agent`, `@earendil-works/pi-tui` and `@earendil-works/pi-ai`, whose versions stay in step.
- Tool parameters, configuration, persisted state and event payloads are described with `typebox`. Invalid input gets a clear error, not a crash.
- Model-facing tools have clear names and descriptions, minimal required parameters and error messages that tell the model how to recover.
- Features discover skills, prompts and subagents from Pi's standard locations and the module's options, and never from paths into this repository's checkout.

### VI. Feature quality
- Each feature solves a stated user need and has observable acceptance criteria.
- Features follow current best practices for TypeScript, Nix, security and terminal accessibility, without speculative options.
- Every feature can be cancelled, shows progress while it works and fails with a message the user can act on.
- Features that depend on optional tools (git, ssh, Nerd Fonts, network) say what is missing and keep working where they can. Required tools are added via `extraPackages` or the package's runtime inputs, never assumed from the user's PATH.

### VII. Data and configuration compatibility
- Session entries and files the current `@devastion/pi` writes MUST stay readable after the rewrite, or ship with an automatic, tested migration.
- Persisted formats carry a version. A feature that reads data from a newer or unknown version tells the user instead of corrupting or discarding it.
- Every setting and `PI_*` environment variable is documented with its purpose, type and default, and validated with `typebox` when loaded.
- An invalid or unknown setting produces a warning that names the key and falls back to the default. It never crashes Pi.
- Renaming or removing a module option, setting, environment variable or persisted field requires a migration, plus a deprecation via `lib.mkRenamedOptionModule` or `lib.mkRemovedOptionModule` for module options.

### VIII. Safe by default
- Features never show, log or store secret values.
- Features only touch files the user allowed, and the commands they run are bounded in time and output.
- Features respect the user's permission, sandbox and approval settings.

### IX. Tested behaviour
- Acceptance criteria are covered by automated tests written before the implementation.
- UI output is tested at narrow widths and with each glyph set.
- The Home Manager module has evaluation tests for each option, modelled on upstream's `tests/modules/programs/pi-coding-agent` (empty values, inline text versus path, custom `configDir`, mutable settings, the collision assertion).
- Tests do not depend on the user's live Pi profile, Nix configuration or other repositories.

## Technology constraints
- Required: `@earendil-works/pi-*` (versions in step), `typebox`, `[@scope/ui]`, `[@scope/shared]`.
- TypeScript runtime: Node.js with pnpm (the lockfile is authoritative). Nix builds use the same lockfile through a fixed-output dependency hash.
- Distribution: a Nix flake exposing the package, `homeManagerModules.default` (the `programs.devastion.agent` module) and checks. There are no install or link scripts that write into the user's profile.

## Quality gates
- A feature is done when its acceptance criteria pass and the TypeScript checks (typecheck, test, lint) and `nix flake check` succeed. Results come from actual tool output.
- Every `/speckit.plan` includes a Constitution Check confirming:
  - the change is agent logic, not a non-essential resource;
  - module options match `programs.pi-coding-agent`;
  - UI comes from `[@scope/ui]` and shared code from `[@scope/shared]`;
  - Pi integration goes through `@earendil-works/pi-*` and schemas use `typebox`;
  - every acceptance criterion has a test.
- Any deviation is listed in the plan with a justification.

## Governance
- This constitution overrides other practices. Amendments need a written rationale, a version bump (MAJOR for removed or redefined principles, MINOR for added ones, PATCH for wording) and updates to the dependent templates.
- When Home Manager's `programs.pi-coding-agent` changes, Principle II is reviewed and the module is brought back in line.
- Reviews check every feature against these principles.
