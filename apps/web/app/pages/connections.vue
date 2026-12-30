<script setup lang="ts">

const { t } = useLanguage();
definePageMeta({ middleware: "api-session" });
useHead({ bodyAttrs: { class: "page-connections" } });
</script>

<template>
  <section
    class="connections-page"
    aria-labelledby="connections-title"
  >
    <header class="connections-heading">
      <h1 id="connections-title">
        {{ t('connections') }}
      </h1>
      <p class="lede">
        {{ t('connectGarminToKeepYourActivityAnd') }}
      </p>
    </header>
    <GarminPersonalConnection />
  </section>
</template>
