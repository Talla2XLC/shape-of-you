<script setup lang="ts">
import {
  garminPersonalApi,
  garminPersonalFailureReason,
  garminPersonalRequestMessage,
  type GarminPersonalStatus
} from "~/lib/integration-api";


const { t, locale, translate } = useLanguage();
const status = ref<GarminPersonalStatus | null>(null);
const busy = ref(false);
const message = ref("");
const apiKey = ref("");
const editing = ref(false);
const requestedAfterAttempt = ref<string | null | undefined>(undefined);
const syncResult = ref("");
const connected = computed(() => status.value?.lifecycle === "active" || status.value?.lifecycle === "degraded");
const syncPending = computed(() => requestedAfterAttempt.value !== undefined || status.value?.sync?.state === "queued" || status.value?.sync?.state === "running");
let refreshTimer: ReturnType<typeof setInterval> | undefined;
let disposed = false;
let requestGeneration = 0;

const confirmation = ref<HTMLDialogElement>();
const refreshing = ref(false);
const statusError = ref("");
async function refresh(): Promise<void> {
  if (busy.value || refreshing.value) return;
  refreshing.value = true;
  const generation = ++requestGeneration;
  try {
    const result = await garminPersonalApi.status();
    if (!disposed && generation === requestGeneration) {
      status.value = result;
      statusError.value = "";
    }
  } catch (error) {
    if (!disposed && generation === requestGeneration) statusError.value = garminPersonalRequestMessage(error);
  } finally {
    refreshing.value = false;
  }
}

useJournalForm(() => busy.value || apiKey.value.length > 0, refresh);

onMounted(async () => {
  await refresh();
  let nextIdleRefresh = Date.now() + 30_000;
  if (!disposed) refreshTimer = setInterval(() => {
    if (syncPending.value || Date.now() >= nextIdleRefresh) {
      nextIdleRefresh = Date.now() + 30_000;
      void refresh();
    }
  }, 5_000);
});

watch(() => [status.value?.lastAttemptAt, status.value?.sync?.state], () => {
  const current = status.value;
  if (current?.sync?.state === "running" || current?.sync?.state === "queued" || current?.sync?.state === "blocked") syncResult.value = "";
  if (!current || requestedAfterAttempt.value === undefined || current.sync?.state === "running" || current.sync?.state === "queued") return;
  if (current.sync?.state === "blocked") {
    requestedAfterAttempt.value = undefined;
    syncResult.value = t('syncIsUnavailableCheckTheConnectionStatus');
  } else if (current.lastAttemptAt && current.lastAttemptAt !== requestedAfterAttempt.value) {
    requestedAfterAttempt.value = undefined;
    syncResult.value = current.failureCode ? t('syncDidNotComplete') + translate(garminPersonalFailureReason(current.failureCode) ?? "")
      : current.lastSuccessfulSyncAt === current.lastAttemptAt ? t('syncCompletedSuccessfully')
      : t('syncCheckedAvailableDataButSomeImports');
  }
});

async function syncNow(): Promise<void> {
  if (busy.value || syncPending.value || status.value?.sync?.state !== "scheduled") return;
  const generation = ++requestGeneration;
  requestedAfterAttempt.value = status.value.lastAttemptAt;
  syncResult.value = "";
  message.value = "";
  busy.value = true;
  try {
    const result = await garminPersonalApi.sync();
    if (!disposed && generation === requestGeneration) status.value = result;
  } catch {
    if (!disposed && generation === requestGeneration) {
      requestedAfterAttempt.value = undefined;
      message.value = t('theSyncRequestCouldNotBeConfirmed');
    }
  } finally {
    if (!disposed && generation === requestGeneration) busy.value = false;
  }
}

onBeforeUnmount(() => {
  disposed = true;
  apiKey.value = "";
  if (refreshTimer) clearInterval(refreshTimer);
});

function cancel(): void {
  apiKey.value = "";
  editing.value = false;
  message.value = "";
}

