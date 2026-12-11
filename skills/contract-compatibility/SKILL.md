---
name: contract-compatibility
description: Find who depends on a CLI flag or its output, a config key or default, an exported API or type, or a stored or serialized field, and what each would see after a proposed change. Use before renaming, removing or changing such a contract, or when the user asks what a change would break or whether it needs a migration.
---

# contract-compatibility

Change no files: this skill produces an assessment. Follow the project's documented compatibility promises and
release policy where it has them.

1. Pin down the old and the proposed behaviour at the boundary. Read the parser, schema, public declaration or
   serializer, and the documentation. Done when each is cited as `path:line`, with documented promises kept apart
   from behaviour that is only observed.
2. Find every reader and writer: callers, wrappers, scripts, examples, fixtures, generated clients, docs. Follow names
   through aliases and re-exports. When a default changes, also find consumers that rely on leaving the value out.
   Done when each consumer is listed with its `path:line`, and consumers outside the repository are named as
   unverified.
3. When data crosses versions (stored records, messages, mixed-version deployments, rollback), check each direction
   that can happen on its own: old writer with new reader, and new writer with old reader. Include data already
   stored.
4. For each consumer, or group that behaves the same, state what works today, what changes, and one check that would
   show it, with the expected outcome. Say which checks you ran and which are only proposed.
5. Report the likely breakage first. Where a break is likely, recommend the smallest compatible path, such as a
   deprecated alias or a staged migration, and list the decisions the user must make before implementation.
