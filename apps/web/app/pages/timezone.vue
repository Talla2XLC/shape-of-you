<script setup lang="ts">
import { acceptCalendarTimezone, readCalendarTimezone, saveCalendarTimezone } from "~/lib/daily-assessment-preferences";

definePageMeta({ middleware: "api-session" });
const { t } = useLanguage();
const zone = useState<string | null>("calendar-zone", () => null);
const device = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
const choice = ref(zone.value ?? device);
const options = computed(() => [...new Set([zone.value ?? device, device, "UTC", ...Intl.supportedValuesOf("timeZone")])]);
const saving = ref(false);
const readFailed = ref(false);
let generation = 0;
onBeforeUnmount(() => { generation++; });
const editing = () => choice.value !== (zone.value ?? device);
async function reload() {
  if (saving.value) return;
  const current = ++generation;
  try {
    const next = await readCalendarTimezone();
    if (current !== generation) return;
    if (!editing()) choice.value = next ?? device;
    zone.value = next;
    acceptCalendarTimezone(next);
    readFailed.value = false;
  } catch {
    if (current === generation) readFailed.value = true;
  }
}
useJournalForm(() => editing() || saving.value, reload);
const failed = ref(false);
const saved = ref(false);
watch(choice, () => { saved.value = failed.value = false; });
async function save() {
  if (saving.value || choice.value === zone.value) return;
  generation++;
  saving.value = true;
  failed.value = false;
  try {
    zone.value = await saveCalendarTimezone(choice.value);
    readFailed.value = false;
    saved.value = true;
  } catch {
    failed.value = true;
  } finally {
    saving.value = false;
  }
}
</script>
<template>
  <section class="stack">
    <NuxtLink to="/settings">
      ← {{ t('settings') }}
    </NuxtLink>
    <h1>{{ t('timeZone') }}</h1>
    <form
      class="panel stack"
      @submit.prevent="save"
    >
      <p>{{ t('yourJournalAndCoachUseThisTime') }}</p>
      <div
        v-if="readFailed"
        role="alert"
      >
        <p>{{ t('couldNotRefreshTimezone') }}</p>
        <button
          class="button button-secondary"
          type="button"
          @click="reload"
        >
          {{ t('tryAgain') }}
        </button>
      </div>
      <div class="field">
        <label for="journal-timezone">{{ t('journalTimeZone') }}</label>
        <div class="zone-picker">
          <select
            id="journal-timezone"
            v-model="choice"
            aria-describedby="device-timezone"
            :disabled="saving"
          >
            <option
              v-for="name in options"
              :key="name"
              :value="name"
            >
              {{ name.replaceAll("_", " ") }}
            </option>
          </select>
        </div>
        <small id="device-timezone">
          {{ choice === device ? t('matchesDeviceTimeZone') : t('deviceTimeZone') + ' — ' + device.replaceAll("_", " ") }}
        </small>
      </div>
      <div class="row between">
        <button
          class="button"
          :disabled="saving || choice === zone"
        >
          {{ saving ? t('saving') : t('save') }}
        </button>
        <NuxtLink to="/progress">
          {{ t('today') }} →
        </NuxtLink>
      </div>
      <p
        v-if="failed"
        role="alert"
      >
        {{ t('couldNotSaveYourTimeZoneTry') }}
      </p>
      <p
        v-if="saved"
        role="status"
      >
        {{ t('timeZoneSaved') }}
      </p>
    </form>
  </section>
</template>
<style scoped>
form { max-width: 640px; }
.zone-picker { position: relative; min-width: 0; }
.zone-picker select {
  appearance: none;
  min-height: 48px;
  padding: 0 34px 0 12px;
  text-overflow: ellipsis;
}
.zone-picker::after {
  content: "";
  position: absolute;
  top: 50%;
  right: 16px;
  width: 7px;
  height: 7px;
  border: solid currentColor;
  border-width: 0 2px 2px 0;
  transform: translateY(-70%) rotate(45deg);
  pointer-events: none;
}
</style>
