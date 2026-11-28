<template>
  <section class="profile-strip" aria-label="Profile slots">
    <div v-for="profile in profiles" :key="profile.index" class="profile-card-wrap">
      <button
        type="button"
        class="profile-segment"
        :class="{ active: profile.index === active, selected: profile.index === selected }"
        :disabled="disabled"
        @click="$emit('select', profile.index)"
      >
        <i :style="{ background: profile.hex }"></i>
        <span>
          <strong><span v-if="profile.name" data-i18n-ignore>{{ profile.name }}</span>Slot {{ profile.index + 1 }}</strong>
          <small>{{ profile.index === active ? "Active" : profile.index === boot ? "Boot" : "Profile" }}</small>
        </span>
        <span class="profile-badges">
          <b v-if="profile.index === active">Active</b>
          <b v-if="profile.index === boot" class="boot">Boot</b>
        </span>
        <span class="edit-link" @click.stop="$emit('edit', profile.index)">Edit</span>
      </button>
      <ProfileRename v-if="profile.canRename" :name="profile.name || ''" @rename="$emit('rename', profile.index, $event)" />
    </div>
  </section>
</template>

<script setup>
import ProfileRename from "./ProfileRename.vue";
defineProps({
  profiles: { type: Array, required: true },
  active: { type: Number, default: 0 },
  boot: { type: Number, default: 0 },
  selected: { type: Number, default: 0 },
  disabled: { type: Boolean, default: false },
});
defineEmits(["select", "edit", "rename"]);
</script>
