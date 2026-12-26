import assert from "node:assert/strict";
import test from "node:test";
import worker from "../worker/src/index.js";

// Pins the /_meta response this Worker must keep producing from the shared
// worker-meta-kit meta.js. It held before the Worker moved onto the kit.

test("/trigger/_meta response is unchanged", async () => {
  const res = await worker.fetch(new Request("https://api.atlas-systems.uk/trigger/_meta"), {}, {});
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "public, max-age=60");
  assert.equal(res.headers.get("access-control-allow-origin"), "*");
  const body = await res.json();
  assert.deepEqual(Object.keys(body), ["status", "name", "description", "version", "endpoints", "source"]);
  assert.equal(body.status, "live");
  assert.equal(body.name, "ramone-trigger");
});
