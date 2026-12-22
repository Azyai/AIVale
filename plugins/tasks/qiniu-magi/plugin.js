const MODEL = "sandai/magi-2";
const TASK_PATH = "/api/v3/contents/generations/tasks";
const RATIOS = ["21:9", "16:9", "4:3", "1:1", "3:4", "9:16"];

export const meta = {
  apiVersion: 1,
  key: "qiniu-magi",
  name: "Qiniu MAGI-2",
  author: { name: "AIVale" },
  description: { en: "MAGI-2 video generation on Qiniu Cloud", zh: "七牛云 MAGI-2 视频生成" },
  version: "1.0.0",
  models: [MODEL],
  fetchMode: "per_task",
  baseUrl: "https://api.qnaigc.com",
  upstreams: ["vendor"],
  protocols: ["openai_video"],
  usageSchema: {
    seconds: { type: "number", unit: "second", description: { en: "Video generation unit price", zh: "视频生成单价" } },
  },
  usageExamples: [{ label: "1080p · 4 s", facts: { seconds: 4 } }],
};

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function parseSeconds(value) {
  if (typeof value === "string" && /^\d+$/.test(value)) value = Number(value);
  return Number.isInteger(value) && value >= 4 && value <= 30 ? value : 0;
}

// Validate every duration alias. The reservation and outbound payload must use the same number.
function requestedSeconds(request) {
  const metadata = request.metadata || {};
  let seconds = 0;
  for (const value of [request.seconds, request.duration, metadata.seconds, metadata.duration]) {
    if (value === undefined) continue;
    const parsed = parseSeconds(value);
    if (!parsed) throw new Error("seconds must be an integer from 4 to 30");
    if (seconds && parsed !== seconds) throw new Error("conflicting video durations");
    seconds = parsed;
  }
  return seconds || 4;
}

function videoOptions(request) {
  if (request.metadata !== undefined && !isRecord(request.metadata)) throw new Error("metadata must be an object");
  const options = Object.assign({}, request.metadata || {}, request);
  for (const resolution of [options.resolution, (request.metadata || {}).resolution]) {
    if (resolution !== undefined && resolution !== "1080p") throw new Error("MAGI-2 requires 1080p");
  }
  let ratio = options.ratio;
  if (options.size !== undefined) {
    const dimensions = /^(\d{1,5})x(\d{1,5})$/.exec(options.size);
    if (!dimensions) throw new Error("size must be a supported 1080p pixel size");
    const width = Number(dimensions[1]),
      height = Number(dimensions[2]);
    const fromSize = RATIOS.find(function (aspect) {
      const parts = aspect.split(":");
      return width * Number(parts[1]) === height * Number(parts[0]);
    });
    if (Math.min(width, height) !== 1080 || !fromSize || (ratio !== undefined && ratio !== fromSize)) {
      throw new Error("size must match a supported 1080p aspect ratio");
    }
    ratio = fromSize;
  }
  if (ratio === undefined) ratio = "16:9";
  if (!RATIOS.includes(ratio)) throw new Error("unsupported video aspect ratio");
  const body = { model: MODEL, duration: requestedSeconds(request), ratio: ratio, resolution: "1080p" };
  for (const key of ["generate_audio", "enhance_prompt"]) {
    if (options[key] === undefined) continue;
    if (typeof options[key] !== "boolean") throw new Error(key + " must be a boolean");
    body[key] = options[key];
  }
  if (options.seed !== undefined) {
    if (!Number.isInteger(options.seed) || options.seed < -1 || options.seed > 4294967295) throw new Error("invalid seed");
    body.seed = options.seed;
  }
  return body;
}

function videoContent(request) {
  const metadata = request.metadata || {};
  const parts = request.content === undefined ? metadata.content : request.content;
  if (parts !== undefined && (!Array.isArray(parts) || parts.length > 21)) throw new Error("invalid content array");
  const inputs = (parts || []).slice();
  if (request.prompt !== undefined) inputs.push({ type: "text", text: request.prompt });
  if (request.input_reference !== undefined) {
    inputs.push({ type: "image_url", image_url: { url: request.input_reference }, role: "first_frame" });
  }
  const counts = { text: 0, first_frame: 0, last_frame: 0, reference_image: 0, reference_video: 0, reference_audio: 0 };
  const content = [];
  for (const item of inputs) {
    if (!isRecord(item)) throw new Error("invalid content item");
    if (item.type === "text") {
      if (typeof item.text !== "string" || !item.text.trim() || Array.from(item.text).length > 15000) throw new Error("invalid text prompt");
      counts.text++;
      content.push({ type: "text", text: item.text });
      continue;
    }
    const allowedRoles = { image_url: ["first_frame", "last_frame", "reference_image"], video_url: ["reference_video"], audio_url: ["reference_audio"] };
    if (!Object.prototype.hasOwnProperty.call(allowedRoles, item.type)) throw new Error("unsupported content type");
    const role = item.role === undefined && item.type === "image_url" ? "first_frame" : item.role;
    if (!allowedRoles[item.type].includes(role)) throw new Error("invalid reference role");
    const url = (item[item.type] || {}).url;
    if (typeof url !== "string" || !/^https?:\/\/[^\s]+$/i.test(url)) throw new Error("reference media requires an HTTP(S) URL");
    const part = { type: item.type, role: role };
    part[item.type] = { url: url };
    content.push(part);
    counts[role]++;
  }
  if (counts.text !== 1) throw new Error("exactly one text prompt is required");
  if (
    counts.first_frame > 1 ||
    counts.last_frame > counts.first_frame ||
    counts.reference_image > 10 ||
    counts.reference_video > 5 ||
    counts.reference_audio > 5 ||
    content.length > 21
  ) {
    throw new Error("invalid number of media references");
  }
  if (counts.first_frame && (counts.reference_image || counts.reference_video || counts.reference_audio))
    throw new Error("frame and reference modes cannot be combined");
  return content;
}

