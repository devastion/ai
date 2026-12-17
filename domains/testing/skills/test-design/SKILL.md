---
name: test-design
description: Design discriminating test cases, properties and coverage for a behavioral contract. Use for choosing assertions and test boundaries, not simply running a suite or debugging a failure.
---

# Design tests that catch the wrong behavior

1. Identify the externally visible promise and the cheapest boundary that can
   observe it. Use requirements, known examples or an independent model as the
   oracle. Flag contradictions rather than freezing accidental output.
2. Name a plausible broken implementation per obligation. Select examples that
   would fail on it. Cover empty, boundary, invalid and interrupted transitions
   where they exercise distinct outcomes, not a Cartesian product by default.
3. Choose examples, properties or integration checks using the
   [selection guide](references/oracles.md). Include a positive control for
   every negative assertion. Prefer a real parser or reader to a mock of it.
4. Bound fixtures and isolate time, random seeds, environment and storage.
   Coordinate races with explicit barriers, not sleeps. Preserve a minimal
   failing example and replay instructions when available.
5. Return the smallest [case matrix](assets/cases.md) covering distinct risks.
   State what remains unobservable. Only add tests or run checks when requested.

Judge each existing or proposed test against two imagined edits. First, break
the behavior by returning a wrong value or skipping or doubling an effect: a
test that still passes proves nothing, often because its expected value comes
from the code under test or it asserts data it built itself. Second, change
only internals and keep every observable result: a test that now fails is
pinned to the implementation. Keep tests that catch the first edit and survive the second.
A payload an external service receives is behavior; a call to an internal
helper or error wording no caller reads is not.
