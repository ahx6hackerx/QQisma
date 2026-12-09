import { createContext, useCallback, useContext, useEffect, useState, ReactNode } from "react";
import { ApiError, authApi } from "../api/client";
import type { AccountType, User } from "../types";

interface LoginResult {
  twoFactorRequired: boolean;
  user?: User;
  tempToken?: string;
}

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  /** Set when the session could not be checked (server down, rate limited). */
  authError: string | null;
  retry: () => void;
  login: (email: string, password: string) => Promise<LoginResult>;
  verifyTwoFactor: (tempToken: string, code: string) => Promise<User>;
  register: (fullName: string, email: string, password: string, accountType: AccountType, phone?: string) => Promise<void>;
  logout: () => void;
  setUser: (user: User) => void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);

  // Only a 401 means the session is really gone. A dropped connection, a 429
  // or a 5xx used to delete the token too, which signed the person out and
  // left them staring at a blank page until the server came back.
  const loadUser = useCallback(() => {
    const token = localStorage.getItem("qisma_token");
    if (!token) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setAuthError(null);
    authApi
      .me()
      .then((data) => {
        setUser(data.user);
        setAuthError(null);
      })
      .catch((err: unknown) => {
        if (err instanceof ApiError && err.status === 401) {
          localStorage.removeItem("qisma_token");
          setUser(null);
        } else {
          setAuthError(err instanceof Error ? err.message : "تعذّر الوصول إلى الخادم.");
        }
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(loadUser, [loadUser]);

  async function login(email: string, password: string): Promise<LoginResult> {
    const data = await authApi.login({ email, password });
    // A second factor is on: no session yet, only a short-lived challenge.
    if (data.twoFactorRequired) {
      return { twoFactorRequired: true, tempToken: data.tempToken };
    }
    localStorage.setItem("qisma_token", data.token);
    setUser(data.user);
    return { twoFactorRequired: false, user: data.user as User };
  }

  async function verifyTwoFactor(tempToken: string, code: string): Promise<User> {
    const data = await authApi.verifyTwoFactor(tempToken, code);
    localStorage.setItem("qisma_token", data.token);
    setUser(data.user);
    return data.user as User;
  }

  async function register(fullName: string, email: string, password: string, accountType: AccountType, phone?: string) {
    const data = await authApi.register({ fullName, email, password, phone, accountType });
    localStorage.setItem("qisma_token", data.token);
    setUser(data.user);
  }

  function logout() {
    localStorage.removeItem("qisma_token");
    setUser(null);
  }

  return (
    <AuthContext.Provider
      value={{ user, loading, authError, retry: loadUser, login, verifyTwoFactor, register, logout, setUser }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
