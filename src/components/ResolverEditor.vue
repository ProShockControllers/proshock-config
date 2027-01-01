<template>
  <section class="resolver-editor">
    <div v-if="errors.length" class="resolver-errors" role="alert">
      <strong>Fix before Apply</strong><span>{{ errors[0] }}</span>
      <button type="button" class="text-button" @click="emit('update', createDefaultResolver())">Reset Resolver</button>
    </div>
    <div v-else-if="capacityWarnings.length" class="resolver-capacity-warning" role="status">
      <strong>Capacity</strong><span>{{ capacityWarnings.join(" · ") }}</span>
    </div>

    <div class="mapping-workspace">
      <div class="controller-stage">
        <header class="mapping-toolbar">
          <div class="mapping-source-tools">
            <button
              type="button"
              class="input-drawer-button"
              :class="{ active: inputDrawerOpen }"
              @click="toggleInputDrawer"
            >
              <span>All inputs</span><small>26</small>
            </button>
            <button
              type="button"
              class="input-drawer-button"
              :class="{ active: comboDrawerOpen }"
              @click="toggleComboDrawer"
            >
              <span>Combos</span><small>{{ resolver.combos.length }}/4</small>
            </button>
            <!-- Temporary SVG hotspot debug entry. Uncomment when re-measuring. -->
            <!--
            <button
              type="button"
              class="input-drawer-button hotspot-debug-toggle"
              :class="{ active: hotspotDebugEnabled }"
              @click="toggleHotspotDebug"
            >
              <span>Debug points</span><small>SVG</small>
            </button>
            -->
          </div>
          <div class="mapping-toolbar-modes">
            <div class="layer-switcher" aria-label="Mapping layer">
              <button v-for="item in layerChoices" :key="item.id" type="button" :class="{ active: editingLayer === item.id }" @click="editingLayer = item.id">{{ item.label }}</button>
            </div>

          </div>
        </header>
        <div class="mapping-preview">
        <div
          class="controller-map"
          :class="{ 'hotspot-debug-active': hotspotDebugEnabled }"
          @click="captureHotspotPoint"
        >
          <MappingControllerArtwork
            class="mapping-controller-art"
          />
          <button
            v-for="hotspot in visibleHotspots"
            :key="hotspot.source"
            type="button"
            class="controller-hotspot mapping-key-hint"
            :class="{
              active: selectedComboIndex === null && selectedSource === hotspot.source,
              pressed: pressedSources.has(hotspot.source),
              'debug-target': hotspotDebugEnabled && debugSource === hotspot.source,
              'debug-marked': hotspotDebugEnabled && debugMarkedSources.has(hotspot.source),
            }"
            :style="{ left: `${hotspot.x}%`, top: `${hotspot.y}%` }"
            :aria-label="mappingHint(hotspot.source)"
            :data-key-hint="mappingHint(hotspot.source)"
            data-i18n-ignore
            @click="selectSource(hotspot.source)"
          >
            <span>{{ hotspot.short }}</span>
          </button>
        </div>
        <ExtraButtonStrip interactive :pressed-sources="pressedSources" :hints="extraButtonHints"
          :selected="selectedComboIndex === null ? selectedSource : null" @select="selectSource" />
        </div>
        <div class="selection-dock">
          <span>
            <small>Selected input</small>
            <strong data-i18n-ignore>{{ selectedTargetName }}</strong>
            <em>{{ selectedTargetMeta }}</em>
          </span>
          <i>→</i>
          <span>
            <small>{{ selectedComboIndex !== null ? "Combo result" : editingLayer ? "Layer assignment" : "Current assignment" }}</small>
            <strong class="accent" :data-i18n-ignore="isGamepadAction(selectedTargetAction) ? '' : null">{{ actionLabel(selectedTargetAction) }}</strong>
            <em v-if="selectedComboIndex !== null">Triggers after the full chord</em>
            <em v-else-if="editingLayer && !layerOverride(selectedSource)">Inherited from Base</em>
            <em v-else>{{ layerChoices.find((item) => item.id === editingLayer)?.label }}</em>
          </span>
        </div>

        <aside v-if="inputDrawerOpen" class="input-drawer">
          <header>
            <div><span>Physical controls</span><small>Select without using the device map</small></div>
            <button type="button" aria-label="Close input list" @click="inputDrawerOpen = false">×</button>
          </header>
          <label class="source-search"><span class="visually-hidden">Search physical inputs</span><input v-model="sourceQuery" placeholder="Search inputs or GPIO"></label>
          <div class="input-drawer-groups">
            <div v-for="group in filteredGroups" :key="group.id" class="source-group">
              <h3>{{ group.label }}</h3>
              <button
                v-for="sourceId in group.sources"
                :key="sourceId"
                type="button"
                :class="{ active: selectedSource === sourceId, pressed: pressedSources.has(sourceId), reserved: sourceId >= 26 }"
                :disabled="sourceId >= 26"
                @click="selectSource(sourceId)"
              >
                <span><strong data-i18n-ignore>{{ SOURCE_NAMES[sourceId] }}</strong><small>{{ sourceMeta(sourceId) }}</small></span>
                <b :data-i18n-ignore="isGamepadAction(effectiveAction(sourceId)) ? '' : null">{{ actionLabel(effectiveAction(sourceId)) }}</b>
              </button>
            </div>
          </div>
        </aside>

        <aside v-if="comboDrawerOpen" class="input-drawer combo-mapping-drawer">
          <header>
            <div><span>Combo inputs</span><small>Select a chord, then assign its result on the right</small></div>
            <button type="button" aria-label="Close combo list" @click="comboDrawerOpen = false">×</button>
          </header>
          <section class="system-combo-shortcuts" aria-label="Built-in system shortcuts">
            <header><span>System shortcuts</span><small>Built into firmware · PS is always the Leader · 100 ms window</small></header>
            <div v-for="shortcut in systemCombos" :key="shortcut.direction">
              <span><b>PS</b><i>Leader</i><strong>+</strong><b>{{ shortcut.direction }}</b></span>
              <em>Profile {{ shortcut.profile }}</em>
            </div>
          </section>
          <div class="combo-slot-list">
            <button
              v-for="index in 4"
              :key="index"
              type="button"
              :class="{ active: selectedComboIndex === index - 1, locked: index - 1 > resolver.combos.length }"
              :disabled="index - 1 > resolver.combos.length"
              @click="selectCombo(index - 1)"
            >
              <span>
                <strong>Combo {{ index }}</strong>
                <small v-if="resolver.combos[index - 1]"><span data-i18n-ignore>{{ comboMemberLabel(resolver.combos[index - 1]) }}</span> · Leader: <span data-i18n-ignore>{{ SOURCE_NAMES[resolver.combos[index - 1].leader_source_id] }}</span></small>
                <small v-else>{{ index - 1 === resolver.combos.length ? "Create chord" : "Create the previous combo first" }}</small>
              </span>
              <b>{{ resolver.combos[index - 1] ? actionLabel(resolver.combos[index - 1].action_id) : "+" }}</b>
            </button>
          </div>
        </aside>

        <aside v-if="comboDrawerOpen && selectedCombo" class="input-drawer combo-editor-drawer">
          <header>
            <button type="button" class="combo-editor-back" aria-label="Back to Combo list" @click="closeComboEditor">←</button>
            <div>
              <span>Combo {{ selectedComboIndex + 1 }}</span>
              <small><span data-i18n-ignore>{{ comboMemberLabel(selectedCombo) }}</span> · Leader: <span data-i18n-ignore>{{ SOURCE_NAMES[selectedCombo.leader_source_id] }}</span></small>
            </div>
            <button type="button" aria-label="Close Combo drawers" @click="comboDrawerOpen = false">×</button>
          </header>
          <div class="combo-editor-actions">
            <button type="button" class="primary" :disabled="!connected || comboCaptureActive" @click="startComboCapture">Record on controller</button>
            <button type="button" class="text-button danger-text" @click="removeSelectedCombo">Remove Combo</button>
          </div>
          <div class="combo-editor-scroll">
            <div v-if="comboCaptureState !== 'idle'" class="combo-capture-status" :class="comboCaptureState">
              <span><i></i><strong>{{ comboCaptureLabel }}</strong></span>
              <small>{{ comboCaptureDetail }}</small>
              <button v-if="comboCaptureActive" type="button" class="text-button" @click="stopComboCapture">Cancel</button>
              <button v-else type="button" class="text-button" @click="resetComboCapture">Dismiss</button>
            </div>
            <div class="combo-member-grid">
              <button
                v-for="sourceId in 26"
                :key="sourceId"
                type="button"
                data-i18n-ignore
                :class="{ active: hasComboSource(selectedCombo, sourceId - 1), leader: selectedCombo.leader_source_id === sourceId - 1 }"
                @click="toggleComboSource(selectedComboIndex, sourceId - 1)"
              >{{ SOURCE_NAMES[sourceId - 1] }}</button>
            </div>
            <div class="combo-inline-options">
              <label>Leader<select :value="selectedCombo.leader_source_id" data-i18n-ignore @change="updateCombo(selectedComboIndex, 'leader_source_id', Number($event.target.value))"><option v-for="sourceId in comboSources(selectedCombo)" :key="sourceId" :value="sourceId">{{ SOURCE_NAMES[sourceId] }}</option></select></label>
              <p class="combo-leader-warning"><strong>Leader adds latency.</strong> Its normal Mapping can be delayed by up to 100 ms while firmware waits for the chord. Other members may be held before pressing the Leader, which acts as the Combo activation key.</p>
              <label class="check-field"><input type="checkbox" :checked="selectedCombo.consume" @change="updateCombo(selectedComboIndex, 'consume', $event.target.checked)"> Consume members</label>
              <label class="check-field"><input type="checkbox" :checked="selectedCombo.exact" @change="updateCombo(selectedComboIndex, 'exact', $event.target.checked)"> Exact chord only</label>
            </div>
          </div>
        </aside>
      </div>

      <aside v-if="hotspotDebugEnabled" class="assignment-panel hotspot-debug-panel">
        <header>
          <span>SVG hotspot debug</span>
          <small>VIEWBOX 600 × 400</small>
        </header>
        <div class="hotspot-debug-body">
          <p>选择按钮后点击手柄图。坐标由 SVG 的 <code>getScreenCTM()</code> 反算，百分比始终相对于 SVG viewBox。</p>
          <label class="hotspot-debug-auto">
            <input v-model="debugAutoAdvance" type="checkbox">
            <span>打点后自动选择下一个按钮</span>
          </label>
          <div class="hotspot-debug-list">
            <button
              v-for="hotspot in frontHotspotDraft"
              :key="hotspot.source"
              type="button"
              :class="{ active: debugSource === hotspot.source, marked: debugMarkedSources.has(hotspot.source) }"
              @click="selectDebugSource(hotspot.source)"
            >
              <span data-i18n-ignore><b>{{ hotspot.short }}</b>{{ SOURCE_NAMES[hotspot.source] }}</span>
              <code>{{ formatHotspotCoordinate(hotspot) }}</code>
            </button>
          </div>
          <div v-if="lastDebugPoint" class="hotspot-debug-readout">
            <strong data-i18n-ignore>{{ SOURCE_NAMES[lastDebugPoint.source] }}</strong>
            <span>SVG: {{ lastDebugPoint.svgX }}, {{ lastDebugPoint.svgY }}</span>
            <span>Percent: {{ lastDebugPoint.x }}%, {{ lastDebugPoint.y }}%</span>
          </div>
          <textarea
            class="hotspot-debug-output"
            :value="debugHotspotCode"
            aria-label="Generated front hotspot coordinates"
            readonly
          ></textarea>
        </div>
        <footer class="hotspot-debug-footer">
          <span>{{ debugMarkedSources.size }}/18 marked</span>
          <button type="button" class="text-button" @click="resetDebugHotspots">Reset</button>
          <button type="button" class="primary" @click="copyDebugHotspots">{{ debugCopyStatus }}</button>
        </footer>
      </aside>

      <aside v-else class="assignment-panel">
        <header>
          <span>Assign</span>
          <small><span data-i18n-ignore>{{ selectedTargetName }}</span> · <span :data-i18n-ignore="isGamepadAction(selectedTargetAction) ? '' : null">{{ actionLabel(selectedTargetAction) }}</span></small>
        </header>
        <div class="assignment-menu">
          <nav class="assignment-families" aria-label="Action categories">
            <button
              v-for="family in actionFamilies"
              :key="family.id"
              type="button"
              :class="{ active: activeActionFamily === family.id }"
              :disabled="!family.count && family.id !== 'Macro'"
              @click="activeActionFamily = family.id"
            >
              <span>{{ family.icon }}</span>
              <b>{{ family.label }}</b>
              <small>{{ family.count }}</small>
            </button>
          </nav>
          <div class="action-menu-column" :class="{ 'has-keyboard-search': activeFamilyMeta.id === 'Keyboard' }">
            <div class="action-menu-heading">
              <span>{{ activeFamilyMeta.label }}</span>
              <small>{{ familyActions.length }} available</small>
            </div>
            <label v-if="activeFamilyMeta.id === 'Keyboard'" class="keyboard-action-search">
              <input v-model="keyboardQuery" type="search" placeholder="Search keyboard keys" aria-label="Search keyboard keys">
            </label>
            <div v-if="activeActionFamily === 'Macro' && !familyActions.length" class="empty-action-family">
              <span>No macros recorded</span>
              <button type="button" class="primary" @click="openManagerDrawer('macros')">Record macro</button>
            </div>
            <div v-else class="action-list">
              <button
                v-for="action in familyActions"
                :key="action.id"
                type="button"
                :class="{ active: selectedTargetAction === action.id }"
                @click="assignAction(action.id)"
              >
                <MacroOutputIcons
                  v-if="action.family === 'Gamepad'"
                  class="action-gamepad-icon"
                  :mask="1 << (action.id - ACTION.GAMEPAD_FIRST)"
                  compact
                />
                <span v-else class="action-family-glyph">{{ actionGlyph(action) }}</span>
                <span class="action-list-copy">
                  <strong :data-i18n-ignore="['Gamepad', 'Keyboard'].includes(action.family) ? '' : null">{{ action.label }}</strong>
                  <small>{{ actionDescriptor(action) }}</small>
                </span>
                <b v-if="selectedTargetAction === action.id">Assigned</b>
              </button>
            </div>
          </div>
        </div>
        <footer>
          <nav class="resolver-manager-links" aria-label="Resolver management tools">
            <button type="button" @click="openManagerDrawer('macros')"><span>Macros</span><small>{{ stepCount }}/10</small></button>
            <button type="button" @click="openManagerDrawer('layers')"><span>Layers</span><small>{{ overrideCount }}/8</small></button>
          </nav>
          <div class="assignment-utilities">
            <button v-if="selectedComboIndex === null && editingLayer" type="button" class="inherit-button" @click="removeOverride(selectedSource)">Inherit from Base</button>
            <button type="button" class="text-button" @click="resetSelected">Reset selected</button>
          </div>
        </footer>
      </aside>

      <div v-if="openManager" class="resolver-manager-scrim" @click.self="openManager = null">
        <aside class="resolver-manager-drawer" :aria-label="`Manage ${managerTitle}`">
          <header class="manager-drawer-header">
            <div><span>Manage</span><strong>{{ managerTitle }}</strong></div>
            <button type="button" aria-label="Close manager" @click="openManager = null">×</button>
          </header>
          <div class="manager-drawer-body">
    <div v-if="openManager === 'macros'" class="resolver-tool-page">
      <header class="tool-page-heading">
        <div><h2>Macros</h2><p>Choose a slot to edit a macro, build steps manually, or record controller input.</p></div>
        <span class="capacity-chip">{{ stepCount }} / 10 steps</span>
      </header>
      <CompetitiveRiskWarning />
      <div class="macro-slot-grid">
        <button
          v-for="index in 4"
          :key="index"
          type="button"
          class="macro-slot-card"
          :class="{ filled: resolver.macros[index - 1], locked: index - 1 > resolver.macros.length || (!resolver.macros[index - 1] && stepCount >= 10) }"
          :disabled="index - 1 > resolver.macros.length || (!resolver.macros[index - 1] && stepCount >= 10)"
          @click="openMacroRecorder(index - 1)"
        >
          <span class="macro-slot-heading">
            <b>Macro {{ index }}</b>
            <small v-if="resolver.macros[index - 1]">Edit</small>
            <small v-else-if="index - 1 === resolver.macros.length">Create macro</small>
            <small v-else>Locked</small>
          </span>
          <span v-if="resolver.macros[index - 1]" class="macro-slot-preview">
            <span v-for="(step, stepIndex) in resolver.macros[index - 1].steps" :key="stepIndex">
              <MacroOutputIcons :mask="step.output_mask" compact />
              <small>{{ step.duration_4ms * 4 }} ms</small>
            </span>
          </span>
          <span v-else class="macro-slot-empty">{{ index - 1 === resolver.macros.length ? "+" : "Create the previous slot first" }}</span>
        </button>
      </div>
      <p class="macro-slot-note">Slots are stored in order. Clearing one slot also shifts the following slots forward.</p>
    </div>

    <div v-else class="resolver-tool-page">
      <header class="tool-page-heading">
        <div><h2>Sparse layer overrides</h2><p>Layer 2 wins over Layer 1. Inputs without an override inherit their Base assignment.</p></div>
        <span class="capacity-chip">{{ overrideCount }} / 8 shared overrides</span>
      </header>
      <div class="layer-cards">
        <article v-for="(layer, layerIndex) in resolver.layers" :key="layerIndex">
          <header><div><span>LAYER {{ layerIndex + 1 }}</span><strong>{{ layer.overrides.length }} override{{ layer.overrides.length === 1 ? "" : "s" }}</strong></div><button type="button" @click="editingLayer = layerIndex + 1; openManager = null">Open visual editor</button></header>
          <div v-if="!layer.overrides.length" class="layer-empty">No differences from Base.</div>
          <div v-for="entry in layer.overrides" :key="entry.source_id" class="layer-diff">
            <span><strong data-i18n-ignore>{{ SOURCE_NAMES[entry.source_id] }}</strong><small>Base · <span :data-i18n-ignore="isGamepadAction(resolver.base_mapping[entry.source_id]) ? '' : null">{{ actionLabel(resolver.base_mapping[entry.source_id]) }}</span></small></span>
            <b :data-i18n-ignore="isGamepadAction(entry.action_id) ? '' : null">{{ actionLabel(entry.action_id) }}</b>
            <button type="button" class="text-button" @click="removeLayerEntry(layerIndex, entry.source_id)">Remove</button>
          </div>
        </article>
      </div>
      <div class="layer-guidance"><strong>Activation lives in Mapping</strong><span>Assign any physical input to “Layer 1/2 · Momentary” or “Toggle”. Momentary release tracks the physical owner even when the layer changes its assignment.</span></div>
    </div>
          </div>
        </aside>
      </div>

      <Teleport to="body">
        <dialog v-if="macroRecorderSlot !== null" ref="macroDialog" class="macro-recorder-modal" aria-label="Edit macro" @cancel.prevent="requestMacroClose">
          <header>
            <div><span>{{ recorderExisting ? "Edit macro" : "New macro" }}</span><strong>Macro {{ macroRecorderSlot + 1 }}</strong></div>
            <button type="button" aria-label="Close macro recorder" @click="requestMacroClose">×</button>
          </header>
          <div ref="recorderBody" class="macro-recorder-body" :inert="discardPending" @scroll="trackRecorderScroll">
            <div class="macro-live-input">
              <span>Current input</span>
              <MacroOutputIcons :mask="liveOutputMask" />
              <small>{{ liveOutputLabel }}</small>
            </div>

            <div class="macro-recorded-preview">
              <header><span>Macro sequence</span></header>
              <div v-if="!visibleSteps.length && !isRecording" class="macro-recording-empty">Add a step to build a macro, or connect a controller to record input.</div>
              <div v-else class="macro-recording-steps">
                <div
                  v-for="(step, stepIndex) in visibleSteps"
                  :key="stepIndex"
                  class="macro-recording-step"
                  :class="{ editing: editingStepIndex === stepIndex }"
                >
                  <b>{{ stepIndex + 1 }}</b>
                  <MacroOutputIcons :mask="step.output_mask" compact />
                  <label>
                    <input
                      type="number"
                      min="4"
                      max="1020"
                      step="4"
                      :value="step.duration_input ?? step.duration_4ms * 4"
                      :aria-invalid="!!stepDuration(step).error"
                      :disabled="isRecording"
                      aria-label="Step duration in milliseconds"
                      @input="updateRecordedStepDuration(stepIndex, $event)"
                    >
                    <span>ms</span>
                  </label>
                  <button
                    type="button"
                    class="macro-step-edit"
                    :class="{ active: editingStepIndex === stepIndex }"
                    :aria-expanded="editingStepIndex === stepIndex"
                    :disabled="isRecording"
                    @click="toggleRecordedStepEditor(stepIndex)"
                  >{{ editingStepIndex === stepIndex ? "Done" : "Edit" }}</button>
                  <button
                    type="button"
                    class="macro-step-remove"
                    :disabled="isRecording"
                    aria-label="Remove captured step"
                    @click="removeRecordedStep(stepIndex)"
                  >×</button>
                  <div class="macro-step-tools">
                    <button type="button" :disabled="isRecording || stepIndex === 0" aria-label="Move step up" @click="moveRecordedStep(stepIndex, -1)">↑</button>
                    <button type="button" :disabled="isRecording || stepIndex === recordedSteps.length - 1" aria-label="Move step down" @click="moveRecordedStep(stepIndex, 1)">↓</button>
                    <button type="button" :disabled="isRecording || recordedSteps.length >= recorderStepLimit" @click="addRecordedStep(stepIndex + 1, step)">Duplicate step</button>
                    <button type="button" :disabled="isRecording || recordedSteps.length >= recorderStepLimit" @click="addRecordedStep(stepIndex + 1)">Insert pause after</button>
                  </div>
                  <p v-if="stepDuration(step).error" class="macro-step-note error" role="alert">{{ stepDuration(step).error }}</p>
                  <p v-else-if="Number(step.duration_input ?? step.duration_4ms * 4) !== stepDuration(step).milliseconds" class="macro-step-note">Stored duration: {{ stepDuration(step).milliseconds }} ms</p>
                  <div v-if="editingStepIndex === stepIndex" class="macro-step-editor">
                    <header>
                      <span>Step output</span>
                      <button type="button" :class="{ active: step.output_mask === 0 }" @click="setRecordedStepPause(stepIndex)">Pause</button>
                    </header>
                    <div class="macro-step-output-picker">
                      <button
                        v-for="outputId in 18"
                        :key="outputId"
                        type="button"
                        :class="{ active: step.output_mask & (1 << (outputId - 1)) }"
                        :aria-pressed="!!(step.output_mask & (1 << (outputId - 1)))"
                        :aria-label="`Toggle ${SOURCE_NAMES[outputId - 1]}`"
                        :title="SOURCE_NAMES[outputId - 1]"
                        data-i18n-ignore
                        @click="toggleRecordedStepOutput(stepIndex, outputId - 1)"
                      >
                        <MacroOutputIcons :mask="1 << (outputId - 1)" compact />
                        <span>{{ SOURCE_NAMES[outputId - 1] }}</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div class="macro-add-steps">
              <button type="button" :disabled="isRecording || recordedSteps.length >= recorderStepLimit" @click="addRecordedStep(recordedSteps.length, { output_mask: 1, duration_4ms: 25 })">Add button step</button>
              <button type="button" :disabled="isRecording || recordedSteps.length >= recorderStepLimit" @click="addRecordedStep(recordedSteps.length)">Add pause</button>
              <small>Remaining steps: {{ recorderStepLimit - visibleSteps.length }}</small>
            </div>
            <p v-if="!connected" class="support-note">Connect a controller to record. Manual editing remains available offline.</p>
            <p class="support-note">Recording uses live snapshots about every 50 ms and may miss short presses. The 4 ms step size is storage precision.</p>
            <p class="support-note">Step durations use 4 ms increments (4–1020 ms). Other values are rounded to the nearest increment.</p>
            <div class="macro-option-mode">
              <span>Next recording starts</span>
              <div>
                <button type="button" :class="{ active: recorderStartMode === 'record' }" :disabled="isRecording" @click="recorderStartMode = 'record'">On Record</button>
                <button type="button" :class="{ active: recorderStartMode === 'first-input' }" :disabled="isRecording" @click="recorderStartMode = 'first-input'">First input</button>
              </div>
            </div>

            <div class="macro-option-mode">
              <span>Trigger mode</span>
              <div>
                <button v-for="mode in MACRO_MODES" :key="mode.id" type="button" :class="{ active: recorderMode === mode.id }" :aria-pressed="recorderMode === mode.id" @click="setRecorderMode(mode.id)">{{ mode.label }}</button>
              </div>
            </div>
            <div class="macro-playback-options">
              <label><input v-model="recorderLoop" type="checkbox"> <span>Loop sequence</span></label>
              <label><input v-model="recorderHoldLast" type="checkbox"> <span>Hold last step</span></label>
              <p v-if="recorderLoop && recorderHoldLast">Loop takes priority over holding the last step.</p>
              <p v-if="recorderMode === 0 && recorderHoldLast" role="alert">Once mode cannot hold the last step. Turn off Hold last step or change the trigger mode.</p>
            </div>
            <p class="support-note">Complete editing updates this Profile draft. Apply sends it to RAM; Save persists it.</p>
            <p v-if="recorderError" class="resolver-errors" role="alert">{{ recorderError }}</p>
          </div>
          <div class="macro-recorder-status" :class="{ recording: isRecording, waiting: recordingWaitingForInput }">
            <i></i>
            <span role="status" :class="{ 'macro-recording-notice': !isRecording && recordingNotice }">{{ recorderStatusLabel }}</span>
            <span class="macro-recorder-count">{{ visibleSteps.length }} / {{ recorderStepLimit }} steps</span>
            <b>{{ isRecording ? formatDuration(recordingElapsedMs) : (resolvedSteps.error ? "—" : formatDuration(resolvedSteps.totalMs)) }}</b>
          </div>
          <footer v-if="discardPending">
            <span role="alert">Discard changes to this macro?</span>
            <button type="button" class="danger-text" @click="closeMacroRecorder">Discard changes</button>
            <button ref="keepEditingButton" type="button" class="primary" @click="keepEditingMacro">Keep editing</button>
          </footer>
          <footer v-else>
            <button v-if="recorderExisting && !isRecording" type="button" class="text-button danger-text" @click="clearRecordedMacro">Clear slot</button>
            <button v-if="previousTake && !isRecording" type="button" class="text-button" @click="restorePreviousTake">Restore previous take</button>
            <button ref="cancelMacroButton" type="button" @click="requestMacroClose">Cancel</button>
            <button v-if="!isRecording" type="button" class="record-button" :disabled="!connected || recorderStepLimit <= 0" @click="startMacroRecording"><i></i>{{ recorderDirty ? "Record again" : "Record" }}</button>
            <button v-else type="button" class="stop-recording-button" @click="stopMacroRecording">Stop</button>
            <button type="button" class="primary" :disabled="isRecording || !recorderDirty || !recordedSteps.length" @click="saveMacroRecording">Complete editing</button>
          </footer>
        </dialog>
      </Teleport>
    </div>
  </section>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, ref, watch } from "vue";
