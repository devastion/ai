---
name: dependency-analysis
description: Evaluate adding, upgrading, replacing or removing a package, SDK or runtime plugin. Establish the resolved version, supported API, migration work and cost of keeping the current approach.
---

# Decide whether a dependency change is warranted

1. Name the capability or failure driving the decision and the supported
   environments. For an addition, compare doing nothing, existing project
   facilities and the platform before introducing a new runtime dependency.
2. Identify who owns resolution and installation. Distinguish direct, transitive,
   peer, build-time and host-provided packages. Trace the actual consumer to its
   loaded version. For conflicts see [version evidence](references/versions.md).
3. Inspect the relevant exports, implementation, tests and release notes for
   the exact versions. Check changed defaults, side effects, errors and runtime
   support as well as types. Use `technical-research` for disputed external
   claims when available. Label unavailable versions rather than substituting
   the latest documentation.
4. Follow the affected API into its callers. Check peer compatibility, build and
   deployment changes, install hooks, new permissions, maintenance or licensing
   constraints when material. For removal, check dynamic loading, tooling and
   configuration, not just imports.
5. Recommend keep, adopt, upgrade, replace, remove or defer. Give the decisive
   evidence, smallest migration, affected manifests or lockfiles, rollback
   limits and a consumer-level check. Distinguish unknown costs from zero cost.

For plugin hosts, compare runtime identity as well as version. Two compatible
copies may split singleton registries or fail identity checks. Walk the shipped
import graph without development-only packages. If installation suppresses
scripts, establish how required binaries arrive without changing that policy.

An evaluation is not permission to install packages, run install hooks,
regenerate locks or change the environment.
