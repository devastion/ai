-- Runs one case in a clean Neovim and prints the buffer and cursor it ends on.
local case = vim.json.decode(vim.env.PI_VIM_CASE)

-- Choices the prompt makes on purpose are set here, so that they do not show
-- up as differences: `>` and `<` shift by two spaces, search is smart-case,
-- and linewise commands go to the first non-blank as they do in Vim.
vim.o.shiftwidth = 2
vim.o.expandtab = true
vim.o.ignorecase = true
vim.o.smartcase = true
vim.o.startofline = true

-- Filling the buffer must not be something `u` can undo.
local undolevels = vim.o.undolevels
vim.o.undolevels = -1
vim.api.nvim_buf_set_lines(0, 0, -1, false, case.lines)
vim.o.undolevels = undolevels
vim.api.nvim_win_set_cursor(0, { case.row + 1, case.col })

-- `m` keeps Neovim's default mappings, such as `Y` for `y$`. `x` runs the
-- keys to the end, as `:normal` does, and leaves Insert mode.
local keys = vim.api.nvim_replace_termcodes(case.keys, true, true, true)
vim.api.nvim_feedkeys(keys, 'mtx', false)

local row, col = unpack(vim.api.nvim_win_get_cursor(0))
local lines = vim.api.nvim_buf_get_lines(0, 0, -1, false)
io.stdout:write(vim.json.encode({
  lines = lines,
  row = row - 1,
  -- The prompt counts UTF-16 units; Neovim counts bytes.
  col = vim.str_utfindex(lines[row], 'utf-16', col),
  mode = vim.fn.mode(),
}))
