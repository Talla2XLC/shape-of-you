<script setup lang="ts">
import { dayRoute, evidenceDate } from "~/lib/progress";

const props = defineProps<{ label: string; href: string; timezone: string }>();
const { t } = useLanguage();
const busy = ref(false);
const failed = ref(false);
let disposed = false;
onBeforeUnmount(() => { disposed = true; });
async function open() {
  busy.value = true;
  failed.value = false;
  try {
    const day = await evidenceDate(props.href);
    if (!disposed) await navigateTo(dayRoute(day, props.timezone));
  } catch {
    failed.value = true;
  } finally {
    busy.value = false;
  }
}
</script>
<template>
  <button
    class="item"
    :disabled="busy"
    @click="open"
  >
    {{ label }} {{ busy ? "…" : "→" }}
  </button>
  <small
    v-if="failed"
    role="alert"
  >{{ t('couldNotOpenThisRecordTryAgain') }}</small>
</template>
