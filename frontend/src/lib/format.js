import clsx from "clsx";

export { clsx as cx };

export const HAZARD_META = {
  flood: { label: "Urban Flood", short: "Flood", color: "#38bdf8", blurb: "Cloudburst, river overflow and tidal backing-up inundate low-lying wards." },
  cyclone: { label: "Cyclone", short: "Cyclone", color: "#a78bfa", blurb: "Wind, storm surge and structural collapse along the coastal belt." },
  earthquake: { label: "Earthquake", short: "Quake", color: "#fb923c", blurb: "Shaking and building collapse with trapped residents and gas leaks." },
  landslide: { label: "Landslide", short: "Landslide", color: "#d6a05c", blurb: "Saturated hillslopes fail onto settlements and hillside access roads." },
  wildfire: { label: "Wildfire", short: "Wildfire", color: "#f87171", blurb: "Wind-driven fire crosses the wildland interface into homes." },
  industrial: { label: "Industrial Accident", short: "Hazmat", color: "#facc15", blurb: "Toxic release, plume drift and contaminated runoff from an industrial estate." },
};

export const RISK_META = {
  severe: { label: "Severe", text: "text-crit-300", bg: "bg-crit-500/15", border: "border-crit-500/35", dot: "bg-crit-400", hex: "#ff5c5c", soft: "rgba(240,67,67,0.14)" },
  high: { label: "High", text: "text-ember-300", bg: "bg-ember-500/15", border: "border-ember-500/35", dot: "bg-ember-400", hex: "#ff9d3f", soft: "rgba(255,122,26,0.14)" },
  moderate: { label: "Moderate", text: "text-amber-200", bg: "bg-amber-400/10", border: "border-amber-400/25", dot: "bg-amber-300", hex: "#ffc53d", soft: "rgba(255,197,61,0.10)" },
  low: { label: "Low", text: "text-ok-300", bg: "bg-ok-400/10", border: "border-ok-400/25", dot: "bg-ok-400", hex: "#34d399", soft: "rgba(52,211,153,0.10)" },
};

export const ALERT_META = {
  red: { label: "Red Alert", text: "text-crit-300", bg: "bg-crit-500/15", border: "border-crit-500/40", dot: "bg-crit-400", hex: "#ff5c5c" },
  orange: { label: "Orange Alert", text: "text-ember-300", bg: "bg-ember-500/15", border: "border-ember-500/40", dot: "bg-ember-400", hex: "#ff9d3f" },
  yellow: { label: "Yellow Watch", text: "text-amber-200", bg: "bg-amber-400/10", border: "border-amber-400/30", dot: "bg-amber-300", hex: "#ffc53d" },
};

export const TIER_META = {
  P1: { label: "Critical", text: "text-crit-300", bg: "bg-crit-500/15", border: "border-crit-500/40", dot: "bg-crit-400", hex: "#ff5c5c", sla: 15 },
  P2: { label: "Urgent", text: "text-ember-300", bg: "bg-ember-500/15", border: "border-ember-500/40", dot: "bg-ember-400", hex: "#ff9d3f", sla: 30 },
  P3: { label: "Priority", text: "text-amber-200", bg: "bg-amber-400/10", border: "border-amber-400/30", dot: "bg-amber-300", hex: "#ffc53d", sla: 60 },
  P4: { label: "Routine", text: "text-mist-300", bg: "bg-white/[0.05]", border: "border-white/10", dot: "bg-mist-400", hex: "#94a3b8", sla: 120 },
};

export const STATUS_META = {
  open: { label: "Open", text: "text-amber-200", bg: "bg-amber-400/10", border: "border-amber-400/25", dot: "bg-amber-300" },
  assigned: { label: "Assigned", text: "text-sky-300", bg: "bg-sky-400/10", border: "border-sky-400/25", dot: "bg-sky-400" },
  in_progress: { label: "In progress", text: "text-ember-300", bg: "bg-ember-500/12", border: "border-ember-500/30", dot: "bg-ember-400" },
  resolved: { label: "Resolved", text: "text-ok-300", bg: "bg-ok-400/10", border: "border-ok-400/25", dot: "bg-ok-400" },
};

export const RESOURCE_STATUS_META = {
  available: { label: "Available", text: "text-ok-300", bg: "bg-ok-400/10", border: "border-ok-400/25", dot: "bg-ok-400" },
  deployed: { label: "Deployed", text: "text-ember-300", bg: "bg-ember-500/12", border: "border-ember-500/30", dot: "bg-ember-400" },
  maintenance: { label: "Maintenance", text: "text-mist-400", bg: "bg-white/[0.04]", border: "border-white/10", dot: "bg-mist-500" },
};

export const SHELTER_FACILITIES = ["Medical post", "Pet relief", "Generator", "Kitchen", "Sanitation block", "Women's safe space", "Charging station"];

export const RESOURCE_TYPES = {
  boat: { label: "Rescue Boats", short: "Boat" },
  medical: { label: "Medical Teams", short: "Medical" },
  sar: { label: "Search & Rescue", short: "SAR" },
  engineering: { label: "Engineering & Pumps", short: "Engineering" },
  hazmat: { label: "Hazmat Units", short: "Hazmat" },
  police: { label: "Police & Traffic", short: "Police" },
  fire: { label: "Fire & Rescue", short: "Fire" },
  logistics: { label: "Relief Logistics", short: "Logistics" },
  drone: { label: "Drone Recon", short: "Drone" },
};

export const SEVERITY_OPTIONS = ["critical", "high", "medium", "low"];

export function resourceTypeLabel(type, short = false) {
  const meta = RESOURCE_TYPES[type];
  if (meta) return short ? meta.short : meta.label;
  return titleCase(String(type || ""));
}

export function fmtInt(value) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return "—";
  return Math.round(Number(value)).toLocaleString("en-IN");
}

export function fmtCompact(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return "—";
  if (Math.abs(n) >= 1_000_000) return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 2)}M`;
  if (Math.abs(n) >= 1_000) return `${(n / 1_000).toFixed(n >= 100_000 ? 0 : 1)}K`;
  return String(Math.round(n));
}

export function fmtPct(value, digits = 0) {
  const n = Number(value);
  if (!Number.isFinite(n)) return "—";
  return `${(n * 100).toFixed(digits)}%`;
}

export function fmtNum(value, digits = 1) {
  const n = Number(value);
  if (!Number.isFinite(n)) return "—";
  return n.toFixed(digits);
}

export function titleCase(str = "") {
  return String(str)
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function timeAgo(iso) {
  if (!iso) return "—";
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "—";
  const diff = Math.max(0, Date.now() - then);
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ${mins % 60}m ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

export function formatClock(date = new Date()) {
  return date.toLocaleTimeString("en-GB", { hour12: false });
}

export function formatDateTime(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });
}

export function formatTime(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false });
}

export function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

export function pluralize(count, singular, plural) {
  return `${count} ${count === 1 ? singular : plural || `${singular}s`}`;
}
