import { randomBytes } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import { createAccountApi } from "../app/lib/identity-api";
import { garminPersonalApi } from "../app/lib/integration-api";

afterEach(() => {
  vi.unstubAllGlobals();
});

function login(name: string) {
  const cookie = () => name + "=" + randomBytes(32).toString("base64url");
  const doc = { cookie: cookie(), body: { hidden: false } };
  vi.stubGlobal("document", doc);
  vi.stubGlobal("window", { location: { replace: vi.fn() } });
  return () => { doc.cookie = cookie(); };
}

it("drops an Identity response if the login changed while decoding it", async () => {
  const switchLogin = login("__Host-shape_of_you_csrf");
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
    ok: true,
    json: async () => {
      switchLogin();
      return { displayName: "Previous", language: "en" };
    }
  }));
  await expect(createAccountApi().currentProfile()).rejects.toThrow("Account changed");
  expect(document.body.hidden).toBe(true);
  expect(window.location.replace).toHaveBeenCalledWith("/settings");
});

it("blocks a stale Garmin form and drops a journal response already in flight", async () => {
  const switchLogin = login("__Host-shape_of_you_api_csrf");
  const fetch = vi.fn().mockResolvedValue({
    ok: true,
    json: async () => {
      switchLogin();
      return { lifecycle: "active" };
    }
  });
  vi.stubGlobal("fetch", fetch);
  await expect(garminPersonalApi.status()).rejects.toThrow("Account changed");
  await expect(garminPersonalApi.connect(randomBytes(32).toString("base64url"))).rejects.toThrow("Account changed");
  expect(document.body.hidden).toBe(true);
  expect(fetch).toHaveBeenCalledOnce();
});
