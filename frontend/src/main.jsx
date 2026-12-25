import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import { AuthProvider } from "./auth.jsx";
import { ThemeProvider, initTheme } from "./theme";
import { initMotionGuards } from "./motion.js";
import { loadPrefs } from "./prefs.js";
import { hasSession } from "./api.js";
import { ToastProvider } from "./toast/ToastProvider.jsx";
import ErrorBoundary from "./status/ErrorBoundary.jsx";
import NetworkStatus from "./status/NetworkStatus.jsx";
import "./styles/fonts.css";
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/legacy.css";
import "./styles/primitives.css";
import "./brand/brand.css";
import "./theme/theme.css";
import "./motion.css";
// Screen stylesheets last, so they win over legacy.css and primitives.css at equal specificity (the signed-in app's are in chatStyles.js)
import "./login/login.css";
import "./status/status.css";

initTheme();
initMotionGuards();
loadPrefs();
if (hasSession()) import("./Chat.jsx"); // a returning user: fetch the app while the session is restored

// Installable app: a tiny service worker (public/sw.js). Production only, so the dev server is never affected.
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => navigator.serviceWorker.register("/sw.js").catch(() => {}));
}

createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <ThemeProvider>
      <AuthProvider>
        <ToastProvider>
          <ErrorBoundary>
            <App />
          </ErrorBoundary>
          <NetworkStatus />
        </ToastProvider>
      </AuthProvider>
    </ThemeProvider>
  </React.StrictMode>
);
