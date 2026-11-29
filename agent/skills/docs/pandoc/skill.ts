import { checklist, code, codeblock, link, p, ul } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

import { skillDoc } from '../../../config.ts';

export const pandoc: Doc = skillDoc({
  name: 'pandoc',
  description:
    'Converts documents between Markdown, DOCX, PDF, HTML and LaTeX with pandoc. Use when the user asks to convert a file, export markdown to Word or PDF, make HTML, or prepare markdown for Google Docs.',
  title: 'Pandoc',
  intro: [p('Convert documents with pandoc and confirm the output was produced.')],
  defaults: [
    p(
      `Run the bundled script. Resolve ${code('scripts/')} and ${code('assets/')} against this skill's directory.`,
    ),
    codeblock(
      'node scripts/convert-document.ts input.md output.<ext> [-- <extra pandoc options>]',
      'bash',
    ),
    p(
      `The script reads Markdown as ${code('gfm')}, picks options from the output extension (styled self-contained HTML, ${code('xelatex')} or ${code('lualatex')} for PDF, ${code('-s')} otherwise), checks that the output is not empty and prints a text sample. Exit code 3 means a missing tool. Escape hatch: for PDF without LaTeX, convert to ${code('.html')} and print it to PDF from the browser.`,
    ),
  ],
  workflow: [
    checklist([
      [false, '1. Pick the output path. Its extension sets the format.'],
      [
        false,
        `2. Add options after ${code('--')} as needed: ${code('--toc')}, ${code('--reference-doc=FILE')} (docx), ${code('--number-sections')}.`,
      ],
      [
        false,
        `3. Run ${code('scripts/convert-document.ts')}. If it exits 3, report the missing tool and stop. Do not install it.`,
      ],
      [false, '4. Read the text sample. It must show the expected content.'],
    ]),
  ],
  validation: [
    ul([
      `The script exits 0. It already ran ${code('test -s')} on the output.`,
      `The text sample shows the first headings or paragraphs of the input. For PDF without ${code('pdftotext')}, ask the user to open the file.`,
      'On failure, apply the matching gotcha, then rerun.',
    ]),
  ],
  gotchas: [
    ul([
      `${code('-f gfm')} fixes lists that have no blank line before them. It does not keep single newlines: both ${code('gfm')} and ${code('markdown')} join them into one paragraph. Pass ${code('-- -f markdown+hard_line_breaks')} to turn newlines into ${code('<br>')}.`,
      `${code('[WARNING] Missing character')} from xelatex means the default font lacks a glyph. Pass ${code('-- -V mainfont="<font with the glyph>"')}.`,
      'Tables need valid pipe-table syntax. Code blocks need fences with a language for highlighting.',
      `${code('--atx-headers')} no longer exists in pandoc 3. Use ${code('--markdown-headings=atx')}.`,
    ]),
  ],
  pointers: [
    ul([
      `${code('references/formats.md')}: read for per-format command examples, option and format-identifier tables, the Google Docs workflow and troubleshooting.`,
      `${link('assets/print.css', 'assets/print.css')}: the stylesheet the script embeds in HTML output.`,
    ]),
  ],
});
