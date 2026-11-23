<template>
  <section class="system-group adc-settings">
    <h2>ADC sampling</h2>
    <div v-if="!forcedExternal" class="system-pollrate">
      <span>ADC source</span>
      <div>
        <div class="adc-source-switch" role="group" aria-label="ADC source">
          <button type="button" :class="{active: source === 'internal'}" :aria-pressed="source === 'internal'" :disabled="disabled || (!externalSupported && source !== 'external')" @click="$emit('source', 'internal')">Internal ADC</button>
          <button type="button" :class="{active: source === 'external'}" :aria-pressed="source === 'external'" :disabled="disabled || !externalSupported" @click="$emit('source', 'external')">External ADC</button>
        </div>
        <p class="adc-note">External ADC on hardware A shares the screen and motion connectors.</p>
      </div>
    </div>
    <div v-else class="system-pollrate">
      <span>ADC source</span>
      <span class="adc-source-description" data-i18n-ignore>External 24bit 128ksp/s ADC</span>
    </div>
    <div class="system-pollrate">
      <span class="help-label"><span id="adc-depth-label">Sampling depth</span><HelpTip id="R06" /></span>
      <div>
        <div class="adc-depth-control" :class="{ locked: depthLocked, 'adc-depth-gold': external && selectedDepth >= 18 }">
          <div class="adc-depth-slider">
            <div class="adc-depth-rail">
              <div class="adc-depth-fill" :style="{ width: `calc(${index / 6 * 100}% + ${10 - index / 6 * 20}px)` }"></div>
              <div class="adc-depth-dots" aria-hidden="true">
                <i v-for="(depth, tick) in depthOptions" :key="depth" :style="{ left: `${tick / 6 * 100}%` }" :class="{ future: !availableDepths.includes(depth), passed: tick <= index }"></i>
              </div>
              <input type="range" :min="rangeMin" :max="rangeMax" step="1" :value="index" :style="rangeStyle" aria-labelledby="adc-depth-label" :aria-valuetext="depthDescription" :disabled="depthLocked" @input="selectDepth(Number($event.target.value))">
            </div>
            <div class="adc-depth-ticks">
              <button v-for="(depth, tick) in depthOptions" :key="depth" type="button" :class="{ selected: depth === selectedDepth, premium: external && depth >= 18 }" :aria-label="`${depth} bit`" :aria-pressed="depth === selectedDepth" :disabled="depthLocked || !availableDepths.includes(depth)" @click="selectDepth(tick)">{{ depth }}</button>
            </div>
          </div>
          <div class="adc-depth-summary" aria-live="polite">
            <strong>{{ external ? `${selectedDepth} bit` : selectedDepth === 14 ? 'Higher precision' : 'Lower latency' }}</strong>
            <span>{{ external ? `${(externalPreset.rate / 1000).toFixed(2)} kSPS` : depthDescription }}</span>
          </div>
          <button type="button" class="adc-depth-reset" :disabled="depthLocked || selectedDepth === defaultDepth" @click="selectDepth(depthOptions.indexOf(defaultDepth))">Restore default</button>
        </div>
        <button v-if="external && externalSupported" type="button" :disabled="disabled" @click="$emit('retry')">Retry ADC connection</button>
        <p v-if="external && telemetry" class="adc-note adc-inline-telemetry" :title="telemetryLine">{{ telemetryLine }}</p>
        <p v-if="!external && !supported" class="adc-note">Update firmware to support sampling depth.</p>
        <p v-else-if="!external && bits === 14" class="adc-note">Four readings are combined for each update. Input updates remain at 8 kHz.</p>
      </div>
    </div>
  </section>
</template>

