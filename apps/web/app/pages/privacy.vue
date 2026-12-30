<script setup lang="ts">
import {
  recoveryPrivacyApi,
  recoveryConnectionLabels,
  type RecoveryConnectionSummary,
  type RecoveryErasureSummary
} from "~/lib/recovery-privacy";
import { userMessage } from "~/lib/user-message";


const { t, locale, translate } = useLanguage();
definePageMeta({ middleware: "api-session", key: route => route.fullPath });

const route = useRoute();
const connections = ref<readonly RecoveryConnectionSummary[]>([]);
const erasure = ref<RecoveryErasureSummary | null>(null);
const confirmedConnectionId = ref<string | null>(null);
const busy = ref(false);
const loading = ref(true);
const message = ref("");

const listError = ref(false);
const requestError = ref(false);

async function refresh() {
  const requestId = route.query.erasureRequestId;
  loading.value = true;
  confirmedConnectionId.value = null;
  message.value = "";
  const [list, request] = await Promise.allSettled([
    recoveryPrivacyApi.listConnections(),
    typeof requestId === "string" && requestId
      ? recoveryPrivacyApi.getErasureRequest(requestId) : null
  ]);
  listError.value = list.status === "rejected";
  requestError.value = request.status === "rejected";
  connections.value = list.status === "fulfilled" ? list.value.items : [];
  erasure.value = request.status === "fulfilled" ? request.value : null;
  loading.value = false;
}

let disposed = false;
let timer: number | undefined;
watch(erasure, result => {
  window.clearTimeout(timer);
  if (!result || result.status === "completed") return;
  timer = window.setTimeout(async () => {
    try {
      const current = await recoveryPrivacyApi.getErasureRequest(result.id);
      if (!disposed) erasure.value = current;
    } catch {
      if (!disposed) requestError.value = true;
    }
  }, 10000);
});
onBeforeUnmount(() => {
  disposed = true;
  window.clearTimeout(timer);
});
onMounted(refresh);

async function eraseConnection(connection: RecoveryConnectionSummary): Promise<void> {
  if (busy.value || requestError.value || confirmedConnectionId.value !== connection.id) return;
  busy.value = true;
  message.value = "";
  try {
    const result = await recoveryPrivacyApi.startErasure(connection.id);
    window.location.assign(result.authorizationUrl);
  } catch (error) {
    message.value = userMessage(error);
    busy.value = false;
  }
}

function formatDate(value: string | null): string {
  if (!value) return t('notCompletedYet');
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? t('unknownTime')
    : new Intl.DateTimeFormat(locale.value, { dateStyle: "medium", timeStyle: "short" }).format(date);
}
</script>

<template>
  <section>
    <div class="security-heading">
      <p class="eyebrow">
        {{ t('privacy') }}
      </p>
      <h1 class="auth-title">
        {{ t('yourWearableData') }}
      </h1>
      <p class="lede">
        {{ t('disconnectingStopsNewCollectionErasingPermanentlyRemoves') }}
      </p>
      <StatusNotice
        v-if="message"
        kind="error"
        :message="message"
      />
      <StatusNotice
        v-if="erasure && !requestError"
        :kind="erasure.status === 'completed' ? 'success' : 'info'"
        :message="erasure.status === 'completed'
          ? t('erasureCompleted') + formatDate(erasure.completedAt) + '.'
          : t('theConnectionIsBlockedErasureIsIn')"
      />
    </div>

    <div
      v-if="!loading && (listError || requestError)"
      class="panel"
    >
      <p
        v-if="listError"
        role="alert"
      >
        {{ t('couldNotLoadYourWearableConnections') }}
      </p>
      <p
        v-if="requestError"
        role="alert"
      >
        {{ t('couldNotConfirmTheErasureStatusCheck') }}
      </p>
      <button
        class="button"
        type="button"
        @click="refresh"
      >
        {{ t('tryAgain') }}
      </button>
    </div>
    <p
      v-if="loading"
      class="empty-state"
      role="status"
    >
      {{ t('loadingPrivacyState') }}
    </p>
    <p
      v-else-if="!listError && !requestError && connections.length === 0"
      class="empty-state"
    >
      {{ t('noWearableConnections') }}
    </p>
    <div
      v-else-if="!listError"
      class="security-grid"
    >
      <article
        v-for="connection in connections"
        :key="connection.id"
        class="management-card"
      >
        <p class="eyebrow">
          {{ t('wearableConnection') }}
        </p>
        <h2>{{ translate(recoveryConnectionLabels(connection).label) }}</h2>
        <p class="item-meta">
          {{ translate(recoveryConnectionLabels(connection).provider) }} {{ connection.status === "active" ? t('connected') : t('disconnectedOriginallyConnected') }}
          {{ formatDate(connection.connectedAt) }}
        </p>
        <p
          v-if="connection.erasureRequestedAt || erasure?.connectionId === connection.id"
          class="empty-state"
          role="status"
        >
          {{ t('erasureRequested') }} {{ formatDate(connection.erasureRequestedAt ?? erasure?.requestedAt ?? null) }}{{ t('thisConnectionIsAlreadyBlocked') }}
        </p>
        <template v-else-if="!requestError">
          <div class="privacy-warning">
            {{ t('thisCannotBeUndoneManualReportsThat') }}
          </div>
          <label class="privacy-confirmation">
            <input
              type="checkbox"
              :checked="confirmedConnectionId === connection.id"
              :disabled="busy"
              @change="confirmedConnectionId = confirmedConnectionId === connection.id ? null : connection.id"
            >
            {{ t('iUnderstandThatThisConnectionSWearable') }}
          </label>
          <button
            class="button button-danger compact-button"
            type="button"
            :disabled="busy || confirmedConnectionId !== connection.id"
            @click="eraseConnection(connection)"
          >
            {{ t('confirmWithPasskeyAndErase') }}
          </button>
        </template>
      </article>
    </div>
  </section>
</template>
