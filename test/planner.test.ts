import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { planTask } from "../src/planner.js";

test("plans tasks through a local OpenAI-compatible chat-completions server", async () => {
  const previousUrl = process.env.OBA_LLM_BASE_URL;
  const previousModel = process.env.OBA_LLM_MODEL;
  const web = createServer((request, response) => {
    let body = "";
    request.setEncoding("utf8");
    request.on("data", chunk => { body += chunk; });
    request.on("end", () => {
      assert.equal(request.url, "/v1/chat/completions");
      assert.equal(request.method, "POST");
      assert.match(body, /bounded browser automation planner/i);
      response.setHeader("content-type", "application/json");
      response.end(JSON.stringify({
        choices: [{
          message: {
            content: JSON.stringify({
              outcome: "Inspect the public page",
              completionCriteria: ["Title and URL verified"],
              assumptions: ["Page is public"],
              blockedBy: [],
              steps: [{ action: "navigate", target: "https://example.com", rationale: "Open the target" }]
            })
          }
        }]
      }));
    });
  });
  await new Promise<void>((resolve) => web.listen(0, "127.0.0.1", resolve));
  const address = web.address();
  assert.ok(address && typeof address === "object");

  process.env.OBA_LLM_BASE_URL = `http://127.0.0.1:${address.port}/v1`;
  process.env.OBA_LLM_MODEL = "test-model";
  try {
    const plan = await planTask("Inspect example.com");
    assert.equal(plan.outcome, "Inspect the public page");
    assert.equal(plan.steps[0]?.action, "navigate");
  } finally {
    if (previousUrl === undefined) delete process.env.OBA_LLM_BASE_URL; else process.env.OBA_LLM_BASE_URL = previousUrl;
    if (previousModel === undefined) delete process.env.OBA_LLM_MODEL; else process.env.OBA_LLM_MODEL = previousModel;
    await new Promise<void>((resolve, reject) => web.close(error => error ? reject(error) : resolve()));
  }
});
