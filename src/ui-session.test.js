import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import * as Vue from 'vue';
import { parse } from '@vue/compiler-sfc';

// Exercise the actual App handlers with transport and lifecycle boundaries stubbed.
const { descriptor } = parse(fs.readFileSync(new URL('./App.vue', import.meta.url), 'utf8'));
const imports = {};
for (const match of descriptor.scriptSetup.content.matchAll(/import\s+\{([^}]+)\}\s+from\s+"([^"]+)";/g)) {
  const module = match[2] === 'vue' ? Vue : await import(new URL(match[2], import.meta.url));
  for (const name of match[1].split(',').map(v => v.trim()).filter(Boolean)) imports[name] = module[name];
}
const source = descriptor.scriptSetup.content.replace(/import\s+[\s\S]*?\s+from\s+"[^"]+";/g, '').replace('import.meta.env.MODE', '"production"');
/** @brief Run application state without a DOM or physical controller. */
function harness({ timers = [], storage = new Map() } = {}) {
  const device = { productName: 'Test controller', opened: true };
  class FakeClient {
    device = device;
    get connected() { return this.device?.opened; }
    async connect() { return this.device; }
    async sendCommand() { return {status:2,payload:new Uint8Array()}; }
    async close() { this.device = null; }
  }
  const context = vm.createContext({
    AbortController, ...imports, WebHidClient: FakeClient, onMounted: () => {}, onUnmounted: () => {},
    window: { isSecureContext: true, localStorage: { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) }, setTimeout: callback => {
      timers.push(callback);
      return 1;
    }, clearInterval() {}, clearTimeout() {}, setInterval: () => 1 },
    location: { protocol: 'http:', hash: '' }, history: { replaceState() {} }, document: { activeElement: null }, navigator: {},
  });
  vm.runInContext(source + `
    profileDraft.value = createFallbackProfile();
    calibrationDraft.value = clone(defaultCalibration);
    profileBackup.value = clone(profileDraft.value);
    calibrationBackup.value = clone(calibrationDraft.value);
    startSnapshotPolling = () => {};
    calibrationSafetyAcknowledged.value = true;
  `, context);
  return code => vm.runInContext(code, context);
}

test('ribbon mode applies a global flag, preserves other flags and leaves profiles/calibration alone', async () => {
  const run = harness();
  run('connected.value = true; page.value = "configurator"; configInfo.value = {boot_profile:0, feature_flags:0x80000000, ribbon_mode_supported:true}; let originalProfile = JSON.stringify(profileDraft.value); let originalCalibration = JSON.stringify(calibrationDraft.value); let sentFlags; command = async (id,payload) => {sentFlags = new DataView(payload.buffer).getUint32(8,true); const info = new Uint8Array(56); new DataView(info.buffer).setUint32(24,sentFlags,true); info[55] = 1; return {payload:info}}; pollAnalogSnapshot = async () => {}; setRibbonMode(1)');
  assert.equal(run('globalChanged.value'), true);
  assert.equal(run('canApply.value'), true);
  await run('applyDraft()');
  assert.equal(run('sentFlags'), 0x80000001);
  assert.equal(run('globalChanged.value'), false);
  assert.equal(run('JSON.stringify(profileDraft.value) === originalProfile'), true);
  assert.equal(run('JSON.stringify(calibrationDraft.value) === originalCalibration'), true);
  run('setRibbonMode(0)');
  assert.equal(run('draftFeatureFlags.value'), 0x80000000);
  run('restoreLocalBaselines()');
  assert.equal(run('ribbonMode.value'), 1);
});

test('ribbon mode rejects unsupported firmware and keeps later edits during Apply', async () => {
  const run = harness();
  run('connected.value = true; page.value = "configurator"; configInfo.value = {boot_profile:0, feature_flags:0}; setRibbonMode(1)');
  assert.equal(run('ribbonMode.value'), 0);
  run('configInfo.value.ribbon_mode_supported = true; setRibbonMode(1); let finish; command = () => new Promise(resolve => {finish = resolve}); pollAnalogSnapshot = async () => {}');
  const applying = run('applyDraft()');
  run('ribbonMode.value = 0; const info = new Uint8Array(56); new DataView(info.buffer).setUint32(24,1,true); info[55] = 1; finish({payload:info})');
  await applying;
  assert.equal(run('ribbonMode.value'), 0);
  assert.equal(run('globalChanged.value'), true);
  run('captureSavedBaselines()');
  assert.equal(run('savedGlobalBaseline.value.feature_flags'), 1);
});

test('hardware direction edits are global calibration drafts and preserve profile and ADC data', () => {
  const run = harness();
  run('connected.value = true; page.value = "configurator"; latestRaw.value = {adc:[100,200,300,400,3900,100]}; let originalProfile = JSON.stringify(profileDraft.value); let originalAxis = JSON.stringify(calibrationDraft.value.axis); setAnalogDirection({channel:0,inverted:true}); setAnalogDirection({channel:4,inverted:true})');
  assert.equal(run('calibrationDraft.value.direction_mask'), 17);
  assert.equal(run('JSON.stringify(profileDraft.value) === originalProfile'), true);
  assert.equal(run('JSON.stringify(calibrationDraft.value.axis) === originalAxis'), true);
  assert.equal(run('latestRaw.value.adc[0]'), 100);
  assert.equal(run('calibrationDraft.value.trigger[0].raw_released'), 4085);
  assert.equal(run('draftAxisInvert.value[0]'), true);
  assert.equal(run('calibrationChanged.value'), true);
  assert.equal(run('profileChanged.value'), false);
  assert.equal(run('canApply.value'), true);
  run('busy.value = true; setAnalogDirection({channel:0,inverted:false})');
  assert.equal(run('calibrationDraft.value.direction_mask'), 17);
});

test('ADC depth Apply preserves other flags and calibration, and later edits remain drafts', async () => {
  const run = harness();
  run(`connected.value = true; configInfo.value = {boot_profile:0, feature_flags:0x80000001, adc_depth_supported:true}; ribbonMode.value = 1;
    const physicalBefore = JSON.stringify(calibrationDraft.value);
    setAdcBits(14); let submittedFlags; let finish;
    command = (id,payload) => {submittedFlags = new DataView(payload.buffer).getUint32(8,true); return new Promise(resolve => {finish=resolve})};
    pollAnalogSnapshot = async () => {};`);
  assert.equal(run('canApply.value'), true);
  const applying = run('applyDraft()');
  run(`adcBits.value = 10; const payload = new Uint8Array(56); new DataView(payload.buffer).setUint32(24,submittedFlags,true); payload[55] = 3; finish({payload})`);
  await applying;
  assert.equal(run('submittedFlags'), 0x80000007);
  assert.equal(run('configInfo.value.adc_bits'), 14);
  assert.equal(run('adcBits.value'), 10);
  assert.equal(run('globalChanged.value'), true);
  assert.equal(run('JSON.stringify(calibrationDraft.value) === physicalBefore'), true);
  run('captureSavedBaselines(); restoreLocalBaselines()');
  assert.equal(run('savedGlobalBaseline.value.feature_flags'), 0x80000007);
  assert.equal(run('adcBits.value'), 14);
  assert.equal(run('globalChanged.value'), false);
});

test('ADC depth rejects unavailable modes and preserves legacy unknown bits', () => {
  const run = harness();
  run('connected.value = true; configInfo.value = {boot_profile:0,feature_flags:0x80000006}; setAdcBits(8)');
  assert.equal(run('adcBits.value'), 12);
  assert.equal(run('draftFeatureFlags.value'), 0x80000006);
  run('configInfo.value.adc_depth_supported=true; setAdcBits(16); setAdcBits(18)');
  assert.equal(run('adcBits.value'), 12);
  run('setAdcBits(8)');
  assert.equal(run('adcBits.value'), 8);
  run('busy.value=true; setAdcBits(14)');
  assert.equal(run('adcBits.value'), 8);
});

test('ADC depth follows Apply then Save and reloads the applied baseline', async () => {
  const run = harness();
  run(`connected.value = true; configInfo.value={boot_profile:0,feature_flags:0,dirty:false,adc_depth_supported:true};
    let storedFlags=0; let dirty=0;
    command = async (id,payload) => {
      if(id === COMMAND.SET_GLOBAL_CONFIG) {storedFlags=new DataView(payload.buffer).getUint32(8,true);dirty=1;}
      if(id === COMMAND.SAVE_CONFIG) {dirty=0;return {payload:new Uint8Array(16)}}
      const info=new Uint8Array(56); info[7]=dirty; info[55]=3; new DataView(info.buffer).setUint32(24,storedFlags,true); return {payload:info};
    };
    pollAnalogSnapshot=async () => {}; setAdcBits(14);`);
  assert.equal(run('canSave.value'), false);
  assert.equal(await run('applyDraft()'), true);
  assert.equal(run('canSave.value'), true);
  assert.equal(await run('saveConfig()'), true);
  assert.equal(run('savedGlobalBaseline.value.feature_flags'), 6);
  assert.equal(run('configInfo.value.adc_bits'), 14);
  assert.equal(run('canSave.value'), false);
  run('setAdcBits(8); restoreLocalBaselines()');
  assert.equal(run('adcBits.value'), 14);
});

test('automatic calibration cannot capture with unapplied directions', async () => {
  const run = harness();
  run('connected.value = true; page.value = "configurator"; setAnalogDirection({channel:1,inverted:true}); page.value = "calibration"; calibrationSection.value = "automatic"; wizardStep.value = "neutral"; let captures = 0; loadAllProfiles = async () => {captures++; return []}; startCenterCapture = async () => {captures++}');
  await run('wizardPrimary()');
  assert.equal(run('captures'), 0);
  assert.match(run('wizardError.value'), /Apply hardware directions/);
  run('calibrationBackup.value = clone(calibrationDraft.value)');
  await run('wizardPrimary()');
  assert.equal(run('captures'), 2);
});

test('quick calibration starts and captures its center window through the actual App handlers', async () => {
  const timers = [];
  const run = harness({ timers });
  run(`connected.value = true; page.value = "calibration"; wizardStep.value = "neutral";
    loadAllProfiles = async () => Array.from({length:4}, () => clone(profileBackup.value));
    let rawSequence = 0;
    getRaw = async () => ({sequence:++rawSequence, adc:[2048,2050,2046,2044,200,200], buttons:0});`);
  await run('wizardPrimary()');
  assert.equal(run('wizardError.value'), '');
  assert.equal(run('centerCaptureActive.value'), true);
  assert.equal(run('centerCaptureStatus.value.completed'), 0);
  // Five settling samples, then sixteen unique samples at rest.
  for (let sample = 0; sample < 21; sample += 1) {
    assert.equal(timers.length, 1);
    await timers.shift()();
    assert.equal(run('wizardError.value'), '');
  }
  assert.equal(run('wizardStep.value'), 'sticks-range');
  assert.equal(run('centerCaptureActive.value'), false);
  assert.equal(run('rangeCaptureActive.value'), true);
  assert.equal(run('centerCaptureStatus.value.completed'), 1);
  assert.deepEqual(Array.from(run('neutralResult.value.axes.map(axis => axis.center)')), [2048,2050,2046,2044]);
  run('stopRangeTimer()');
});

