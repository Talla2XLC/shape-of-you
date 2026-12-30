import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Agent, request } from "node:https";
import { isIP } from "node:net";
import { setTimeout as delay } from "node:timers/promises";

const host = "identity.staging.shape-of-you.ru";
const agent = new Agent({ keepAlive: true, maxSockets: 16, ca: readFileSync(process.argv[3]) });
const forwarded = "192.0.2.33";

function post(path) {
  return new Promise((resolve, reject) => {
    const req = request({
      hostname: "127.0.0.1", port: Number(process.argv[2]), servername: host,
      agent, method: "POST", path, headers: { Host: host, "X-Real-IP": forwarded }
    }, response => {
      let content = "";
      response.setEncoding("utf8");
      response.on("data", part => { content += part; });
      response.on("error", reject);
      response.on("end", () => resolve({ status: response.statusCode, content }));
    });
    req.on("error", reject);
    req.setTimeout(5000, () => req.destroy(new Error("Local edge timeout")));
    req.end();
  });
}

try {
  // Two full rounds at the configured journal cadence from one API address.
  for (let round = 0; round < 2; round++) {
    if (round) await delay(3500);
    const results = await Promise.all(Array.from({ length: 256 }, () => post("/v1/internal/browser-session")));
    for (const { status, content } of results) {
      assert.equal(status, 200);
      const body = JSON.parse(content);
      assert.equal(body.owner, "identity");
      assert.ok(isIP(body.client));
      assert.notEqual(body.client, forwarded);
    }
    assert.equal((await post("/v1/internal/grant")).status, 200);
  }
  // Public account requests still have the small per-client quota.
  const publicResults = await Promise.all(Array.from({ length: 32 }, () => post("/v1/recovery/email")));
  assert.ok(publicResults.some(item => item.status === 200));
  assert.ok(publicResults.some(item => item.status === 503));
  assert.equal((await post("/v1/internal/browser-session")).status, 200);
  console.log("Local Identity edge passed: 2 x 256 checks, separate public quota and address replacement.");
} finally {
  agent.destroy();
}
// Let the shared public budget refill before the next readiness check.
await delay(1000);
