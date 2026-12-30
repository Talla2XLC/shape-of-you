<script setup lang="ts">
import type { Language } from "~/lib/locale";

defineProps<{
  profile: { displayName: string } | null;
  busy: boolean;
  failed: boolean;
  saving: boolean;
  saved: boolean;
  error: boolean;
}>();
const emit = defineEmits<{ choose: [value: Language]; retry: [] }>();
const { t } = useLanguage();
const { openJournal } = useJournalLinks();
</script>

<template>
  <section>
    <h1>{{ t('settings') }}</h1>
    <div class="columns">
      <div class="stack">
        <section
          class="panel"
          aria-labelledby="profile-title"
        >
          <h2 id="profile-title">
            {{ t('profile') }}
          </h2>
          <ReadState
            :busy="busy"
            :failed="failed"
            :message="t('couldNotLoadYourProfile')"
            @retry="emit('retry')"
          >
            <AccountProfile
              v-if="profile"
              :name="profile.displayName"
              :saving="saving"
              :saved="saved"
              :error="error"
              @choose="emit('choose', $event)"
            />
          </ReadState>
        </section>
        <section class="panel">
          <h2>{{ t('appearance') }}</h2>
          <ThemePicker />
          <small>{{ t('forThisBrowserOnly') }}</small>
        </section>
      </div>
      <div class="stack">
        <section class="panel">
          <NuxtLink
            class="item"
            to="/security"
          >
            <AppIcon name="shield" />
            <span>{{ t('security') }}<small>{{ t('passkeysAndActiveSessions') }}</small></span>
            <AppIcon name="next" />
          </NuxtLink>
          <NuxtLink
            class="item"
            :to="openJournal('/timezone')"
            external
          >
            <AppIcon name="globe" />{{ t('journalTimeZone') }} <AppIcon name="next" />
          </NuxtLink>
          <NuxtLink
            class="item"
            :to="openJournal('/connections')"
            external
          >
            <AppIcon name="connections" />{{ t('connections') }} <AppIcon name="next" />
          </NuxtLink>
          <NuxtLink
            class="item"
            :to="openJournal('/privacy')"
            external
          >
            <AppIcon name="lock" />{{ t('privacy') }} <AppIcon name="next" />
          </NuxtLink>
        </section>
        <slot />
        <img
          class="track"
          src="~/assets/illustrations/track.webp"
          alt=""
        >
      </div>
    </div>
  </section>
</template>
<style scoped>
.item small { display: block; margin-top: 3px; }
.item:first-child { padding-top: 0; }
.item:last-child { padding-bottom: 0; }
</style>