test('failed center startup clears the listening state and permits retry in both modes', async () => {
  for (const mode of ['quick', 'standard']) {
    const run = harness();
    run(`connected.value = true; wizardStep.value = "neutral";
      calibrationMode.value = "${mode}";
      loadAllProfiles = async () => Array.from({length:4}, () => clone(profileBackup.value));
      const originalSyncStatus = syncCenterCaptureStatus;
      syncCenterCaptureStatus = () => {throw new Error("Center startup failed")};`);
    await run('wizardPrimary()');
    assert.equal(run('wizardError.value'), 'Center startup failed');
    assert.equal(run('centerCaptureActive.value'), false);
    assert.equal(run('centerCaptureStatus.value.phase'), 'idle');
    assert.equal(run('centerReturnCapture'), null);
    run('syncCenterCaptureStatus = originalSyncStatus');
    await run('wizardPrimary()');
    assert.equal(run('wizardError.value'), '');
    assert.equal(run('centerCaptureActive.value'), true);
    assert.equal(run('centerCaptureStatus.value.mode'), mode);
    assert.equal(run('centerCaptureStatus.value.completed'), 0);
    run('stopCenterTimer()');
  }
});

test('calibration write uses the connected payload version and carries direction once', async () => {
  const run = harness();
  run('let submittedVersion; let submittedBytes; writeChunked = async (begin,set,commit,bytes,version) => {submittedVersion = version[0]; submittedBytes = bytes; return {payload:new Uint8Array(56)}}');
  run('setAnalogDirection({channel:3,inverted:true}); setAnalogDirection({channel:5,inverted:true})');
  await run('writeCalibration()');
  assert.equal(run('submittedVersion'), 2);
  assert.equal(run('submittedBytes[108]'), 40);
  assert.equal(run('calibrationBackup.value.direction_mask'), 40);
  assert.equal(run('calibrationChanged.value'), false);
  run('calibrationDraft.value.calibration_version = 1; calibrationDraft.value.direction_mask = 0; calibrationDraft.value.trigger[1] = clone(defaultCalibration.trigger[1]); calibrationDraft.value.raw[108] = 0x5a');
  await run('writeCalibration()');
  assert.equal(run('submittedVersion'), 1);
  assert.equal(run('submittedBytes[108]'), 0x5a);
  assert.equal(run('calibrationBackup.value.calibration_version'), 1);
});

test('failed initial configuration load never opens the connection gate', async () => {
  const run = harness();
  run('page.value = "configurator"; refreshAll = async () => false');
  await run('connectFlow()');
  assert.equal(run('connected.value'), false);
  assert.equal(run('connectionBlocked.value'), true);
  assert.match(run('connectionError.value'), /Could not load/);
});

test('connection stays gated until asynchronous initialization completes', async () => {
  const run = harness();
  run('page.value = "configurator"; let resolveLoad; refreshAll = () => new Promise(resolve => { resolveLoad = resolve; })');
  const pending = run('connectFlow()');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(run('connected.value'), false);
  assert.equal(run('connectionBlocked.value'), true);
  run('resolveLoad(true)');
  await pending;
  assert.equal(run('connected.value'), true);
  assert.equal(run('connectionBlocked.value'), false);
});

test('manual bounds enable shared Apply, invalid endpoints block it, wizard owns its own actions', () => {
  const run = harness();
  run('connected.value = true; page.value = "calibration"; calibrationSection.value = "manual"; setCalibrationBound({kind:"axis",index:0,field:"raw_min",value:10})');
  assert.equal(run('canApply.value'), true);
  assert.equal(run('settingsActionState.value.disabled'), false);
  run('setCalibrationBound({kind:"trigger",index:0,field:"raw_released",value:NaN})');
  assert.equal(run('canApply.value'), false);
  run('calibrationDraft.value = clone(defaultCalibration); calibrationSection.value = "automatic"; wizardStep.value = "sticks-range"; profileDraft.value.pollrate_hz = 8000');
  assert.equal(run('canApply.value'), false);
  assert.equal(run('settingsActionState.value.disabled'), true);
});

test('shared settings action is blocked during save; a second Save cannot start', async () => {
  const run = harness();
  run('connected.value = true; configInfo.value = {dirty:true, boot_profile:0}; let releaseCommand; let commands = 0; command = () => {commands++; return new Promise(resolve => {releaseCommand = resolve})}');
  const saving = run('saveConfig()');
  assert.equal(run('canSave.value'), false);
  assert.equal(run('settingsActionState.value.disabled'), true);
  assert.equal(await run('saveConfig()'), false);
  assert.equal(run('commands'), 1);
  // Simulate an error from the first command to finish the pending operation.
  run('releaseCommand({payload:null})');
  await saving;
  assert.equal(run('saveInProgress.value'), false);
});

test('manual centers accept edits and enforce the 128 ADC boundary on both sides', () => {
  const run = harness();
  run('connected.value = true; page.value = "calibration"; calibrationSection.value = "manual"; setCalibrationBound({kind:"axis",index:0,field:"raw_min",value:0}); setCalibrationBound({kind:"axis",index:0,field:"raw_max",value:4095})');
  for (const [center, valid] of [[127, false], [128, true], [3967, true], [3968, false], [NaN, false]]) {
    run(`setCalibrationBound({kind:"axis",index:0,field:"raw_center",value:${center}})`);
    assert.equal(run('calibrationDraft.value.axis[0].raw_center'), center);
    assert.equal(run('canApply.value'), valid);
  }
});

test('shape edits during Apply survive and remain unapplied', async () => {
  const run = harness();
  run(`connected.value = true; configInfo.value = {dirty:false,boot_profile:0};
    setStickShape({stickIndex:0,sector:0,scaleQ15:28000});
    let releaseProfile; let submittedProfile;
    writeProfileValue = value => { submittedProfile = clone(value); return new Promise(resolve => {releaseProfile = resolve;}); };
    pollAnalogSnapshot = async () => {};`);
  const applying = run('applyDraft()');
  run('setStickShape({stickIndex:0,sector:0,scaleQ15:24000}); releaseProfile(submittedProfile)');
  await applying;
  assert.equal(run('profileDraft.value.stick_shape[0].scale_q15[0]'), 24000);
  assert.equal(run('profileBackup.value.stick_shape[0].scale_q15[0]'), 28000);
  assert.equal(run('profileChanged.value'), true);
});

test('physical calibration edits during a write survive and remain unapplied', async () => {
  const run = harness();
  run(`let releaseCalibration; let submittedCalibration;
    writeCalibrationValue = value => {submittedCalibration = clone(value); return new Promise(resolve => {releaseCalibration = resolve;});};
    calibrationDraft.value.stick[0].radius_q15[0] = 30000;`);
  const writing = run('writeCalibration()');
  run('calibrationDraft.value.stick[0].radius_q15[0] = 29000; releaseCalibration(submittedCalibration)');
  await writing;
  assert.equal(run('calibrationDraft.value.stick[0].radius_q15[0]'), 29000);
  assert.equal(run('calibrationBackup.value.stick[0].radius_q15[0]'), 30000);
  assert.equal(run('calibrationChanged.value'), true);
});

test('shape edits during Save remain drafts and do not enter the saved baseline', async () => {
  const run = harness();
  run(`connected.value = true; configInfo.value = {dirty:true,boot_profile:0};
    profileDraft.value.stick_shape[0].scale_q15[0] = 28000;
    profileBackup.value = clone(profileDraft.value);
    let releaseSave;
    command = id => id === COMMAND.SAVE_CONFIG
      ? new Promise(resolve => {releaseSave = resolve;})
      : Promise.resolve({payload:new Uint8Array(56)});`);
  const saving = run('saveConfig()');
  run('setStickShape({stickIndex:0,sector:0,scaleQ15:24000}); releaseSave({payload:new Uint8Array(16)})');
  assert.equal(await saving, true);
  assert.equal(run('profileDraft.value.stick_shape[0].scale_q15[0]'), 24000);
  assert.equal(run('savedProfileBaseline.value.stick_shape[0].scale_q15[0]'), 28000);
  assert.equal(run('profileChanged.value'), true);
});

test('normal shape Apply serializes the submitted sectors and clears the draft', async () => {
  const run = harness();
  run(`connected.value = true;
    setStickShape({stickIndex:0,sector:0,scaleQ15:28000});
    let transmitted;
    writeChunked = async (begin, set, commit, bytes) => {
      transmitted = new Uint8Array(bytes);
      const payload = new Uint8Array(56); payload[7] = 1;
      return {payload};
    };`);
  await run('writeProfile()');
  assert.equal(run('parseProfile(transmitted, 0).stick_shape[0].scale_q15[0]'), 28000);
  assert.equal(run('profileDraft.value.stick_shape[0].scale_q15[0]'), 28000);
  assert.equal(run('profileChanged.value'), false);
  assert.equal(run('canSave.value'), true);
});

test('shape edits during color Apply are not marked as applied', async () => {
  const run = harness();
  run(`profileDraft.value.color_rgb = [10,20,30];
    let releaseColor;
    command = () => new Promise(resolve => {releaseColor = resolve;});`);
  const applying = run('writeProfileColor()');
  run(`setStickShape({stickIndex:0,sector:0,scaleQ15:24000});
    const payload = new Uint8Array(56); payload[7] = 1; releaseColor({payload});`);
  await applying;
  assert.equal(run('profileDraft.value.stick_shape[0].scale_q15[0]'), 24000);
  assert.equal(run('profileBackup.value.stick_shape[0].scale_q15[0]'), 32768);
  assert.equal(run('profileBackup.value.color_rgb.join(",")'), '10,20,30');
  assert.equal(run('profileChanged.value'), true);
});