import { advanceMacroCapture, createMacroCapture } from "../macro-capture.js";
import { cloneMacroDraft, insertMacroStep, moveMacroStep, parseStepDuration, removeMacroSlot, resolveMacroSteps } from "../macro-editor.js";
import CompetitiveRiskWarning from "./CompetitiveRiskWarning.vue";
import MacroOutputIcons from "./MacroOutputIcons.vue";
import { translate } from "../i18n.js";
import ExtraButtonStrip from "./ExtraButtonStrip.vue";
import { physicalPressedSources } from "../physical-input.js";
import MappingControllerArtwork from "./MappingControllerArtwork.vue";
import {
  COMBO_CAPTURE_POLL_MS,
  advanceComboCapture,
  createComboCaptureTracker,
  sourceIdsFromMask,
} from "../combo-capture.js";
import {
  ACTION,
  ACTION_OPTIONS,
  GYRO_TOGGLE_MIN_BUILD,
  canMapKeyboard,
  isKeyboardAction,
  GPIO_NAMES,
  MACRO_MODES,
  SOURCE_GROUPS,
  SOURCE_NAMES,
  actionLabel,
  createDefaultResolver,
  validateResolver,
} from "../resolver-schema.js";

const props = defineProps({
  firmwareBuildVersion: Number,
  resolver: Object,
  raw: Object,
  connected: Boolean,
  readDigitalInput: Function,
});
const emit = defineEmits(["update"]);
const openManager = ref(null);
const selectedSource = ref(0);
const editingLayer = ref(0);
const sourceQuery = ref("");
const inputDrawerOpen = ref(false);
const comboDrawerOpen = ref(false);
const selectedComboIndex = ref(null);
const comboCaptureState = ref("idle");
const comboCaptureMask = ref(0);
const comboCaptureLimited = ref(false);
const comboCaptureError = ref("");
const activeActionFamily = ref("Gamepad");
const keyboardQuery = ref("");
const hotspotDebugEnabled = ref(false);
const debugSource = ref(0);
const debugAutoAdvance = ref(true);
const debugMarkedSources = ref(new Set());
const lastDebugPoint = ref(null);
const debugCopyStatus = ref("Copy array");
const macroRecorderSlot = ref(null);
const isRecording = ref(false);
const recordedSteps = ref([]);
const captureSteps = ref([]);
const visibleSteps = computed(() => isRecording.value ? captureSteps.value : recordedSteps.value);
const previousTake = ref(null);
const discardPending = ref(false);
const keepEditingButton = ref(null);
const cancelMacroButton = ref(null);
const recorderBody = ref(null);
let followCapture = false;
let lastRecorderScroll = 0;
const recorderMode = ref(0);
const recorderLoop = ref(false);
const recorderHoldLast = ref(false);
const recorderError = ref("");
const macroDialog = ref(null);
let recorderSource = null;
let recorderReturnFocus = null;
const recorderStartMode = ref("record");
const recordingWaitingForInput = ref(false);
const editingStepIndex = ref(null);
const recordingElapsedMs = ref(0);
let recordingTimer = null;
let macroCapture = null;
const recordingNotice = ref("");
let comboCaptureTimer = null;
let comboCaptureTracker = null;
const systemCombos = [
  { direction: "↑", profile: 1 },
  { direction: "→", profile: 2 },
  { direction: "↓", profile: 3 },
  { direction: "←", profile: 4 },
];

