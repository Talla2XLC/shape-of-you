<script setup lang="ts">

const { t } = useLanguage();
const { theme, choose } = useAppearance();
const options = computed(() => ({ system: t('useDeviceSetting'), light: t('light'), dark: t('dark') }));
const emit = defineEmits<{ selected: [] }>();
</script>
<template>
  <div
    class="theme-options"
    role="group"
    :aria-label="t('appearance')"
  >
    <button
      v-for="(label, name) in options"
      :key="name"
      type="button"
      class="row"
      :aria-pressed="theme === name"
      @click="choose(name); emit('selected')"
    >
      <AppIcon :name="name" />{{ label }}
      <span
        v-if="theme === name"
        aria-hidden="true"
      >✓</span>
    </button>
  </div>
</template>