test('header and footer follow draft, applied, edited-again and saved states', () => {
  const run = harness();
  run('connected.value = true; page.value = "configurator"; configInfo.value = {dirty:false,boot_profile:0}; setStickShape({stickIndex:0,sector:0,scaleQ15:28000})');
  assert.equal(run('settingsFooterVisible.value'), true);
  assert.equal(run('settingsActionState.value === headerState.value'), true);
  assert.equal(run('settingsActionState.value.action'), 'apply');
  run('profileBackup.value = clone(profileDraft.value); configInfo.value.dirty = true');
  assert.equal(run('settingsActionState.value.action'), 'save');
  assert.equal(run('canSave.value'), true);
  run('setStickShape({stickIndex:0,sector:1,scaleQ15:28000})');
  assert.equal(run('settingsActionState.value.action'), 'apply');
  assert.equal(run('canSave.value'), false);
  run('profileBackup.value = clone(profileDraft.value); configInfo.value.dirty = false');
  assert.equal(run('settingsActionState.value.label'), 'Saved');
  assert.equal(run('settingsActionState.value.disabled'), true);
  run('page.value = "home"');
  assert.equal(run('settingsFooterVisible.value'), true);
  run('page.value = "diagnostics"');
  assert.equal(run('settingsFooterVisible.value'), true);
  run('page.value = "firmware"');
  assert.equal(run('settingsFooterVisible.value'), true);
  run('iapMode.value = true');
  assert.equal(run('settingsFooterVisible.value'), false);
  run('iapMode.value = false');
  run('page.value = "calibration"; calibrationSection.value = "automatic"; calibrationDraft.value.axis[0].raw_min = 10; configInfo.value.dirty = true');
  assert.equal(run('headerState.value.action'), null);
  assert.equal(run('canSave.value'), false);
  run('calibrationSection.value = "manual"');
  assert.equal(run('settingsFooterVisible.value'), true);
  assert.equal(run('settingsActionState.value.action'), 'apply');
  run('connected.value = false');
  assert.equal(run('headerState.value.action'), 'connect');
  assert.equal(run('settingsActionState.value.action'), null);
  assert.equal(run('settingsActionState.value.disabled'), true);
});


test('automatic calibration Apply verifies runtime and profiles before footer Save, without duplicate writes', async () => {
  const run = harness();
  run(`connected.value = true; page.value = "calibration"; wizardStep.value = "validate-calibration";
    configInfo.value = {dirty:false,boot_profile:0,feature_flags:0};
    calibrationDraft.value.axis[0].raw_min = 10;
    calibrationProfileGuard.value = profileResponseSignature([profileBackup.value]);
    loadAllProfiles = async () => [profileBackup.value];
    let reads = 0; readAnalogSnapshot = async () => ({runtime_generation:++reads, adc_running:true});
    let finishWrite; let writes = 0;
    writeCalibrationValue = value => {writes++; return new Promise(resolve => {finishWrite = () => {configInfo.value.dirty=true; resolve(clone(value))}})};
    command = async id => ({payload: new Uint8Array(id === COMMAND.SAVE_CONFIG ? 16 : 56)});`);
  assert.equal(run('settingsFooterVisible.value'), false);
  assert.equal(run('automaticCalibrationPage.value'), true);
  const applying = run('wizardPrimary()');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(run('wizardActionInProgress.value'), true);
  await run('wizardPrimary()');
  assert.equal(run('writes'), 1);
  assert.equal(run('wizardStep.value'), 'validate-calibration');
  run('finishWrite()');
  await applying;
  assert.equal(run('wizardActionInProgress.value'), false);
  assert.equal(run('wizardError.value'), '');
  assert.equal(run('wizardStep.value'), 'save');
  assert.equal(run('calibrationChanged.value'), false);
  await run('wizardPrimary()');
  assert.equal(run('wizardStep.value'), 'complete');
  assert.equal(run('configInfo.value.dirty'), 0);
  await run('wizardPrimary()');
  assert.equal(run('writes'), 1);
});


test('first calibration waits for hardware warning and opt-out persists without duplicating capture', async () => {
  const storage = new Map();
  const run = harness({ storage });
  run(`connected.value = true; page.value = "calibration"; calibrationSection.value = "automatic";
    calibrationSafetyAcknowledged.value = false; let captures = 0;
    loadAllProfiles = async () => [];
    startCenterCapture = async () => {captures++};`);
  await run('wizardPrimary()');
  assert.equal(run('calibrationSafetyOpen.value'), true);
  assert.equal(run('captures'), 0);
  await run('wizardPrimary()');
  assert.equal(run('captures'), 0);
  run('closeCalibrationSafety()');
  assert.equal(run('calibrationSafetyOpen.value'), false);
  await run('wizardPrimary()');
  assert.equal(run('calibrationSafetyOpen.value'), true);
  run('performGo("home")');
  assert.equal(run('calibrationSafetyOpen.value'), false);
  run('performGo("calibration", "automatic")');
  await run('wizardPrimary()');
  assert.equal(run('calibrationSafetyOpen.value'), true);
  await run('confirmCalibrationSafety(true)');
  assert.equal(run('captures'), 1);
  assert.equal(run('calibrationSafetyOpen.value'), false);
  assert.equal(storage.get('proshock.calibrationSafety.dismissed.v1'), '1');
  run('calibrationSafetyAcknowledged.value = false');
  await run('wizardPrimary()');
  assert.equal(run('calibrationSafetyOpen.value'), false);
  assert.equal(run('captures'), 2);
});

test('Diagnostics opens Device Info while an explicit monitor link still works', () => {
  const run = harness();
  run('connected.value = true; page.value = "home"; requestPageNavigation("diagnostics")');
  assert.equal(run('diagnosticsSection.value'), 'device');
  assert.equal(run('currentRouteHash'), '#/diagnostics/device');
  run('requestGo("diagnostics", "input")');
  assert.equal(run('diagnosticsSection.value'), 'input');
  run('requestPageNavigation("home"); requestPageNavigation("diagnostics")');
  assert.equal(run('diagnosticsSection.value'), 'device');
  assert.equal(run('parseRouteHash("#/diagnostics").section'), 'device');
  assert.equal(run('parseRouteHash("#/diagnostics/input").section'), 'input');
});

test('old Advanced, shape and RC links retain the stick section and slot', async () => {
  const run = harness();
  await run('performParsedRoute(parseRouteHash("#/configurator/slot/3/advanced"))');
  assert.equal(run('configuratorSection.value'), 'shape');
  assert.equal(run('currentRouteHash'), '#/configurator/slot/3/shape');
  assert.equal(run('parseRouteHash(currentRouteHash).section'), 'shape');
  await run('performParsedRoute(parseRouteHash("#/configurator/slot/3/rc"))');
  assert.equal(run('configuratorSection.value'), 'rc');
  assert.equal(run('currentRouteHash'), '#/configurator/slot/3/rc');
});

test('Accessory Center has its own route and links to the current Profile buttons', () => {
  const run = harness();
  run('page.value = "home"; requestPageNavigation("accessories")');
  assert.equal(run('currentRouteHash'), '#/accessories');
  assert.equal(run('parseRouteHash("#/accessories").page'), 'accessories');
  run('requestGo("configurator", "buttons")');
  assert.equal(run('configuratorSection.value'), 'buttons');
  assert.equal(run('currentRouteHash'), '#/configurator/slot/1/buttons');
});

test('optional build query reads new firmware and tolerates the legacy BAD_COMMAND response', async () => {
  const run = harness();
  run(`scheduler.enqueue = operation => operation();
    client.sendCommand = async () => ({status:2, payload:new Uint8Array()});`);
  assert.equal(await run('readFirmwareBuildVersion()'), null);
  run(`client.sendCommand = async () => {
    const payload = new Uint8Array(4);
    new DataView(payload.buffer).setUint32(0, 2026093001, true);
    return {status:0, payload};
  }`);
  assert.equal(await run('readFirmwareBuildVersion()'), 2026093001);
});

test('motion Apply preserves later edits, verifies RAM and joins shared Save ownership', async () => {
  const run = harness();
  run(`connected.value = true; firmwareBuildVersion.value = MOTION_MIN_BUILD;
    configInfo.value = {boot_profile:0, feature_flags:0};
    motionDraft.value = {version:1,enabled:0,dlpf:3,gyro_cutoff_hz:80,accel_cutoff_hz:40,gyro_bias:[0,0,0],raw:Array(16).fill(0)};
    motionBackup.value = clone(motionDraft.value); captureSavedBaselines();
    setMotionDraft({...motionDraft.value,enabled:1});
    let finishMotion; command = async (id,payload) => {
      if (id === MOTION_SET) return new Promise(resolve => {finishMotion = () => {const data=new Uint8Array(40);data.set(payload);resolve({payload:data})}});
      const data=new Uint8Array(56);data[5]=1;return {payload:data};
    }; pollAnalogSnapshot = async () => {};`);
  assert.equal(run('canApply.value'),true);
  const applying=run('applyDraft()');
  run('motionDraft.value.gyro_cutoff_hz = 25; finishMotion()');
  assert.equal(await applying,true);
  assert.equal(run('motionBackup.value.gyro_cutoff_hz'),80);
  assert.equal(run('motionDraft.value.gyro_cutoff_hz'),25);
  assert.equal(run('motionDraftChanged.value'),true);
  assert.equal(run('appliedRollbackRequired.value'),true);
  run('restoreLocalBaselines()');
  assert.equal(run('motionDraftChanged.value'),false);
});

test('old firmware and invalid motion inputs cannot be applied', () => {
  const run=harness();
  run('connected.value=true; setMotionDraft({enabled:1})');
  assert.equal(run('motionDraft.value'),null);
  run(`firmwareBuildVersion.value=MOTION_MIN_BUILD;
    motionDraft.value={version:1,enabled:1,dlpf:3,gyro_cutoff_hz:80,accel_cutoff_hz:40,gyro_bias:[0,0,0],raw:Array(16).fill(0)};
    motionBackup.value=clone(motionDraft.value); motionDraft.value.dlpf=7;`);
  assert.equal(run('hasDraft.value'),true);
  assert.equal(run('canApply.value'),false);
});

test('motion Save snapshots acknowledged RAM while a concurrent newer edit remains a draft', async () => {
  const run=harness();
  run(`connected.value=true; firmwareBuildVersion.value=MOTION_MIN_BUILD;
    configInfo.value={boot_profile:0,feature_flags:0,dirty:1};
    motionDraft.value={version:1,enabled:1,dlpf:3,gyro_cutoff_hz:80,accel_cutoff_hz:40,gyro_bias:[0,0,0],raw:Array(16).fill(0)};
    motionBackup.value=clone(motionDraft.value);
    let finishSave; command=async id => {
      if(id===COMMAND.SAVE_CONFIG) return new Promise(resolve=>{finishSave=()=>resolve({payload:new Uint8Array(16)})});
      return {payload:new Uint8Array(56)};
    };`);
  assert.equal(run('canSave.value'),true);
  const saving=run('saveConfig()');
  run('motionDraft.value.accel_cutoff_hz=20; finishSave()');
  assert.equal(await saving,true);
  assert.equal(run('savedMotionBaseline.value.accel_cutoff_hz'),40);
  assert.equal(run('motionDraft.value.accel_cutoff_hz'),20);
  assert.equal(run('motionDraftChanged.value'),true);
});

