<script setup lang="ts">

const { t } = useLanguage();
const { settings } = useJournalLinks();
</script>
<template>
  <section class="auth-wrap">
    <div class="auth-card">
      <p class="eyebrow">
        {{ t('accessRequired') }}
      </p>
      <h1 class="auth-title">
        {{ t('thisAccountIsNotLinkedYet') }}
      </h1>
      <p class="lede">
        {{ t('yourPasskeySignInSucceededButThis') }}
      </p>
      <StatusNotice
        kind="info"
        :message="t('askTheAdministratorToLinkThisAccount')"
      />
      <div class="button-row">
        <NuxtLink
          class="button"
          to="/"
        >
          {{ t('returnHome') }}
        </NuxtLink>
        <NuxtLink
          class="button button-secondary"
          :to="settings"
        >
          {{ t('profileAndSignOut') }}
        </NuxtLink>
      </div>
    </div>
  </section>
</template>
