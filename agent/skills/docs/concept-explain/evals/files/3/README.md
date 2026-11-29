# Falcon

Falcon is the TRQ-based ingester for the HX pipeline. Just point a SPL at the
drop dir and Falcon will simply pick up new LDFs, validate them against the
SCH, and push to the DQ. If a file fails SCH it goes to the PEN bin.

Config: set `FALCON_DROP` and `FALCON_SCH` env vars.
