<template>
  <div class="page accessory-page">
    <nav class="accessory-selector" aria-label="Board connections">
      <button v-for="item in interfaces" :key="item.id" type="button" :class="{ active: active === item.id }" :aria-pressed="active === item.id" @click="selectItem(item.id, $event)">
        <span>{{ item.number }}</span><strong>{{ item.name }}</strong><small>{{ item.detail }}</small>
      </button>
    </nav>
    <div class="accessory-stage" :class="{ expanded: active }" @keydown.esc="closeDrawer">
      <div class="board-area">
        <div class="board-image">
          <img src="../assets/accessory-board.webp" alt="ProShock 4 connector layout" />
          <button v-for="item in interfaces" :key="item.id" type="button" class="board-pin"
            :style="{ left: item.x + '%', top: item.y + '%' }" :aria-label="item.name"
            :aria-pressed="active === item.id" :title="item.name" @click="selectItem(item.id, $event)">{{ item.number }}</button>
        </div>
      </div>
      <Transition name="accessory-panel">
        <div v-if="active" class="accessory-detail" role="region" aria-labelledby="accessory-title">
          <section class="accessory-detail-content">
            <div class="accessory-detail-top"><span>{{ selected.detail }}</span><button type="button" aria-label="Close settings" @click="closeDrawer">×</button></div>
            <h2 id="accessory-title" ref="title" tabindex="-1">{{ selected.name }}</h2>
            <template v-if="active === 'wide'">
              <p>The 16-pin FPC2 carries the right-side buttons. HML changes L1/R1 polarity; L2/R2 direction is set independently.</p>
              <div class="accessory-setting"><div class="help-label"><label for="accessory-ribbon-mode">Ribbon mode</label><HelpTip id="R05" /></div><select id="accessory-ribbon-mode" :value="ribbonMode" :disabled="!connected || disabled || !configInfo?.ribbon_mode_supported" @change="$emit('ribbon-mode', Number($event.target.value))"><option :value="0">Original</option><option :value="1">HML</option></select></div>
              <div class="accessory-switches" role="group" aria-label="Trigger inversion">
                <label v-for="trigger in triggers" :key="trigger.channel"><span>{{ trigger.label }} invert</span><input type="checkbox" role="switch" :aria-label="`${trigger.label} invert`" :checked="isInverted(trigger.channel)" :disabled="!connected || disabled || !directionSupported" @change="$emit('direction', { channel: trigger.channel, inverted: $event.target.checked })"></label>
              </div>
              <p class="accessory-note">Apply and Save below to store changes.</p>
              <button type="button" class="accessory-link" @click="$emit('buttons')">Open Buttons <span aria-hidden="true">↗</span></button>
            </template>
            <template v-else-if="active === 'six'">
              <p>FPC4 is reserved for optional accessories.</p>
              <label class="accessory-setting"><span>Accessory</span><select aria-label="6-pin accessory" :value="adcSource === 'external' && !adcForced ? 'adc' : oledEnabled ? 'oled' : 'none'" :disabled="!connected || disabled || !configInfo?.oled_supported" @change="selectScreenAccessory($event.target.value)"><option value="none">None</option><option value="oled">OLED</option><option v-if="!adcForced" value="adc" :disabled="!externalSupported">External ADC</option></select></label>
              <template v-if="configInfo?.oled_modes_supported">
                <label class="accessory-setting"><span>Display mode</span><select aria-label="OLED display mode" :value="oledEnabled && oledContent === 2 && walleMode ? 5 : oledEnabled ? oledContent + 1 : 0" :disabled="!connected || disabled" @change="selectOledMode(Number($event.target.value))"><option :value="0">Off</option><option :value="1">ProShock</option><option :value="5">Wallé Customs</option><option :value="2">Custom animation</option><option :value="3">Custom image</option><option :value="4">{{ configInfo?.oled_eyes_supported ? 'Devil eyes' : 'Button ripples' }}</option></select></label>
                <label class="accessory-setting"><span>Yellow area</span><select aria-label="OLED yellow area" :value="oledYellow" :disabled="!connected || disabled || !oledEnabled" @change="$emit('oled-yellow', Number($event.target.value))"><option :value="0">Status</option><option :value="1">{{ oledContent === 3 && configInfo?.oled_eye_behavior_supported ? 'Eyebrows' : 'Decorative bar' }}</option><option :value="2">Hidden</option></select></label>
                <template v-if="oledEnabled && oledYellow === 1 && oledContent !== 3">
                  <label class="accessory-setting"><span>Decoration style</span>
                    <select :value="stripStyle > 5 ? 0 : stripStyle" :disabled="disabled" @change="$emit('strip-style', Number($event.target.value))">
                      <option v-for="(name, index) in stripNames" :key="name" :value="index">{{ name }}</option>
                    </select>
                  </label>
                  <p v-if="!stripSupported" class="accessory-note">Preview only. Update firmware to apply a decoration style.</p>
                </template>
                <template v-if="oledContrastSupported">
                  <label class="accessory-setting"><span>OLED contrast</span><input aria-label="OLED contrast" type="range" min="0" max="255" step="1" :value="oledContrast" :disabled="!connected || disabled || !oledEnabled" @input="$emit('oled-contrast', Number($event.target.value))" /><output>{{ oledContrast }} / 255</output></label>
                  <p class="accessory-note">Lower contrast reduces brightness. Apply to preview; Save to keep after restart.</p>
                </template>
                <OledMediaPreview v-if="oledEnabled && (oledContent === 1 || oledContent === 2)" :key="walleMode ? 'walle' : oledContent" :walle="walleMode" :kind="oledContent" :disabled="!connected || disabled" :upload="oledUpload" @upload="$emit('oled-upload', $event)" @cancel="$emit('oled-cancel')">
                  <template #yellow><OledYellowPreview :style-id="stripStyle" :mode="oledYellow" :content="oledContent" :rate="pollrate" :bits="adcBits" :profile="configInfo?.active_profile ?? 0" /></template>
                </OledMediaPreview>
                <div v-else-if="oledEnabled" class="strip-preview"><OledYellowPreview :style-id="stripStyle" :mode="oledYellow" :content="oledContent" :rate="pollrate" :bits="adcBits" :profile="configInfo?.active_profile ?? 0" /></div>
                <p class="accessory-note">Status shows sampling rate, current Profile and ADC bit depth.</p>
                <template v-if="oledEnabled && oledContent === 3">
                  <template v-if="configInfo?.oled_eye_behavior_supported">
                    <label class="accessory-setting"><span>Eye behavior</span><select aria-label="OLED eye behavior" :value="oledAutomatic ? 1 : 0" :disabled="!connected || disabled" @change="$emit('oled-automatic', $event.target.value === '1')"><option :value="0">Right stick + L1/R1</option><option :value="1">Automatic</option></select></label>
                    <p v-if="oledAutomatic" class="accessory-note">Eyes look around and blink automatically. Controller input is ignored.</p>
                    <p v-else class="accessory-note">Both eyes follow the right stick. L1 blinks the left eye; R1 blinks the right eye. The left stick does not move the eyes.</p>
                    <p class="accessory-note">Choose Eyebrows in the yellow area for yellow brows and solid blue eyes with black pupils.</p>
                  </template>
                  <p v-else-if="configInfo?.oled_eyes_supported" class="accessory-note">Left stick moves the left eye; right stick moves the right eye. L1 blinks the left eye; R1 blinks the right eye.</p>
                  <p v-else class="accessory-note">Left and right button presses trigger ripples on their own side.</p>
                </template>
              </template>
              <label v-else-if="oledEnabled" class="accessory-setting"><span>Display content</span><select aria-label="OLED display content" disabled><option>ProShock animation</option></select></label>
              <p v-if="!configInfo?.oled_supported" class="accessory-note">Update firmware to enable OLED.</p>
              <p class="accessory-note">Apply and Save below to store changes.</p>
            </template>
            <template v-else-if="active === 'u18'">
              <label class="accessory-setting"><span>Accessory</span><select aria-label="Onboard expansion accessory" :value="adcSource === 'external' && !adcForced ? 'adc' : motion?.enabled ? 'motion' : 'none'" :disabled="!connected || disabled" @change="selectBoardExpansion($event.target.value)"><option value="none">None</option><option value="motion" :disabled="!motionSupported || !motion">Motion sensor</option><option v-if="!adcForced" value="adc" :disabled="!externalSupported">External ADC</option></select></label>
              <MotionSettings v-if="motionSupported && motion?.enabled" :model-value="motion" :supported="motionSupported" :disabled="!connected || disabled" :telemetry="motionTelemetry" :calibration="motionCalibration" @update:model-value="$emit('motion', $event)" @refresh="$emit('motion-refresh')" @calibrate="$emit('motion-calibrate')" @cancel="$emit('motion-cancel')" />
              <p v-else-if="!motionSupported" class="accessory-note">MPU-6050 requires firmware 0.5.3, build 2026100301 or newer.</p>
              <p v-else class="accessory-note">No onboard accessory is enabled.</p>
              <p class="accessory-note">Apply and Save below to store changes.</p>
            </template>
            <template v-else-if="active === 'daughter'">
              <p>FPC3 connects the expansion buttons. Configure their actions in Buttons.</p>
              <button type="button" class="accessory-link" @click="$emit('buttons')">Open Buttons <span aria-hidden="true">↗</span></button>
            </template>
            <template v-else>
              <p>K1–K8 are physical input pads on both sides of the board. Assign their actions in Buttons.</p>
              <button type="button" class="accessory-link" @click="$emit('buttons')">Open Buttons <span aria-hidden="true">↗</span></button>
            </template>
          </section>
        </div>
      </Transition>
    </div>
  </div>
