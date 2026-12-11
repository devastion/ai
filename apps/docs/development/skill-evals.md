---
aside: false
---

<script setup lang="ts">
import { data } from './skill-evals.data.ts';
</script>

# Skill evals

Each bundled skill carries its own cases (`skills/<name>/evals/`). Every run compares the skill with a baseline that
cannot see it and is saved to `tools/evals/history/<skill>.json`, which keeps the last five runs per model. Runs are
never compared across models. How to run and write cases: [Evals](./evals.md).

<p v-if="data.skills.length === 0">No run is recorded yet.</p>

<template v-for="skill in data.skills" :key="skill.skill">

<h2>{{ skill.skill }}</h2>

<template v-for="model in skill.models" :key="model.model">

<h3>{{ model.model }}</h3>

<EvalTrend :entries="model.entries" />

</template>

</template>