test('motion discard restores the saved block before the shared flash save', async () => {
  const run=harness();
  run(`connected.value=true;firmwareBuildVersion.value=MOTION_MIN_BUILD;
    configInfo.value={boot_profile:0,feature_flags:0,dirty:0};
    motionDraft.value={version:1,enabled:0,dlpf:3,gyro_cutoff_hz:80,accel_cutoff_hz:40,gyro_bias:[0,0,0],raw:Array(16).fill(0)};
    motionBackup.value=clone(motionDraft.value);captureSavedBaselines();
    motionDraft.value.enabled=1;motionBackup.value=clone(motionDraft.value);
    appliedChangeKinds.value.motion=true;
    let commands=[];command=async (id,payload)=>{commands.push(id);
      if(id===MOTION_SET) {const p=new Uint8Array(40);p.set(payload);return {payload:p}};
      return {payload:new Uint8Array(id===COMMAND.SAVE_CONFIG?16:56)};
    };`);
  assert.equal(await run('rollbackAppliedChanges()'),true);
  assert.equal(run('commands[0]'),0x16);
  assert.equal(run('motionDraft.value.enabled'),0);
  assert.equal(run('appliedRollbackRequired.value'),false);
});

/** @brief Start from an enabled sensor with a filter edit still in the local draft. */
function motionCalibrationHarness() {
  const run = harness();
  run(`connected.value=true; firmwareBuildVersion.value=MOTION_MIN_BUILD; page.value='accessories';
    configInfo.value={boot_profile:0,feature_flags:0,dirty:0};
    motionBackup.value={version:1,enabled:1,dlpf:3,gyro_cutoff_hz:80,accel_cutoff_hz:40,gyro_bias:[12,23,34],raw:Array(16).fill(0)};
    motionDraft.value={...clone(motionBackup.value),gyro_cutoff_hz:25};
    let commands=[];
    command=async id=>{commands.push(id); const payload=new Uint8Array(40);payload.set(encodeMotion(motionBackup.value));payload[16]=2;return {payload}};`);
  return run;
}

test('gyro calibration stages offsets, keeps filter edits, and does not apply or save automatically', async () => {
  const run = motionCalibrationHarness();
  run(`captureGyroBias=async options=>{
    options.onProgress({phase:'sampling',progress:50});
    if (!busy.value || canApply.value || canSave.value) throw new Error('Calibration must own Apply/Save');
    await options.readSample();
    return [45,-67,89];
  };`);
  await run('startMotionCalibration()');
  assert.equal(run('motionCalibration.value.phase'), 'success');
  assert.deepEqual(Array.from(run('motionDraft.value.gyro_bias')), [45,-67,89]);
  assert.deepEqual(Array.from(run('motionBackup.value.gyro_bias')), [12,23,34]);
  assert.equal(run('motionDraft.value.gyro_cutoff_hz'), 25);
  assert.deepEqual(Array.from(run('commands')), [0x15]);
  assert.equal(run('canApply.value'), true);
  assert.equal(run('canSave.value'), false);
  assert.equal(run('busy.value'), false);
});

test('gyro calibration failure keeps the complete draft and allows retry', async () => {
  const run = motionCalibrationHarness();
  run(`const before=JSON.stringify(motionDraft.value);
    captureGyroBias=async options=>{options.onProgress({phase:'sampling'});throw new Error('Movement detected')};`);
  await run('startMotionCalibration()');
  assert.equal(run('motionCalibration.value.phase'), 'error');
  assert.equal(run('JSON.stringify(motionDraft.value)===before'), true);
  assert.equal(run('busy.value'), false);
});

test('cancellation, navigation, disconnect and late edits prevent stale gyro results', async () => {
  for (const interrupt of [
    'cancelMotionCalibration()', 'performGo("home")', 'connected.value=false; stopSessionTimers()',
    'connected.value=false', 'motionDraft.value.gyro_cutoff_hz=30',
  ]) {
    const run = motionCalibrationHarness();
    run(`let finish; captureGyroBias=options=>{options.onProgress({phase:'sampling'});return new Promise(resolve=>{finish=resolve})};`);
    const calibrating = run('startMotionCalibration()');
    run(interrupt);
    run('finish([100,200,300])');
    await calibrating;
    assert.deepEqual(Array.from(run('motionDraft.value.gyro_bias')), [12,23,34]);
    assert.notEqual(run('motionCalibration.value.phase'), 'success');
    assert.equal(run('busy.value'), false);
  }
});

test('gyro calibration rejects unsupported firmware, busy sessions and unapplied sensor enablement', async () => {
  for (const setup of ['firmwareBuildVersion.value=null', 'busy.value=true', 'connected.value=false', 'motionDraft.value.enabled=0', 'motionBackup.value.enabled=0']) {
    const run = motionCalibrationHarness();
    run(`let captures=0; captureGyroBias=async()=>{captures++;return [0,0,0]}; ${setup}`);
    await run('startMotionCalibration()');
    assert.equal(run('captures'), 0);
    assert.equal(run('commands.length'), 0);
  }
});


test('independent calibration routes start at the right stage and guard changes mid-capture', async () => {
  const run = harness();
  run('performGo("calibration", "triggers")');
  assert.equal(run('wizardStep.value'), 'trigger-start');
  assert.equal(run('calibrationOwnsHeaderActions.value'), false);
  assert.equal(run('parseRouteHash("#/calibration/sticks").section'), 'sticks');
  run('connected.value = true; loadAllProfiles = async () => []; collectUnique = async () => [{sequence:1,adc:[2048,2048,2048,2048,0,0]}]; startTriggerCycleCapture = () => {triggerCaptureActive.value = true};');
  await run('wizardPrimary()');
  assert.equal(run('wizardStep.value'), 'triggers-pressed');
  assert.equal(run('calibrationOwnsHeaderActions.value'), true);
  assert.equal(await run('performParsedRoute({page:"calibration",section:"sticks",profileIndex:0})'), false);
  run('resetCalibrationProgress()');
  assert.equal(run('wizardStep.value'), 'trigger-start');
  assert.equal(run('triggerCaptureActive.value'), false);
});

test('leaving an idle calibration keeps manual calibration, profile and device drafts', () => {
  const run = harness();
  run(`
    performGo("configurator", "sticks");
    profileDraft.value.stick_response[0].inner_deadzone_q15 = 2621;
    adcBits.value = 14;
    pendingNames.value.set(2, "Race");
    calibrationDraft.value.axis[0].raw_min = 125;
    performGo("calibration", "automatic");
    cancelWizard();
  `);
  assert.equal(run('currentRouteHash'), '#/configurator/slot/1/sticks');
  assert.equal(run('profileDraft.value.stick_response[0].inner_deadzone_q15'), 2621);
  assert.equal(run('adcBits.value'), 14);
  assert.equal(run('pendingNames.value.get(2)'), 'Race');
  assert.equal(run('calibrationDraft.value.axis[0].raw_min'), 125);
  assert.equal(run('hasDraft.value'), true);
});

test('cancel only abandons the current calibration, even with a raw read in flight', async () => {
  const timers = [];
  const run = harness({ timers });
  run(`
    performGo("calibration", "sticks");
    adcBits.value = 14;
    profileDraft.value.color_rgb[0] = 17;
    let release;
    getRaw = () => new Promise(resolve => { release = resolve; });
    wizardStep.value = "sticks-range";
    startRangeCapture();
  `);
  const read = timers.shift()();
  run('cancelWizard(); release({ sequence: 1, buttons: 2 })');
  await read;
  assert.equal(timers.length, 0);
  assert.equal(run('wizardStep.value'), 'neutral');
  assert.equal(run('rangeSamples.value.length'), 0);
  assert.equal(run('wizardError.value'), '');
  run('wizardStep.value = "validate-calibration"; calibrationDraft.value.axis[0].raw_min = 100; cancelWizard()');
  assert.equal(run('calibrationChanged.value'), false);
  assert.equal(run('adcBits.value'), 14);
  assert.equal(run('profileDraft.value.color_rgb[0]'), 17);
  run('wizardStep.value = "save"; calibrationDraft.value.axis[0].raw_min = 150; calibrationBackup.value = clone(calibrationDraft.value); cancelWizard()');
  assert.equal(run('calibrationDraft.value.axis[0].raw_min'), 150);
});

test('late center and trigger read errors cannot reopen a cancelled calibration or stop its replacement', async () => {
  for (const scope of ['sticks', 'triggers']) {
    const timers = [];
    const run = harness({ timers });
    run(`
      performGo("calibration", "${scope}");
      let fail;
      getRaw = () => new Promise((_, reject) => { fail = reject; });
      function start() {
        if (calibrationSection.value === 'sticks') return startCenterCapture();
        releasedSamples.value = [{sequence:1,adc:[2048,2048,2048,2048,0,0]}];
        wizardStep.value = 'triggers-pressed';
        startTriggerCycleCapture();
      }
      start();
    `);
    const oldRead = timers.shift()();
    run('cancelWizard(); start(); fail(new Error("stale read"))');
    await oldRead;
    assert.equal(run('wizardError.value'), '');
    assert.equal(run('centerCaptureActive.value || triggerCaptureActive.value'), true);
    assert.equal(timers.length, 1);
  }
});

