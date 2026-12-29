// LOCAL REVIEW CANDIDATE ONLY. Do not upload, bind, enable, or use with keys.
// Source: https://doc.vstecscloud.com/#/share/5N2e92eJ/RqXBdW2E
// Requested duration and resolution are not a verified provider meter or price.
// The generic host has no durable ambiguous-submit reconciliation for this key.
const SPECS = {
  "jj/MiniMax-H3": { vendor: "MiniMax-H3", min: 4, resolutions: ["768P", "2K"] },
  "jj/MiniMax-H3-Max": { vendor: "MiniMax-H3-Max", min: 5, resolutions: ["480P", "768P"] },
  "jj/MiniMax-H3-Highspeed": { vendor: "MiniMax-H3-Highspeed", min: 4, resolutions: ["480P", "768P"] },
  "jj/MiniMax-H3-Lite": { vendor: "MiniMax-H3-Lite", min: 4, resolutions: ["480P", "768P"] },
};
const RATIOS = ["21:9", "16:9", "4:3", "1:1", "3:4", "9:16"];

export const meta = {
  apiVersion: 1,
  key: "vstecs-minimax-h3-candidate",
  name: "伟仕 MiniMax-H3 系列（本地候选）",
  version: "0.0.1",
  author: { name: "AIVale" },
  description: { en: "Local review candidate; text-to-video only", zh: "仅供本地审阅，文生视频" },
  models: Object.keys(SPECS),
  protocols: ["openai_video"],
  fetchMode: "per_task",
  auth: "api_key",
  usageSchema: {
    resolution: { enum: ["480P", "768P", "2K"], description: { en: "Requested resolution", zh: "请求分辨率" } },
    seconds: { type: "number", unit: "second", description: { en: "Video generation unit price", zh: "视频生成单价" } },
  },
};

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function text(value) { return typeof value === "string" ? value.trim() : ""; }
function specFor(model) {
  return Object.prototype.hasOwnProperty.call(SPECS, model) ? SPECS[model] : null;
}
function duration(value, spec) {
  const n = typeof value === "string" && /^(?:[4-9]|1[0-5])$/.test(value) ? Number(value) : value;
  if (!Number.isSafeInteger(n) || n < spec.min || n > 15) throw new Error("Unsupported integer duration for the selected model");
  return n;
}
function normalize(model, req) {
  const spec = specFor(model);
  if (!spec || !isObject(req) || req.model !== model) throw new Error("Unsupported model or request");
  const allowed = ["model", "prompt", "resolution", "ratio", "duration", "seconds"];
  if (Object.keys(req).some(function (key) { return !allowed.includes(key); })) throw new Error("Unsupported field; only text-to-video is supported");
  if (!text(req.prompt) || req.prompt.length > 7000) throw new Error("prompt must contain 1 to 7000 characters");
  if (!spec.resolutions.includes(req.resolution)) throw new Error("Unsupported or missing resolution; 720P and 1080P are not aliases");
  if (!RATIOS.includes(req.ratio)) throw new Error("Unsupported or missing text-to-video ratio");
  if (req.duration === undefined && req.seconds === undefined) throw new Error("duration or seconds is required");
  const n = duration(req.duration === undefined ? req.seconds : req.duration, spec);
  if (req.seconds !== undefined && duration(req.seconds, spec) !== n) throw new Error("duration and seconds must agree");
  return { model: model, prompt: req.prompt, resolution: req.resolution, ratio: req.ratio, duration: n };
}
function submission(ctx) {
  if ((ctx.files && ctx.files.length) || ctx.originTaskId || (ctx.originTasks && ctx.originTasks.length)) throw new Error("Files and reference tasks are not supported");
  return normalize(ctx.model, ctx.requestBody);
}
function decodeRequest(ctx) {
  if (!ctx.body || ctx.body.kind !== "json") throw new Error("A JSON object is required");
  return { kind: "submit", model: ctx.model, action: "text_to_video", requestBody: normalize(ctx.model, ctx.body.value) };
}
function render(ctx, task) {
  if (task.status === "SUCCESS") return { metadata: { url: "/v1/videos/" + encodeURIComponent(task.task_id) + "/content" } };
  if (task.status === "FAILURE") return { error: { code: "video_generation_failed", message: "Video generation failed. Check the task before resubmitting." } };
  return {};
}
export const protocols = { openai_video: { decodeRequest: decodeRequest, render: render } };

export function extractUsage(ctx) {
  if (ctx.usagePurpose === "billing_ratios") throw new Error("Configure and validate a task usage expression before any use");
  const req = submission(ctx);
  return { resolution: req.resolution, seconds: req.duration };
}
export function extractUsageOnComplete() { return null; }

