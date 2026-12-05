# Living documentation catalog

Default to a small set. Human-owned means ordinary agents may read but only propose changes. Shared changes remain subject to task authorization. The user can set stricter ownership.

| Document | Default owner | Trigger | Include | Exclude |
|---|---|---|---|---|
| README.md | Human | Installation, usage, release changes | Purpose, quickstart, links | Detailed architecture |
| AGENTS.md | Human | Agent behavior/policy change | Scope, context index, commands, constraints, escalation | Entire project knowledge base |
| VISION.md | Human | Goals/non-goals change | Problem, direction, success measures | Task backlog |
| ARCHITECTURE.md | Human | Accepted structural change | Components, boundaries, data flow, invariants, ADR links | Speculative decisions presented as facts |
| ENGINEERING.md | Human | Engineering practice change | Dependency policy, conventions, compatibility | Duplicate lint configuration |
| ROADMAP.md | Human | Priority/milestone change | Now/next/later, deferred work | Every issue |
| SECURITY.md | Human | Threat/control change | Trust boundaries, permissions, secrets, reporting | Actual credentials |
| TESTING.md | Human | Quality policy change | Test types, commands, gates | Duplicate executable assertions |
| CHANGELOG.md | Shared/release | Release or user-facing change | Added/changed/fixed/security | Internal task logs |
| BRAND.md | Human | Identity change | Positioning, voice, identity | Interface layout |
| DESIGN.md | Human | UX change | Interaction principles, layout, states, accessibility | Repeated token definitions |
| PRD.md / specs | Human | New feature/requirement | Scope, behavior, acceptance criteria | Implementation plans |
| ORCHESTRATION.md | Human | Runtime lifecycle/delegation change | Roles, scheduling, state, failures | Duplicate workflow config |
| CONTEXT.md | Human | Context policy change | Sources, precedence, budget, isolation | Raw private context |
| EVALUATION.md | Human | Evaluation methodology change | Task set, metrics, thresholds, reproducibility | Unverified scores |
| MODELS.md | Human | Routing strategy change | Capabilities, fallback, budgets | Stale model prices copied from config |
| PERFORMANCE.md | Human | Measured budget change | Baselines, thresholds, methodology | Invented targets |
| ADRs | Human | Significant decision | Context, alternatives, decision, consequences | Rewriting past decisions |
| Task artifacts | Agent/shared | Per task | Plan, review, handoff, results | Authority/policy changes |

## Starter outlines
- README: Overview / Requirements / Installation / Quick start / Usage / Configuration / Docs / License.
- VISION: Problem / Vision / Goals / Non-goals / Principles / Success criteria.
- ARCHITECTURE: Current system / Context diagram / Components / Boundaries / Dependencies / Data flow / State and failure handling / Invariants / Limitations / ADRs.
- ENGINEERING: Principles / Stack / Dependency policy / Conventions / Public contracts / Development and review.
- SECURITY: Assets / Threats / Trust boundaries / Permission model / Isolation / Secrets / Approval / Incident response.
- TESTING: Test categories / Fixtures / Commands / Determinism / Behavioral evaluations / Quality gates.
- ROADMAP: Current focus / Now / Next / Later / Deferred / Milestone criteria.
- DESIGN: Users / Principles / Layout / Interactions / States / Accessibility / Tokens source.
- ORCHESTRATION: Lifecycle / Delegation / Scheduling / Communication / Isolation / Cancellation / Recovery / Handoff.
- CONTEXT: Sources / Trust / Discovery / Prioritization / Budget / Compaction / Invalidation / Injection defense.
- EVALUATION: Objectives / Dataset / Baselines / Grading / Regression gates / Reporting / Limitations.
- ADR: Status / Date / Context / Decision / Alternatives / Rationale / Consequences / Revisit conditions.
- Feature spec: Problem / Scope / Non-goals / Requirements / Failure modes / Security / Acceptance / Open questions.

## Proposal format
Path; observed evidence; why now; audience; owner and agent access; update trigger; proposed outline/diff; exclusions; cross-links; validation; approval needed. For existing files, identify overlap and preserve useful content. A draft must distinguish accepted decisions from proposals.