</template>

<script setup>
import { computed, nextTick, ref } from "vue";
import OledYellowPreview from "../components/OledYellowPreview.vue";
import OledMediaPreview from "../components/OledMediaPreview.vue";
import MotionSettings from "../components/MotionSettings.vue";
import HelpTip from "../components/HelpTip.vue";

const props = defineProps({ adcSource: String, adcForced: Boolean, externalSupported: Boolean, pollrate: Number, adcBits: Number, ribbonMode: Number, calibration: Object, configInfo: Object, connected: Boolean, disabled: Boolean, motion: Object, motionSupported: Boolean, motionTelemetry: Object, motionCalibration: Object, oledUpload: Object, oledContrastSupported: Boolean, oledContrast: { type: Number, default: 255 }, oledAutomatic: Boolean, oledEnabled: Boolean, oledContent: { type: Number, default: 0 }, stripStyle: Number, stripSupported: Boolean, oledYellow: { type: Number, default: 0 } });
const emit = defineEmits(["adc-source", "strip-style", "oled-contrast", "oled-automatic", "oled-upload", "oled-cancel", "oled", "oled-content", "oled-yellow", "ribbon-mode", "direction", "buttons", "motion", "motion-refresh", "motion-calibrate", "motion-cancel"]);
const active = ref(null);
const walleMode = ref(false);
const title = ref(null);
let opener;
const interfaces = [
  { id: "six", number: "01", name: "Screen and Touchpad", detail: "FPC4", x: 63.13, y: 16.70 },
  { id: "daughter", number: "02", name: "Expansion buttons", detail: "FPC3", x: 85.47, y: 44.33 },
  { id: "u18", number: "03", name: "Onboard expansion", detail: "U18", x: 49.12, y: 69.22 },
  { id: "wide", number: "04", name: "16-pin ribbon", detail: "FPC2", x: 75.58, y: 16.70 },
  { id: "pads", number: "05", name: "Button pads", detail: "K1–K8", x: 7.58, y: 75.84 },
];
const selected = computed(() => interfaces.find(item => item.id === active.value) || interfaces[1]);
const directionSupported = computed(() => props.calibration?.calibration_version === 2);
const stripNames = ["Cycle all", "Cassini", "Jump gate", "Night express", "Double helix", "Lunar lander"];
const triggers = [{ channel: 4, label: "L2" }, { channel: 5, label: "R2" }];

