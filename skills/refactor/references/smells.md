# Smells and their transformations

| Smell                                                           | Cost                         | Transformation                                                              |
| --------------------------------------------------------------- | ---------------------------- | --------------------------------------------------------------------------- |
| Duplicated knowledge (the same rule in several places)          | Changes miss a copy          | Extract a function or constant and call it from each place                  |
| Long function                                                   | Hard to read and test        | Extract functions named for what each part does                             |
| Deep nesting                                                    | The main path is hidden      | Guard clauses and early returns; split the branches into functions          |
| Unclear name                                                    | Readers guess wrong          | Rename to what the thing is or does; for public names, list consumers first |
| Long parameter list, or parameters that travel together         | Call sites are error-prone   | Introduce a parameter object                                                |
| Parameter always passed the same value                          | Noise and false flexibility  | Inline the value and remove the parameter                                   |
| Flag argument that switches behaviour                           | Two functions in one         | Split into two functions                                                    |
| Feature envy (code that mostly uses another module's data)      | Logic far from its data      | Move the code to that module                                                |
| Shared mutable state                                            | Hidden coupling, order bugs  | Pass state explicitly or return new values                                  |
| Shallow abstraction (a wrapper that adds nothing)               | Indirection without benefit  | Inline it                                                                   |
| Speculative generality (hooks, options, layers no caller uses)  | Code to maintain for nothing | Delete it                                                                   |
| Dead code                                                       | Misleads readers             | Delete it after confirming nothing references it                            |
| Primitive obsession (strings or numbers standing for a concept) | Invalid values slip through  | Introduce a small type or a validated constructor                           |
| Comment explaining unclear code                                 | Comment and code drift       | Make the code say it (extract, rename), keep comments for why               |

## Evidence for a smell

Before naming a smell, check the evidence it needs and the cases where the code is fine as it is:

- [Bloaters](smells/bloaters.md): long function, large class, long parameter list, data clumps, primitive obsession
- [Change preventers](smells/change-preventers.md): divergent change, shotgun surgery, parallel inheritance
- [Couplers](smells/couplers.md): feature envy, inappropriate intimacy, message chains, middle man
- [Dispensables](smells/dispensables.md): comments masking complexity, duplicate code, lazy element, data class,
  dead code, speculative generality
- [Object-orientation abusers](smells/object-orientation-abusers.md): repeated switches, temporary field, refused
  bequest, alternative classes with different interfaces
- [Other smells and state](smells/other-smells-and-state.md): incomplete library class, global data, mutable data

## Mechanics of a transformation

Before applying a transformation, follow its steps and the behaviour it must preserve:

- [Functions and expressions](techniques/functions.md): extract or inline a function or variable, split phase,
  remove dead code
- [Conditional logic](techniques/control-flow.md): decompose or consolidate a conditional, guard clauses, polymorphism
- [Interfaces and calls](techniques/interfaces.md): change a declaration, parameter object, remove a flag argument,
  separate query from modifier, parameterize a function
- [Data and encapsulation](techniques/data.md): encapsulate a variable or collection, primitive to object, derived
  variable to query
- [Ownership and delegation](techniques/ownership.md): move a function or field, extract or inline a class, hide a
  delegate, remove a middle man
- [Inheritance and substitution](techniques/inheritance.md): pull up, push down, collapse a hierarchy, superclass to
  delegate
- [Gradual migration](techniques/migrations.md): parallel change, branch by abstraction, for public contracts and
  stored data that cannot move at once
