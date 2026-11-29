# Pandoc formats

Use `scripts/convert-document.sh` for the common cases. The commands below are for options the script does not set.

## Contents

- Install
- Markdown to Word
- Markdown to PDF
- Markdown to HTML
- Word to Markdown
- Useful options
- Format identifiers
- Google Docs workflow
- Troubleshooting

## Install

Check with `pandoc --version`, `xelatex --version` and `pdftotext -v`. When a tool is missing, report it and ask before you install anything. On a Nix-managed machine, the tool belongs in the system configuration.

## Markdown to Word (.docx)

```bash
pandoc -f gfm input.md -o output.docx
pandoc -f gfm input.md --toc -o output.docx
pandoc -f gfm input.md --reference-doc=template.docx -o output.docx
pandoc -f gfm input.md -s --metadata title="Document Title" -o output.docx
```

## Markdown to PDF

```bash
pandoc -f gfm input.md -s --toc --toc-depth=2 -V geometry:margin=2cm -o output.pdf
pandoc -f gfm input.md --pdf-engine=xelatex -V geometry:margin=2cm -o output.pdf
```

On macOS with MacTeX, add `/Library/TeX/texbin` to `PATH` first. The script does this.

| Engine     | Use when                                         |
| ---------- | ------------------------------------------------ |
| `pdflatex` | Pandoc default, ASCII content only               |
| `xelatex`  | Unicode characters (arrows, box-drawing, emojis) |
| `lualatex` | Complex typography, OpenType fonts               |

## Markdown to HTML

```bash
bash scripts/convert-document.sh input.md output.html
bash scripts/convert-document.sh input.md output.html -- --toc --toc-depth=2
pandoc -f gfm -s input.md -o output.html
pandoc -f markdown+hard_line_breaks -s input.md -o output.html
```

The script output is self-contained and styled with `assets/print.css`. To make a PDF without LaTeX, open the HTML file and print it to PDF (Cmd+P, Save as PDF).

| Input format                   | Use when                                         |
| ------------------------------ | ------------------------------------------------ |
| `-f gfm`                       | Default. Lists without a blank line before them. |
| `-f markdown+hard_line_breaks` | Every newline must become `<br>`                 |
| `-f commonmark`                | Strict CommonMark compliance                     |

## Word to Markdown

```bash
pandoc input.docx -t gfm -o output.md
pandoc input.docx --markdown-headings=atx -o output.md
```

## Useful options

| Option                    | Description                                    |
| ------------------------- | ---------------------------------------------- |
| `-s` / `--standalone`     | Produce standalone document with header/footer |
| `--toc`                   | Generate table of contents                     |
| `--toc-depth=N`           | TOC depth (default: 3)                         |
| `-V key=value`            | Set template variable                          |
| `--metadata key=value`    | Set metadata field                             |
| `--reference-doc=FILE`    | Use FILE for styling (docx/odt)                |
| `--template=FILE`         | Use custom template                            |
| `--highlight-style=STYLE` | Syntax highlighting (pygments, tango, etc.)    |
| `--number-sections`       | Number section headings                        |
| `-f FORMAT`               | Input format (if not auto-detected)            |
| `-t FORMAT`               | Output format (if not auto-detected)           |

## Format identifiers

| Format   | Identifier                               |
| -------- | ---------------------------------------- |
| Markdown | `markdown`, `gfm` (GitHub), `commonmark` |
| Word     | `docx`                                   |
| PDF      | `pdf`                                    |
| HTML     | `html`, `html5`                          |
| LaTeX    | `latex`                                  |
| RST      | `rst`                                    |
| EPUB     | `epub`                                   |
| ODT      | `odt`                                    |
| RTF      | `rtf`                                    |

## Google Docs workflow

1. Run `bash scripts/convert-document.sh document.md document.docx`.
2. Upload the file to Google Drive.
3. Right-click the file, then select Open with > Google Docs.

Google Docs keeps headings, bold and italic, lists, tables, links and code blocks (as monospace).

## Troubleshooting

### Lists or lines run together

Pandoc `markdown` needs a blank line before a list. `gfm` does not. Both join single newlines into one paragraph:

- `markdown`: `Intro\n- a` becomes `<p>Intro - a</p>`.
- `gfm`: `Intro\n- a` becomes a paragraph and a list. `a\nb` still becomes `<p>a b</p>`.
- `markdown+hard_line_breaks`: `a\nb` becomes `a<br />b`.

### Tables do not render

Use valid pipe-table syntax:

```markdown
| Header 1 | Header 2 |
| -------- | -------- |
| Cell 1   | Cell 2   |
```

### Code blocks have no highlighting

Use fenced code blocks with a language identifier, such as `` ```python ``.

### PDF generation fails

- `pdflatex not found`, or `convert-document.sh` exits 3: no LaTeX engine is installed. Report it, or convert to HTML and print to PDF.
- Unicode character errors: use `--pdf-engine=xelatex`. The script picks it when it exists.
- `Missing character` warnings: choose a font with the glyph, such as `-V mainfont="DejaVu Sans"`.
