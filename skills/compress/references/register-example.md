# The dense register: worked example

Source (63 tokens): "The `timeout` parameter controls how long the tool will wait for the process to become ready. If you do
not provide a value, it defaults to 30 seconds. Note that if you have specified both a log pattern and a port, then
both of these conditions must be satisfied before the process is considered ready."

Compressed (20 tokens): `Readiness timeout: default 30s. Log pattern + port both supplied ⇒ BOTH must pass.`

Over-compressed: `timeout 30 log+port both`. It loses the unit, that 30 is a default, the obligation, and what "both"
refers to.
