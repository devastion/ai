# ADR-0002: Use SQLite for storage

Status: accepted
Date: 2024-03-01

## Context
Single host, low write volume, no ops capacity.

## Decision
Store data in a local SQLite file.

## Consequences
Zero ops; one writer at a time.
