# Change preventers

## Divergent Change

Trace unrelated changes that repeatedly land in one module, using history when claiming a recurring pattern. Check whether a shared invariant explains why the changes meet there. Without history, distinguish foreseeable change pressure from observed repetition.

## Shotgun Surgery

Trace one rule or feature change through the sites that each encode the same decision. Deliberate updates to independently owned contracts may be necessary even when the change crosses several modules.

## Parallel Inheritance Hierarchies

Show how adding a subtype in one hierarchy requires a corresponding subtype in another. Check whether the matching types are a deliberate product mapping whose supported extension contract requires both updates.
