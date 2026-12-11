# Functions and expressions

## Extract Function

Extract a coherent operation or rule. Identify what it reads, writes, and returns before moving it. Pass values explicitly or keep a local helper when capture is part of the behaviour. Keep caller-level returns or loop exits at the call site and call the helper from the original exception boundary.

Check relevant mutations, early exits, exception handling, and effect order through the caller. Leave the block in place if extraction would obscure how the caller exits.

## Inline Function

Inline a helper when its body is clearer at the call site. Preserve receiver binding and bind arguments once in their original order, including effectful arguments unused by the body. Map helper returns to the call result and retain its exception boundaries.

Check the number and order of evaluations and any instrumentation attached to the call. Keep the helper if those semantics cannot be carried over clearly.

## Extract Variable

Name an expression where a useful concept or evaluation point is missing. Bind it as narrowly as possible at the point it was originally evaluated, inside any relevant branch or error handler. Check that skipped paths still skip it and that it observes the same state.

## Inline Variable

Replace an unhelpful temporary with its expression if reads can safely evaluate it where used. Check evaluation count, state changes between reads, short-circuiting, and exceptions. Keep the binding if it avoids repeated work or preserves a deliberate snapshot or effect.

## Split Phase

Separate consecutive responsibilities around explicit intermediate data. Define what the first phase produces, extract the second phase to consume it, then separate the first if useful. Keep the original entry point and any shared transaction boundary.

Check validation order, effect timing, and what remains after a failure in either phase. Do not separate steps that depend on interleaving unless the change is authorized.

## Remove Dead Code

Remove code only when there is evidence that it has no supported consumer. Check direct references, registration, configuration, framework discovery, and versioned or external callers before changing the declaration. Remember that importing an otherwise unused module can still have effects.

Verify the applicable build, startup, or discovery path. If consumer reach is unknown, report the gap and leave the path in place or plan a separate retirement stage.
