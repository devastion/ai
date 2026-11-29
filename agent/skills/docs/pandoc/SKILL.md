---
name: pandoc
description: Converts documents between Markdown, DOCX, PDF, HTML and LaTeX with pandoc. Use when the user asks to convert a file, export markdown to Word or PDF, make HTML, or prepare markdown for Google Docs.
---

# Pandoc

Convert documents with pandoc and confirm the output was produced.

## Defaults

Run the bundled script. Resolve `scripts/` and `assets/` against this skill's directory.

```bash
bash scripts/convert-document.sh input.md output.<ext> [-- <extra pandoc options>]
```

The script reads Markdown as `gfm`, picks options from the output extension (styled self-contained HTML, `xelatex` or `lualatex` for PDF, `-s` otherwise), checks that the output is not empty and prints a text sample. Exit code 3 means a missing tool. Escape hatch: for PDF without LaTeX, convert to `.html` and print it to PDF from the browser.

## Workflow

- [ ] 1. Pick the output path. Its extension sets the format.
- [ ] 2. Add options after `--` as needed: `--toc`, `--reference-doc=FILE` (docx), `--number-sections`.
- [ ] 3. Run `scripts/convert-document.sh`. If it exits 3, report the missing tool and stop. Do not install it.
- [ ] 4. Read the text sample. It must show the expected content.

## Validation

- The script exits 0. It already ran `test -s` on the output.
- The text sample shows the first headings or paragraphs of the input. For PDF without `pdftotext`, ask the user to open the file.
- On failure, apply the matching gotcha, then rerun.

## Gotchas

- `-f gfm` fixes lists that have no blank line before them. It does not keep single newlines: both `gfm` and `markdown` join them into one paragraph. Pass `-- -f markdown+hard_line_breaks` to turn newlines into `<br>`.
- `[WARNING] Missing character` from xelatex means the default font lacks a glyph. Pass `-- -V mainfont="<font with the glyph>"`.
- Tables need valid pipe-table syntax. Code blocks need fences with a language for highlighting.
- `--atx-headers` no longer exists in pandoc 3. Use `--markdown-headings=atx`.

## Pointers

- `references/formats.md`: read for per-format command examples, option and format-identifier tables, the Google Docs workflow and troubleshooting.
- [assets/print.css](assets/print.css): the stylesheet the script embeds in HTML output.
