import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { api } from "./api";

const AppContext = createContext(null);

let toastSeq = 0;

export function AppStoreProvider({ children }) {
  const [state, setState] = useState(null);
  const [booting, setBooting] = useState(true);
  const [bootError, setBootError] = useState(null);
  const [busy, setBusy] = useState({});
  const [toasts, setToasts] = useState([]);
  const [copilotOpen, setCopilotOpen] = useState(false);
  const [simulatorOpen, setSimulatorOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [analytics, setAnalytics] = useState(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);
  const [copilotSeed, setCopilotSeed] = useState(null);
  const timers = useRef(new Map());

  const dismissToast = useCallback((id) => {
    setToasts((list) => list.filter((t) => t.id !== id));
    const timer = timers.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timers.current.delete(id);
    }
  }, []);

  const pushToast = useCallback(
    (toast) => {
      const id = ++toastSeq;
      const item = { id, kind: "info", duration: 5000, ...toast };
      setToasts((list) => [...list.slice(-3), item]);
      if (item.duration > 0) {
        const timer = setTimeout(() => dismissToast(id), item.duration);
        timers.current.set(id, timer);
      }
      return id;
    },
    [dismissToast],
  );

  const setBusyKey = useCallback((key, value) => {
    setBusy((prev) => ({ ...prev, [key]: value }));
  }, []);

  const loadInitial = useCallback(async () => {
    setBooting(true);
    setBootError(null);
    try {
      const data = await api.state();
      setState(data);
    } catch (err) {
      setBootError(err.message || "Unable to load operational state");
    } finally {
      setBooting(false);
    }
  }, []);

  useEffect(() => {
    loadInitial();
    return () => {
      timers.current.forEach((t) => clearTimeout(t));
    };
  }, [loadInitial]);

  const refresh = useCallback(async ({ silent = true } = {}) => {
    try {
      const data = await api.state();
      setState(data);
      return data;
    } catch (err) {
      if (!silent) pushToast({ kind: "error", title: "Refresh failed", message: err.message });
      return null;
    }
  }, [pushToast]);

  // Periodic light polling keeps the clock-sensitive SLA view fresh if another
  // operator (or API client) changes the shared state.
  useEffect(() => {
    if (!state) return undefined;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") refresh({ silent: true });
    }, 45000);
    return () => clearInterval(timer);
  }, [state !== null, refresh]); // eslint-disable-line react-hooks/exhaustive-deps

  const runWithBusy = useCallback(
    async (key, fn) => {
      setBusyKey(key, true);
      try {
        return await fn();
      } finally {
        setBusyKey(key, false);
      }
    },
    [setBusyKey],
  );

  const runAgents = useCallback(
    () =>
      runWithBusy("agents", async () => {
        try {
          const res = await api.runAgents();
          setState(res.state);
          const run = res.agent_run;
          pushToast({
            kind: "success",
            title: "Multi-agent assessment complete",
            message: `${run.trace.length} agents · ${run.duration_ms} ms · ${run.brief?.priority_actions?.length || 0} priority actions · ${run.llm_mode === "llm" ? "LLM narrative" : "local reasoning"}.`,
          });
          return run;
        } catch (err) {
          pushToast({ kind: "error", title: "Agent workflow failed", message: err.message });
          return null;
        }
      }),
    [pushToast, runWithBusy],
  );

  const approveAllocation = useCallback(
    () =>
      runWithBusy("approve", async () => {
        try {
          const res = await api.approveAllocation();
          setState(res.state);
          pushToast({
            kind: "success",
            title: "Dispatch approved",
            message: `${res.dispatched.length} units committed across ${new Set(res.dispatched.map((d) => d.incident_id)).size} incident(s).`,
          });
          return res;
        } catch (err) {
          pushToast({ kind: "error", title: "Could not approve dispatch", message: err.message });
          return null;
        }
      }),
    [pushToast, runWithBusy],
  );

  const optimizeAllocation = useCallback(
    () =>
      runWithBusy("optimize", async () => {
        try {
          const res = await api.optimizeAllocation();
          setState(res.state);
          const s = res.allocation.summary;
          pushToast({
            kind: "success",
            title: "Dispatch plan re-optimised",
            message: `${s.units_assigned} units · ${s.coverage_pct.toFixed(0)}% weighted coverage · avg ETA ${s.avg_eta_min.toFixed(0)} min.`,
          });
          return res;
        } catch (err) {
          pushToast({ kind: "error", title: "Optimisation failed", message: err.message });
          return null;
        }
      }),
    [pushToast, runWithBusy],
  );

  const simulate = useCallback(
    (payload) =>
      runWithBusy("simulate", async () => {
        try {
          const res = await api.simulate(payload);
          setState(res.state);
          setAnalytics(null);
          pushToast({
            kind: "success",
            title: `Scenario live: ${res.simulation.scenario_name}`,
            message: `${res.simulation.incidents_created} incidents injected · top risk ${res.simulation.top_risk_zone} (${res.simulation.top_risk_score.toFixed(0)}/100)${res.simulation.closed_roads.length ? ` · ${res.simulation.closed_roads.length} road closure(s)` : ""}.`,
            duration: 7000,
          });
          return res;
        } catch (err) {
          pushToast({ kind: "error", title: "Simulation failed", message: err.message });
          return null;
        }
      }),
    [pushToast, runWithBusy],
  );

  const resetScenario = useCallback(
    () =>
      runWithBusy("reset", async () => {
        try {
          const res = await api.reset();
          setState(res.state);
          setAnalytics(null);
          pushToast({
            kind: "info",
            title: "Baseline restored",
            message: "Monsoon Flood — Red Alert reloaded with fresh AI assessment and dispatch plan.",
          });
          return res;
        } catch (err) {
          pushToast({ kind: "error", title: "Reset failed", message: err.message });
          return null;
        }
      }),
    [pushToast, runWithBusy],
  );

  const createIncident = useCallback(
    async (payload) => {
      setBusyKey("createIncident", true);
      try {
        const res = await api.createIncident(payload);
        setState(res.state);
        return res;
      } catch (err) {
        pushToast({ kind: "error", title: "Incident not created", message: err.message });
        throw err;
      } finally {
        setBusyKey("createIncident", false);
      }
    },
    [pushToast, setBusyKey],
  );

  const analyzeIncident = useCallback(
    async (incidentId) => {
      setBusyKey(`analyze:${incidentId}`, true);
      try {
        const res = await api.analyzeIncident(incidentId);
        setState(res.state);
        return res.analysis;
      } catch (err) {
        pushToast({ kind: "error", title: "AI triage failed", message: err.message });
        return null;
      } finally {
        setBusyKey(`analyze:${incidentId}`, false);
      }
    },
    [pushToast, setBusyKey],
  );

  const updateIncidentStatus = useCallback(
    async (incidentId, status, note) => {
      setBusyKey(`status:${incidentId}`, true);
      try {
        const res = await api.updateIncidentStatus(incidentId, { status, note: note || null });
        setState(res.state);
        const label = status === "resolved" ? "resolved" : `marked ${status.replace("_", " ")}`;
        pushToast({ kind: status === "resolved" ? "success" : "info", title: `${incidentId} ${label}`, message: "Dispatch plan recalculated for the updated queue." });
        return res;
      } catch (err) {
        pushToast({ kind: "error", title: "Status update failed", message: err.message });
        return null;
      } finally {
        setBusyKey(`status:${incidentId}`, false);
      }
    },
    [pushToast, setBusyKey],
  );

  const planRoute = useCallback(async (originZoneId, destinationShelterId = null) => {
    return api.planRoute(originZoneId, destinationShelterId);
  }, []);

  const sendChat = useCallback(
    async (message) => {
      return api.chat(message);
    },
    [],
  );

  const loadAnalytics = useCallback(
    async ({ force = false } = {}) => {
      if (analytics && !force) return analytics;
      setAnalyticsLoading(true);
      try {
        const data = await api.analytics();
        setAnalytics(data);
        return data;
      } catch (err) {
        pushToast({ kind: "error", title: "Analytics unavailable", message: err.message });
        return null;
      } finally {
        setAnalyticsLoading(false);
      }
    },
    [analytics, pushToast],
  );

  const openCopilot = useCallback((seedQuestion = null) => {
    setCopilotSeed(seedQuestion ? { text: seedQuestion, nonce: Date.now() } : null);
    setCopilotOpen(true);
  }, []);

  const value = useMemo(
    () => ({
      state,
      booting,
      bootError,
      reload: loadInitial,
      busy,
      refresh,
      runAgents,
      approveAllocation,
      optimizeAllocation,
      simulate,
      resetScenario,
      createIncident,
      analyzeIncident,
      updateIncidentStatus,
      planRoute,
      sendChat,
      analytics,
      analyticsLoading,
      loadAnalytics,
      toasts,
      pushToast,
      dismissToast,
      copilotOpen,
      setCopilotOpen,
      copilotSeed,
      openCopilot,
      simulatorOpen,
      setSimulatorOpen,
      mobileNavOpen,
      setMobileNavOpen,
    }),
    [
      state, booting, bootError, loadInitial, busy, refresh, runAgents, approveAllocation, optimizeAllocation,
      simulate, resetScenario, createIncident, analyzeIncident, updateIncidentStatus, planRoute, sendChat,
      analytics, analyticsLoading, loadAnalytics, toasts, pushToast, dismissToast, copilotOpen, copilotSeed,
      openCopilot, simulatorOpen, mobileNavOpen,
    ],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used inside AppStoreProvider");
  return ctx;
}