/** @brief Route connector selection through the same ADC source draft. */
function selectScreenAccessory(value) {
  if (value === 'adc') {
    if (!props.adcForced && props.externalSupported) emit('adc-source', 'external');
    return;
  }
  if (!props.adcForced && props.adcSource === 'external') emit('adc-source', 'internal');
  emit('oled', value === 'oled');
}
/** @brief Keep Off reversible without discarding the last selected content. */
function selectOledMode(mode) {
  if (!props.connected || props.disabled || !props.configInfo?.oled_modes_supported || !Number.isInteger(mode) || mode < 0 || mode > 5) return;
  walleMode.value = mode === 5;
  if (mode) emit("oled-content", mode === 5 ? 2 : mode - 1);
  if (mode === 4 && props.configInfo?.oled_eye_behavior_supported) emit("oled-yellow", 1);
  emit("oled", mode !== 0);
}

/** @brief Select the supported onboard module while retaining its filter draft. */
function selectBoardExpansion(value) {
  if (value === 'adc') {
    if (!props.adcForced && props.externalSupported) emit('adc-source', 'external');
    return;
  }
  if (!props.adcForced && props.adcSource === 'external') emit('adc-source', 'internal');
  if (!props.connected || props.disabled || !props.motionSupported || !props.motion) return;
  if (!["none", "motion"].includes(value)) return;
  emit("motion", { ...props.motion, enabled: value === "motion" ? 1 : 0 });
}

/** @brief Open the selected settings and focus their heading. */
async function selectItem(id, event) {
  if (active.value === id) return closeDrawer();
  opener = event.currentTarget;
  active.value = id;
  await nextTick();
  title.value?.focus({ preventScroll: true });
}

/** @brief Return focus to the connector that opened the drawer. */
function closeDrawer() {
  active.value = null;
  opener?.focus();
}

/** @brief Read the draft trigger sign from calibration V2. */
function isInverted(channel) {
  return directionSupported.value && !!(props.calibration.direction_mask & (1 << channel));
}
</script>

