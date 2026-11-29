# Focus: spec

Write a technical specification for the feature. Write the document only. Do not implement.

1. Use the `to-spec` skill (`~/.agents/skills/to-spec/SKILL.md`) for its method. Explore the repository, use the glossary vocabulary, respect ADRs in the area and prefer existing test seams. Choose the highest existing seam and state it in the spec. Do not publish to an issue tracker unless the caller asks. Use `templates/spec.md` instead of its template.
2. Fill each section of `templates/spec.md`: problem, goals, non-goals, requirements, acceptance criteria, edge cases, security constraints and open questions.
3. Write each requirement in an *EARS-Requirements* pattern. Give it an ID and one RFC 2119 keyword in capitals (MUST, MUST NOT, SHOULD, MAY). The RFC 2119 keywords replace **must**, **can** and **will** in requirements.
4. Make each acceptance criterion measurable: a command, an input and an expected value, a threshold or a countable result. Link it to the requirement ID.
5. List edge cases from the code and the domain: empty input, limits, concurrency, failure and partial state.
6. State security constraints: trust boundaries, data handling and permissions. Never print secret values.
7. Put each unknown under open questions with the person or check that resolves it.
8. Save the document in the project's spec folder. Without one, use `docs/specs/<slug>.md`, and create the folder only for the first spec. When you have no write tool, return the document with its intended path.
