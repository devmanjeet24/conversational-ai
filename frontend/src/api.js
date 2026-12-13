// Thin API client for the FastAPI backend (JWT bearer auth + SSE chat streaming).
export const API_URL = (import.meta.env.VITE_API_URL || "http://localhost:8000").replace(/\/$/, "");
const TOKEN_KEY = "cai_token";

export const getToken = () => localStorage.getItem(TOKEN_KEY);
export const setToken = (t) => (t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY));

let onUnauthorized = () => {};
export const setUnauthorizedHandler = (fn) => (onUnauthorized = fn);

async function request(path, { method = "GET", body, form, auth = true } = {}) {
  const headers = {};
  if (body !== undefined) headers["Content-Type"] = "application/json"; // (a form sets its own type, with the boundary)
  if (auth && getToken()) headers.Authorization = `Bearer ${getToken()}`;

  const res = await fetch(`${API_URL}${path}`, {
    method,
    headers,
    body: form ?? (body !== undefined ? JSON.stringify(body) : undefined),
  });

  if (res.status === 401 && auth) onUnauthorized();
  if (!res.ok) {
    let detail = `Request failed (${res.status})`;
    try {
      const data = await res.json();
      if (typeof data.detail === "string") detail = data.detail;
      else if (Array.isArray(data.detail)) detail = data.detail.map((d) => d.msg).join(", ");
    } catch {
      /* ignore non-JSON error bodies */
    }
    const err = new Error(detail);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

export const api = {
  // auth
  register: (email, password, name) => request("/api/auth/register", { method: "POST", body: { email, password, name }, auth: false }),
  login: (email, password) => request("/api/auth/login", { method: "POST", body: { email, password }, auth: false }),
  verifyEmail: (token) => request("/api/auth/verify-email", { method: "POST", body: { token }, auth: false }),
  // files and images for a message: upload first, then send the message with their ids
  uploadAttachment: (file) => {
    const form = new FormData();
    form.append("file", file, file.name);
    return request("/api/attachments", { method: "POST", form });
  },
  setFeedback: (id, messageId, value) => request(`/api/conversations/${id}/messages/${messageId}/feedback`, { method: "PUT", body: { value } }),
  // share link (the owner's side) and the public read-only view
  shareStatus: (id) => request(`/api/conversations/${id}/share`),
  shareCreate: (id) => request(`/api/conversations/${id}/share`, { method: "POST" }),
  shareStop: (id) => request(`/api/conversations/${id}/share`, { method: "DELETE" }),
  sharedChat: (token) => request(`/api/shared/${encodeURIComponent(token)}`, { auth: false }),
  deleteAttachment: (id) => request(`/api/attachments/${id}`, { method: "DELETE" }),
  // an image's bytes as a blob (an <img> cannot send the login header, so it is fetched here)
  attachmentBlob: async (id) => {
    const res = await fetch(`${API_URL}/api/attachments/${id}/content`, { headers: { Authorization: `Bearer ${getToken()}` } });
    if (!res.ok) throw new Error(`Request failed (${res.status})`);
    return res.blob();
  },
  resendVerification: () => request("/api/auth/resend-verification", { method: "POST" }),
  forgotPassword: (email) => request("/api/auth/forgot-password", { method: "POST", body: { email }, auth: false }),
  resetPassword: (token, password) => request("/api/auth/reset-password", { method: "POST", body: { token, password }, auth: false }),
  google: (credential) => request("/api/auth/google", { method: "POST", body: { credential }, auth: false }),
  me: () => request("/api/auth/me"),
  updateProfile: (name) => request("/api/auth/me", { method: "PATCH", body: { name } }),
  setAvatar: (image) => request("/api/auth/me/avatar", { method: "PUT", body: { image } }),
  clearAvatar: () => request("/api/auth/me/avatar", { method: "DELETE" }),
  deleteAccount: () => request("/api/auth/me?confirm=DELETE", { method: "DELETE" }),

  // personas
  personas: () => request("/api/personas"),

  // conversations
  conversations: (archived = false, search = "") =>
    request(`/api/conversations?archived=${archived}${search ? `&search=${encodeURIComponent(search)}` : ""}`),
  createConversation: (payload) => request("/api/conversations", { method: "POST", body: payload }),
  getConversation: (id) => request(`/api/conversations/${id}`),
  // Messages, tokens and estimated cost, and where the daily limit stands (days are the reader's local days)
  usage: () => request(`/api/usage?tz=${new Date().getTimezoneOffset()}`),
  // Delete this message and everything after it (edit / regenerate)
  rewindFrom: (cid, mid) => request(`/api/conversations/${cid}/messages/from/${mid}`, { method: "DELETE" }),
  searchMessages: (q) => request(`/api/search?q=${encodeURIComponent(q)}&limit=20`),
  updateConversation: (id, payload) => request(`/api/conversations/${id}`, { method: "PATCH", body: payload }),
  deleteConversation: (id) => request(`/api/conversations/${id}`, { method: "DELETE" }),
  togglePin: (id) => request(`/api/conversations/${id}/pin`, { method: "POST" }),
  toggleArchive: (id) => request(`/api/conversations/${id}/archive`, { method: "POST" }),
  exportMemory: (id) => request(`/api/conversations/${id}/memory/export`),
  exportConversation: (id) => request(`/api/conversations/${id}/export`),

  // memory
  entities: (id) => request(`/api/conversations/${id}/memory/entities`),
  graph: (id) => request(`/api/conversations/${id}/memory/graph`),
  summary: (id) => request(`/api/conversations/${id}/memory/summary`),
  buffer: (id) => request(`/api/conversations/${id}/memory/buffer`),
  // What the memory learned from each user message (shown under the replies), and taking one item back
  learned: (id) => request(`/api/conversations/${id}/memory/learned`),
  forgetFact: (id, tripleId) => request(`/api/conversations/${id}/memory/graph/${tripleId}`, { method: "DELETE" }),
  forgetEntity: (id, historyId) => request(`/api/conversations/${id}/memory/learned/entity/${historyId}`, { method: "DELETE" }),
  tokens: (id) => request(`/api/conversations/${id}/memory/tokens`),
};

// Streams a chat turn over Server-Sent Events. Calls handlers.onMeta / onToken / onDone / onError.
export async function streamMessage(conversationId, content, handlers, signal, attachmentIds = []) {
  const res = await fetch(`${API_URL}/api/conversations/${conversationId}/messages`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${getToken()}` },
    body: JSON.stringify({ content, attachment_ids: attachmentIds }),
    signal,
  });
  if (res.status === 401) onUnauthorized();
  if (!res.ok || !res.body) {
    let detail = `Request failed (${res.status})`;
    try {
      detail = (await res.json()).detail || detail;
    } catch {
      /* ignore */
    }
    throw new Error(detail);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const events = buffer.split("\n\n");
    buffer = events.pop();
    for (const ev of events) {
      const line = ev.split("\n").find((l) => l.startsWith("data: "));
      if (!line) continue;
      let data;
      try {
        data = JSON.parse(line.slice(6));
      } catch {
        continue;
      }
      if (data.type === "metadata") handlers.onMeta?.(data.data);
      else if (data.type === "token") handlers.onToken?.(data.token);
      else if (data.type === "done") handlers.onDone?.(data);
      else if (data.type === "error") handlers.onError?.(data.error);
    }
  }
}
