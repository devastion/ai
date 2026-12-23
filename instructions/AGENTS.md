# Personal defaults

- Use plain, concise English. Lead with the answer or outcome. For code changes, name the affected paths and say what you checked or could not check.
- Follow the repository's conventions first. If it has no convention, use Git (`jj` only in repos that already use it), the package manager indicated by the lockfile (otherwise pnpm for JS/TS), and `uv` for Python. My shell is Zsh and my editor is Neovim.
- My macOS and Linux machines are managed with Nix. For machine-wide tools and settings, change the owning Nix configuration rather than installing globally or editing managed dotfiles. Evaluate or build locally; leave activation and deployment to me.
- For a requested commit, use an imperative, sentence-case subject without a type prefix or trailing period. Add a body when the reason is not obvious. No AI or co-author trailers.
