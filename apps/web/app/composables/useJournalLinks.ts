import { browserAuth } from "~/lib/browser-auth";

/** Uses only configured origins. Switching back from Identity renews the journal locale. */
export function useJournalLinks() {
  const { identityOrigin, journalOrigin } = useRuntimeConfig().public;
  const { theme } = useAppearance();
  const onIdentity = window.location.origin === new URL(identityOrigin).origin;
  const split = new URL(identityOrigin).origin !== new URL(journalOrigin).origin;
  const settings = computed(() => {
    if (onIdentity) return "/settings";
    const url = new URL("/settings", identityOrigin);
    url.searchParams.set("appearance", theme.value);
    return url.href;
  });

  function journal(path: string) {
    const target = new URL(path, journalOrigin);
    if (target.origin !== new URL(journalOrigin).origin) throw new Error("Invalid journal route");
    return target.href;
  }
  function openJournal(path = "/progress") {
    const next = new URL(path, journalOrigin);
    if (onIdentity && split) next.searchParams.set("appearance", theme.value);
    return journal(browserAuth.signInUrl(next.pathname + next.search));
  }
  return { journal, openJournal, onIdentity, split, settings };
}
