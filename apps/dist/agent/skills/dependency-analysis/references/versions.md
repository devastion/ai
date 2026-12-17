# Resolve conflicting versions

Work from the failing process, not the nearest package manifest.

| Evidence                               | What it establishes                                    | What it does not establish             |
| -------------------------------------- | ------------------------------------------------------ | -------------------------------------- |
| Manifest or plugin pin                 | Intended identity and constraint                       | Which copy is loaded                   |
| Lock or resolution record              | Selected artifact for a specific importer and platform | Current installed state                |
| Installed metadata                     | Identity of one available copy                         | Which entry point the process uses     |
| Consumer resolution or bundle metadata | Selected copy, conditions and entry point              | Whether the exercised call succeeds    |
| Matching implementation and test       | Behavior of that code and covered cases                | Behavior under other versions or flags |

Check workspace links, overrides, platform-specific builds, peer resolution,
vendored copies, host registries, import versus require conditions and bundled
code only when relevant. Compare full names including scopes and forks.

If runtime resolution would execute untrusted code, inspect metadata instead
and label the remaining uncertainty. Never import a package just to read its
version when static metadata suffices.
