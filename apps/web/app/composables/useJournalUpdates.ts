import { browserAuth } from "~/lib/browser-auth";

/** Defer background reloads during edits. An explicit refresh must preserve unsaved input. */
export function useJournalForm(isEditing: () => boolean, reload: () => Promise<void>) {
  function handleRefresh(event: Event) {
    if (event.cancelable && isEditing()) {
      event.preventDefault();
      return;
    }
    void reload();
  }
  onMounted(() => window.addEventListener("journal:refresh", handleRefresh));
  onBeforeUnmount(() => window.removeEventListener("journal:refresh", handleRefresh));
}

/** Revalidates hints against the active browser login. Never carries data across account boundaries. */
export function useJournalUpdates() {
  const route = useRoute();
  const { language } = useLanguage();
  const state = useState("journal-status",()=>({version:"",view:""}));
  const pendingChanges = ref(false);
  let stream:EventSource|undefined;
  let timer:number|undefined;
  let generation=0;
  let retries=0;
  function protectedView() {
    const middleware = route.meta.middleware;
    return Array.isArray(middleware) ? middleware.includes("api-session") : middleware === "api-session";
  }
  function refresh(){
    pendingChanges.value=false;
    window.dispatchEvent(new Event("journal:refresh"));
  }
  function stop() {
    generation++;
    stream?.close();
    stream=undefined;
    window.clearTimeout(timer);
  }
  function hide(ended=false) {
    stop();
    document.body.hidden=true;
    const retry=encodeURIComponent(route.fullPath.split("#")[0]??"/progress");
    window.location.replace(ended?"/":"/unavailable?retry="+retry);
  }
  async function check(force=false) {
    stop();
    const current=generation;
    if (!protectedView() || document.hidden) return;
    try {
      let next=state.value;
      let choice=language.value;
      const active=await browserAuth.hasSession(value=>{choice=value;},(version,view)=>{next={version,view};});
      if(current!==generation) return;
      if(!active) return hide(true);
      if(state.value.view && next.view!==state.value.view){
        document.body.hidden=true;
        window.location.reload();
        return;
      }
      const changed=next.version!==state.value.version;
      state.value=next;
      language.value=choice;
      if (changed || force) {
        const refreshed = window.dispatchEvent(new Event("journal:refresh", { cancelable: true }));
        if (refreshed) pendingChanges.value = false;
        else if (changed) pendingChanges.value = true;
      }
      document.body.hidden=false;
      listen();
    } catch {
      if(current===generation) hide();
    }
  }
  function listen(){
    if(!protectedView()||document.hidden) return;
    const current=generation;
    if(!state.value.version||!window.EventSource){
      timer=window.setTimeout(()=>void check(),60000);
      return;
    }
    const source=new EventSource("/api/browser-auth/events");
    stream=source;
    source.addEventListener("snapshot",event=>{
      if(current!==generation) return;
      retries=0;
      if((event as MessageEvent).data!==state.value.version) void check();
    });
    source.onmessage=event=>{
      if(current!==generation) return;
      if(event.data==="ended") return hide(true);
      if(event.data==="unavailable") return hide();
      void check();
    };
    source.onerror=()=>{
      if(current!==generation) return;
      source.close();
      timer=window.setTimeout(()=>void check(),Math.min(60000,1000*2**Math.min(retries++,6))+Math.random()*500);
    };
  }
  function visibility(){
    if(!protectedView()) return;
    if(document.hidden){stop();document.body.hidden=true;}
    else void check(true);
  }
  function offline(){if(protectedView()) hide();}
  function start(){
    stop();
    pendingChanges.value=false;
    retries=0;
    listen();
  }
  watch(()=>route.fullPath,start);
  onMounted(()=>{
    document.addEventListener("visibilitychange",visibility);
    window.addEventListener("offline",offline);
    start();
  });
  onBeforeUnmount(()=>{
    stop();
    document.removeEventListener("visibilitychange",visibility);
    window.removeEventListener("offline",offline);
  });
  return {pendingChanges,refresh};
}
