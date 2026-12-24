import test from "node:test";
import assert from "node:assert/strict";
import { createCancellationController, createProgressReporter } from "../scripts/run-control.mjs";

test("cancellation is idempotent and throws only after requested", () => {
  const control = createCancellationController();
  assert.equal(control.isCancelled(), false);
  assert.doesNotThrow(() => control.throwIfCancelled());
  control.cancel();
  control.cancel();
  assert.equal(control.isCancelled(), true);
  assert.throws(() => control.throwIfCancelled(), /cancelled/i);
});

test("progress reporter emits bounded, sanitized progress events", () => {
  const events = [];
  const report = createProgressReporter((event) => events.push(event), 2);
  assert.equal(report({ type: "step_started", stepIndex: 1, totalSteps: 3, action: "extract_text", secret: "must-not-leak" }), true);
  assert.equal(report({ type: "step_completed", stepIndex: 1, totalSteps: 3, action: "extract_text" }), true);
  assert.equal(report({ type: "task_failed" }), false);
  assert.equal(report({ type: "unknown", secret: "x" }), false);
  assert.equal(events.length, 2);
  assert.equal(JSON.stringify(events).includes("must-not-leak"), false);
  assert.equal(JSON.stringify(events).includes("secret"), false);
  assert.equal(events[0].stepIndex, 1);
});

test("progress reporter validates its configured event bound", () => {
  assert.throws(() => createProgressReporter(() => {}, 0), /between 1 and 100/);
  assert.throws(() => createProgressReporter(() => {}, 101), /between 1 and 100/);
});
