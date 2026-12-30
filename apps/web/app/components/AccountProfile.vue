<script setup lang="ts">
import type { Language } from "~/lib/locale";

defineProps<{ name: string; saving: boolean; saved: boolean; error: boolean }>();
const emit = defineEmits<{ choose: [value: Language] }>();
const { t, language } = useLanguage();
const choices = { en: "English", ru: "Русский" } as const;
</script>

<template>
  <div class="profile-content">
    <div class="row">
      <span
        class="avatar"
        aria-hidden="true"
      ><AppIcon name="settings" /></span>
      <div>
        <small>{{ t('name') }}</small>
        <strong class="account-name">{{ name }}</strong>
      </div>
    </div>
    <div class="language-row">
      <strong
        id="language-label"
        class="row"
      >
        <AppIcon name="globe" />{{ t('interfaceLanguage') }}
      </strong>
      <div
        class="languages"
        role="group"
        aria-labelledby="language-label"
        :aria-busy="saving"
      >
        <button
          v-for="(label, code) in choices"
          :key="code"
          type="button"
          :lang="code"
          :aria-pressed="language === code"
          :disabled="saving"
          @click="emit('choose', code)"
        >
          <AppIcon
            v-if="language === code"
            name="check"
          />{{ label }}
        </button>
      </div>
    </div>
    <div
      class="language-feedback"
      role="status"
      aria-live="polite"
    >
      <small v-if="saving">{{ t('saving') }}</small>
      <small
        v-else-if="saved"
        class="row"
      ><AppIcon name="check" />{{ t('languageSavedToYourAccount') }}</small>
      <small v-else-if="!error">{{ t('appliesToAllYourDevices') }}</small>
    </div>
    <p
      v-if="error"
      role="alert"
      class="notice-error"
    >
      {{ t('couldNotConfirmTheChangeCheckYour') }}
    </p>
  </div>
</template>
<style scoped>
.profile-content { margin-top: 18px; }
.avatar { flex: none; width: 48px; height: 48px; display: grid; place-items: center; background: var(--peach); border-radius: 50%; }
.account-name { display: block; overflow-wrap: anywhere; font-size: 19px; }
.language-row { display: flex; justify-content: space-between; align-items: center; gap: 14px; flex-wrap: wrap; margin-top: 18px; padding-top: 18px; border-top: 1px solid var(--line); }
.language-row strong { gap: 9px; }
.languages { display: flex; background: var(--back); border-radius: 28px; padding: 4px; max-width: 100%; }
.languages button { color: var(--muted); font-size: 15px; padding: 0 15px; border-radius: 24px; gap: 5px; }
.languages button[aria-pressed=true] { background: var(--primary); color: var(--on-primary); }
.languages svg, .language-feedback svg { width: 16px; height: 16px; }
.language-feedback { margin-top: 10px; }
.language-feedback .row { gap: 5px; color: var(--accent); }
@media (max-width: 650px) {
  .languages { width: 100%; }
  .languages button { flex: 1; padding-inline: 5px; }
}
</style>
