import { beginBrowserSignIn, browserAuth } from "~/lib/browser-auth";
import { ensureDailyAssessmentTimezone } from "~/lib/daily-assessment-preferences";

export default defineNuxtRouteMiddleware(async (to) => {
  if (import.meta.server) return;
  const timezone = useState<string | null>("calendar-zone", () => null);
  const current=useState("journal-status",()=>({version:"",view:""}));
  const { language } = useLanguage();
  try {
    if (await browserAuth.hasSession(value => { language.value = value; },(version,view)=>{ current.value={version,view}; })) {
      timezone.value = await ensureDailyAssessmentTimezone();
      return;
    }
  } catch {
    return navigateTo({ path: "/unavailable", query: { retry: to.fullPath.split("#")[0] } }, { replace: true });
  }
  beginBrowserSignIn(to.fullPath);
  return abortNavigation();
});
