<script setup lang="ts">

const { translate } = useLanguage();
defineProps<{
  kind?: "error" | "success" | "info";
  message: string;
}>();
</script>

<template>
  <p
    class="status-notice"
    :class="`status-${kind ?? 'info'}`"
    :role="kind === 'error' ? 'alert' : 'status'"
    aria-live="polite"
  >
    {{ translate(message) }}
  </p>
</template>
