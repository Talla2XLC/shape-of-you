<script setup lang="ts">

const { t } = useLanguage();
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
        <a
          class="button"
          href="/"
        >{{ t('returnHome') }}</a>
        <a
          class="button button-secondary"
          href="/settings"
        >{{ t('profileAndSignOut') }}</a>
      </div>
    </div>
  </section>
</template>
