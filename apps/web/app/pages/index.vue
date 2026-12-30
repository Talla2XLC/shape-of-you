<script setup lang="ts">
import { browserAuth } from "~/lib/browser-auth";
import { nextDisclosureState } from "~/lib/disclosure";

type SessionState = "active" | "checking" | "inactive" | "unavailable";

const { language, t } = useLanguage();
const sessionState = ref<SessionState>("checking");
const recoverHref = new URL("/recover",useRuntimeConfig().public.identityOrigin).href;
const signInHref = browserAuth.signInUrl("/progress");
const passkeyExplanationExpanded = ref(false);

function togglePasskeyExplanation(): void {
  passkeyExplanationExpanded.value = nextDisclosureState(passkeyExplanationExpanded.value);
}

onMounted(checkSession);
async function checkSession() {
  sessionState.value = "checking";
  try {
    sessionState.value = await browserAuth.hasSession(value => { language.value = value; }) ? "active" : "inactive";
  } catch {
    sessionState.value = "unavailable";
  }
}
</script>

<template>
  <section class="auth-wrap">
    <div class="auth-card">
      <p class="eyebrow">
        {{ t('yourFitnessJournal') }}
      </p>
      <h1>{{ t('moveAt') }}<br><em>{{ t('yourPace') }}</em></h1>
      <p class="lede">
        {{ t('bringMealsWorkoutsAndRecoveryTogetherFollow') }}
      </p>
      <NuxtLink
        v-if="sessionState === 'active'"
        class="button"
        to="/progress"
      >
        {{ t('openProgress') }}
      </NuxtLink>
      <a
        v-else-if="sessionState === 'inactive'"
        class="button"
        :href="signInHref"
      >{{ t('continueWithAPasskey') }}</a>
      <p
        v-else
        role="status"
      >
        {{ sessionState === "checking" ? t('checkingYourSession') : t('sessionStatusIsTemporarilyUnavailable') }}
      </p>
      <p
        v-if="sessionState === 'inactive'"
        class="button-row"
      >
        <a :href="recoverHref">{{ t('lostKey') }}</a>
      </p>
      <button
        v-if="sessionState === 'unavailable'"
        type="button"
        class="button"
        @click="checkSession"
      >
        {{ t('tryAgain') }}
      </button>
      <button
        class="disclosure-trigger"
        type="button"
        aria-controls="passkey-explanation"
        :aria-expanded="passkeyExplanationExpanded"
        @click="togglePasskeyExplanation"
      >
        {{ passkeyExplanationExpanded ? t('hidePasskeyDetails') : t('whyPasskeys') }}
      </button>
      <p
        v-show="passkeyExplanationExpanded"
        id="passkey-explanation"
        role="region"
        :aria-label="t('whyShapeOfYouUsesPasskeys')"
      >
        {{ t('useTheScreenLockOnYourDevice') }}
      </p>
    </div>
  </section>
</template>
