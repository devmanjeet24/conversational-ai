// The app's addresses. There is no router library: the address is kept in step with what is open, and read back on
// reload and on the browser's back / forward buttons.
//   /            the welcome screen (no chat open)
//   /c/<id>      a chat
//   /settings    Settings, shown over whatever is behind it
// (Chat.jsx does the syncing; this file only knows how to read and write addresses.)

const CHAT = /^\/c\/([A-Za-z0-9_-]{1,64})$/;

// "/" , "/c/abc" or "/settings" -> { kind: "home" } | { kind: "chat", id } | { kind: "settings" } | { kind: "notfound" }
export function parseRoute(pathname) {
  const p = (pathname || "/").replace(/\/+$/, "") || "/"; // a trailing slash does not matter
  if (p === "/") return { kind: "home" };
  if (p === "/settings") return { kind: "settings" };
  const m = CHAT.exec(p);
  if (m) return { kind: "chat", id: m[1] };
  return { kind: "notfound" };
}

// What the address should be for the current screen. Settings wins because it covers the rest.
export function pathFor({ settingsOpen = false, chatId = null } = {}) {
  if (settingsOpen) return "/settings";
  return chatId ? `/c/${chatId}` : "/";
}