function apiRequest(ctx, method, suffix) {
  const root = text(ctx.baseUrl).replace(/\/+$/, "").replace(/\/v1$/, "");
  if (!/^https:\/\/[^/?#@\\\s]+(?:\/[^?#\\\s]*)?$/i.test(root)) throw new Error("Set a trusted HTTPS channel base URL");
  const key = text(ctx.apiKey);
  if (!key || /\s/.test(key) || /^Bearer$/i.test(key)) throw new Error("Set the channel API key without a Bearer prefix");
  return { url: root + "/v1/videos" + suffix, method: method, headers: { Authorization: "Bearer " + key, Accept: "application/json" } };
}
export function buildSubmitRequest(ctx) {
  const spec = specFor(ctx.model);
  if (!spec || (ctx.upstreamModel && ctx.upstreamModel !== ctx.model && ctx.upstreamModel !== spec.vendor)) throw new Error("Unexpected model mapping");
  const req = submission(ctx);
  const request = apiRequest(ctx, "POST", "");
  request.headers["Content-Type"] = "application/json";
  request.body = { model: spec.vendor, content: [{ type: "text", text: req.prompt }], resolution: req.resolution, duration: req.duration, ratio: req.ratio };
  return request;
}
function taskId(value) {
  const id = typeof value === "string" ? value.trim() : "";
  return id && id !== "." && id !== ".." && !/[/\\?#\s\x00-\x1f\x7f]/.test(id) ? id : "";
}
export function buildQueryRequest(ctx) {
  const id = taskId(ctx.taskId);
  if (!id || id === ctx.publicTaskId || (ctx.state && ctx.state.missingUpstreamId)) throw new Error("Missing or invalid upstream video task identifier");
  return apiRequest(ctx, "GET", "/" + encodeURIComponent(id));
}
function videoUrl(data) {
  const url = text(data && data.metadata && data.metadata.url);
  // A query may carry a bearer capability. Decline it rather than forwarding
  // credentials to an artifact host; this intentionally rejects signed URLs.
  return /^https:\/\/[^/?#@\\\s]+(?:\/[^?#\\\s]*)?$/i.test(url) && !/[\x00-\x1f\x7f]/.test(url) ? url : "";
}
function credentialFreeUrl(data, credential) {
  const url = videoUrl(data);
  const key = text(credential);
  if (!url || !key) return "";
  let decoded = url;
  for (let i = 0; i < 4; i++) {
    if (decoded.includes(key) || decoded.toLowerCase().includes(encodeURIComponent(key).toLowerCase())) return "";
    try {
      const next = decodeURIComponent(decoded);
      if (next === decoded) break;
      decoded = next;
    } catch (_) { return ""; }
  }
  return decoded.includes(key) ? "" : url;
}
export function parseTaskResult(ctx, body, response) {
  if (!isObject(body) || (response && response.status >= 400)) return { status: "UNKNOWN", reason: "Video query failed or returned invalid data" };
  const expected = taskId(ctx.taskId);
  const first = taskId(body.id);
  const second = taskId(body.task_id);
  if ((body.id !== undefined && !first) || (body.task_id !== undefined && !second) ||
      (first && second && first !== second) || (expected && ((first && first !== expected) || (second && second !== expected)))) {
    return { status: "UNKNOWN", reason: "Video task identifiers are invalid or inconsistent" };
  }
  const status = text(body.status).toLowerCase();
  if (status === "failed") {
    if (expected && first !== expected && second !== expected) return { status: "UNKNOWN", reason: "Failed status has no matching upstream id" };
    return { status: "FAILURE", progress: "100%", reason: "Provider reported video generation failure" };
  }
  if (body.error) return { status: "UNKNOWN", reason: "Video query returned an error" };
  if (status === "completed") {
    const url = credentialFreeUrl(body, ctx.apiKey);
    if (!url) return { status: "UNKNOWN", reason: "Completed video has no usable credential-free HTTPS metadata.url" };
    // Do not return the external URL as result.url: the host's legacy video
    // proxy can otherwise bypass buildContentRequest's rejection checks.
    return { status: "SUCCESS", progress: "100%" };
  }
  if (status === "queued") return { status: "QUEUED" };
  if (status === "in_progress") return { status: "IN_PROGRESS" };
  return { status: "UNKNOWN", reason: "Unrecognized or unknown video task status" };
}
export function parseSubmitResponse(ctx, resp) {
  const body = isObject(resp.body) ? resp.body : {};
  const first = taskId(body.id);
  const second = taskId(body.task_id);
  // Conflicting receipts are ambiguous. Never poll a guessed vendor id.
  const id = (body.id !== undefined && !first) || (body.task_id !== undefined && !second) ||
      (first && second && first !== second) ? "" : first || second;
  const result = parseTaskResult(ctx, body);
  const terminal = result.status === "SUCCESS" || result.status === "FAILURE";
  if (id && terminal) return { taskId: id, taskData: result.status === "SUCCESS" ? { metadata: { url: videoUrl(body) } } : {}, immediate: result };
  if (id) return { taskId: id, taskData: { status: result.status } };
  const local = taskId(ctx.publicTaskId);
  if (!local) throw new Error("Missing host task identifier");
  // The local id is a placeholder, never a provider id. Host poll limits can
  // still result in failure/refund; operator reconciliation is mandatory.
  return { taskId: local, taskData: { status: "unknown" }, state: { missingUpstreamId: true } };
}
export function listArtifacts(task) {
  return task.status === "SUCCESS" && videoUrl(task.data) ? [{ key: "video", type: "video" }] : [];
}
export function buildContentRequest(ctx) {
  const url = credentialFreeUrl(ctx.data, ctx.apiKey);
  if (ctx.artifactKey !== "video" || !url) throw new Error("artifact_not_found");
  const method = ctx.clientRequest.method;
  if (method !== "GET" && method !== "HEAD") throw new Error("Unsupported video content method");
  return { url: url, method: method, credentialless: true };
}
