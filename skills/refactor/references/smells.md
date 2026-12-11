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