<script setup>
import { ADC_DEPTH_CODES, EXTERNAL_ADC_PRESETS } from '../protocol.js';
import { computed } from 'vue';
import HelpTip from './HelpTip.vue';
const props = defineProps({ bits: {type:Number, default:12}, forcedExternal:Boolean, source: {type:String, default:'internal'}, externalBits:{type:Number,default:18}, probeMessage:String, externalSupported:Boolean, telemetry:Object, supported:Boolean, disabled:Boolean });
const emit = defineEmits(['update', 'source', 'external-bits', 'retry']);
const depthOptions = [8, 10, 12, 14, 16, 18, 20];
const external = computed(() => props.forcedExternal || props.source === 'external');
const availableDepths = computed(() => external.value ? EXTERNAL_ADC_PRESETS.map(preset => preset.bits) : ADC_DEPTH_CODES);
const selectedDepth = computed(() => external.value ? props.externalBits : props.bits);
const index = computed(() => Math.max(0, depthOptions.indexOf(selectedDepth.value)));
const defaultDepth = computed(() => external.value ? 18 : 12);
const depthLocked = computed(() => props.disabled || !(external.value ? props.externalSupported : props.supported));
const rangeMin = computed(() => external.value ? 3 : 0);
const rangeMax = computed(() => external.value ? 6 : 3);
const rangeStyle = computed(() => ({
  left: `calc(${rangeMin.value / 6 * 100}% - ${rangeMin.value / 6 * 20}px)`,
  width: `calc(${(rangeMax.value - rangeMin.value) / 6 * 100}% + ${20 - (rangeMax.value - rangeMin.value) / 6 * 20}px)`,
}));
const externalPreset = computed(() => EXTERNAL_ADC_PRESETS.find(preset => preset.bits === props.externalBits) || EXTERNAL_ADC_PRESETS[2]);
const depthDescription = computed(() => external.value
  ? `${selectedDepth.value} bit · ${(externalPreset.value.rate / 1000).toFixed(2)} kSPS`
  : selectedDepth.value === 14 ? '14 bit (4 samples)' : `${selectedDepth.value} bit`);
const telemetryLine = computed(() => {
  const adc = props.telemetry;
  if (!adc) return '';
  const values = ['LX', 'LY', 'RX', 'RY'].map((axis, i) => `${axis} ${adc.valid ? adc.raw[i] : '—'}`).join(' · ');
  const state = adc.error ? ` · ADC fault ${adc.error} · sticks centered` : !adc.requested ? ' · Apply to switch source' : adc.valid ? ' · Running' : ' · Starting · sticks centered';
  return `${values} · ${adc.samples} samples · CRC ${adc.crcErrors} · timeouts ${adc.timeouts}${state}`;
});
/** @brief Use one shared slider while respecting the active source's supported range. */
function selectDepth(tick) {
  if (depthLocked.value || !Number.isInteger(tick)) return;
  const depth = depthOptions[tick];
  if (availableDepths.value.includes(depth)) emit(external.value ? 'external-bits' : 'update', depth);
}
</script>