const resolver = computed(() => props.resolver || createDefaultResolver());
const layerChoices = [
  { id: 0, label: "Base" }, { id: 1, label: "Layer 1" }, { id: 2, label: "Layer 2" },
];
const ACTION_FAMILIES = [
  { id: "Gamepad", label: "Gamepad", icon: "◉" },
  { id: "Keyboard", label: "Keyboard", icon: "⌨" },
  { id: "Motion", label: "Motion", icon: "↻" },
  { id: "Macro", label: "Macros", icon: "M" },
  { id: "Layer", label: "Layers", icon: "L" },
  { id: "Profile", label: "Profiles", icon: "P" },
  { id: "None", label: "Disabled", icon: "—" },
];
const frontHotspots = [
  [0, "□", 71.86, 30.39], [1, "×", 78.71, 41.32],
  [2, "○", 85.43, 30.18], [3, "△", 78.57, 19.89],
  [4, "L1", 27.29, 8.53], [5, "R1", 72.86, 9.61],
  [6, "L2", 16.86, 9.18], [7, "R2", 81.86, 8.96],
  [8, "SH", 31.29, 16.46], [9, "OP", 68.29, 16.03],
  [10, "L3", 35.57, 49.04], [11, "R3", 64.86, 48.82],
  [12, "PS", 50.14, 49.89], [13, "TP", 49.43, 22.68],
  [14, "↑", 21.29, 22.68], [15, "→", 26.57, 31.25],
  [16, "↓", 21.43, 38.11], [17, "←", 16.14, 30.61],
].map(([source, short, x, y]) => ({ source, short, x, y }));
const frontHotspotDraft = ref(frontHotspots.map((hotspot) => ({ ...hotspot })));
const visibleHotspots = computed(() => hotspotDebugEnabled.value ? frontHotspotDraft.value : frontHotspots);
const debugHotspotCode = computed(() => {
  const entries = frontHotspotDraft.value.map((hotspot) => (
    `  [${hotspot.source}, ${JSON.stringify(hotspot.short)}, ${hotspot.x}, ${hotspot.y}],`
  ));
  return `const frontHotspots = [\n${entries.join("\n")}\n];`;
});
const overrideCount = computed(() => resolver.value.layers.flatMap((layer) => layer.overrides).length);
const stepCount = computed(() => resolver.value.macros.flatMap((macro) => macro.steps).length);
const errors = computed(() => validateResolver(resolver.value));
const capacityWarnings = computed(() => {
  const warnings = [];
  if (overrideCount.value >= 7) warnings.push(`${overrideCount.value}/8 overrides`);
  if (stepCount.value >= 9) warnings.push(`${stepCount.value}/10 macro steps`);
  if (resolver.value.combos.length >= 4) warnings.push(`${resolver.value.combos.length}/4 combos`);
  return warnings;
});
const managerTitle = computed(() => ({
  macros: "Macros",
  layers: "Layers",
}[openManager.value] || ""));
const selectedCombo = computed(() => (
  selectedComboIndex.value === null ? null : resolver.value.combos[selectedComboIndex.value]
));
const selectedTargetName = computed(() => (
  selectedComboIndex.value === null ? SOURCE_NAMES[selectedSource.value] : `Combo ${selectedComboIndex.value + 1}`
));
const selectedTargetMeta = computed(() => (
  selectedComboIndex.value === null
    ? sourceMeta(selectedSource.value)
    : selectedCombo.value ? comboMemberLabel(selectedCombo.value) : "New chord"
));
const selectedTargetAction = computed(() => (
  selectedComboIndex.value === null ? effectiveAction(selectedSource.value) : selectedCombo.value?.action_id ?? ACTION.NONE
));
const recorderExisting = computed(() => (
  macroRecorderSlot.value === null ? null : resolver.value.macros[macroRecorderSlot.value]
));
const recorderStepLimit = computed(() => (
  10 - stepCount.value + (recorderExisting.value?.steps.length || 0)
));
const liveOutputMask = computed(() => {
  let mask = (props.raw?.buttons || 0) & 0x3fff;
  const hat = props.raw?.dpad_hat ?? 8;
  if ([0, 1, 7].includes(hat)) mask |= 1 << 14;
  if ([1, 2, 3].includes(hat)) mask |= 1 << 15;
  if ([3, 4, 5].includes(hat)) mask |= 1 << 16;
  if ([5, 6, 7].includes(hat)) mask |= 1 << 17;
  return mask;
});
const liveOutputLabel = computed(() => (
  SOURCE_NAMES.slice(0, 18).filter((_, index) => liveOutputMask.value & (1 << index)).join(" + ") || "No buttons pressed"
));
const resolvedSteps = computed(() => resolveMacroSteps(recordedSteps.value));
// Compare the editable fields so undo and reverting a manual edit also clear the exit guard.
const recorderDirty = computed(() => {
  if (macroRecorderSlot.value === null) return false;
  return recorderMode.value !== recorderSource.mode || recorderLoop.value !== recorderSource.loop
    || recorderHoldLast.value !== recorderSource.hold_last || recordedSteps.value.length !== recorderSource.steps.length
    || recordedSteps.value.some((step, index) => {
      const original = recorderSource.steps[index];
      return step.output_mask !== original.output_mask
        || Number(step.duration_input ?? step.duration_4ms * 4) !== original.duration_4ms * 4;
    });
});
const recorderStatusLabel = computed(() => {
  if (recordingWaitingForInput.value) return "Armed — waiting for first controller input";
  if (isRecording.value) return "Recording controller input";
  if (recordingNotice.value) return recordingNotice.value;
  if (recordingElapsedMs.value && recordedSteps.value.length) return "Recording stopped — steps can be edited";
  return recordedSteps.value.length ? "Editing macro steps" : "Ready to build or record";
});
const pressedSources = computed(() => physicalPressedSources(props.raw));
const filteredGroups = computed(() => {
  const query = sourceQuery.value.trim().toLowerCase();
  return SOURCE_GROUPS.map((group) => ({
    ...group,
    sources: group.sources.filter((source) => !query || SOURCE_NAMES[source].toLowerCase().includes(query)
      || (GPIO_NAMES[source] || "").toLowerCase().includes(query)),
  })).filter((group) => group.sources.length);
});
const availableActions = computed(() => ACTION_OPTIONS.filter((action) => (
  (action.id !== ACTION.GYRO_TOGGLE || props.firmwareBuildVersion >= GYRO_TOGGLE_MIN_BUILD)
  && (action.family !== "Macro" || action.id - ACTION.MACRO_FIRST < resolver.value.macros.length)
  && (!isKeyboardAction(action.id) || (
    !editingLayer.value && selectedComboIndex.value === null
    && canMapKeyboard(resolver.value, selectedSource.value)
  ))
)));
const comboActions = computed(() => availableActions.value);
const targetActions = computed(() => (
  selectedComboIndex.value === null ? availableActions.value : comboActions.value
));
const actionFamilies = computed(() => ACTION_FAMILIES.map((family) => ({
  ...family,
  count: targetActions.value.filter((action) => action.family === family.id).length,
})).filter((family) => !["Keyboard", "Motion"].includes(family.id) || family.count));
const activeFamilyMeta = computed(() => (
  actionFamilies.value.find((family) => family.id === activeActionFamily.value) || actionFamilies.value[0]
));
const familyActions = computed(() => (
  targetActions.value.filter((action) => action.family === activeFamilyMeta.value.id
    && (action.family !== "Keyboard" || action.label.toLowerCase().includes(keyboardQuery.value.trim().toLowerCase())))
));
const comboCaptureActive = computed(() => (
  comboCaptureState.value === "waiting-neutral" || comboCaptureState.value === "capturing"
));
const comboCaptureLabel = computed(() => ({
  "waiting-neutral": "Release every controller button",
  capturing: "Press and hold the Combo",
  complete: "Combo captured",
  error: "Capture stopped",
}[comboCaptureState.value] || ""));
const comboCaptureDetail = computed(() => {
  if (comboCaptureError.value) return comboCaptureError.value;
  const limited = comboCaptureLimited.value ? " · Legacy firmware: K1–K8 unavailable" : "";
  if (comboCaptureState.value === "waiting-neutral") {
    return `Recording starts from a clean neutral state.${limited}`;
  }
  if (comboCaptureState.value === "capturing") {
    const members = sourceIdsFromMask(comboCaptureMask.value).map((source) => SOURCE_NAMES[source]);
    return `${members.join(" + ") || "Waiting for at least two buttons"}${limited}`;
  }
  if (comboCaptureState.value === "complete") {
    return `${comboMemberLabel(selectedCombo.value)} · Leader: ${SOURCE_NAMES[selectedCombo.value.leader_source_id]}${limited}`;
  }
  return "";
});