test('trigger guidance uses unique baseline progress and counts only paired releases through review', async () => {
  const timers = [];
  const run = harness({ timers });
  await run(`
    connected.value = true;
    performGo("calibration", "triggers");
    loadAllProfiles = async () => [];
    let left = 64, right = 82, seq = 0;
    const baselineCounts = [];
    const schedule = window.setTimeout;
    window.setTimeout = callback => {
      if (releaseCount.value == null) return schedule(callback);
      baselineCounts.push(calibrationMeasurements.value.releaseCount);
      callback();
    };
    getRaw = async () => ({
      sequence: Math.floor(++seq / 2), adc:[2048, 2048, 2048, 2048, left, right], buttons:0,
    });
    wizardPrimary();
  `);
  assert.equal(run('wizardStep.value'), 'triggers-pressed');
  assert.deepEqual(Array.from(run('baselineCounts.slice(0, 5)')), [1, 2, 2, 3, 3]);
  assert.equal(run('baselineCounts.at(-1)'), 64);
  assert.equal(run('calibrationMeasurements.value.releaseCount'), null);
  const frame = async (left, right, expected) => {
    run(`left = ${left}; right = ${right};`);
    await timers.shift()();
    assert.deepEqual(Array.from(run('calibrationMeasurements.value.triggerStatus.sides')), expected);
  };
  const leftPeaks = [3210, 3700, 3748, 3820, 3910];
  for (const [cycle, peak] of leftPeaks.entries()) {
    await frame(peak, 82, ['hold', 'press']);
    await frame(peak, 3697, ['release', 'release']);
    await frame(64, 3697, ['rest', 'release']);
    assert.equal(run('calibrationMeasurements.value.triggerWindows.length'), cycle);
    await frame(64, 82, ['press', 'press']);
  }
  assert.equal(run('wizardStep.value'), 'validate-calibration');
  assert.equal(run('calibrationMeasurements.value.triggerActive'), false);
  assert.equal(run('calibrationMeasurements.value.triggerWindows.length'), 5);
  assert.equal(run('calibrationMeasurements.value.triggerStatus.results[0].dispersion'), 700);
  assert.equal(run('calibrationMeasurements.value.triggerStatus.results[0].measuredPressed'), 3748);
  assert.equal(run('calibrationMeasurements.value.triggerStatus.results[1].dispersion'), 0);
  assert.equal(run('calibrationValidation.value.pass'), true);
  assert.equal(run('wizardError.value'), '');
  assert.deepEqual(Array.from(run('Object.keys(calibrationDraft.value.trigger[0])')), ['name', 'raw_released', 'raw_pressed']);
  assert.equal(run('calibrationDraft.value.trigger[0].raw_pressed'), 3674);
  assert.equal(run('calibrationBackup.value.trigger[0].raw_pressed'), 4085);
  assert.equal(timers.length, 0);
  run('cancelWizard()');
  assert.equal(run('calibrationMeasurements.value.triggerStatus'), null);
  assert.equal(run('calibrationMeasurements.value.triggerWindows.length'), 0);
  assert.equal(run('calibrationChanged.value'), false);
});

test('early controller confirmation is consumed and cannot auto-advance when rim coverage fills', async () => {
  const run = harness();
  run(`
    connected.value = true;
    performGo("calibration", "sticks");
    wizardStep.value = "sticks-range";
    startRangeCapture();
    rangePreview.value.leftSectorCounts.fill(8);
    rangePreview.value.rightSectorCounts.fill(7);
    let confirmations = 0;
    wizardPrimary = async () => { confirmations++; };
  `);
  assert.equal(await run('handleCalibrationStageConfirm({buttons:2})'), false);
  run('rangePreview.value.rightSectorCounts.fill(8)');
  assert.equal(await run('handleCalibrationStageConfirm({buttons:2})'), false);
  assert.equal(run('confirmations'), 0);
  await run('handleCalibrationStageConfirm({buttons:0})');
  assert.equal(await run('handleCalibrationStageConfirm({buttons:4})'), true);
  assert.equal(run('confirmations'), 1);
});

test('the outer sample limit freezes coverage and offers retry or confirmation without losing neutral', async () => {
  for (const enough of [false, true]) {
    const timers = [];
    const run = harness({ timers });
    run(`
      connected.value = true;
      performGo("calibration", "sticks");
      wizardStep.value = "sticks-range";
      neutralResult.value = { axes: Array.from({length:4}, () => ({center:2048})) };
      const center = neutralResult.value;
      startRangeCapture();
      function sample(sequence) {
        const angle = 2 * Math.PI * (sequence % 64) / 64;
        const x = 2048 + Math.round(1900 * Math.cos(angle));
        const y = 2048 + Math.round(1900 * Math.sin(angle));
        return { sequence, adc: [x, y, ${enough ? 'x, y' : '2048, 2048'}, 0, 0], buttons: 2 };
      }
      rangeSamples.value.push(...Array.from({length:RANGE_SAMPLE_LIMIT - 1}, (_, index) => sample(index)));
      getRaw = async () => sample(RANGE_SAMPLE_LIMIT - 1);
    `);
    await timers.shift()();
    assert.equal(timers.length, 0);
    assert.equal(run('rangeCaptureActive.value'), false);
    assert.equal(run('wizardStep.value'), 'sticks-range');
    assert.equal(run('rangeLimitState.value'), enough ? 'ready' : 'retry');
    assert.equal(run('rangePreview.value.leftSectorCounts.every(n => n >= 8)'), true);
    run('const frozenCoverage = JSON.stringify(rangePreview.value); getRaw = async () => sample(2000); pollAnalogSnapshot = async () => {}');
    await run('pollLiveState()');
    assert.equal(run('rangeSamples.value.length'), run('RANGE_SAMPLE_LIMIT'));
    assert.equal(run('JSON.stringify(rangePreview.value) === frozenCoverage'), true);
    assert.equal(await run('handleCalibrationStageConfirm({buttons:2})'), false);
    await run('wizardPrimary()');
    assert.equal(run('neutralResult.value === center'), true);
    assert.equal(run('rangeLimitState.value'), '');
    assert.equal(run('rangeCaptureActive.value'), !enough);
    assert.equal(run('wizardStep.value'), enough ? 'validate-calibration' : 'sticks-range');
    if (!enough) {
      assert.equal(run('rangeSamples.value.length'), 0);
      assert.equal(run('rangePreview.value.leftSectorCounts.every(n => n === 0)'), true);
      assert.equal(timers.length, 1);
    }
  }
});

test('stick-only completion skips triggers and preserves their full calibration', async () => {
  const run = harness();
  run('performGo("calibration", "sticks"); const oldTriggers = JSON.stringify(calibrationDraft.value.trigger); neutralResult.value = {axes:calibrationDraft.value.axis.map(a => ({center:a.raw_center}))}; analyzeStickRange = (samples, index) => ({axis:calibrationDraft.value.axis.slice(index*2,index*2+2).map(a => ({...a,raw_min:100})),radius_q15:[...calibrationDraft.value.stick[index].radius_q15]}); wizardStep.value = "sticks-range";');
  await run('finishRangeCapture()');
  assert.equal(run('wizardStep.value'), 'validate-calibration');
  assert.equal(run('JSON.stringify(calibrationDraft.value.trigger)'), run('oldTriggers'));
  assert.equal(run('calibrationDraft.value.axis[0].raw_min'), 100);
  run('wizardBack()');
  assert.equal(run('wizardStep.value'), 'sticks-range');
});

test('trigger-only completion leaves all stick calibration and directions unchanged', async () => {
  const run = harness();
  run('performGo("calibration", "triggers"); const previous = JSON.stringify(calibrationDraft.value); analyzeTriggers = () => calibrationDraft.value.trigger.map(t => ({...t,raw_released:100,raw_pressed:3900}));');
  await run('completeTriggerCycleCapture()');
  assert.equal(run('wizardStep.value'), 'validate-calibration');
  assert.equal(run('JSON.stringify(calibrationDraft.value.axis)'), run('JSON.stringify(JSON.parse(previous).axis)'));
  assert.equal(run('JSON.stringify(calibrationDraft.value.stick)'), run('JSON.stringify(JSON.parse(previous).stick)'));
  assert.equal(run('calibrationDraft.value.direction_mask'), run('JSON.parse(previous).direction_mask'));
  assert.equal(run('calibrationDraft.value.trigger[0].raw_pressed'), 3900);
});


test('back to a partial calibration start clears its draft so capture can be restarted', () => {
  const run = harness();
  run('performGo("calibration", "triggers"); calibrationDraft.value.trigger[0].raw_pressed = 3900; wizardStep.value = "triggers-pressed"; wizardBack()');
  assert.equal(run('wizardStep.value'), 'trigger-start');
  assert.equal(run('calibrationChanged.value'), false);
  run('performGo("calibration", "sticks"); calibrationDraft.value.axis[0].raw_min = 100; wizardStep.value = "sticks-range"; wizardBack()');
  assert.equal(run('wizardStep.value'), 'neutral');
  assert.equal(run('calibrationChanged.value'), false);
});

test('enabling only anti-deadzone on schema 13 Resolver v2 remains applicable and writes v2', async () => {
  const run = harness();
  run(`connected.value = true;
    configInfo.value = { schema_version:13, boot_profile:0, feature_flags:0 };
    firmwareBuildVersion.value = 2026101509;
    profileDraft.value.resolver.resolver_version = 2;
    profileDraft.value.resolver.base_mapping[18] = 0x80;
    profileDraft.value.resolver.base_mapping[19] = 0x46;
    profileBackup.value = clone(profileDraft.value);
    setStickRc({stickIndex:0,value:{...profileDraft.value.stick_rc[0],anti_deadzone_enabled:1,anti_deadzone_gain_tenths:20}});
    let submittedBytes;
    writeChunked = async (begin,set,commit,bytes) => {
      submittedBytes=bytes; const payload=new Uint8Array(56);
      new DataView(payload.buffer).setUint16(0,13,true); payload[7]=1;
      return {payload};
    };`);
  assert.equal(run('applyValid.value'), true);
  assert.equal(run('canApply.value'), true);
  await run('writeProfile()');
  assert.equal(run('submittedBytes[104]'), 2);
  assert.equal(run('submittedBytes[104+8+18]'), 0x80);
  assert.equal(run('submittedBytes[104+8+19]'), 0x46);
  assert.equal(run('hasDraft.value'), false);
  assert.equal(run('canSave.value'), true);
});

test('0.5.3 schema 11 applies ordinary settings as Resolver v1 and saves separately', async () => {
  const run = harness();
  run(`connected.value = true;
    configInfo.value = { schema_version:11, boot_profile:0, feature_flags:0, dirty:false };
    firmwareBuildVersion.value = 2026100301;
    const legacyBytes = new Uint8Array(profileDraft.value.raw);
    legacyBytes[104] = 1;
    legacyBytes.fill(0, 330, 352);
    legacyBytes.fill(0, 362, 384);
    profileDraft.value = parseProfile(legacyBytes, 0);
    profileBackup.value = clone(profileDraft.value);
    captureSavedBaselines(true);
    profileDraft.value.stick_response[0].inner_deadzone_q15 = 1638;
    profileDraft.value.resolver.base_mapping[18] = 2;
    let submittedBytes, saved = 0, deviceDirty = 0;
    const deviceInfo = () => {
      const payload = new Uint8Array(56);
      new DataView(payload.buffer).setUint16(0, 11, true);
      payload[7] = deviceDirty;
      return {payload};
    };
    writeChunked = async (begin, set, commit, bytes) => {
      submittedBytes = bytes; deviceDirty = 1; return deviceInfo();
    };
    command = async (id) => {
      if (id === COMMAND.SAVE_CONFIG) { saved++; deviceDirty = 0; return {payload:new Uint8Array(16)}; }
      return deviceInfo();
    };`);
  assert.equal(run('canApply.value'), true);
  await run('writeProfile()');
  assert.equal(run('submittedBytes[104]'), 1);
  assert.equal(run('parseProfile(submittedBytes).stick_response[0].inner_deadzone_q15'), 1638);
  assert.equal(run('parseProfile(submittedBytes).resolver.base_mapping[18]'), 2);
  assert.equal(run('submittedBytes.slice(330,352).every(value => value === 0)'), true);
  assert.equal(run('submittedBytes.slice(362,384).every(value => value === 0)'), true);
  assert.equal(run('saved'), 0);
  assert.equal(run('canSave.value'), true);
  assert.equal(await run('saveConfig()'), true);
  assert.equal(run('saved'), 1);
  assert.equal(run('canSave.value'), false);
});

