<template>
  <section class="system-group adc-settings">
    <h2>ADC sampling</h2>
    <div class="system-pollrate">
      <span>ADC source</span>
      <div>
        <div class="adc-source-switch" role="group" aria-label="ADC source">
          <button type="button" class="active" aria-pressed="true" disabled>Internal ADC</button>
          <button type="button" aria-pressed="false" disabled>External ADC</button>
        </div>
        <p class="adc-note">External ADC · 14 / 16 / 18 bit · available in a future firmware update.</p>
      </div>
    </div>
    <div class="system-pollrate">
      <span class="help-label"><span id="adc-depth-label">Sampling depth</span><HelpTip id="R06" /></span>
      <div>
        <div class="adc-depth-control" :class="{ locked: disabled || !supported }">
          <div class="adc-depth-slider">
            <SteppedRange
              :count="ADC_DEPTH_OPTIONS.length" :index="index" :max-index="3"
              aria-labelledby="adc-depth-label" :aria-valuetext="bits === 14 ? '14 bit (4 samples)' : bits + ' bit'"
              :disabled="disabled || !supported" @input="selectDepth($event.target.valueAsNumber)"
            />
            <div class="adc-depth-ticks">
              <button v-for="(depth, tick) in ADC_DEPTH_OPTIONS" :key="depth" type="button" :class="{ selected: depth === bits }" :aria-label="`${depth} bit`" :aria-pressed="depth === bits" :disabled="disabled || !supported || !ADC_DEPTH_CODES.includes(depth)" @click="selectDepth(tick)">{{ depth }}</button>
            </div>
          </div>
          <div class="adc-depth-summary" aria-live="polite">
            <strong>{{ bits === 14 ? 'Higher precision' : 'Lower latency' }}</strong>
            <span>{{ bits === 14 ? '14 bit (4 samples)' : `${bits} bit` }}</span>
          </div>
          <button type="button" class="adc-depth-reset" aria-label="Restore 12-bit sampling" :disabled="disabled || !supported || bits === 12" @click="selectDepth(2)">Restore default</button>
        </div>
        <p v-if="!supported" class="adc-note">Update firmware to support sampling depth.</p>
        <p v-else-if="bits === 14" class="adc-note">Four readings are combined for each update. Input updates remain at 8 kHz.</p>
      </div>
    </div>
  </section>
</template>

<script setup>
import { ADC_DEPTH_CODES, ADC_DEPTH_OPTIONS } from '../protocol.js';
import { computed } from 'vue';
import HelpTip from './HelpTip.vue';
import SteppedRange from './SteppedRange.vue';
const props = defineProps({ bits: {type:Number, default:12}, supported:Boolean, disabled:Boolean });
const emit = defineEmits(['update']);
const index = computed(() => Math.max(0, ADC_DEPTH_OPTIONS.indexOf(props.bits)));
/** @brief Select only supported internal depths from pointer, keyboard or reset input. */
function selectDepth(tick) {
  if (props.disabled || !props.supported || !Number.isInteger(tick)) return;
  const bits = ADC_DEPTH_OPTIONS[tick];
  if (ADC_DEPTH_CODES.includes(bits)) emit('update', bits);
}
</script>

<style scoped>
.adc-source-switch { display: inline-flex; overflow: hidden; border: 1px solid var(--border); border-radius: 8px; }
.adc-source-switch button { border: 0; border-radius: 0; padding: 9px 16px; font-size: 12px; }
.adc-source-switch button.active { color: var(--accent); background: color-mix(in srgb, var(--accent) 10%, transparent); opacity: 1; }
.adc-source-switch button + button { border-left: 1px solid var(--border); }
.adc-note { margin: 8px 0 0; font-size: 11px; line-height: 1.5; color: var(--muted); }
.adc-depth-control { display: grid; grid-template-columns: minmax(0, 1fr) max-content max-content; align-items: center; gap: 16px; width: min(100%, 640px); }
.adc-depth-slider { min-width: 0; padding-top: 3px; }
.adc-depth-summary { display: grid; gap: 3px; min-width: 96px; }
.adc-depth-summary strong { color: var(--accent); font-size: 12px; font-weight: 600; line-height: 1.5; }
.adc-depth-summary span { color: var(--secondary); font-size: 11px; line-height: 1.5; white-space: nowrap; }
.adc-depth-reset { min-height: 32px; padding: 0 10px; font-size: 11px; }
.adc-depth-ticks { display: flex; justify-content: space-between; padding-top: 3px; }
.adc-depth-ticks button { width: 20px; padding: 0; min-height: 22px; border: 0; background: transparent; font: 10px var(--font-mono); color: var(--secondary); }
.adc-depth-ticks button.selected { color: var(--accent); }
.adc-depth-ticks button:disabled { opacity: .3; }
.adc-depth-control.locked { opacity: .55; }
@media (max-width: 680px) { .adc-depth-control { grid-template-columns: minmax(0, 1fr) max-content; gap: 8px 12px; } .adc-depth-reset { grid-column: 2; justify-self: start; } }
</style>
