<template>
  <div class="page home-page">
    <div v-if="!connected" class="empty-state">
      <div class="home-controller-icon" aria-hidden="true" v-html="controllerIcon"></div>
      <h1>Connect your ProShock controller</h1>
      <p>Connect directly to the controller's always-available WebHID interface. The game controller stays enumerated while you edit.</p>
      <button type="button" class="primary" :disabled="busy" @click="$emit('connect')">Connect device</button>
    </div>
    <template v-else>
      <ProfileStrip
        :profiles="profiles"
        :active="configInfo?.active_profile"
        :boot="configInfo?.boot_profile"
        :selected="selectedProfile"
        :disabled="busy || profileSwitchBlocked"
        @select="$emit('switch-profile', $event)"
        @rename="(index, name) => $emit('rename', index, name)"
      />
      <div class="home-stage">
        <InputViewer
          :raw="raw"
          :snapshot="snapshot"
          :calibration="calibration"
          :axis-invert="configInfo?.axis_invert"
          mode="large"
        />
        <AxisTable :raw="raw" :snapshot="snapshot" />
      </div>
      <section class="telemetry-band">
        <div><span>Configured report rate</span><strong>{{ formatPollRate(configInfo?.pollrate_hz) }}</strong></div>
        <div><span>Measured report rate</span><strong class="unsupported">Not supported by firmware</strong></div>
        <div><span>Raw ADC range</span><strong>0–{{ ADC_MAX }}</strong></div>
        <div><span>Config state</span><strong>{{ stateLabel }}</strong></div>
        <div><span>ADC</span><strong>{{ snapshot?.adc_running ? "Running" : "—" }}</strong></div>
      </section>
    </template>
  </div>
</template>

<script setup>
import InputViewer from "../components/InputViewer.vue";
import AxisTable from "../components/AxisTable.vue";
import { ADC_MAX } from "../protocol.js";
import { formatPollRate } from "../poll-rate.js";
import ProfileStrip from "../components/ProfileStrip.vue";
import controllerIconSource from "../assets/dualshock-4-layout.svg?raw";

const controllerIcon = controllerIconSource.replace(
  "<svg",
  '<svg viewBox="0 0 600 400" preserveAspectRatio="xMidYMid meet"',
);

defineProps({
  connected: Boolean, busy: Boolean, profileSwitchBlocked: Boolean,
  profiles: Array, configInfo: Object,
  selectedProfile: Number, raw: Object, snapshot: Object, calibration: Object,
  stateLabel: String,
});
defineEmits(["connect", "switch-profile", "rename"]);
</script>
