# Fixtures

These `.sse` files are **synthetic**. They were written by hand from the Cloud Code Assist
response shape the extension assumes (`data: {"response": {"candidates": [...]}}`). They are
not captures of real Google traffic, so they prove the extension handles that shape, not that
Google sends it. Replace them with live captures once a verified account is available; the
cases that depend on them are marked `fixture-pending` in their test names.

| File | Content |
| --- | --- |
| `text.sse` | Three text chunks, non-ASCII text (multi-byte characters), `STOP`, usage |
| `thinking-tool.sse` | A thought part with `thoughtSignature`, then a `functionCall` with its own `thoughtSignature` |
| `max-tokens.sse` | Text, then `MAX_TOKENS` |
| `safety.sse` | Text, then an empty candidate with `SAFETY` |
| `no-finish.sse` | Text and no `finishReason` |

The signatures are base64 of plain words, not real signatures.
