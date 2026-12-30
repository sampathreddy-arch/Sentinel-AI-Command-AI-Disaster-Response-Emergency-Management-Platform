const API_BASE = (import.meta.env.VITE_API_URL || "").replace(/\/$/, "");

export class ApiError extends Error {
  constructor(message, status, payload) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.payload = payload;
  }
}

async function request(path, { method = "GET", body, signal } = {}) {
  let response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method,
      signal,
      headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (err) {
    if (err?.name === "AbortError") throw err;
    throw new ApiError("Cannot reach the Sentinel API. Is the backend server running on port 8000?", 0, null);
  }
  let payload = null;
  const text = await response.text();
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = { detail: text };
    }
  }
  if (!response.ok) {
    let detail = payload?.detail;
    if (Array.isArray(detail)) {
      detail = detail.map((d) => `${(d.loc || []).slice(1).join(".")}: ${d.msg}`).join("; ");
    }
    throw new ApiError(detail || `Request failed (${response.status})`, response.status, payload);
  }
  return payload;
}

export const api = {
  health: () => request("/api/health"),
  state: () => request("/api/state"),
  analytics: () => request("/api/analytics"),
  runAgents: () => request("/api/agents/run", { method: "POST" }),
  optimizeAllocation: () => request("/api/allocation/optimize", { method: "POST" }),
  approveAllocation: () => request("/api/allocation/approve", { method: "POST" }),
  simulate: (payload) => request("/api/simulate", { method: "POST", body: payload }),
  reset: () => request("/api/reset", { method: "POST" }),
  createIncident: (payload) => request("/api/incidents", { method: "POST", body: payload }),
  analyzeIncident: (id) => request(`/api/incidents/${encodeURIComponent(id)}/analyze`, { method: "POST" }),
  updateIncidentStatus: (id, payload) =>
    request(`/api/incidents/${encodeURIComponent(id)}/status`, { method: "PATCH", body: payload }),
  planRoute: (originZoneId, destinationShelterId = null) =>
    request("/api/routes/plan", {
      method: "POST",
      body: { origin_zone_id: originZoneId, destination_shelter_id: destinationShelterId },
    }),
  chat: (message) => request("/api/copilot/chat", { method: "POST", body: { message } }),
  ingestSensor: (zoneId, readings) => request("/api/sensors/ingest", { method: "POST", body: { zone_id: zoneId, readings } }),
};
