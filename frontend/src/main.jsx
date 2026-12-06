import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import { AuthProvider } from "./auth.jsx";
import { ThemeProvider, initTheme } from "./theme";
import { initMotionGuards } from "./motion.js";
import { loadPrefs } from "./prefs.js";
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
if (localStorage.getItem("cai_token")) import("./Chat.jsx"); // a returning user: fetch the app while the session is restored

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
