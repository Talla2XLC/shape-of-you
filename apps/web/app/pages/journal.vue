<script setup lang="ts">
definePageMeta({ middleware: "api-session" });
const context = useToday();
</script>
<template>
  <JournalCalendar
    :key="context.today + context.timezone"
    v-bind="context"
  />
</template>
