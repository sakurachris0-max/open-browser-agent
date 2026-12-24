import { z } from "zod/v4";

const selector = z.string().min(1).max(1000);
const stepSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("navigate"), url: z.string().url() }).strict(),
  z.object({ action: z.literal("wait"), selector, timeoutMs: z.number().int().min(100).max(30000).optional() }).strict(),
  z.object({ action: z.literal("extract_text"), selector, maxChars: z.number().int().min(100).max(8000).optional() }).strict(),
  z.object({ action: z.literal("extract_links"), selector: selector.optional(), limit: z.number().int().min(1).max(50).optional() }).strict(),
  z.object({ action: z.literal("extract_metadata") }).strict(),
  z.object({ action: z.literal("screenshot") }).strict()
]);

const taskSchema = z.object({
  startUrl: z.string().url(),
  steps: z.array(stepSchema).min(1).max(12)
}).strict();

export function parseTaskJson(rawTask) {
  if (typeof rawTask !== "string" || !rawTask.trim()) {
    throw new Error("TASK_JSON is empty. Provide a task plan or use the basic target_url mode.");
  }
  if (rawTask.length > 9000) throw new Error("TASK_JSON exceeds the 9,000-character safety limit.");
  let parsed;
  try {
    parsed = JSON.parse(rawTask);
  } catch {
    throw new Error("TASK_JSON is not valid JSON. Paste the complete JSON as one line, without surrounding quotes.");
  }
  const validated = taskSchema.safeParse(parsed);
  if (!validated.success) {
    throw new Error(`TASK_JSON does not match the supported read-only schema: ${validated.error.issues.map((issue) => issue.message).join("; ")}`);
  }
  return validated.data;
}
