import { beginBrowserSignIn } from "~/lib/browser-auth";
import { createLatestRequestGate } from "~/lib/progress";

/** Clears mismatched records immediately and ignores superseded reads, including errors. */
export function useRecords<T>(read: (signal: AbortSignal) => Promise<T>) {
  const route = useRoute();
  const data = shallowRef<T | null>(null);
  const busy = ref(true);
  const failed = ref(false);
  const gate = createLatestRequestGate();
  let controller: AbortController | undefined;
  async function reload() {
    const id = gate.begin();
    controller?.abort();
    controller = new AbortController();
    data.value = null;
    busy.value = true;
    failed.value = false;
    try {
      const result = await read(controller.signal);
      if (gate.isCurrent(id)) data.value = result;
    } catch (error) {
      if (!gate.isCurrent(id)) return;
      if (error && typeof error === "object" && "status" in error && error.status === 401) {
        beginBrowserSignIn(route.fullPath);
        return;
      }
      failed.value = true;
    } finally {
      if (gate.isCurrent(id)) busy.value = false;
    }
  }
  onMounted(() => {
    window.addEventListener("journal:refresh",reload);
    void reload();
  });
  onBeforeUnmount(() => {
    window.removeEventListener("journal:refresh",reload);
    gate.begin();
    controller?.abort();
  });
  return { data, busy, failed, reload };
}
