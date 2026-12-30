<script setup lang="ts">
import {
  identityRedirectTarget,
  identityRoute
} from "~/lib/browser-security";
import { createIdentityApi } from "~/lib/identity-api";
import { userMessage } from "~/lib/user-message";
import { authenticateWithPasskey } from "~/lib/webauthn";


const { t } = useLanguage();
const { openJournal } = useJournalLinks();
const route = useRoute();
const config = useRuntimeConfig();
const identityOrigin = String(config.public.identityOrigin);
const busy = ref(false);
const message = ref("");

onMounted(() => {
  const redirect = identityRedirectTarget(identityOrigin, window.location.href);
  if (redirect) window.location.replace(redirect);
});

async function signIn(): Promise<void> {
  if (busy.value) return;
  busy.value = true;
  message.value = "";
  try {
    await authenticateWithPasskey(createIdentityApi());
    const destination = route.query.next;
    window.location.replace(destination === "settings" || destination === "security"
      ? identityRoute(identityOrigin, "/" + destination) : openJournal());
  } catch (error) {
    message.value = userMessage(error);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <section class="auth-wrap">
    <div class="auth-card">
      <p class="eyebrow">
        Shape of You
      </p>
      <h1 class="auth-title">
        {{ t('welcomeBack') }}
      </h1>
      <p class="lede">
        {{ t('useAPasskeyAlreadySavedToThis') }}
      </p>
      <StatusNotice
        v-if="message"
        kind="error"
        :message="message"
      />
      <div class="button-row">
        <button
          class="button"
          type="button"
          :disabled="busy"
          @click="signIn"
        >
          {{ busy ? t('checkingYourPasskey') : t('signInWithAPasskey') }}
        </button>
        <NuxtLink to="/recover">
          {{ t('lostKey') }}
        </NuxtLink>
      </div>
    </div>
  </section>
</template>