<style scoped>
:global(.app-shell > div:has(> .accessory-page)) { display: flex; flex-direction: column; height: 100dvh; overflow: hidden; padding-bottom: 0; }
:global(.app-shell > div:has(> .accessory-page) > .configurator-apply-footer) { position: static; flex: none; }
.accessory-page { display: flex; flex-direction: column; flex: 1; min-height: 0; padding-block: 0 8px; }
.accessory-selector { flex: none; display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 1px; overflow: hidden; border: 1px solid var(--border); border-radius: 10px 10px 0 0; background: var(--border); }
.accessory-selector button { display: grid; grid-template-columns: 24px minmax(0, 1fr); grid-template-rows: auto auto; align-content: center; justify-content: start; gap: 2px 8px; min-height: 67px; padding: 11px 14px; border: 0; border-radius: 0; background: var(--surface-1); text-align: left; }
.accessory-selector button.active { background: var(--selected-background, #1a2a35); box-shadow: inset 0 -2px 0 var(--accent); }
.accessory-selector button > span { grid-row: 1 / 3; align-self: center; color: var(--accent); font: 10px var(--font-mono); }
.accessory-selector strong { overflow: hidden; color: var(--text); font-size: 11px; text-overflow: ellipsis; white-space: nowrap; }
.accessory-selector small { color: var(--muted); font: 10px var(--font-mono); }
.accessory-stage { min-height: 0; flex: 1; display: grid; position: relative; overflow: hidden; border: 1px solid var(--border); border-radius: 0 0 10px 10px; background: var(--bg-device); }
.board-area { width: 100%; min-height: 0; display: grid; place-items: center; transition: width .35s ease; }
.expanded .board-area { width: 42%; }
.board-image { position: relative; width: min(88%, 740px, 85vh); }
.board-image img { display: block; width: 100%; }
.board-pin { position: absolute; transform: translate(-50%, -50%); display: grid; place-items: center; width: 32px; height: 32px; min-height: 0; padding: 0; border-radius: 50%; border: 1px solid var(--accent); background: var(--surface-1); color: var(--accent); font: bold 11px var(--font-mono); }
.board-pin[aria-pressed=true] { background: var(--accent); color: #101720; z-index: 1; }
.accessory-detail { box-sizing: border-box; position: absolute; inset: 0 0 0 auto; width: 58%; min-height: 0; overflow: auto; overscroll-behavior: contain; padding: clamp(18px, 3vw, 40px); border-left: 1px solid var(--border); background: var(--panel-background, #141e28); }
.accessory-detail-content { container: accessory-content / inline-size; }
.strip-preview { max-width: 384px; margin-top: 18px; }
.accessory-detail-top button { font-size: 20px; }
.accessory-detail-top { display: flex; justify-content: space-between; color: var(--accent); font: 10px var(--font-mono); letter-spacing: .08em; }
.accessory-detail h2 { margin: 25px 0 10px; font-size: 24px; line-height: 1.16; letter-spacing: -.04em; }
.accessory-detail p { margin-bottom: 22px; color: var(--secondary); font-size: 12px; line-height: 1.65; }
.accessory-setting { display: grid; gap: 9px; margin: 18px 0 0; color: var(--text); font-size: 11px; }
.accessory-setting select { width: 100%; }
.accessory-switches { display: grid; gap: 8px; margin-top: 14px; }
.accessory-switches label { display: flex; align-items: center; justify-content: space-between; padding: 9px 10px; border: 1px solid var(--border); border-radius: 6px; font-size: 11px; }
.accessory-switches input { width: 17px; height: 17px; min-height: 0; margin: 0; accent-color: var(--accent); }
.accessory-note { margin: 15px 0 0 !important; color: var(--muted) !important; font-size: 10px !important; }
.accessory-link { width: 100%; justify-content: space-between; margin-top: 22px; color: var(--accent); font-size: 11px; }
.accessory-panel-enter-active, .accessory-panel-leave-active { transition: transform .35s ease; }
.accessory-panel-enter-from, .accessory-panel-leave-to { transform: translateX(100%); }
@media (max-width: 800px) {
  .accessory-stage.expanded { grid-template-rows: auto minmax(0, 1fr); }
  .board-area, .expanded .board-area { height: auto; width: 100%; padding: 20px 0; }
  .expanded .board-image { max-width: min(340px, 34dvh); }
  .accessory-detail { position: relative; width: 100%; border: 0; border-top: 1px solid var(--border); }
  .accessory-selector { grid-template-columns: repeat(5,minmax(114px,1fr)); overflow-x: auto; }
}
@media (prefers-reduced-motion: reduce) { .board-area, .accessory-panel-enter-active, .accessory-panel-leave-active { transition: none; } }
</style>