async function connect(): Promise<void> {
  if (busy.value || !apiKey.value.trim()) return;
  const generation = ++requestGeneration;
  busy.value = true;
  message.value = "";
  requestedAfterAttempt.value = undefined;
  syncResult.value = "";
  try {
    const result = await garminPersonalApi.connect(apiKey.value.trim());
    if (!disposed && generation === requestGeneration) {
      status.value = result;
      apiKey.value = "";
      editing.value = false;
    }
  } catch (error) {
    if (!disposed && generation === requestGeneration) message.value = garminPersonalRequestMessage(error);
  } finally {
    if (!disposed && generation === requestGeneration) busy.value = false;
  }
}

async function disconnect(): Promise<void> {
  if (busy.value) return;
  const generation = ++requestGeneration;
  busy.value = true;
  message.value = "";
  requestedAfterAttempt.value = undefined;
  syncResult.value = "";
  apiKey.value = "";
  editing.value = false;
  try {
    const result = await garminPersonalApi.disconnect();
    if (!disposed && generation === requestGeneration) status.value = result;
  } catch (error) {
    if (!disposed && generation === requestGeneration) message.value = garminPersonalRequestMessage(error);
  } finally {
    if (!disposed && generation === requestGeneration) busy.value = false;
  }
}

async function importHistory(): Promise<void> {
  if (busy.value) return;
  if (!window.confirm(t('importAllAvailableGarminTrainingAndWellness'))) return;
  const generation = ++requestGeneration;
  busy.value = true;
  message.value = "";
  try {
    const result = await garminPersonalApi.startHistoricalImport();
    if (!disposed && generation === requestGeneration) status.value = result;
  } catch (error) {
    if (!disposed && generation === requestGeneration) message.value = garminPersonalRequestMessage(error);
  } finally {
    if (!disposed && generation === requestGeneration) busy.value = false;
  }
}

async function erase(): Promise<void> {
  if (busy.value || !status.value?.recoveryConnectionId) return;
  const generation = ++requestGeneration;
  busy.value = true;
  message.value = "";
  apiKey.value = "";
  try {
    const result = await garminPersonalApi.startErasure(status.value.recoveryConnectionId);
    if (!disposed && generation === requestGeneration) window.location.assign(result.authorizationUrl);
  } catch (error) {
    if (!disposed && generation === requestGeneration) {
      message.value = garminPersonalRequestMessage(error);
      busy.value = false;
    }
  }
}

function formatted(value: string | null): string {
  if (!value) return t('notYet');
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? t('unknown') : new Intl.DateTimeFormat(locale.value, { dateStyle: "medium", timeStyle: "short" }).format(date);
}
</script>

