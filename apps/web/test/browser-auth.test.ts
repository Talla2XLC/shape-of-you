import { describe, expect, it, vi } from "vitest";

import {
  BrowserSessionProbeError,
  createBrowserAuth,
  returnRoute
} from "../app/lib/browser-auth";

describe("browser authorization adapter", () => {
  it("confirms local sign-out and reports ambiguous responses", async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(new Response(null, { status: 503 }));
    const auth = createBrowserAuth(fetcher);
    await auth.signOut("test-value");
    expect(fetcher).toHaveBeenCalledWith("/api/browser-auth/sign-out", expect.objectContaining({
      method: "POST", credentials: "same-origin", headers: { "x-csrf-token": "test-value" }
    }));
    await expect(auth.signOut("test-value")).rejects.toBeInstanceOf(BrowserSessionProbeError);
  });

  it.each([204, 401, 503])("checks session status %i after a refused sign-out", async status => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(new Response(null, { status: 401 }))
      .mockResolvedValueOnce(new Response(null, { status }));
    const attempt = createBrowserAuth(fetcher).signOut("test-value");
    if (status === 401) await expect(attempt).resolves.toBeUndefined();
    else await expect(attempt).rejects.toBeInstanceOf(BrowserSessionProbeError);
    expect(fetcher).toHaveBeenNthCalledWith(2, "/api/browser-auth/session",
      expect.objectContaining({ cache: "no-store", credentials: "same-origin" }));
  });

  it("reports only 204 or 401 as session presence", async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(new Response(null, { status: 401 }));
    const auth = createBrowserAuth(fetcher);

    await expect(auth.hasSession()).resolves.toBe(true);
    await expect(auth.hasSession()).resolves.toBe(false);
    expect(fetcher).toHaveBeenCalledWith(
      "/api/browser-auth/session",
      expect.objectContaining({ cache: "no-store", credentials: "same-origin" })
    );
  });

  it("fails closed on an unexpected session response", async () => {
    const auth = createBrowserAuth(async () => new Response(null, { status: 503 }));
    await expect(auth.hasSession()).rejects.toBeInstanceOf(BrowserSessionProbeError);
  });

  it("builds an encoded sign-in route and removes fragments", () => {
    const auth = createBrowserAuth(async () => new Response(null, { status: 204 }));
    expect(returnRoute("/day?date=2026-08-17#private")).toBe("/day?date=2026-08-17");
    expect(returnRoute("https://evil.example.test")).toBe("/progress");
    expect(auth.signInUrl("/day?date=2026-08-17")).toBe(
      "/api/browser-auth/sign-in?returnTo=%2Fday%3Fdate%3D2026-08-17"
    );
  });
});
