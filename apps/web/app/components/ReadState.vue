<script setup lang="ts">
defineProps<{ busy: boolean; failed: boolean; message: string }>();
defineEmits<{ retry: [] }>();
const { t } = useLanguage();
</script>
<template>
  <div
    v-if="busy"
    class="loading"
    role="status"
  >
    {{ t('loading') }}
  </div>
  <div v-else-if="failed">
    <p
      role="alert"
      class="notice-error"
    >
      {{ message }}
    </p>
    <button
      class="button button-secondary"
      type="button"
      @click="$emit('retry')"
    >
      {{ t('tryAgain') }}
    </button>
  </div>
  <slot v-else />
</template>
