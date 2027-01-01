<template>
  <span v-if="!mask" class="step-pause"><Pause :size="13" fill="currentColor" aria-hidden="true" />Pause</span>
  <span v-else class="step-buttons" :title="hiddenCount ? summary : undefined" :aria-label="summary">
    <MacroOutputIcons compact :mask="visibleMask" />
    <span v-if="hiddenCount" aria-hidden="true">+{{ hiddenCount }}</span>
  </span>
</template>

<script setup>
import { computed } from "vue";
import { Pause } from "@lucide/vue";
import { sourceIdsFromMask } from "../combo-capture.js";
import { SOURCE_NAMES } from "../resolver-schema.js";
import MacroOutputIcons from "./MacroOutputIcons.vue";

const props = defineProps({ mask: Number, limit: { type: Number, required: true } });
const outputs = computed(() => sourceIdsFromMask(props.mask));
const summary = computed(() => outputs.value.map(id => SOURCE_NAMES[id]).join(" + "));
const hiddenCount = computed(() => Math.max(0, outputs.value.length - props.limit));
// Keep the full chord in the editor. Limit only the strip of icons beside the duration.
const visibleMask = computed(() => outputs.value.slice(0, props.limit).reduce((mask, id) => mask | (1 << id), 0));
</script>

<style scoped>
.step-buttons, .step-pause { display: inline-flex; align-items: center; gap: 5px; font-size: 13px; white-space: nowrap; }
.step-pause { gap: 7px; color: var(--secondary); }
</style>
