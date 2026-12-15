import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { AnalyticsResponse, AuthUser, Session, SessionMode } from "@/types";
import {
  ApiError,
  checkBackendHealth,
  deleteAccount as deleteAccountApi,
  deleteSession as deleteSessionApi,
  getAnalytics,
  getMe,
  getSessions,
  getToken,
  loginUser,
  registerUser,
  setToken,
  updateMe,
} from "../lib/api";

// -------------------- THEME --------------------
interface ThemeState {
  theme: "dark" | "light";
  toggle: () => void;
}
export const useThemeStore = create<ThemeState>()(
  persist(
    (set, get) => ({
      theme: "dark",
      toggle: () => set({ theme: get().theme === "dark" ? "light" : "dark" }),
    }),
    { name: "presentiq.theme" },
  ),
);

// -------------------- SESSION / ANALYTICS --------------------
interface SessionState {
  sessions: Session[];
  analytics: AnalyticsResponse | null;
  loading: boolean;
  initialized: boolean;
  error: string | null;
  backendActive: boolean;
  initialize: () => Promise<void>;
  refresh: () => Promise<void>;
  clear: () => void;
  remove: (id: string) => Promise<void>;
  add: (s: Session) => void;
}
export const useSessionStore = create<SessionState>((set, get) => ({
  sessions: [],
  analytics: null,
  loading: false,
  initialized: false,
  error: null,
  backendActive: false,
  initialize: async () => {
    if (get().loading) return;
    set({ loading: true, error: null });
    const active = await checkBackendHealth();
    set({ backendActive: active });
    if (!active) {
      set({
        sessions: [],
        analytics: null,
        loading: false,
        initialized: true,
        error: "The PresentIQ server is offline. Start the backend to load your account data.",
      });
      return;
    }
    if (!getToken()) {
      set({ sessions: [], analytics: null, loading: false, initialized: true });
      return;
    }
    try {
      const [sessions, analytics] = await Promise.all([getSessions(), getAnalytics()]);
      set({ sessions, analytics, loading: false, initialized: true, error: null });
    } catch (e: any) {
      if (e instanceof ApiError && e.status === 401) {
        set({ sessions: [], analytics: null, loading: false, initialized: true, error: null });
        return;
      }
      set({
        loading: false,
        initialized: true,
        error: e?.message || "Failed to load your sessions.",
      });
    }
  },
  refresh: async () => {
    const active = await checkBackendHealth();
    set({ backendActive: active });
    if (!active || !getToken()) {
      set({ sessions: [], analytics: null, error: active ? null : "The PresentIQ server is offline." });
      return;
    }
    try {
      const [sessions, analytics] = await Promise.all([getSessions(), getAnalytics()]);
      set({ sessions, analytics, error: null });
    } catch (e: any) {
      set({ error: e?.message || "Failed to refresh data." });
    }
  },
  clear: () =>
    set({
      sessions: [],
      analytics: null,
      error: null,
      loading: false,
      initialized: false,
    }),
  remove: async (id: string) => {
    await deleteSessionApi(id);
    set((s) => ({
      sessions: s.sessions.filter((x) => x.id !== id),
    }));
    // Recompute analytics from the server so deltas stay accurate.
    try {
      const [sessions, analytics] = await Promise.all([getSessions(), getAnalytics()]);
      set({ sessions, analytics });
    } catch {
      // optimistic update already applied
    }
  },
  add: (s) => set((st) => ({ sessions: [s, ...st.sessions] })),
}));

// -------------------- AUTH --------------------
export type AuthStatus = "loading" | "authenticated" | "guest";
interface AuthState {
  user: AuthUser | null;
  status: AuthStatus;
  backendOnline: boolean | null;
  bootstrap: () => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, fullName: string, password: string) => Promise<void>;
  logout: () => void;
  refreshUser: () => Promise<void>;
  updateProfile: (payload: { full_name?: string; password?: string }) => Promise<void>;
  deleteAccount: (password: string) => Promise<void>;
  handleUnauthorized: () => void;
}
export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  status: "loading",
  backendOnline: null,
  bootstrap: async () => {
    const online = await checkBackendHealth();
    set({ backendOnline: online });
    const token = getToken();
    if (!token) {
      set({ user: null, status: "guest" });
      useSessionStore.getState().clear();
      return;
    }
    try {
      const user = await getMe();
      set({ user, status: "authenticated" });
      await useSessionStore.getState().initialize();
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        setToken(null);
        set({ user: null, status: "guest" });
        useSessionStore.getState().clear();
      } else {
        // Backend unreachable but token kept for a later retry.
        set({ user: null, status: "guest" });
      }
    }
  },
  login: async (email, password) => {
    const token = await loginUser(email, password);
    setToken(token);
    const user = await getMe();
    set({ user, status: "authenticated", backendOnline: true });
    useSessionStore.setState({ initialized: false });
    await useSessionStore.getState().initialize();
  },
  register: async (email, fullName, password) => {
    await registerUser({ email, full_name: fullName, password });
    const token = await loginUser(email, password);
    setToken(token);
    const user = await getMe();
    set({ user, status: "authenticated", backendOnline: true });
    useSessionStore.setState({ initialized: false });
    await useSessionStore.getState().initialize();
  },
  logout: () => {
    setToken(null);
    set({ user: null, status: "guest" });
    useSessionStore.getState().clear();
  },
  refreshUser: async () => {
    if (!getToken()) return;
    try {
      const user = await getMe();
      set({ user, status: "authenticated" });
    } catch {
      // keep current state
    }
  },
  updateProfile: async (payload) => {
    const user = await updateMe(payload);
    set({ user });
  },
  deleteAccount: async (password) => {
    await deleteAccountApi(password);
    get().logout();
  },
  handleUnauthorized: () => {
    if (get().status === "authenticated") {
      setToken(null);
      set({ user: null, status: "guest" });
      useSessionStore.getState().clear();
    }
  },
}));

// -------------------- RECORDING --------------------
type RecordingStatus = "idle" | "recording" | "paused" | "stopped";
interface RecordingState {
  status: RecordingStatus;
  mode: SessionMode;
  elapsed: number; // seconds
  setMode: (m: SessionMode) => void;
  start: () => void;
  pause: () => void;
  resume: () => void;
  stop: () => void;
  reset: () => void;
  tick: () => void;
}
export const useRecordingStore = create<RecordingState>((set) => ({
  status: "idle",
  mode: "interview",
  elapsed: 0,
  setMode: (m) => set({ mode: m }),
  start: () => set({ status: "recording", elapsed: 0 }),
  pause: () => set({ status: "paused" }),
  resume: () => set({ status: "recording" }),
  stop: () => set({ status: "stopped" }),
  reset: () => set({ status: "idle", elapsed: 0 }),
  tick: () => set((s) => (s.status === "recording" ? { elapsed: s.elapsed + 1 } : s)),
}));

// -------------------- ANALYTICS RANGE --------------------
interface AnalyticsState {
  range: "7d" | "30d" | "90d" | "all";
  setRange: (r: AnalyticsState["range"]) => void;
}
export const useAnalyticsStore = create<AnalyticsState>((set) => ({
  range: "30d",
  setRange: (r) => set({ range: r }),
}));