watch(liveOutputMask, (mask) => {
  if (isRecording.value) updateMacroCapture(mask);
});

watch(comboDrawerOpen, (open) => {
  if (!open) resetComboCapture();
});
watch(() => props.connected, (connected) => {
  if (!connected && isRecording.value) {
    stopMacroRecording();
    recordingNotice.value = "Controller disconnected. Recording stopped; captured steps were preserved.";
  }
  if (!connected && comboCaptureActive.value) {
    clearComboCaptureTimer();
    comboCaptureState.value = "error";
    comboCaptureError.value = "Controller disconnected during Combo capture.";
  }
});

onBeforeUnmount(() => {
  clearRecordingTimer();
  clearComboCaptureTimer();
});

function cloneResolver() {
  return {
    ...resolver.value,
    base_mapping: [...resolver.value.base_mapping],
    layers: resolver.value.layers.map((layer) => ({ ...layer, overrides: layer.overrides.map((entry) => ({ ...entry })) })),
    combos: resolver.value.combos.map((combo) => ({ ...combo })),
    macros: resolver.value.macros.map((macro) => ({ ...macro, steps: macro.steps.map((step) => ({ ...step })) })),
    reserved: new Uint8Array(resolver.value.reserved || 8),
  };
}
function commit(mutator) { const next = cloneResolver(); mutator(next); emit("update", next); }
function isGamepadAction(actionId) {
  return actionId >= ACTION.GAMEPAD_FIRST && actionId < ACTION.GAMEPAD_FIRST + 18;
}
function openManagerDrawer(manager) {
  inputDrawerOpen.value = false;
  comboDrawerOpen.value = false;
  openManager.value = manager;
}
function toggleInputDrawer() {
  comboDrawerOpen.value = false;
  inputDrawerOpen.value = !inputDrawerOpen.value;
}
function toggleComboDrawer() {
  inputDrawerOpen.value = false;
  comboDrawerOpen.value = !comboDrawerOpen.value;
}
function toggleHotspotDebug() {
  hotspotDebugEnabled.value = !hotspotDebugEnabled.value;
  if (!hotspotDebugEnabled.value) return;
  inputDrawerOpen.value = false;
  comboDrawerOpen.value = false;
  selectedComboIndex.value = null;
  debugSource.value = selectedSource.value < 18 ? selectedSource.value : 0;
  debugCopyStatus.value = "Copy array";
}
function selectDebugSource(sourceId) {
  debugSource.value = sourceId;
  selectedSource.value = sourceId;
  debugCopyStatus.value = "Copy array";
}
function roundHotspotCoordinate(value) {
  return Math.round(value * 100) / 100;
}
function formatHotspotCoordinate(hotspot) {
  return `${hotspot.x.toFixed(2)}%, ${hotspot.y.toFixed(2)}%`;
}
function actionDescriptor(action) {
  if (action.family === "Motion") return "Press to mute or restore gyro; disabled sensor is unchanged";
  if (action.family === "Gamepad") {
    const output = action.id - ACTION.GAMEPAD_FIRST;
    if (output < 4) return "Face button";
    if (output < 8) return "Shoulder / trigger";
    if (output < 14) return "System control";
    return "D-pad direction";
  }
  if (action.family === "Keyboard") return action.id >= 0xf0 ? "Modifier key" : "Keyboard key";
  if (action.family === "Macro") return "Recorded sequence";
  if (action.family === "Layer") return "Mapping layer control";
  if (action.family === "Profile") return "Runtime profile control";
  return "No output";
}
function actionGlyph(action) {
  if (action.family === "Motion") return "↻";
  if (action.family === "Keyboard") return "⌨";
  if (action.family === "Macro") return `M${action.id - ACTION.MACRO_FIRST + 1}`;
  if (action.family === "Layer") return "L";
  if (action.family === "Profile") return "P";
  return "—";
}
function captureHotspotPoint(event) {
  if (!hotspotDebugEnabled.value) return;
  const svg = event.currentTarget.querySelector("svg");
  const matrix = svg?.getScreenCTM();
  const viewBox = svg?.viewBox?.baseVal;
  if (!svg || !matrix || !viewBox?.width || !viewBox?.height) return;

  const clientPoint = svg.createSVGPoint();
  clientPoint.x = event.clientX;
  clientPoint.y = event.clientY;
  const svgPoint = clientPoint.matrixTransform(matrix.inverse());
  if (svgPoint.x < viewBox.x || svgPoint.x > viewBox.x + viewBox.width
      || svgPoint.y < viewBox.y || svgPoint.y > viewBox.y + viewBox.height) return;

  const source = debugSource.value;
  const x = roundHotspotCoordinate(((svgPoint.x - viewBox.x) / viewBox.width) * 100);
  const y = roundHotspotCoordinate(((svgPoint.y - viewBox.y) / viewBox.height) * 100);
  frontHotspotDraft.value = frontHotspotDraft.value.map((hotspot) => (
    hotspot.source === source ? { ...hotspot, x, y } : hotspot
  ));
  debugMarkedSources.value = new Set([...debugMarkedSources.value, source]);
  lastDebugPoint.value = {
    source,
    x: x.toFixed(2),
    y: y.toFixed(2),
    svgX: roundHotspotCoordinate(svgPoint.x),
    svgY: roundHotspotCoordinate(svgPoint.y),
  };
  debugCopyStatus.value = "Copy array";
  if (debugAutoAdvance.value && source < frontHotspotDraft.value.length - 1) {
    selectDebugSource(source + 1);
  }
}
function resetDebugHotspots() {
  frontHotspotDraft.value = frontHotspots.map((hotspot) => ({ ...hotspot }));
  debugMarkedSources.value = new Set();
  lastDebugPoint.value = null;
  debugSource.value = 0;
  debugCopyStatus.value = "Copy array";
}
async function copyDebugHotspots() {
  try {
    await navigator.clipboard.writeText(debugHotspotCode.value);
    debugCopyStatus.value = "Copied";
  } catch {
    debugCopyStatus.value = "Select text";
  }
}
function sourceMeta(sourceId) { return GPIO_NAMES[sourceId] || (sourceId >= 26 ? "GPIO unassigned" : `Source ${sourceId}`); }
function layerOverride(sourceId) { return editingLayer.value ? resolver.value.layers[editingLayer.value - 1].overrides.find((entry) => entry.source_id === sourceId) : null; }
function effectiveAction(sourceId) { return layerOverride(sourceId)?.action_id ?? resolver.value.base_mapping[sourceId]; }
/** @brief Describe the selected layer's effective mapping on hover or keyboard focus. */
function mappingHint(sourceId) {
  const action = effectiveAction(sourceId);
  const label = actionLabel(action);
  return `${SOURCE_NAMES[sourceId]} → ${isGamepadAction(action) || isKeyboardAction(action) ? label : translate(label)}`;
}
const extraButtonHints = computed(() => Object.fromEntries(
  Array.from({ length: 8 }, (_, index) => [index + 18, mappingHint(index + 18)]),
));

