<script setup lang="ts">
definePageMeta({ middleware: "api-session" });
const context = useToday();
</script>
<template>
  <ProgressView
    :key="context.today + context.timezone"
    v-bind="context"
    trends
  />
</template>
