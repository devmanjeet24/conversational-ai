import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import { AuthProvider } from "./auth.jsx";
import { ThemeProvider, initTheme } from "./theme";
import { initMotionGuards } from "./motion.js";
import { ToastProvider } from "./toast/ToastProvider.jsx";
import "./styles/fonts.css";
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/legacy.css";
import "./styles/primitives.css";
import "./brand/brand.css";
import "./theme/theme.css";
import "./motion.css";
// Screen stylesheets last, so they win over legacy.css and primitives.css at equal specificity
import "./shell/shell.css";
import "./sidebar/sidebar.css";
import "./topbar/topbar.css";
import "./messages/messages.css";
import "./composer/composer.css";
import "./welcome/welcome.css";
import "./memory/memory.css";
import "./login/login.css";

initTheme();
initMotionGuards();

createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <ThemeProvider>
      <AuthProvider>
        <ToastProvider>
          <App />
        </ToastProvider>
      </AuthProvider>
    </ThemeProvider>
  </React.StrictMode>
);