<template>
  <article
    class="management-card garmin-connection"
    aria-labelledby="garmin-personal-title"
    :aria-busy="busy"
  >
    <header class="garmin-connection-heading">
      <h2 id="garmin-personal-title">
        Garmin
      </h2>
      <p class="item-meta">
        {{ t('yourGarminAccountConnectsDirectlyToShape') }}
      </p>
    </header>
    <StatusNotice
      v-if="message"
      kind="error"
      :message="message"
    />
    <div v-if="statusError">
      <StatusNotice
        kind="error"
        :message="statusError"
      />
      <button
        class="button button-secondary"
        type="button"
        :disabled="refreshing || busy"
        @click="refresh"
      >
        {{ t('tryAgain') }}
      </button>
    </div>
    <p v-if="!status && !statusError">
      {{ t('loadingGarminConnection') }}
    </p>
    <p v-else-if="status?.lifecycle === 'unavailable'">
      {{ t('directGarminConnectionIsCurrentlyUnavailable') }}
    </p>
    <template v-else-if="status">
      <p
        v-if="connected"
        role="status"
      >
        <template v-if="status.sync?.state === 'running'">
          {{ t('connectedSyncingWithGarmin') }}
        </template>
        <template v-else-if="status.sync?.state === 'queued'">
          {{ t('connectedWaitingToSyncWithGarmin') }}
        </template>
        <template v-else-if="status.lifecycle === 'degraded'">
          {{ t('garminNeedsAttention') }} {{ translate(garminPersonalFailureReason(status.failureCode) ?? "") }}
        </template>
        <template v-else-if="!status.lastDataAt">
          {{ t('connectedNoDataYet') }}
        </template>
        <template v-else>
          {{ t('connectedYourGarminDataSyncsAutomatically') }}
        </template>
      </p>
      <p v-else-if="status.lifecycle === 'connecting'">
        {{ t('garminAccessIsBeingPreparedThisPage') }}
      </p>
      <p v-else>
        {{ t('garminIsNotConnected') }}
      </p>
      <dl
        v-if="connected || status.connectedAt"
        class="garmin-sync-details"
      >
        <div><dt>{{ t('lastSuccessfulSync') }}</dt><dd>{{ formatted(status.lastSuccessfulSyncAt) }}</dd></div>
        <div><dt>{{ t('lastNewData') }}</dt><dd>{{ formatted(status.lastDataAt) }}</dd></div>
        <div><dt>{{ t('lastSyncAttempt') }}</dt><dd>{{ formatted(status.lastAttemptAt) }}</dd></div>
      </dl>
      <form
        v-if="(!connected && status.lifecycle !== 'connecting') || editing || apiKey.length > 0"
        autocomplete="off"
        @submit.prevent="connect"
      >
        <p class="item-meta">
          <a
            href="https://connect.garmin.com/app/settings/personalApiToken"
            target="_blank"
            rel="noreferrer noopener"
          >{{ t('createAPersonalApiKeyInGarmin') }}</a>{{ t('thenPasteItHereYourGarminPassword') }}
        </p>
        <div class="field">
          <label for="garmin-personal-key">{{ t('garminPersonalApiKey') }}</label>
          <input
            id="garmin-personal-key"
            v-model="apiKey"
            type="password"
            name="garmin-personal-key"
            autocomplete="off"
            autocapitalize="none"
            :spellcheck="false"
            maxlength="4096"
            required
            :disabled="busy"
            aria-describedby="garmin-personal-consent"
          >
        </div>
        <p
          id="garmin-personal-consent"
          class="item-meta"
        >
          {{ t('byConnectingYouAllowShapeOfYou') }}
        </p>
        <div class="button-row">
          <button
            class="button compact-button"
            type="submit"
            :disabled="busy || !apiKey.trim()"
          >
            {{ busy ? t('connecting') : connected ? t('updateGarminKey') : t('connectGarmin') }}
          </button>
          <button
            class="button button-secondary compact-button"
            type="button"
            :disabled="busy"
            @click="cancel"
          >
            {{ t('cancel') }}
          </button>
        </div>
      </form>
      <div
        v-if="connected && !editing && !apiKey"
        class="connection-actions"
      >
        <button
          class="button compact-button"
          type="button"
          :disabled="busy || syncPending || status.sync?.state !== 'scheduled'"
          aria-describedby="garmin-sync-progress"
          @click="syncNow"
        >
          {{ status.sync?.state === 'running' ? t('syncing') : syncPending ? t('syncRequested') : t('syncNow') }}
        </button>
        <button
          class="button button-secondary compact-button"
          type="button"
          :disabled="busy"
          @click="editing = true"
        >
          {{ t('updateGarminKey') }}
        </button>
        <button
          class="button button-secondary compact-button"
          type="button"
          :disabled="busy"
          aria-haspopup="dialog"
          @click="confirmation?.showModal()"
        >
          {{ t('disconnectGarmin') }}
        </button>
      </div>
      <p
        v-if="connected"
        id="garmin-sync-progress"
        class="item-meta"
        aria-live="polite"
      >
        <template v-if="syncResult">
          {{ syncResult }}
        </template>
        <template v-else-if="status.sync?.state === 'running'">
          {{ t('importIsInProgressThisPageUpdates') }}
        </template>
        <template v-else-if="status.sync?.state === 'queued'">
          {{ t('yourSyncIsQueuedThisPageUpdates') }}
        </template>
        <template v-else-if="status.sync?.state === 'scheduled'">
          {{ syncPending ? t('syncRequestedNextAttempt') : t('nextAutomaticSync') }} {{ formatted(status.sync.nextAttemptAt) }}
        </template>
        <template v-else-if="status.sync?.state === 'blocked'">
          {{ t('syncIsUnavailableCheckYourGarminAccess') }}
        </template>
        <template v-else>
          {{ t('syncStatusIsTemporarilyUnavailableThisPage') }}
        </template>
      </p>
      <p
        v-if="status.recoveryConnectionId"
        class="item-meta"
      >
        {{ t('disconnectingStopsNewImportsAndRemovesThe') }}
      </p>
      <div
        v-if="connected"
        class="historical-import"
        aria-live="polite"
      >
        <h3>{{ t('garminHistory') }}</h3>
        <p
          v-if="status.historicalImport.scopeFromDate && status.historicalImport.scopeFromDate !== '2000-01-01'"
          class="item-meta"
        >
          {{ t('garminImportsCoverDatesFrom') }} {{ status.historicalImport.scopeFromDate }}{{ t('yourEarlierHistoryIsPreserved') }}
        </p>
        <p
          v-if="status.historicalImport.status === 'running'"
          class="item-meta"
        >
          {{ t('importingGarminHistory') }}<template v-if="status.historicalImport.processedThroughDate">
            {{ t('checkedBackThrough') }} {{ status.historicalImport.processedThroughDate }}.
          </template>
          {{ translate(garminPersonalFailureReason(status.historicalImport.failureCode) ?? "") }}
        </p>
        <p
          v-else-if="status.historicalImport.status === 'completed'"
          class="item-meta"
        >
          {{ t('garminHistoryImportCompleted') }} {{ formatted(status.historicalImport.completedAt) }}.
        </p>
        <p
          v-else-if="status.historicalImport.status === 'failed'"
          class="item-meta"
        >
          {{ t('garminHistoryImportStopped') }} {{ translate(garminPersonalFailureReason(status.historicalImport.failureCode) ?? "") }}
        </p>
        <p
          v-else
          class="item-meta"
        >
          {{ t('olderHistoryIsImportedOnlyWhenYou') }}
        </p>
        <button
          class="button button-secondary compact-button"
          type="button"
          :disabled="busy || status.historicalImport.status === 'running'"
          @click="importHistory"
        >
          {{ status.historicalImport.status === "running" ? t('importingGarminHistoryPending') : t('importGarminHistory') }}
        </button>
      </div>
      <section
        v-if="status.recoveryConnectionId"
        class="connection-danger-zone"
        aria-labelledby="garmin-personal-erasure-title"
      >
        <h3 id="garmin-personal-erasure-title">
          {{ t('deleteGarminImportedData') }}
        </h3>
        <p class="item-meta">
          {{ t('permanentlyRemoveDataImportedThroughThisConnection') }}
        </p>
        <button
          class="button button-danger-outline compact-button"
          type="button"
          :disabled="busy"
          @click="erase"
        >
          {{ t('deleteGarminImportedDataAction') }}
        </button>
      </section>
      <dialog
        ref="confirmation"
        class="panel"
        aria-labelledby="confirm-disconnect"
      >
        <h2 id="confirm-disconnect">
          {{ t('confirmDisconnectGarmin') }}
        </h2>
        <p>{{ t('syncWillStopAndYourKeyWill') }}</p>
        <div class="button-row">
          <button
            type="button"
            class="button button-secondary"
            @click="confirmation?.close()"
          >
            {{ t('cancel') }}
          </button>
          <button
            type="button"
            class="button button-danger"
            :disabled="busy || !connected"
            @click="confirmation?.close(); disconnect()"
          >
            {{ t('confirmDisconnect') }}
          </button>
        </div>
      </dialog>
    </template>
  </article>
</template>
