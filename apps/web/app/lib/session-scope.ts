import { identityCsrfCookieName, readCookie } from "./browser-security";

// The readable CSRF cookie rotates with the HttpOnly session. Keep the original
// only in this document's memory. A new login must get a new document.
function sessionScope(name: string) {
  const bindings = new WeakMap<Document, string | null>();
  function current() {
    return readCookie(document.cookie, name);
  }
  function matches() {
    return !bindings.has(document) || bindings.get(document) === current();
  }
  function check() {
    if (typeof document === "undefined") return null;
    if (!bindings.has(document)) bindings.set(document, current());
    if (discarded.has(document) || !matches()) {
      discardView();
      throw new Error("Account changed");
    }
    return bindings.get(document) ?? null;
  }
  return { check, matches, current };
}

const discarded = new WeakSet<Document>();
function discardView() {
  if (discarded.has(document)) return;
  discarded.add(document);
  document.body.hidden = true;
  window.location.replace(accountScope.matches() ? "/" : "/settings");
}

/** Protects account settings, including child dialogs and recovery setup. */
export const accountScope = sessionScope(identityCsrfCookieName);
/** Protects the journal independently of the Identity origin. */
export const journalScope = sessionScope("__Host-shape_of_you_api_csrf");

/** Drop stale screens even in two visible windows without an SSE notification. */
export function checkVisibleAccount() {
  if (!document.hidden && (!journalScope.matches() || !accountScope.matches())) discardView();
}

/** Checks a journal read or write before dispatch and after consuming its response. */
export async function journalRequest(path: string, init: RequestInit = {}) {
  const csrf = journalScope.check();
  const response = await fetch(path, {
    ...init,
    credentials: "same-origin",
    cache: "no-store",
    headers: {
      accept: "application/json",
      ...(init.body ? { "content-type": "application/json" } : {}),
      ...init.headers,
      ...(init.method && init.method !== "GET" && csrf ? { "x-csrf-token": csrf } : {})
    }
  });
  journalScope.check();
  return {
    ok: response.ok,
    status: response.status,
    async json(): Promise<unknown> {
      const result: unknown = await response.json();
      journalScope.check();
      return result;
    }
  };
}
