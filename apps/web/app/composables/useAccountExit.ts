/** Browser-only notification bus. No credentials or account data cross tabs. */
export const exitChannel = typeof window !== "undefined" && typeof BroadcastChannel !== "undefined"
  ? new BroadcastChannel("shape-of-you:session") : null;

/** Drops stale views on other tabs of the same origin. */
export function notifyExit() {
  exitChannel?.postMessage("ended");
}

/** Continues logout on the journal origin after Identity revoked its own session. */
export function useAccountExit() {
  const { journal } = useJournalLinks();
  const { language } = useLanguage();
  return () => {
    notifyExit();
    const link = document.createElement("a");
    link.referrerPolicy = "origin";
    link.href = journal("/sign-out?lang=" + language.value);
    link.click();
  };
}
