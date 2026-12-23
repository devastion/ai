---
name: prose-compare
description: Compare two versions of a Markdown document for protected content an edit lost or changed, such as headings and anchors, links, code, commands, flags and numbers. Use after rewriting, translating or condensing a document, or to check one file's structure; not for judging the prose itself.
---

# Prove the edit kept what it must keep

A prose edit may change wording, never the protected values a reader or
link depends on: frontmatter, code blocks, inline code, commands, flags,
numbers with units, links, link definitions, heading slugs and explicit
anchors.

Run the helper from the working directory, with the original first:

```sh
python3 <skill directory>/scripts/compare.py <original> <revision>
```

With one file it inventories the document and reports structural warnings:
unclosed code blocks or frontmatter, repeated heading slugs and local links
that match no anchor. It uses only the standard library, reads UTF-8 files
up to 1 MiB and writes nothing. Exit status 0 means nothing to report, 1
means warnings or differences and 2 means a usage or read error. For text
pasted into the conversation, save each version to a temporary file first.

Account for every reported row:

- **Intended**: the edit was asked to change it, such as a renamed heading
  whose inbound links were updated too.
- **Regression**: restore the original value in the revision.
- **Noise**: a heuristic false positive, such as a version number read as a
  plain number. Say why.

A renamed heading changes its slug. Search the repository for links to the
old anchor before accepting it.

The helper matches values, not meaning or order. A clean run is done only
after you also read both versions side by side for dropped conditions,
caveats and steps, and for claims that changed strength. Report the rows by
class, the fixes made and anything still for the author to decide.
