# The brand branch is based on Pi-Bolt's tree, not upstream Pi

The fork's brand branch sits on a Pi-Bolt release tag (Pi plus Pi-Bolt's patches), and `vendor/pi-bolt` is checked out at the same tag. Pi-Bolt's ahead-of-time compiler refuses upstream Pi's top-level code (over 800 KB of bytecode in one function against a 256 KB limit), and Pi-Bolt's own tree splits it up. A consequence: a sync can only move to a Pi release that a Pi-Bolt release pins.

## Considered Options

- **Upstream Pi plus our own compatibility patches** (the first attempt, on Pi `v1.9.0`): dropped, because it meant carrying and rebasing Pi-Bolt's restructuring ourselves.
