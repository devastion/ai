#!/usr/bin/env bash
set -euo pipefail

usage() {
  cat <<'EOF'
Usage: convert-document.sh INPUT OUTPUT [-- PANDOC_ARGS...]

Convert INPUT to OUTPUT with pandoc. The output format comes from the OUTPUT
extension. Markdown input is read as GitHub Flavored Markdown.

  .html  standalone, styled with assets/print.css, resources embedded
  .pdf   xelatex, then lualatex; exit 3 when no engine exists
  other  standalone (-s)

After the conversion, the script checks that OUTPUT is not empty and prints
the first lines of its text for a content check.

Exit codes: 0 success, 1 conversion or check failed, 2 usage, 3 missing tool.
EOF
}

die() {
  printf '%s: %s\n' "${0##*/}" "$1" >&2
  exit "${2:-1}"
}

lowercase_extension() {
  local name=${1##*/}
  [[ $name == *.* ]] || return 0
  printf '%s' "${name##*.}" | tr '[:upper:]' '[:lower:]'
}

pick_pdf_engine() {
  local engine
  for engine in xelatex lualatex; do
    if command -v "$engine" >/dev/null 2>&1; then
      printf '%s' "$engine"
      return 0
    fi
  done
  return 1
}

print_text_sample() {
  local output=$1 extension=$2
  case $extension in
  pdf)
    if command -v pdftotext >/dev/null 2>&1; then
      pdftotext "$output" - | sed -n 1,10p
    else
      printf 'pdftotext not found: open %s to check its content.\n' "$output"
    fi
    ;;
  docx | odt | epub | html | htm | rtf | md | markdown | rst | tex | latex)
    pandoc "$output" -t plain | sed -n 1,10p
    ;;
  *)
    printf 'No text check for .%s files.\n' "$extension"
    ;;
  esac
}

main() {
  if [[ ${1:-} == -h || ${1:-} == --help ]]; then
    usage
    exit 0
  fi
  if [[ $# -lt 2 ]]; then
    usage >&2
    exit 2
  fi

  local input=$1 output=$2
  shift 2
  if [[ $# -gt 0 ]]; then
    [[ $1 == -- ]] || die "unexpected argument '$1': put pandoc options after --" 2
    shift
  fi

  [[ -r $input ]] || die "cannot read input file: $input" 2
  command -v pandoc >/dev/null 2>&1 || die "pandoc not found on PATH" 3

  local skill_dir
  skill_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)

  local input_extension output_extension
  input_extension=$(lowercase_extension "$input")
  output_extension=$(lowercase_extension "$output")
  [[ -n $output_extension ]] || die "output needs a file extension: $output" 2

  local args=()
  case $input_extension in
  md | markdown) args+=(-f gfm) ;;
  esac

  case $output_extension in
  html | htm)
    args+=(-s --embed-resources --css "$skill_dir/assets/print.css")
    ;;
  pdf)
    if [[ -d /Library/TeX/texbin ]]; then
      PATH="/Library/TeX/texbin:$PATH"
    fi
    local engine
    engine=$(pick_pdf_engine) ||
      die "no LaTeX engine (xelatex, lualatex) found: convert to .html and print it to PDF" 3
    args+=(-s "--pdf-engine=$engine")
    ;;
  *)
    args+=(-s)
    ;;
  esac

  printf '+ pandoc %s %s -o %s %s\n' "${args[*]}" "$input" "$output" "$*" >&2
  pandoc "${args[@]}" "$input" -o "$output" "$@"

  [[ -s $output ]] || die "pandoc wrote an empty file: $output"
  printf 'Wrote %s (%s bytes)\n--- text sample ---\n' "$output" "$(wc -c <"$output" | tr -d ' ')"
  print_text_sample "$output" "$output_extension"
}

main "$@"
