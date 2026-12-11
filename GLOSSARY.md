# Agent builds

Several branded coding agents built from one fork of Pi, each a native binary with its extensions compiled in.

## Language

### Agents

**Agent**:
A branded coding-agent product this repo builds, with its own name, **Config directory**, **Runtime**, **Extensions** and **Settings**.
_Avoid_: CLI, brand, binary (for the product)

**Agent config**:
The single definition of every **Agent** and of the **Shared defaults** they inherit.
_Avoid_: brand config

**Shared defaults**:
The **Runtime**, **Extensions**, **Settings** and bundled **Options** every **Agent** inherits unless it overrides them.
_Avoid_: defaults (alone)

**Config directory**:
An **Agent**'s dot-prefixed per-user directory name; without the dot it is the agent's **XDG name**.
_Avoid_: agent dir

**XDG name**:
The **Config directory** without its dot, used under each XDG base directory.

**Runtime**:
How an **Agent**'s binary is compiled: `pi-bolt` (Pi-Bolt's ahead-of-time build) or `pi` (stock Bun).
_Avoid_: engine, target

### The fork

**Fork**:
This repo's copy of Pi: Pi-Bolt's tree plus the **Fork patches**, on the **Brand branch**. It carries no **Branding**.
_Avoid_: vendor, upstream

**Brand branch**:
The branch of the **Fork** that holds the **Fork patches**; always written in full ("the brand branch").
_Avoid_: brand (alone)

**Fork patch**:
A change on the **Brand branch** that an **Extension** cannot make, named by a stable id that survives every **Sync**.
_Avoid_: patch SHA

**Sync**:
Moving the **Brand branch** onto a newer Pi-Bolt release, and the repo with it.
_Avoid_: upgrade, rebase (for the whole operation)

**Branding**:
The build step that gives an **Agent**'s binary its name, **Config directory** and command.
_Avoid_: brand (as a verb), rebranding

### Extensions

**Extension**:
A package that adds commands, tools or event handlers to an **Agent**, compiled into its binary. First-party extensions are named under the **Scope**; all others are third-party.
_Avoid_: plugin, add-on

**Plugin**:
Pi-Bolt's word for the compiled-in **Extensions**; here only the build input that lists them (the plugins package and its manifest).
_Avoid_: plugin (for a single **Extension**)

**Scope**:
The npm scope that names first-party **Extensions**.

### Configuration

**Settings**:
Pi's own configuration (`settings.json`), which an **Agent** can ship defaults for.
_Avoid_: options, config

**Options**:
An **Extension**'s user-configurable values, kept in `extensions.json` under the extension's name.
_Avoid_: extension settings, config

**Layer**:
One source of **Settings** or **Options** in precedence order, lowest first: default, bundled, user, project.

**Bundled defaults**:
The **Layer** shipped beside an **Agent**'s binary, written from the **Agent config**.
_Avoid_: defaults (alone)

**Project trust**:
A user's decision that a project's own **Settings** and **Options** files may be read.
