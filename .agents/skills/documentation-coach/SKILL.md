---
name: documentation-coach
description: "Propose minimal living documentation for a repository, teach what belongs in each document, assign owners and update triggers, and generate drafts or reviewable diffs."
---
# Documentation coach

Read [document catalog and templates](references/catalog.md). Use actual repository evidence. Start with existing documents and improve them rather than renaming or duplicating. For each proposal show priority (now/next/defer), path, reason tied to evidence, intended reader, owner, agent write permission, trigger, contents, exclusions, source of truth and effort. Offer a minimal set first, then optional specialization. Explain distinctions: vision vs roadmap, architecture vs ADR, spec vs plan, instructions vs enforcement, deterministic tests vs agent evaluations.

Teach a concrete repo example and a failure mode for each selected document. Offer an editable skeleton filled only with verified facts, marking unknowns and decisions pending. For a human-owned target, produce a proposed diff or standalone draft, never silently write. Apply only explicitly authorized paths, preserve existing content, and show changes. Keep public docs free of private context and secrets. Verify links, contradictions and duplication where access permits.

Recommend maintenance triggered by actual changes (architecture decision, release, policy, workflow, feature). Record who reviews, what evidence updates the doc, and how to identify staleness. For runtime facts, prefer links to machine-readable sources. Use a short teaching check: ask the user to identify which document owns one real upcoming decision. End with 2–4 next actions with trade-offs and a recommendation.
