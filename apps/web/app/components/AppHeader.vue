<script setup lang="ts">

const { t } = useLanguage();
const route = useRoute();
const { onIdentity, split, openJournal, journal, settings } = useJournalLinks();
const accountPage = computed(() => onIdentity && split);
const dialog = ref<HTMLDialogElement>();
const links = computed(() => [
  { to: "/progress", label: t('today'), icon: "today" },
  { to: "/journal", label: t('journal'), icon: "journal" },
  { to: "/trends", label: t('trends'), icon: "readiness_score" },
  { to: "/connections", label: t('connections'), icon: "connections" }
] as const);
const publicPage = computed(() => ["/", "/sign-in", "/recover", "/security", "/sign-out", "/unavailable", "/access-required", "/enroll"].includes(route.path));
const active = computed(() => route.path.startsWith("/days/") ? "/journal" : route.path);
</script>
<template>
  <header
    class="site-header"
    :class="{ 'has-navigation': !publicPage }"
  >
    <div class="header-content row">
      <NuxtLink
        class="brand"
        :to="accountPage ? journal('/') : '/'"
        :external="accountPage"
        :aria-label="t('shapeOfYouHome')"
      >
        <img
          class="light-logo"
          src="/brand/logo-light.svg"
          alt="Shape of You"
          width="636"
          height="100"
        >
        <img
          class="dark-logo"
          src="/brand/logo-dark.svg"
          alt="Shape of You"
          width="636"
          height="100"
        >
      </NuxtLink>
      <nav
        v-if="!publicPage"
        class="row"
        :aria-label="t('primary')"
      >
        <NuxtLink
          v-for="link in links"
          :key="link.to"
          :to="accountPage ? openJournal(link.to) : link.to"
          :external="accountPage"
          :aria-current="active === link.to ? 'page' : undefined"
        >
          <AppIcon :name="link.icon" />{{ link.label }}
        </NuxtLink>
      </nav>
      <div class="row actions">
        <button
          class="round appearance"
          type="button"
          :aria-label="t('appearance')"
          aria-haspopup="dialog"
          @click="dialog?.showModal()"
        >
          <AppIcon
            class="light-logo"
            name="light"
          />
          <AppIcon
            class="dark-logo"
            name="dark"
          />
        </button>
        <template v-if="!publicPage">
          <NuxtLink
            class="button"
            :to="accountPage ? openJournal('/coach') : '/coach'"
            :external="accountPage"
          >
            <AppIcon name="coach" />{{ t('coach') }}
          </NuxtLink>
          <NuxtLink
            class="round settings"
            :to="settings"
            :title="t('settings')"
            :aria-label="t('settings')"
          >
            <AppIcon name="settings" />
          </NuxtLink>
        </template>
      </div>
    </div>
    <dialog
      ref="dialog"
      class="panel"
      aria-labelledby="appearance-heading"
    >
      <div class="row between">
        <h2 id="appearance-heading">
          {{ t('appearance') }}
        </h2>
        <button
          type="button"
          class="round"
          :aria-label="t('close')"
          @click="dialog?.close()"
        >
          ×
        </button>
      </div>
      <ThemePicker @selected="dialog?.close()" />
    </dialog>
  </header>
</template>