test('0.5.3 rejects newer profile features before sending any write', async () => {
  for (const [change, error] of [
    ['profileDraft.value.stick_rc[0].anti_deadzone_enabled = 1', /anti-deadzone/],
    ['profileDraft.value.stick_response[0].curve.output_q15[8] = 30000', /curve endpoint/],
    ['profileDraft.value.trigger_response[0].curve.output_q15[8] = 30000', /curve endpoint/],
    ['profileDraft.value.resolver.base_mapping[18] = 0x80', /keyboard/],
    ['profileDraft.value.resolver.base_mapping[18] = 0x46', /Toggle gyro output/],
  ]) {
    const run = harness();
    run(`configInfo.value = {schema_version:11}; firmwareBuildVersion.value = 2026100301;
      profileDraft.value.stick_rc.forEach(rc => {rc.anti_deadzone_enabled=0;rc.anti_deadzone_gain_tenths=0});
      let writes = 0; writeChunked = async () => { writes++; };
      ${change};`);
    await assert.rejects(run('writeProfileValue(profileDraft.value, 0)'), error);
    assert.equal(run('writes'), 0);
  }
});


test('USB backend change waits for acknowledgment and then releases the connection gate', async () => {
  const run=harness();
  run(`page.value="configurator"; connected.value=true; usbBackend.value=0; let finishSwitch;
    client.sendCommand=(cmd,payload)=>{if(cmd!==0x21 || payload[0]!==1)throw Error('wrong command');return new Promise(resolve=>{finishSwitch=resolve})};`);
  const pending=run('switchUsbBackend(1)');
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(run('connected.value'),true);
  run('finishSwitch({status:0,payload:new Uint8Array([0,1])})');
  await pending;
  assert.equal(run('connected.value'),false);
  assert.equal(run('client.device'),null);
  assert.equal(run('usbBackend.value'),null);
  assert.equal(run('connectionBlocked.value'),true);
});

test('failed USB switch keeps the active connection and mode',async()=>{
  const run=harness();
  run('connected.value=true; usbBackend.value=0; client.sendCommand=async()=>({status:7,payload:new Uint8Array()})');
  await run('switchUsbBackend(1)');
  assert.equal(run('connected.value'),true);
  assert.equal(run('usbBackend.value'),0);
});

test('switch confirmation separates previous edits, temporary mode, and the startup decision in both directions', async () => {
  for (const target of [0, 1]) {
    const run = harness();
    run(`connected.value=true; usbBackend.value=${1-target};
      configInfo.value={boot_profile:0,feature_flags:0,dirty:0,boot_backend_supported:true,sequence:5};
      let sent=[]; client.sendCommand=async(cmd,p)=>{sent.push([...p]); return {status:0,payload:new Uint8Array([${1-target},${target}])}};
      requestModeSwitch(${target}); closeModeDialog();`);
    assert.equal(run('sent.length'),0);
    run(`requestModeSwitch(${target})`);
    await run('confirmModeSwitch(true)');
    assert.equal(run('JSON.stringify(sent)'),JSON.stringify([[target]]));
    assert.equal(run('connected.value'),false);
    run(`connected.value=true; usbBackend.value=${target}; offerStartupMode()`);
    assert.equal(run('modeDialog.value.startup'),true);
    run('closeModeDialog()');
    assert.equal(run('expectedReconnect'),null);
    assert.equal(run('sent.length'),1);
  }
});

test('previous drafts are explicitly saved or discarded before USB restarts; save failure keeps the connection', async () => {
  for (const choice of ['save','discard','fail']) {
    const run=harness();
    run(`connected.value=true; usbBackend.value=0; configInfo.value={boot_profile:0,feature_flags:0,dirty:0};
      profileDraft.value.color_rgb=[7,8,9]; let order=[];
      applyDraft=async()=>{order.push('apply'); profileBackup.value=clone(profileDraft.value);configInfo.value.dirty=1;return true;};
      saveConfig=async()=>{order.push('save');configInfo.value.dirty=${choice==='fail'?1:0};return ${choice!=='fail'};};
      client.sendCommand=async()=>{order.push('switch');return {status:0,payload:new Uint8Array([0,1])}};
      requestModeSwitch(1)`);
    await run(`confirmModeSwitch(${choice!=='discard'})`);
    assert.deepEqual(Array.from(run('order')),choice==='fail'?['apply','save']:choice==='save'?['apply','save','switch']:['switch']);
    assert.equal(run('connected.value'),choice==='fail');
    if(choice==='discard') assert.equal(run('profileChanged.value'),false);
  }
});

test('reconnect offer requires the selected target and verifies an explicitly accepted startup save',async()=>{
  const run=harness();
  run(`connected.value=true; usbBackend.value=1; configInfo.value={boot_profile:0,feature_flags:0,boot_backend:0,boot_backend_supported:true,dirty:0,sequence:7};
    rememberReconnect({mode:0,sequence:7,build:null});offerStartupMode();`);
  assert.equal(run('modeDialog.value'),null);
  run(`rememberReconnect({mode:1,sequence:7,build:null});offerStartupMode(); let writes=[];
    applyCurrentBootMode=async()=>{writes.push('apply');configInfo.value.boot_backend=1;configInfo.value.dirty=1;return true};
    saveConfig=async()=>{writes.push('save');return true};`);
  await run('confirmStartupMode()');
  assert.deepEqual(Array.from(run('writes')),['apply','save']);
  assert.equal(run('expectedReconnect'),null);
});

test('a temporary Xbox session can apply its own boot mode without detaching or saving', async () => {
  const run = harness();
  run(`const info=new Uint8Array(56); info[55]=7; configInfo.value=parseConfigInfo(info);
    connected.value=true; usbBackend.value=1; bootProfile.value=0;
    let requests=[]; client.sendCommand=async(id,p)=>{
      requests.push([id,...p]); return {status:0,payload:new Uint8Array([1,1])};
    };
    command=async(id)=>{requests.push([id]); info[7]=1;info[24]=16;return {payload:info}};`);
  await run('applyCurrentBootMode()');
  assert.equal(run('connected.value && client.connected'),true);
  assert.equal(run('JSON.stringify(requests)'),JSON.stringify([[0x21,1,1],[6]]));
  assert.equal(run('configInfo.value.boot_backend'),1);
  assert.equal(run('canSave.value'),true);
});

test('an OK Save reply cannot verify a wrong boot mode, stale flash generation, or dirty readback', async () => {
  for (const mutation of ['info[24]=0', 'info[16]=7', 'info[14]=1', 'ack[12]=7', 'info[7]=1']) {
    const run = harness();
    run(`const info=new Uint8Array(56); info[7]=1; info[55]=7; info[24]=16; info[16]=7; info[14]=1;
      configInfo.value=parseConfigInfo(info); connected.value=true; usbBackend.value=1; bootProfile.value=0;
      const ack=new Uint8Array(16); ack[7]=2; ack[12]=8; info[7]=0; info[16]=8; info[14]=2;
      ${mutation}; command=async(id)=>({payload:id===COMMAND.SAVE_CONFIG?ack:info});`);
    assert.equal(await run('saveConfig()'),false,mutation);
    assert.doesNotMatch(run('toast.value'),/^Saved|saved and verified/);
  }
});

test('OLED modes use shared Apply/Save, keep newer drafts and restore acknowledged settings', async () => {
  const run = harness();
  run(`connected.value=true; configInfo.value={boot_profile:0,feature_flags:0x80000000,dirty:false,oled_supported:true,oled_modes_supported:true};
    oledEnabled.value=true; oledContent.value=3; oledYellow.value=1;
    let submittedFlags=0; let dirty=0; let finish;
    command=async(id,payload)=> {
      if(id===COMMAND.SET_GLOBAL_CONFIG) {
        submittedFlags=new DataView(payload.buffer).getUint32(8,true); dirty=1;
        await new Promise(resolve=>{finish=resolve});
      }
      if(id===COMMAND.SAVE_CONFIG) {dirty=0;return {payload:new Uint8Array(16)}}
      const info=new Uint8Array(56); info[55]=0x30;info[7]=dirty;new DataView(info.buffer).setUint32(24,submittedFlags,true);return {payload:info};
    };
    pollAnalogSnapshot=async()=>{};`);
  assert.equal(run('canApply.value'), true);
  const applying = run('applyDraft()');
  run('oledYellow.value=2; finish()');
  assert.equal(await applying, true);
  assert.equal(run('submittedFlags'), 0x80000740);
  assert.equal(run('configInfo.value.oled_yellow'), 1);
  assert.equal(run('oledYellow.value'), 2);
  assert.equal(run('globalChanged.value'), true);
  run('restoreLocalBaselines()');
  assert.equal(run('oledContent.value'), 3);
  assert.equal(run('oledYellow.value'), 1);
  assert.equal(run('globalChanged.value'), false);
  assert.equal(await run('saveConfig()'), true);
  assert.equal(run('savedGlobalBaseline.value.feature_flags'), 0x80000740);
});

test('legacy OLED firmware preserves content and yellow bits it does not advertise', () => {
  const run = harness();
  run('configInfo.value={boot_profile:0,feature_flags:0x80000b40,oled_supported:true,oled_modes_supported:false}; oledEnabled.value=true; oledContent.value=0; oledYellow.value=0');
  assert.equal(run('draftFeatureFlags.value'), 0x80000b40);
  assert.equal(run('globalChanged.value'), false);
});


test('local OLED media survives navigation and settings changes without affecting Apply, Save or storage', () => {
  const storage = new Map();
  const run = harness({ storage });
  run(`
    connected.value=true; configInfo.value={boot_profile:0,feature_flags:0,adc_bits:12,
      oled_modes_supported:true,oled_enabled:false,oled_content:0,oled_yellow:0,oled_automatic:false};
    let writes = 0;
    command = async () => { writes++; };
    const unloadBlocked = () => {
      let blocked = false;
      handleBeforeUnload({preventDefault(){ blocked = true; }});
      return blocked;
    };
    performGo('accessories');
    stageOledMediaDraft({kind:2, file:{name:'picture.png'}, settings:{zoom:1.1}, pending:true});
  `);
  assert.equal(run('unloadBlocked()'), true);
  assert.equal(run('hasUnsaved.value || canApply.value || canSave.value'), false);
  assert.equal(run('stateLabel.value'), 'OLED upload pending');
  assert.equal(run('settingsActionState.value.label'), 'Settings saved');
  assert.equal(run('settingsActionState.value.disabled'), true);
  run('requestGo("home"); restoreLocalBaselines(); captureSavedBaselines()');
  assert.equal(run('page.value'), 'home');
  assert.equal(run('leaveGuardOpen.value'), false);
  assert.equal(run('stateLabel.value'), 'Saved');
  assert.equal(run('oledMediaDrafts[2].settings.zoom'), 1.1);
  run('stageOledMediaDraft({kind:1,file:{name:"clip.mp4"},pending:true}); stageOledMediaDraft({kind:2,file:null})');
  assert.equal(run('oledMediaDrafts[1].file.name'), 'clip.mp4');
  assert.equal(run('unloadBlocked()'), true);
  run('stageOledMediaDraft({kind:1,file:null})');
  assert.equal(run('unloadBlocked()'), false);
  assert.equal(run('writes'), 0);
  assert.equal(storage.size, 0);
});

