import { ensureDailyAssessmentTimezone } from "~/lib/daily-assessment-preferences";

/** Refreshes the current calendar context after midnight or a device zone change. */
export function useToday() {
  const zone = useState<string | null>("calendar-zone", () => null);
  function current() {
    const timezone = zone.value || Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    return { timezone, today: new Date().toLocaleDateString("en-CA", { timeZone: timezone }) };
  }
  const context = ref(current());
  function check() {
    const next = current();
    if (context.value.today !== next.today || context.value.timezone !== next.timezone) context.value = next;
  }
  async function onReturn() {
    if (document.visibilityState !== "visible") return;
    zone.value = await ensureDailyAssessmentTimezone(true);
    check();
  }
  const timer = window.setInterval(check, 60_000);
  document.addEventListener("visibilitychange", onReturn);
  onBeforeUnmount(() => {
    window.clearInterval(timer);
    document.removeEventListener("visibilitychange", onReturn);
  });
  return context;
}