function providerBody(request) {
  const body = videoOptions(request);
  body.content = videoContent(request);
  return body;
}

export function buildSubmitRequest(ctx) {
  if ((ctx.upstreamModel || ctx.model) !== MODEL) throw new Error("unsupported upstream model");
  const body = providerBody(ctx.requestBody || {});
  return {
    url: ctx.baseUrl.replace(/\/+$/, "") + TASK_PATH,
    method: "POST",
    headers: { Authorization: "Bearer " + ctx.apiKey, "Content-Type": "application/json" },
    body: body,
    action: body.content.length > 1 ? "image_to_video" : "text_to_video",
  };
}

export function parseSubmitResponse(ctx, resp) {
  const id = (resp.body || {}).id;
  if (typeof id !== "string" || !id.trim()) throw new Error("missing upstream task ID");
  return { taskId: id, taskData: { id: id } };
}

export function extractUsage(ctx) {
  return { seconds: requestedSeconds(ctx.requestBody || {}) };
}

export function buildQueryRequest(ctx) {
  return {
    url: ctx.baseUrl.replace(/\/+$/, "") + TASK_PATH + "/" + encodeURIComponent(ctx.taskId),
    method: "GET",
    headers: { Authorization: "Bearer " + ctx.apiKey },
  };
}

export function parseTaskResult(ctx, body) {
  const status = (body || {}).status;
  if (status === "queued") return { status: "QUEUED" };
  if (status === "running") return { status: "IN_PROGRESS" };
  if (status === "succeeded") {
    const url = (body.content || {}).video_url;
    if (typeof url === "string" && /^https?:\/\/[^\s]+$/i.test(url)) return { status: "SUCCESS", progress: "100%", url: url };
    return { status: "UNKNOWN", reason: "missing completed video URL" };
  }
  if (["failed", "cancelled", "expired"].includes(status)) return { status: "FAILURE", reason: (body.error || {}).message || status };
  return { status: "UNKNOWN", reason: "unrecognized upstream task status" };
}

// The host merges these facts over the reservation. Missing or malformed upstream usage keeps it.
export function extractUsageOnComplete(task, result, body) {
  if (!body || body.status !== "succeeded" || result.status !== "SUCCESS") return {};
  const seconds = parseSeconds(body.duration);
  return seconds ? { seconds: seconds } : {};
}

export function listArtifacts(task) {
  return task.status === "SUCCESS" ? [{ key: "video", type: "video", mimeType: "video/mp4" }] : [];
}

export function buildContentRequest(ctx) {
  const url = ((ctx.data || {}).content || {}).video_url;
  if (ctx.artifactKey !== "video" || typeof url !== "string" || !/^https?:\/\/[^\s]+$/i.test(url)) throw new Error("artifact_not_found");
  return { url: url, method: ctx.clientRequest.method, credentialless: true };
}

export const protocols = {
  openai_video: {
    decodeRequest: function (ctx) {
      let request;
      if (ctx.body && ctx.body.kind === "json" && isRecord(ctx.body.value)) {
        request = ctx.body.value;
      } else if (ctx.body && ctx.body.kind === "multipart") {
        if ((ctx.body.files || []).length) throw new Error("MAGI-2 requires reference media URLs");
        request = {};
        const fields = ctx.body.fields || {};
        for (const key of ["model", "prompt", "seconds", "duration", "size", "input_reference", "metadata"]) {
          if (fields[key] === undefined) continue;
          if (fields[key].length !== 1) throw new Error(key + " must be provided once");
          request[key] = key === "metadata" ? JSON.parse(fields[key][0]) : fields[key][0];
        }
      } else {
        throw new Error("JSON or multipart body required");
      }
      const body = providerBody(request);
      return { kind: "submit", model: ctx.model, action: body.content.length > 1 ? "image_to_video" : "text_to_video", requestBody: request };
    },
    render: function (ctx, task) {
      const data = task.data || {};
      const output = {};
      const seconds = parseSeconds(data.duration);
      if (seconds) output.seconds = String(seconds);
      if (task.status === "FAILURE") output.error = { code: "video_generation_failed", message: task.fail_reason || "Video generation failed" };
      return output;
    },
  },
};