test('verified upload clears only the submitted edit, never a newer selection or a different media kind', async () => {
  const run = harness();
  run(`connected.value=true; configInfo.value={boot_profile:0,feature_flags:0x240,oled_modes_supported:true};
    oledEnabled.value=true; oledContent.value=2;
    let finish;
    const asset = {kind:2,bytes:new Uint8Array(768)};
    stageOledMediaDraft({kind:2, file:{name:"first.png"}, pending:true});
    const first = oledMediaDrafts[2];
    uploadOledAsset=()=>new Promise(resolve=>{finish=resolve});`);
  const upload = run('uploadOledMedia(asset, first)');
  assert.equal(run('first.uploading && first.pending'), true);
  run('stageOledMediaDraft({kind:2,file:{name:"second.png"},pending:true}); finish()');
  assert.equal(await upload, true);
  assert.equal(run('first.uploading || first.pending'), false);
  assert.equal(run('oledMediaDrafts[2].pending'), true);
  run('uploadOledAsset=async()=>{}');
  await run('uploadOledMedia(asset)');
  assert.equal(run('hasPendingMedia.value'), true);
  await run('uploadOledMedia(asset, oledMediaDrafts[2])');
  assert.equal(run('hasPendingMedia.value'), false);
  assert.equal(run('oledMediaDrafts[2].file.name'), 'second.png');
});

test('OLED upload stages a mode only after verified completion and does not save global settings', async () => {
  const run = harness();
  run(`connected.value=true;configInfo.value={boot_profile:0,feature_flags:0,oled_supported:true,oled_modes_supported:true};
    let called=0;uploadOledAsset=async(send,asset,options)=>{called++;options.onProgress({phase:'complete',completed:asset.bytes.length,total:asset.bytes.length});};
    let configs=0;command=async()=>{configs++;};`);
  assert.equal(await run('uploadOledMedia({kind:2,bytes:new Uint8Array(768)})'), true);
  assert.equal(run('called'), 1);
  assert.equal(run('configs'), 0);
  assert.equal(run('oledContent.value'), 2);
  assert.equal(run('oledEnabled.value'), true);
  assert.equal(run('globalChanged.value'), true);
  assert.equal(run('busy.value'), false);
});

test('failed OLED upload keeps the mode draft intact and releases the operation guard', async () => {
  const run = harness();
  run(`connected.value=true;configInfo.value={boot_profile:0,feature_flags:0,oled_modes_supported:true};
    stageOledMediaDraft({kind:1,file:{name:"clip.mp4"},pending:true});
    uploadOledAsset=async()=>{throw new Error('flash failed')};`);
  assert.equal(await run('uploadOledMedia({kind:1,bytes:new Uint8Array(768)},oledMediaDrafts[1])'), false);
  assert.equal(run('oledMediaDrafts[1].pending'), true);
  assert.equal(run('oledMediaDrafts[1].uploading'), false);
  assert.equal(run('oledEnabled.value'), false);
  assert.equal(run('oledContent.value'), 0);
  assert.equal(run('oledUpload.value.phase'), 'error');
  assert.equal(run('busy.value'), false);
});


test('automatic eye behavior participates in Apply, Save and local rollback without losing later edits', async () => {
  const run = harness();
  run(`connected.value=true;configInfo.value={boot_profile:0,feature_flags:0x740,dirty:false,oled_supported:true,oled_modes_supported:true,oled_eye_behavior_supported:true};
    oledEnabled.value=true;oledContent.value=3;oledYellow.value=1;oledAutomatic.value=true;
    let storedFlags=0x740,dirty=0,finish;
    command=async(id,payload)=>{
      if(id===COMMAND.SET_GLOBAL_CONFIG){storedFlags=new DataView(payload.buffer).getUint32(8,true);dirty=1;await new Promise(resolve=>{finish=resolve});}
      if(id===COMMAND.SAVE_CONFIG){dirty=0;return {payload:new Uint8Array(16)}}
      const info=new Uint8Array(56);info[55]=0xf0;info[7]=dirty;new DataView(info.buffer).setUint32(24,storedFlags,true);return {payload:info};
    };
    pollAnalogSnapshot=async()=>{};`);
  const applying = run('applyDraft()');
  run('oledAutomatic.value=false;finish()');
  assert.equal(await applying, true);
  assert.equal(run('storedFlags'), 0x1740);
  assert.equal(run('globalChanged.value'), true);
  run('restoreLocalBaselines()');
  assert.equal(run('oledAutomatic.value'), true);
  assert.equal(await run('saveConfig()'), true);
  assert.equal(run('savedGlobalBaseline.value.feature_flags'), 0x1740);
});

test('legacy firmware preserves the automatic flag without advertising a control', () => {
  const run = harness();
  run('configInfo.value={boot_profile:0,feature_flags:0x1000,oled_supported:true,oled_modes_supported:true};oledAutomatic.value=false');
  assert.equal(run('draftFeatureFlags.value'), 0x1000);
  assert.equal(run('globalChanged.value'), false);
});


test('contrast gates old builds, applies, saves and rolls back without changing eye mode', async () => {
  const run=harness();
  run(`connected.value=true;firmwareBuildVersion.value=2026102402;
    configInfo.value={boot_profile:0,feature_flags:0x80000746,oled_supported:true,oled_modes_supported:true,oled_eye_behavior_supported:true};
    oledEnabled.value=true;oledContent.value=3;oledYellow.value=1;adcBits.value=14;oledContrast.value=42;`);
  assert.equal(run('oledContrastSupported.value'),false);
  assert.equal(run('draftFeatureFlags.value'),0x80000746);
  run(`firmwareBuildVersion.value=2026102403;let flags=0x80000746,dirty=0;
    command=async(id,payload)=>{
      if(id===COMMAND.SET_GLOBAL_CONFIG){flags=new DataView(payload.buffer).getUint32(8,true);dirty=1;}
      if(id===COMMAND.SAVE_CONFIG){dirty=0;return {payload:new Uint8Array(16)}}
      const info=new Uint8Array(56);info[55]=0xf0;info[7]=dirty;new DataView(info.buffer).setUint32(24,flags,true);return {payload:info};
    };pollAnalogSnapshot=async()=>{};`);
  assert.equal(await run('applyDraft()'),true);
  assert.equal(run('flags'),0x812a0746);
  assert.equal(await run('saveConfig()'),true);
  assert.equal(run('savedGlobalBaseline.value.feature_flags'),0x812a0746);
  run('oledContrast.value=99;restoreLocalBaselines()');
  assert.equal(run('oledContrast.value'),42);
  run('oledContrast.value=0');
  assert.equal(await run('applyDraft()'),true);
  assert.equal(await run('rollbackAppliedChanges()'),true);
  assert.equal(run('oledContrast.value'),42);
});

// Profile transfer exercises the production App orchestration against a fake device.
const { createTransferDocument, createShareLink } = await import('./features/profile-transfer/document.js');
/** @brief Open a transfer in the App harness using a real module document. */
function prepareTransfer(run, selected = ['lighting']) {
  run(`connected.value = true;
    configInfo.value = {schema_version:13, boot_profile:0, feature_flags:0, dirty:false};
    firmwareBuildVersion.value = 2026112201;
    const incomingProfile = clone(profileDraft.value);
    incomingProfile.color_rgb = [1, 2, 3];`);
  const document = createTransferDocument(run('incomingProfile'), selected, {schema_version:13, firmware_build:2026112201});
  run(`transferSession.value = {mode:'import', document:${JSON.stringify(document)}, targetIndex:0}`);
  return document;
}
/** @brief Drain the queued requestNavigation action and asynchronous readback. */
async function settleTransfer() {
  await new Promise(resolve => setImmediate(resolve));
}

test('Profile import stages selected fields in the active draft and makes no device write', async () => {
  const run = harness();
  prepareTransfer(run);
  run(`profileDraft.value.stick_response[0].inner_deadzone_q15 = 2000;
    let writes = 0; command = async () => {writes++; throw new Error('Unexpected write')};
    requestTransferImport({targetIndex:0, selected:['lighting']});`);
  await settleTransfer();
  assert.equal(run('JSON.stringify(profileDraft.value.color_rgb)'), '[1,2,3]');
  assert.equal(run('profileDraft.value.stick_response[0].inner_deadzone_q15'), 2000);
  assert.equal(run('writes'), 0);
  assert.equal(run('hasDraft.value'), true);
  assert.equal(run('canApply.value'), true);
  assert.equal(run('transferSession.value'), null);
  assert.equal(run('profileBackup.value.color_rgb[0]'), 48);
});

test('destination import reads, switches and merges the latest target while preserving reserved data', async () => {
  const run = harness();
  prepareTransfer(run);
  run(`const target = clone(profileDraft.value); target.index = 2; target.stick_rc[0].smoothing_alpha_q15=1234; target.raw[350]=165;
    let switches=0, reads=0;
    readProfile = async () => {reads++; return clone(target)};
    switchProfile = async index => {switches++; selectedProfile.value=index; profileDraft.value=clone(target); profileBackup.value=clone(target); return true};
    requestTransferImport({targetIndex:2, selected:['lighting']});`);
  await settleTransfer();
  assert.equal(run('reads'), 1);
  assert.equal(run('switches'), 1);
  assert.equal(run('selectedProfile.value'), 2);
  assert.equal(run('profileDraft.value.raw[350]'), 165);
  assert.equal(run('profileDraft.value.stick_rc[0].smoothing_alpha_q15'), 1234);
  assert.equal(run('JSON.stringify(profileDraft.value.color_rgb)'), '[1,2,3]');
});

