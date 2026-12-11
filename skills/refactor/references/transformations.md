# Mechanics of a transformation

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
