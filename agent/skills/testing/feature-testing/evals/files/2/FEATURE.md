# Contact import

Acceptance criteria:

1. Importing a CSV file with the header `name,email` creates one contact per row.
2. Rows with an empty email are skipped, and the result lists their line numbers.
3. The import should handle large files gracefully.