test('switching destination reuses unsaved-work guard and cancellation retains the import', async () => {
  const run = harness();
  prepareTransfer(run);
  run(`profileDraft.value.color_rgb = [8,8,8]; let switches=0;
    switchProfile = async () => {switches++; return true};
    requestTransferImport({targetIndex:1, selected:['lighting']});`);
  await settleTransfer();
  assert.equal(run('leaveGuardOpen.value'), true);
  assert.equal(run('switches'), 0);
  run('closeLeaveGuard()');
  assert.equal(run('transferSession.value.mode'), 'import');
  assert.equal(run('JSON.stringify(profileDraft.value.color_rgb)'), '[8,8,8]');
});

test('disconnect during target read prevents switching and keeps the pending import', async () => {
  const run = harness();
  prepareTransfer(run);
  run(`let completeRead, switches=0;
    readProfile=() => new Promise(resolve => {completeRead=resolve});
    switchProfile=async () => {switches++; return true};
    requestTransferImport({targetIndex:1, selected:['lighting']});
    connected.value=false; completeRead(clone(profileDraft.value));`);
  await settleTransfer();
  assert.equal(run('switches'), 0);
  assert.match(run('transferSession.value.error'), /Reconnect/);
  assert.equal(run('hasDraft.value'), false);
  assert.equal(run('transferBusy.value'), false);
});

test('compatibility is rechecked before a destination switch or draft mutation', async () => {
  const run = harness();
  prepareTransfer(run, ['sticks']);
  run(`configInfo.value.schema_version = 11; let switches=0;
    readProfile=async () => clone(profileDraft.value);
    switchProfile=async () => {switches++; return true};
    requestTransferImport({targetIndex:1, selected:['sticks']});`);
  await settleTransfer();
  assert.equal(run('switches'), 0);
  assert.match(run('transferSession.value.error'), /compatible/);
  assert.equal(run('hasDraft.value'), false);
});

test('share entry preserves a parsed document across connection cancellation and reports invalid links', async () => {
  const run = harness();
  const document = prepareTransfer(run);
  const hash = new URL(createShareLink(document)).hash;
  run(`connected.value=false; client.connect = async () => null; openShareRoute(${JSON.stringify(hash)});`);
  assert.equal(run('transferSession.value.document.modules[0].id'), 'lighting');
  await run('connectForTransfer()');
  assert.equal(run('connected.value'), false);
  assert.equal(run('transferSession.value.document.modules[0].id'), 'lighting');
  run('openShareRoute("#/import?base64=bad!")');
  assert.match(run('transferSession.value.error'), /invalid/);
});

test('imported drafts pass through explicit Apply then verified Save', async () => {
  const run = harness();
  prepareTransfer(run);
  run(`let profileWrites=0, saves=0, dirty=0;
    const transferInfo = () => {
      const payload=new Uint8Array(56);
      new DataView(payload.buffer).setUint16(0,13,true); payload[7]=dirty;
      return {payload};
    };
    captureSavedBaselines(true);
    writeChunked=async () => {profileWrites++;dirty=1;return transferInfo()};
    command=async (id) => {
      if(id===COMMAND.SAVE_CONFIG) {saves++;dirty=0;return {payload:new Uint8Array(16)}};
      return transferInfo();
    };
    requestTransferImport({targetIndex:0,selected:['lighting']});`);
  await settleTransfer();
  assert.equal(run('profileWrites'), 0);
  assert.equal(run('saves'), 0);
  await run('writeProfile()');
  assert.equal(run('profileWrites'), 1);
  assert.equal(run('hasDraft.value'), false);
  assert.equal(run('canSave.value'), true);
  assert.equal(await run('saveConfig()'), true);
  assert.equal(run('saves'), 1);
  assert.equal(run('canSave.value'), false);
});

/** @brief Exercise slot renames over the real chunk protocol with a four-slot RAM image. */
function namedSlots() {
  const run = harness();
  run(`connected.value = true;
    const info = new Uint8Array(56);
    new DataView(info.buffer).setUint16(0, 14, true);
    new DataView(info.buffer).setUint16(2, NAMED_PROFILE_SIZE, true);
    info[4] = PROFILE_COUNT;
    configInfo.value = parseConfigInfo(info);
    const slots = Array.from({length:PROFILE_COUNT}, (_, index) => {
      const raw = new Uint8Array(NAMED_PROFILE_SIZE);
      writeProfileDraftToPayload(raw, {...profileDraft.value, name:"Old" + index});
      raw[350] = 90 + index;
      return raw;
    });
    const names = () => slots.map((raw, index) => parseProfile(raw,index).name).join(",");
    const cards = () => profileCards.value.map(card => card.name).join(",");
    profileNames.value = slots.map((raw,index) => parseProfile(raw,index).name);
    profileDraft.value = parseProfile(slots[0]);
    profileBackup.value = clone(profileDraft.value);
    captureSavedBaselines(true);
    pollAnalogSnapshot = async () => {};
    let saves = 0, failIndex = -1, staged, requests = 0;
    const commits = [];
    command = async (id, payload) => {
      requests++;
      const index = payload?.[0];
      if (id === COMMAND.GET_PROFILE_CHUNK) {
        const view = new DataView(payload.buffer);
        const start = view.getUint16(2,true);
        return {payload:makeProfileChunkWrite(index, start, slots[index].slice(start, start + view.getUint16(4,true)))};
      } else if (id === COMMAND.BEGIN_PROFILE_WRITE) {
        staged = new Uint8Array(NAMED_PROFILE_SIZE);
      } else if (id === COMMAND.SET_PROFILE_CHUNK) {
        const chunk = parseProfileChunk(payload);
        staged.set(chunk.data, chunk.offset);
      } else if (id === COMMAND.COMMIT_PROFILE_WRITE) {
        if (index === failIndex) throw new Error('Simulated write failure');
        commits.push(index);
        slots[index] = staged;
        info[7] = 1;
      } else if (id === COMMAND.SAVE_CONFIG) {
        saves++; info[7] = 0;
        return {payload:new Uint8Array(16)};
      } else if (id !== COMMAND.GET_CONFIG_INFO) throw new Error('Unexpected command ' + id);
      return {payload:info};
    };`);
  return run;
}

test('rename four slots without switching, then Apply once and Save once', async () => {
  const run = namedSlots();
  run(`renameSlot(0,"主力"); renameSlot(1,"FPS"); renameSlot(2,""); renameSlot(3,"赛车");
    slots[2][350] = 173;
    const otherBytes = () => slots.slice(1).map(raw => String(raw.slice(0,PROFILE_SIZE))).join("/");
    const before = otherBytes();`);
  assert.equal(run('cards()'), '主力,FPS,,赛车');
  assert.equal(run('requests'), 0);
  assert.equal(run('hasUnsaved.value && canApply.value && !canSave.value'), true);
  assert.equal(await run('applyDraft()'), true);
  assert.equal(run('names()'), '主力,FPS,,赛车');
  assert.equal(run('otherBytes() === before'), true);
  assert.equal(run('selectedProfile.value'), 0);
  assert.equal(run('saves'), 0);
  assert.equal(run('canSave.value && !hasDraft.value'), true);
  assert.equal(await run('saveConfig()'), true);
  assert.equal(run('saves'), 1);
  assert.equal(run('hasUnsaved.value || appliedRollbackRequired.value'), false);
});

test('inactive names alone support undo, discard and rollback across repeated Apply', async () => {
  const run = namedSlots();
  run('renameSlot(2,"Two"); renameSlot(2,"Old2")');
  assert.equal(run('hasDraft.value'), false);
  run('renameSlot(1,"One"); restoreLocalBaselines()');
  assert.equal(run('cards()'), 'Old0,Old1,Old2,Old3');
  assert.equal(run('requests'), 0);
  run('renameSlot(1,"One")');
  assert.equal(run('canApply.value && hasDraft.value && hasUnsaved.value'), true);
  assert.equal(await run('applyDraft()'), true);
  run('renameSlot(1,"Next"); renameSlot(3,"Three")');
  assert.equal(await run('applyDraft()'), true);
  assert.equal(run('names()'), 'Old0,Next,Old2,Three');
  assert.equal(await run('rollbackAppliedChanges()'), true);
  assert.equal(run('cards()'), 'Old0,Old1,Old2,Old3');
  assert.equal(run('names()'), 'Old0,Old1,Old2,Old3');
  assert.equal(run('commits.includes(0)'), false);
});

test('failed slot writes stay pending and retry skips acknowledged slots', async () => {
  const run = namedSlots();
  run('renameSlot(1,"One"); renameSlot(2,"Two"); failIndex = 2');
  assert.equal(await run('applyDraft()'), false);
  assert.equal(run('names()'), 'Old0,One,Old2,Old3');
  assert.equal(run('cards()'), 'Old0,One,Two,Old3');
  assert.equal(run('canApply.value && !canSave.value && appliedRollbackRequired.value'), true);
  run('failIndex = -1');
  assert.equal(await run('applyDraft()'), true);
  assert.equal(run('commits.join()'), '1,2');
  assert.equal(run('saves'), 0);
});

test('older firmware and busy sessions cannot stage slot names', () => {
  const run = namedSlots();
  run('busy.value = true; renameSlot(2,"No"); busy.value = false; configInfo.value.profile_size = PROFILE_SIZE; renameSlot(1,"No")');
  assert.equal(run('hasDraft.value'), false);
  assert.equal(run('cards()'), 'Old0,Old1,Old2,Old3');
});

test('reconnect compares pending and applied names against acknowledged RAM', async () => {
  const run = namedSlots();
  run('renameSlot(1,"New")');
  assert.equal(await run('slotNamesMatch()'), true);
  run('writeProfileName(slots[1],"External")');
  assert.equal(await run('slotNamesMatch()'), false);
  run('writeProfileName(slots[1],"Old1")');
  assert.equal(await run('applyDraft()'), true);
  assert.equal(await run('slotNamesMatch()'), true);
  run('writeProfileName(slots[1],"Old1")');
  assert.equal(await run('slotNamesMatch()'), false);
});

test('Update badge tracks the connected hardware and clears for IAP or disconnect', async () => {
  const run = harness();
  run(`firmwareReleases.value = {A:[{build:2026111805,version:'0.8.0',url:null}]};
    firmwareBuildVersion.value = 2026110901; connected.value = true;`);
  await run('readConnectionInfo()');
  assert.equal(run('firmwareUpdate.value.version'), '0.8.0');
  run('firmwareBuildVersion.value = 2026111805');
  assert.equal(run('firmwareUpdate.value'), null);
  run('firmwareBuildVersion.value = 2026110901; connected.value = false');
  assert.equal(run('firmwareUpdate.value'), null);
  run('connected.value = true; iapMode.value = true');
  assert.equal(run('firmwareUpdate.value'), null);
  run('iapMode.value = false; client.sendCommand = async id => { if (id === 0x22) throw Error("timeout"); return {status:2}; };');
  await run('readConnectionInfo()');
  assert.equal(run('firmwareUpdate.value'), null);
});
