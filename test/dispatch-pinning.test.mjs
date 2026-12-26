import assert from "node:assert/strict";
import test, { afterEach, beforeEach } from "node:test";

import worker from "../worker/src/index.js";

const SECRET = "test-trigger-secret";
const ALLOWLIST = { "atlas-systems": "deploy.yml", "atlas-notify": "deploy.yml" };

let calls;
const realFetch = globalThis.fetch;

beforeEach(() => {
  calls = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input?.url ?? input);
    calls.push({ url, method: init.method || "GET", body: init.body });
    if (url.endsWith("/dispatches")) return new Response(null, { status: 204 });
    return Response.json({ workflow_runs: [] });
  };
});

afterEach(() => {
  globalThis.fetch = realFetch;
});

const env = {
  TRIGGER_SECRET: SECRET,
  REPO_ALLOWLIST: JSON.stringify(ALLOWLIST),
  GITHUB_OWNER: "AtlasReaper311",
  GITHUB_TOKEN: "not-a-real-token",
  RESOLVE_ATTEMPTS: "0",
  RESOLVE_DELAY_MS: "0",
};

async function trigger(body) {
  const pending = [];
  const res = await worker.fetch(
    new Request("https://trigger.example.test/trigger", {
      method: "POST",
      headers: { "x-trigger-secret": SECRET, "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    env,
    { waitUntil: (p) => pending.push(p.catch(() => {})) },
  );
  await Promise.all(pending);
  return res;
}

const dispatches = () => calls.filter((c) => c.url.endsWith("/dispatches"));

test("a caller cannot pick a different workflow file", async () => {
  const res = await trigger({ repo: "atlas-systems", workflow: "ci.yml" });
  assert.equal(res.status, 400);
  assert.equal(dispatches().length, 0);
});

test("a caller cannot pick a different ref", async () => {
  const res = await trigger({ repo: "atlas-systems", ref: "evil-branch" });
  assert.equal(res.status, 400);
  assert.equal(dispatches().length, 0);
});

test("the mapped workflow runs on main when the body only names the repo", async () => {
  const res = await trigger({ repo: "atlas-systems" });
  assert.equal(res.status, 200);
  assert.equal(dispatches().length, 1);
  assert.match(dispatches()[0].url, /\/atlas-systems\/actions\/workflows\/deploy\.yml\/dispatches$/);
  assert.deepEqual(JSON.parse(dispatches()[0].body), { ref: "main" });
});

test("restating the mapped workflow and main is accepted", async () => {
  const res = await trigger({ repo: "atlas-notify", workflow: "deploy.yml", ref: "main" });
  assert.equal(res.status, 200);
  assert.equal(dispatches().length, 1);
});