<style scoped>
.adc-settings { --adc-accent: var(--accent); }
.adc-source-description { color: var(--pro-gold); font-size: 12px; }
.adc-depth-control { --adc-accent: var(--sampling-accent, var(--accent)); }
.adc-depth-control.adc-depth-gold { --adc-accent: var(--pro-gold); }
.adc-depth-ticks button.premium { color: var(--pro-gold); }
.adc-source-switch { display: inline-flex; overflow: hidden; border: 1px solid var(--border); border-radius: 8px; }
.adc-source-switch button { border: 0; border-radius: 0; padding: 9px 16px; font-size: 12px; }
.adc-source-switch button.active { color: var(--adc-accent); background: color-mix(in srgb, var(--adc-accent) 10%, transparent); opacity: 1; }
.adc-source-switch button + button { border-left: 1px solid var(--border); }
.adc-note { margin: 8px 0 0; font-size: 11px; line-height: 1.5; color: var(--muted); }
.adc-depth-control { display: grid; grid-template-columns: minmax(0, 1fr) max-content max-content; align-items: center; gap: 16px; width: min(100%, 640px); }
.adc-depth-slider { min-width: 0; padding-top: 3px; }
.adc-depth-summary { display: grid; gap: 3px; min-width: 96px; }
.adc-depth-summary strong { color: var(--adc-accent); font-size: 12px; font-weight: 600; line-height: 1.5; }
.adc-depth-summary span { color: var(--secondary); font-size: 11px; line-height: 1.5; white-space: nowrap; }
.adc-depth-reset { min-height: 32px; padding: 0 10px; font-size: 11px; }
.adc-depth-rail { position: relative; height: 24px; border-radius: 12px; background: var(--surface-2); box-shadow: inset 0 0 0 1px var(--border-strong); }
.adc-depth-fill { position: absolute; inset: 0 auto 0 0; background: color-mix(in srgb, var(--adc-accent) 75%, var(--surface-2)); border-radius: 12px 0 0 12px; }
.adc-depth-gold .adc-depth-fill { background: var(--gold-metal); box-shadow: inset 0 1px 0 #fff4bc; }
.adc-depth-gold .adc-depth-dots i.passed { background: #70500d; opacity: .55; }
.adc-depth-gold .adc-depth-rail input::-webkit-slider-thumb { background: var(--gold-metal); box-shadow: 0 0 0 2px var(--surface-1), 0 0 0 3px #d6a526; }
.adc-depth-gold .adc-depth-rail input::-moz-range-thumb { background: var(--gold-metal); box-shadow: 0 0 0 2px var(--surface-1), 0 0 0 3px #d6a526; }
.adc-depth-dots { position: absolute; inset: 0 10px; pointer-events: none; }
.adc-depth-dots i { position: absolute; top: 50%; width: 4px; height: 4px; border-radius: 50%; background: var(--muted); transform: translate(-50%, -50%); }
.adc-depth-dots i.passed { background: var(--surface-1); opacity: .5; }
.adc-depth-dots i.future { opacity: .3; }
.adc-depth-rail input { position: absolute; top: -4px; left: 0; width: calc(60% + 8px); height: 32px; min-height: 0; margin: 0; padding: 0; border: 0; border-radius: 12px; appearance: none; -webkit-appearance: none; background: transparent; cursor: pointer; }
.adc-inline-telemetry { white-space: nowrap; overflow-x: auto; font-variant-numeric: tabular-nums; }
.adc-depth-rail input::-webkit-slider-runnable-track { height: 24px; background: transparent; }
.adc-depth-rail input::-webkit-slider-thumb { -webkit-appearance: none; width: 20px; height: 20px; margin-top: 2px; border: 0; border-radius: 50%; background: var(--adc-accent); box-shadow: 0 0 0 2px var(--surface-1); }
.adc-depth-rail input::-moz-range-track { height: 24px; background: transparent; }
.adc-depth-rail input::-moz-range-thumb { width: 20px; height: 20px; border: 0; border-radius: 50%; background: var(--adc-accent); box-shadow: 0 0 0 2px var(--surface-1); }
.adc-depth-rail input:disabled { opacity: 1; }
.adc-depth-rail input:focus-visible { outline: 2px solid var(--adc-accent); outline-offset: 3px; }
.adc-depth-ticks { display: flex; justify-content: space-between; padding-top: 3px; }
.adc-depth-ticks button { width: 20px; padding: 0; min-height: 22px; border: 0; background: transparent; font: 10px var(--font-mono); color: var(--secondary); }
.adc-depth-ticks button.selected { color: var(--adc-accent); }
.adc-depth-ticks button:disabled { opacity: .3; }
.adc-depth-control.locked { opacity: .55; }
.adc-depth-control.locked input { cursor: default; }
@media (max-width: 680px) { .adc-depth-control { grid-template-columns: minmax(0, 1fr) max-content; gap: 8px 12px; } .adc-depth-reset { grid-column: 2; justify-self: start; } }
</style>
