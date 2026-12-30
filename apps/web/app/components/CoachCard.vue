<script setup lang="ts">
import { chatAssistantLaunchRoute } from "~/lib/chat-assistant";
defineProps<{ unavailable?: string | null }>();
const { t } = useLanguage();
</script>
<template>
  <section class="panel coach">
    <img
      class="track"
      src="~/assets/illustrations/track.webp"
      alt=""
    >
    <div>
      <h2>{{ unavailable ? t('coachUnavailable') : t('howWasYourWeek') }}</h2>
      <p
        v-if="unavailable"
        class="coach-stop"
        role="alert"
      >
        {{ unavailable }}
      </p>
      <template v-else>
        <p>{{ t('discussYourTrainingAndRecoveryYourConversation') }}</p>
        <a
          class="button"
          :href="chatAssistantLaunchRoute"
          target="_blank"
          rel="noopener"
        ><AppIcon name="coach" />{{ t('chatWithYourAiCoach') }} ↗</a>
      </template>
    </div>
  </section>
</template>
