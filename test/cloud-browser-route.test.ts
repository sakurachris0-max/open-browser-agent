import test from "node:test";
import assert from "node:assert/strict";
import { handleSafeBrowserRoute } from "../scripts/safe-browser-route.mjs";

function makeRoute({ method = "GET", url = "https://public.example.test/", status = 200 } = {}) {
  const calls = { fetch: [], fulfill: [], abort: [] };
  const route = {
    request: () => ({ method: () => method, url: () => url }),
    fetch: async (options) => {
      calls.fetch.push(options);
      return { status: () => status };
    },
    fulfill: async (options) => { calls.fulfill.push(options); },
    abort: async (reason) => { calls.abort.push(reason); }
  };
  return { route, calls };
}

test("safe browser route fetches without following redirects and fulfills a normal response", async () => {
  const { route, calls } = makeRoute({ status: 200 });
  const validated = [];
  const blocked = await handleSafeBrowserRoute(route, async (request) => {
    validated.push([request.method(), request.url()]);
  });
  assert.equal(blocked, null);
  assert.deepEqual(validated, [["GET", "https://public.example.test/"]]);
  assert.deepEqual(calls.fetch, [{ maxRedirects: 0 }]);
  assert.equal(calls.fulfill.length, 1);
  assert.deepEqual(calls.abort, []);
});

for (const status of [300, 301, 302, 303, 307, 308]) {
  test(`safe browser route blocks HTTP redirect status ${status} without following it`, async () => {
    const { route, calls } = makeRoute({ status });
    const blocked = await handleSafeBrowserRoute(route, async () => {});
    assert.equal(blocked, `HTTP redirect blocked (status ${status})`);
    assert.deepEqual(calls.fetch, [{ maxRedirects: 0 }]);
    assert.equal(calls.fulfill.length, 0);
    assert.deepEqual(calls.abort, ["blockedbyclient"]);
  });
}

test("safe browser route allows 304 Not Modified", async () => {
  const { route, calls } = makeRoute({ status: 304 });
  const blocked = await handleSafeBrowserRoute(route, async () => {});
  assert.equal(blocked, null);
  assert.equal(calls.fulfill.length, 1);
  assert.deepEqual(calls.abort, []);
});

test("safe browser route aborts non-read-only requests before fetching", async () => {
  const { route, calls } = makeRoute({ method: "POST" });
  const blocked = await handleSafeBrowserRoute(route, async (request) => {
    if (request.method() !== "GET" && request.method() !== "HEAD") {
      throw new Error("Only read-only GET/HEAD browser requests are allowed.");
    }
  });
  assert.match(blocked ?? "", /Only read-only GET\/HEAD/);
  assert.deepEqual(calls.fetch, []);
  assert.equal(calls.fulfill.length, 0);
  assert.deepEqual(calls.abort, ["blockedbyclient"]);
});

test("safe browser route aborts when public-destination validation fails", async () => {
  const { route, calls } = makeRoute();
  const blocked = await handleSafeBrowserRoute(route, async () => {
    throw new Error("Private destination blocked.");
  });
  assert.equal(blocked, "Private destination blocked.");
  assert.deepEqual(calls.fetch, []);
  assert.deepEqual(calls.abort, ["blockedbyclient"]);
});
