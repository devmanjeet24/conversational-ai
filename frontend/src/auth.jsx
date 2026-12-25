import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { api, endSessionOnServer, hasSession, markSignedIn, markSignedOut, migrateLegacySession, setUnauthorizedHandler } from "./api";

const AuthContext = createContext(null);
export const useAuth = () => useContext(AuthContext);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(hasSession());

  const logout = useCallback(() => {
    markSignedOut();
    endSessionOnServer(); // the cookie is httpOnly: only the server can remove it
    // The next person to sign in must not land on the previous person's chat address
    if (window.location.pathname !== "/") window.history.replaceState(null, "", "/");
    setUser(null);
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(logout);
    if (!hasSession()) return;
    migrateLegacySession() // a token kept by an older version of the site becomes the cookie, once
      .then(() => (hasSession() ? api.me().then(setUser) : undefined))
      .catch(() => {}) // a 401 already signs out (setUnauthorizedHandler); a network blip or an aborted request must not delete the token
      .finally(() => setLoading(false));
  }, [logout]);

  const handleAuthResult = (res) => {
    markSignedIn(); // the server has set the cookie; nothing secret is kept here
    setUser(res.user);
  };

  const stage = (res, defer) => {
    if (!defer) return handleAuthResult(res);
    return () => handleAuthResult(res);
  };

  const value = {
    user,
    loading,
    logout,
    updateUser: setUser, // after a profile change (name, photo)
    // `defer: true` does the API call but waits to sign the user in: it returns a commit() function.
    // The login screen uses this to play its success animation before the app swaps screens.
    login: async (email, password, { defer = false } = {}) => stage(await api.login(email, password), defer),
    register: async (email, password, name, { defer = false } = {}) => stage(await api.register(email, password, name), defer),
    googleLogin: async (credential, { defer = false } = {}) => stage(await api.google(credential), defer),
  };
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
