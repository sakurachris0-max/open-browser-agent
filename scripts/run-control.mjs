const DEFAULT_MAX_PROGRESS_EVENTS = 27;

export function createCancellationController() {
  let cancelled = false;
  return {
    cancel() { cancelled = true; },
    isCancelled() { return cancelled; },
    throwIfCancelled() {
      if (cancelled) throw new Error("Run cancelled.");
    }
  };
}

export function createProgressReporter(write, maxEvents = DEFAULT_MAX_PROGRESS_EVENTS) {
  if (typeof write !== "function") throw new TypeError("Progress writer must be a function.");
  if (!Number.isInteger(maxEvents) || maxEvents < 1 || maxEvents > 100) {
    throw new RangeError("Progress event limit must be an integer between 1 and 100.");
  }
  let emitted = 0;
  return (event) => {
    if (emitted >= maxEvents) return false;
    const allowedTypes = new Set([
      "task_started", "step_started", "step_completed", "step_failed",
      "step_cancelled", "cancellation_requested", "task_completed",
      "task_failed", "task_cancelled"
    ]);
    if (!event || !allowedTypes.has(event.type)) return false;
    const safe = { type: event.type, timestamp: new Date().toISOString() };
    if (Number.isInteger(event.stepIndex) && event.stepIndex >= 0 && event.stepIndex < 12) safe.stepIndex = event.stepIndex;
    if (Number.isInteger(event.totalSteps) && event.totalSteps >= 1 && event.totalSteps <= 12) safe.totalSteps = event.totalSteps;
    if (typeof event.action === "string" && /^[a-z_]{1,32}$/.test(event.action)) safe.action = event.action;
    emitted += 1;
    write(safe);
    return true;
  };
}
