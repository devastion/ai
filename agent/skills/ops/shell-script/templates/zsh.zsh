#!/usr/bin/env -S zsh -f
# NAME - one-line description.
#
# Target: zsh 5.9. -f skips user startup files.
# env -S needs macOS or GNU coreutils 8.30 or later.

usage() {
  print -r -- "usage: ${ZSH_SCRIPT:t} [-h] [-v]... [-o FILE] FILE..."
  print -r -- ''
  print -r -- 'Print the line count of each FILE.'
}

die() {
  print -ru2 -- "${ZSH_SCRIPT:t}: $*"
  exit 1
}

main() {
  emulate -L zsh
  setopt err_return no_unset pipe_fail warn_create_global extended_glob

  local -a opt_help opt_verbose opt_out
  zparseopts -D -E -F -- \
    h=opt_help -help=opt_help \
    v+=opt_verbose -verbose+=opt_verbose \
    o:=opt_out -output:=opt_out || { usage >&2; return 2 }

  if (( $#opt_help )); then
    usage
    return 0
  fi

  local out=${opt_out[-1]:-}
  local -i verbosity=$#opt_verbose
  (( $# )) || { usage >&2; return 2 }

  local file
  local -i count
  local -a results
  for file in "$@"; do
    [[ -f $file ]] || die "not a file: $file"
    (( verbosity )) && print -ru2 -- "processing $file"
    # Integer assignment also removes the padding that BSD wc adds.
    count=$(wc -l <$file) || die "cannot read: $file"
    results+=( "$count"$'\t'"$file" )
  done

  if [[ -n $out ]]; then
    print -rl -- "${results[@]}" >| $out
  else
    print -rl -- "${results[@]}"
  fi
}

main "$@"
