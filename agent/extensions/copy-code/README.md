# copy-code

Numbers every fenced code block in the assistant replies of the current branch, labels each block in finished replies and copies one by number or from a picker.

## Behaviour

- Blocks are counted from 1 across the whole branch, in order. Only assistant `text` parts count. User messages, tool results, thinking and summaries are ignored.
- A finished reply shows `*[N · /code N]*` on the line above each block, at the fence's indent. A reply that is still streaming shows no label.
- Fences follow CommonMark as `marked` reads them: backtick or tilde fences, an unclosed fence runs to the end, 4-space indented code is not a block.
- Numbers refresh on `session_start`, `session_tree` and `session_compact`. `message_end` fires before pi saves the entry, so the extension keeps the finished message's text as pending until the branch holds it.

## Commands

| Command | Effect |
| --- | --- |
| `/code` or `/code last` | Copy the last block |
| `/code N` | Copy block N |
| `/code list` | In the TUI, pick a block (newest first, Esc cancels). In other modes, post the list |

The list shows the newest 50 blocks. Argument completion offers `last`, `list` and the newest 20 numbers.
The copied text is the block content without the fence lines. Success reads `Copied block N (<lang or text>, X chars).` Pi's `copyToClipboard` picks the method (native tool, OSC 52 over ssh), so the message does not name it.

## Known limits

- A label is matched to a block by the reply part's text. Two identical parts get the number of the first one. When pi gives a persisted entry id, that id narrows the match.
- A fence needs at most 3 spaces of indent after one `>` marker. Deeper list or quote nesting is not found, so such blocks get no number and no label.
- Other markdown transformers that run first can change the text. The extension strips ANSI colours before it matches, and labels the original text.
