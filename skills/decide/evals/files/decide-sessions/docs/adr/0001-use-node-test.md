# 0001. Use node:test for tests

Date: 2024-11-04
Status: Accepted

## Context

The project has no test runner and few dependencies. We want tests that run on a fresh clone with nothing installed.

## Decision

Write tests with the built-in `node:test` module and run them with `node --test`.

## Options considered

- **Vitest**: a dependency and a config file for features we do not use yet.
- **Jest**: slower, and needs a transform for ES modules.

## Consequences

Tests need no install. Snapshot testing and watch mode are not available.
