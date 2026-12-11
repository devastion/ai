# Gradual migration

## Parallel Change

Use when callers or stored data cannot move to a new interface or schema together. Expand by supporting both shapes and check old and new consumers against the versions they can encounter. Migrate consumers and data in stages; verify each stage and establish how to recover reads and writes before cutover.

Contract only after the agreed evidence shows the old path is no longer needed, such as consumer upgrades and data migration completion. Account for clients outside your visibility and whether the recovery path still depends on the old form.

## Branch by Abstraction

Use when a dependency or subsystem must be replaced while releases continue. Introduce a small boundary around the existing implementation and migrate callers to it first. Add the replacement behind the same boundary and compare outputs, errors, and effects without duplicating live writes.

Switch incrementally where feasible after proving compatibility for versions that coexist and establishing a recovery path. Retire the old implementation only after the agreed observation and recovery criteria are met.
