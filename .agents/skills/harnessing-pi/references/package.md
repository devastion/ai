# Packages (pi 1.7.0)

A pi package bundles extensions, skills, prompts and themes for installing through npm, git or a local path. Start from `templates/package/`.

## Manifest

```json
{
  "name": "my-pi-package",
  "version": "0.1.0",
  "type": "module",
  "keywords": ["pi-package"],
  "pi": {
    "extensions": ["./extensions/*.ts", "./extensions/*/index.ts"],
    "skills": ["./skills"],
    "prompts": ["./prompts/*.md"],
    "themes": ["./themes/*.json"],
    "changelogPath": "./CHANGELOG.md"
  },
  "dependencies": {},
  "peerDependencies": {
    "@earendil-works/pi-ai": "*",
    "@earendil-works/pi-coding-agent": "*",
    "@earendil-works/pi-tui": "*",
    "typebox": "*"
  }
}
```

- Paths are relative to the package root and accept globs and `!` exclusions.
- Without a `pi` key, pi scans `extensions/`, `skills/`, `prompts/` and `themes/`. List dot-prefixed or symlinked roots explicitly, because glob traversal may miss them.
- The `pi-package` keyword makes an npm package eligible for the gallery. `pi.image` / `pi.video` add previews.
- `changelogPath` defaults to `CHANGELOG.md`; `""` disables it. Changelogs show only for packages that load at least one extension.

## Dependencies

- Runtime imports go in `dependencies`. Git installs install dependencies on install (exact npm flags unverified), so keep dev-only tools in `devDependencies`.
- Host packages (`@earendil-works/pi-ai`, `pi-agent-core`, `pi-coding-agent`, `pi-tui`, `typebox`) go in `peerDependencies` with `"*"`. Never put them in `dependencies`; pi warns if you do.

## Install and manage

```bash
pi install npm:@example/pi-tools@1.0.0     # pinned version
pi install git:github.com/example/pi-tools@v1
pi install ./local-package                  # loads in place, no copy
pi -e npm:@example/pi-tools                 # one run only, not saved
pi list
pi remove <source>
pi update --extensions                      # pinned refs are skipped
pi config                                   # turn resources on or off
```

- Personal installs (the default) are written to `~/.pi/agent/settings.json`; `-l` / `--local` writes to `.pi/settings.json`, which pi reads only after project trust.
- A project entry replaces the personal entry. With `autoload: false`, it acts as a filter on the personal entry instead.

## Filtering in settings.json

```json
{
  "packages": [
    {
      "source": "npm:@example/pi-tools",
      "extensions": ["extensions/*.ts", "!extensions/legacy.ts"],
      "skills": [],
      "prompts": ["prompts/review.md"]
    }
  ]
}
```

- Omitted property: load everything of that type. `[]`: load none.
- `!glob` excludes; `+path` / `-path` include or exclude one exact path.
- Filters only narrow what the manifest declares.

## Your own harness as a package

Keep the whole harness in one git repo shaped like `templates/package/` and install it with `pi install ./harness` (local, editable in place) or `git:…@ref` on other machines. Put one extension per file in `extensions/`, or use `extensions/<name>/index.ts` for bigger ones built from `templates/extension/`. The manifest globs above match both.

## Verify

- `pi list` shows the package; the startup diagnostics show no dependency warnings.
- `pi config` lists each declared resource.
- Every extension in the package loads on `/reload`.