function selectSource(sourceId) {
  selectedComboIndex.value = null;
  selectedSource.value = sourceId;
  activeActionFamily.value = ACTION_OPTIONS.find((action) => action.id === effectiveAction(sourceId))?.family || "Gamepad";
  inputDrawerOpen.value = false;
}
function assignAction(actionId) {
  commit((next) => {
    if (selectedComboIndex.value !== null) next.combos[selectedComboIndex.value].action_id = actionId;
    else if (!editingLayer.value) next.base_mapping[selectedSource.value] = actionId;
    else {
      const entries = next.layers[editingLayer.value - 1].overrides;
      const entry = entries.find((item) => item.source_id === selectedSource.value);
      if (entry) entry.action_id = actionId;
      else if (overrideCount.value < 8) entries.push({ source_id: selectedSource.value, action_id: actionId });
    }
  });
}
function removeOverride(sourceId) { commit((next) => { next.layers[editingLayer.value - 1].overrides = next.layers[editingLayer.value - 1].overrides.filter((entry) => entry.source_id !== sourceId); }); }
function resetSelected() {
  if (selectedComboIndex.value !== null) assignAction(ACTION.NONE);
  else if (editingLayer.value) removeOverride(selectedSource.value);
  else assignAction(selectedSource.value < 18 ? selectedSource.value + 1 : 0);
}
function addCombo() {
  commit((next) => {
    const firstSource = Math.min(next.combos.length * 2, 6);
    next.combos.push({
      input_mask: (3 << firstSource) >>> 0,
      action_id: ACTION.NONE,
      leader_source_id: firstSource,
      consume: true,
      exact: false,
    });
  });
}
function removeCombo(index) {
  resetComboCapture();
  commit((next) => next.combos.splice(index, 1));
}
function selectCombo(index) {
  stopComboCapture();
  resetComboCapture();
  if (index === resolver.value.combos.length) addCombo();
  selectedComboIndex.value = index;
  editingLayer.value = 0;
  const actionId = resolver.value.combos[index]?.action_id ?? ACTION.NONE;
  activeActionFamily.value = ACTION_OPTIONS.find((action) => action.id === actionId)?.family || "None";
}
function closeComboEditor() {
  resetComboCapture();
  selectedComboIndex.value = null;
}
function removeSelectedCombo() {
  if (selectedComboIndex.value === null) return;
  removeCombo(selectedComboIndex.value);
  selectedComboIndex.value = null;
}
function hasComboSource(combo, sourceId) { return !!((combo.input_mask >>> 0) & (1 << sourceId)); }
function comboSources(combo) { return Array.from({ length: 26 }, (_, index) => index).filter((source) => hasComboSource(combo, source)); }
function comboMemberLabel(combo) {
  const names = comboSources(combo).map((source) => SOURCE_NAMES[source]);
  return names.join(" + ") || "No chord members";
}
function clearComboCaptureTimer() {
  if (comboCaptureTimer !== null) window.clearTimeout(comboCaptureTimer);
  comboCaptureTimer = null;
}
function scheduleComboCapture() {
  clearComboCaptureTimer();
  if (comboCaptureActive.value) {
    comboCaptureTimer = window.setTimeout(pollComboCapture, COMBO_CAPTURE_POLL_MS);
  }
}
function resetComboCapture() {
  clearComboCaptureTimer();
  comboCaptureState.value = "idle";
  comboCaptureMask.value = 0;
  comboCaptureLimited.value = false;
  comboCaptureError.value = "";
  comboCaptureTracker = null;
}
function stopComboCapture() {
  clearComboCaptureTimer();
  if (comboCaptureActive.value) comboCaptureState.value = "idle";
}
function startComboCapture() {
  resetComboCapture();
  if (!props.connected || typeof props.readDigitalInput !== "function") {
    comboCaptureState.value = "error";
    comboCaptureError.value = "Connect a controller before recording a Combo.";
    return;
  }
  comboCaptureTracker = createComboCaptureTracker(
    selectedCombo.value?.leader_source_id ?? null,
  );
  comboCaptureState.value = "waiting-neutral";
  scheduleComboCapture();
}
function finishComboCapture(mask, leader) {
  commit((next) => {
    const combo = next.combos[selectedComboIndex.value];
    combo.input_mask = mask >>> 0;
    combo.leader_source_id = leader;
  });
  clearComboCaptureTimer();
  comboCaptureMask.value = mask >>> 0;
  comboCaptureState.value = "complete";
}
async function pollComboCapture() {
  if (!comboCaptureActive.value) return;
  try {
    const snapshot = await props.readDigitalInput();
    const mask = snapshot.digital_mask & 0x03ffffff;
    const now = performance.now();
    comboCaptureLimited.value = !!snapshot.limited;
    comboCaptureMask.value = mask;
    const result = advanceComboCapture(comboCaptureTracker, mask, now);
    comboCaptureState.value = result.phase;
    if (result.complete) {
      finishComboCapture(result.mask, result.leader);
      return;
    }
    scheduleComboCapture();
  } catch (error) {
    clearComboCaptureTimer();
    comboCaptureState.value = "error";
    comboCaptureError.value = error.message;
  }
}
function toggleComboSource(index, sourceId) {
  commit((next) => {
    const combo = next.combos[index];
    combo.input_mask = (combo.input_mask ^ (1 << sourceId)) >>> 0;
    const members = comboSources(combo);
    if (!members.includes(combo.leader_source_id)) combo.leader_source_id = members[0] ?? 0;
  });
}
function updateCombo(index, field, value) { commit((next) => { next.combos[index][field] = value; }); }
/** @brief Remove a macro while maintaining all mapping references. */
function deleteMacro(index) {
  commit((next) => removeMacroSlot(next, index));
}
/** @brief Open an isolated macro draft in a viewport-level modal. */
async function openMacroRecorder(index) {
  const existing = resolver.value.macros[index];
  recorderSource = cloneMacroDraft(existing);
  recorderReturnFocus = document.activeElement;
  recorderError.value = "";
  recordingNotice.value = "";
  recorderLoop.value = recorderSource.loop;
  recorderHoldLast.value = recorderSource.hold_last;
  macroRecorderSlot.value = index;
  recorderMode.value = existing?.mode ?? 0;
  recordedSteps.value = existing?.steps.map((step) => ({ ...step })) || [];
  recordingWaitingForInput.value = false;
  editingStepIndex.value = null;
  recordingElapsedMs.value = 0;
  await nextTick();
  macroDialog.value?.showModal();
}
/** @brief Release the capture timer on stop, close, or component teardown. */
function clearRecordingTimer() {
  if (recordingTimer !== null) window.clearInterval(recordingTimer);
  recordingTimer = null;
}
/** @brief Yield to someone scrolling back through earlier steps until the next recording. */
function trackRecorderScroll(event) {
  const top = event.target.scrollTop;
  if (top < lastRecorderScroll - 1) followCapture = false;
  lastRecorderScroll = top;
}
/** @brief Reveal new steps inside the sequence scroller without moving the page or the controls. */
async function revealCapturedStep(capture) {
  await nextTick();
  const body = recorderBody.value;
  if (!body || !followCapture || macroCapture !== capture) return;
  const last = body.querySelector(".macro-recording-step:last-child");
  if (!last) return;
  const overflow = last.getBoundingClientRect().bottom - body.getBoundingClientRect().bottom;
  if (overflow > 0) body.scrollTop += overflow + 8;
}
/** @brief Preview a separate take and only replace the draft when the take is usable. */
function updateMacroCapture(mask = liveOutputMask.value, stop = false) {
  if (!macroCapture?.active) return;
  advanceMacroCapture(macroCapture, mask, performance.now(), { stop });
  if (captureSteps.value.length !== macroCapture.steps.length || !macroCapture.active) {
    captureSteps.value = macroCapture.steps.map((step) => ({ ...step }));
    if (captureSteps.value.length) void revealCapturedStep(macroCapture);
  }
  isRecording.value = macroCapture.active;
  recordingWaitingForInput.value = macroCapture.waiting;
  recordingElapsedMs.value = macroCapture.elapsedMs;
  if (isRecording.value) return;
  clearRecordingTimer();

  // A silent re-take must not replace a sequence with a pause, even in On Record mode.
  if (recordedSteps.value.length) {
    if (!captureSteps.value.some((step) => step.output_mask)) {
      recordingNotice.value ||= "No input. Previous steps kept.";
      return;
    }
    previousTake.value = { steps: recordedSteps.value, notice: recordingNotice.value };
  }
  recordedSteps.value = captureSteps.value;
  recordingNotice.value = macroCapture.notice;
}
/** @brief Restore the last replaced sequence while preserving playback option edits. */
function restorePreviousTake() {
  if (isRecording.value || !previousTake.value) return;
  recordedSteps.value = previousTake.value.steps;
  recordingNotice.value = previousTake.value.notice;
  recordingElapsedMs.value = 0;
  previousTake.value = null;
  editingStepIndex.value = null;
  recorderError.value = "";
}
/** @brief Start a fresh capture without clearing any unsaved steps. */
function startMacroRecording() {
  if (discardPending.value || !props.connected || isRecording.value || recorderStepLimit.value <= 0) return;
  clearRecordingTimer();
  captureSteps.value = [];
  editingStepIndex.value = null;
  recorderError.value = "";
  followCapture = true;
  lastRecorderScroll = 0;
  if (recorderBody.value) recorderBody.value.scrollTop = 0;
  macroCapture = createMacroCapture({
    limit: recorderStepLimit.value,
    startMode: recorderStartMode.value,
    mask: liveOutputMask.value,
    now: performance.now(),
  });
  isRecording.value = macroCapture.active;
  recordingWaitingForInput.value = macroCapture.waiting;
  recordingElapsedMs.value = 0;
  recordingTimer = window.setInterval(() => updateMacroCapture(), 20);
}
/** @brief Finish the pending input segment, including capacity and armed-state handling. */
function stopMacroRecording() {
  if (isRecording.value) updateMacroCapture(macroCapture.mask, true);
  clearRecordingTimer();
}
/** @brief Route Escape, the close icon and Cancel through the same inline decision. */
function requestMacroClose() {
  if (discardPending.value) return keepEditingMacro();
  stopMacroRecording();
  if (!recorderDirty.value) return closeMacroRecorder();
  discardPending.value = true;
  nextTick(() => keepEditingButton.value?.focus());
}
/** @brief Resume editing without restarting a capture or changing the local sequence. */
function keepEditingMacro() {
  discardPending.value = false;
  nextTick(() => cancelMacroButton.value?.focus());
}
/** @brief Discard the local draft and return focus to its launcher. */
function closeMacroRecorder() {
  stopMacroRecording();
  macroDialog.value?.close();
  const returnFocus = recorderReturnFocus;
  nextTick(() => { if (returnFocus?.isConnected) returnFocus.focus(); });
  macroRecorderSlot.value = null;
  macroCapture = null;
  previousTake.value = null;
  captureSteps.value = [];
  discardPending.value = false;
  recordedSteps.value = [];
  recordingWaitingForInput.value = false;
  editingStepIndex.value = null;
}
/** @brief Change only the trigger mode; leave end behavior for explicit editing. */
function setRecorderMode(mode) {
  if (recorderMode.value === mode) return;
  recorderMode.value = mode;
}
/** @brief Expand or collapse a single step output editor. */
function toggleRecordedStepEditor(stepIndex) {
  editingStepIndex.value = editingStepIndex.value === stepIndex ? null : stepIndex;
}
/** @brief Keep raw input until submission so blank and invalid edits remain visible. */
function updateRecordedStepDuration(stepIndex, event) {
  recordedSteps.value[stepIndex].duration_input = event.target.value;
  recorderError.value = "";
}
/** @brief Return the stored duration or an actionable validation error. */
function stepDuration(step) {
  return parseStepDuration(step.duration_input ?? step.duration_4ms * 4);
}
/** @brief Insert a step, open its output editor, and reveal it after layout. */
async function addRecordedStep(index, source) {
  if (isRecording.value || !insertMacroStep(recordedSteps.value, index, recorderStepLimit.value, source)) return;
  editingStepIndex.value = index;
  await nextTick();
  macroDialog.value?.querySelectorAll(".macro-recording-step")[index]?.scrollIntoView({ block: "nearest" });
}
/** @brief Reorder steps without changing timing, outputs, or editor selection. */
function moveRecordedStep(index, direction) {
  if (isRecording.value) return;
  editingStepIndex.value = moveMacroStep(recordedSteps.value, index, index + direction, editingStepIndex.value);
}
/** @brief Toggle an output while keeping opposite D-pad directions exclusive. */
function toggleRecordedStepOutput(stepIndex, outputId) {
  const step = recordedSteps.value[stepIndex];
  const outputBit = 1 << outputId;
  const oppositeDpad = { 14: 16, 15: 17, 16: 14, 17: 15 };
  const adding = (step.output_mask & outputBit) === 0;
  let nextMask = (step.output_mask ^ outputBit) >>> 0;

  if (adding && oppositeDpad[outputId] !== undefined) {
    nextMask &= ~(1 << oppositeDpad[outputId]);
  }
  step.output_mask = nextMask >>> 0;
}
/** @brief Turn one step into a release without changing its duration. */
function setRecordedStepPause(stepIndex) {
  recordedSteps.value[stepIndex].output_mask = 0;
}
/** @brief Delete a step and keep the remaining editor selection aligned. */
function removeRecordedStep(stepIndex) {
  recordedSteps.value.splice(stepIndex, 1);
  if (editingStepIndex.value === stepIndex) editingStepIndex.value = null;
  else if (editingStepIndex.value > stepIndex) editingStepIndex.value--;
}
/** @brief Validate and merge the macro draft without writing the device. */
function saveMacroRecording() {
  if (isRecording.value || macroRecorderSlot.value === null || !recordedSteps.value.length) return;
  recorderError.value = resolvedSteps.value.error;
  if (recorderError.value) return;
  const index = macroRecorderSlot.value;
  const macro = cloneMacroDraft({
    ...recorderSource,
    mode: recorderMode.value,
    loop: recorderLoop.value,
    hold_last: recorderHoldLast.value,
    steps: resolvedSteps.value.steps,
  });
  const next = cloneResolver();
  if (index === next.macros.length) next.macros.push(macro);
  else next.macros[index] = macro;
  recorderError.value = validateResolver(next)[0] || "";
  if (recorderError.value) return;
  emit("update", next);
  closeMacroRecorder();
}
/** @brief Remove the stored draft slot and return to the macro manager. */
function clearRecordedMacro() {
  if (macroRecorderSlot.value === null) return;
  deleteMacro(macroRecorderSlot.value);
  closeMacroRecorder();
}
/** @brief Display exact millisecond precision for the macro timeline. */
function formatDuration(milliseconds) {
  return `${(milliseconds / 1000).toFixed(3)} s`;
}
function removeLayerEntry(layerIndex, sourceId) { commit((next) => { next.layers[layerIndex].overrides = next.layers[layerIndex].overrides.filter((entry) => entry.source_id !== sourceId); }); }
</script>
