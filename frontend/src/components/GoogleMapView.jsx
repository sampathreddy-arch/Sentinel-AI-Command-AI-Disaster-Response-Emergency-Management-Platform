import { useEffect, useMemo, useRef, useState } from "react";
import { RISK_META, TIER_META, fmtInt, timeAgo, cx } from "../lib/format";
import { DARK_MAP_STYLE, loadGoogleMaps } from "../lib/googleMaps";

const DEFAULT_CENTER = { lat: 19.068, lng: 72.882 };
const RESOURCE_COLORS = { available: "#34d399", deployed: "#ff9d3f", maintenance: "#7b8aa2" };

const MAP_MODES = [
  { id: "dark", label: "Dark", mapTypeId: "roadmap", styled: true },
  { id: "roadmap", label: "Map", mapTypeId: "roadmap", styled: false },
  { id: "satellite", label: "Sat", mapTypeId: "hybrid", styled: false },
  { id: "terrain", label: "Terrain", mapTypeId: "terrain", styled: false },
];

function jitter(id, spread = 0.012) {
  let h = 0;
  for (let i = 0; i < id.length; i += 1) h = (h * 31 + id.charCodeAt(i)) % 9973;
  const a = ((h % 360) * Math.PI) / 180;
  const r = (0.35 + ((h * 7) % 61) / 100) * spread;
  return [Math.sin(a) * r, Math.cos(a) * r];
}

function escapeXml(text) {
  return String(text || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function makeBadgeIcon(gmaps, { bg, glyph, size = 26, circle = false, darkText = true }) {
  const rx = circle ? size / 2 : 7;
  const fg = darkText ? "#06080c" : "#f5f8fc";
  const fontSize = Math.round(size * 0.5);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
    <rect x="1" y="1" width="${size - 2}" height="${size - 2}" rx="${rx}" fill="${bg}" stroke="rgba(255,255,255,0.65)" stroke-width="1.5"/>
    <text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" fill="${fg}" font-family="system-ui, -apple-system, sans-serif" font-size="${fontSize}" font-weight="800">${escapeXml(glyph)}</text>
  </svg>`;
  return {
    url: `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`,
    scaledSize: new gmaps.Size(size, size),
    anchor: new gmaps.Point(size / 2, size / 2),
  };
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function buildZonePopup(zone, meta, onSelectZone) {
  const wrap = el("div", "w-[230px]");
  const head = el("div", "flex items-start justify-between gap-2");
  const titleBox = el("div");
  titleBox.appendChild(el("p", "text-[14px] font-bold text-mist-50", zone.name));
  titleBox.appendChild(el("p", "text-[11px] text-mist-500", `Ward ${zone.ward} · ${fmtInt(zone.population)} residents`));
  head.appendChild(titleBox);
  const badge = el("span", "rounded-md px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide", meta.label);
  badge.style.background = meta.soft;
  badge.style.color = meta.hex;
  badge.style.border = `1px solid ${meta.hex}55`;
  head.appendChild(badge);
  wrap.appendChild(head);

  const scoreRow = el("div", "mt-2.5 flex items-baseline gap-1.5");
  const scoreVal = el("span", "num text-3xl font-medium leading-none", zone.risk_score.toFixed(1));
  scoreVal.style.color = meta.hex;
  scoreRow.appendChild(scoreVal);
  scoreRow.appendChild(el("span", "text-[11px] text-mist-500", "/ 100 risk score"));
  wrap.appendChild(scoreRow);

  if (zone.drivers?.length) {
    const drv = el("div", "mt-2.5 border-t border-white/10 pt-2");
    drv.appendChild(el("p", "font-mono text-[9px] uppercase tracking-wider text-mist-500", "Primary drivers"));
    const chips = el("div", "mt-1.5 flex flex-wrap gap-1");
    zone.drivers.slice(0, 4).forEach((d) => {
      chips.appendChild(el("span", "rounded border border-white/10 bg-white/5 px-1.5 py-0.5 text-[10px] text-mist-300", d));
    });
    drv.appendChild(chips);
    wrap.appendChild(drv);
  }

  const grid = el("div", "mt-2.5 grid grid-cols-3 gap-1.5 text-center");
  [
    ["Trigger", `${Math.round(zone.trigger_prob * 100)}%`],
    ["ML prob", `${Math.round(zone.ml_flood_prob * 100)}%`],
    ["Confidence", `${Math.round(zone.confidence * 100)}%`],
  ].forEach(([lbl, val]) => {
    const cell = el("div", "rounded-md bg-white/[0.04] px-1 py-1.5");
    cell.appendChild(el("p", "num text-[12px] font-medium text-mist-100", val));
    cell.appendChild(el("p", "text-[8.5px] uppercase tracking-wider text-mist-500", lbl));
    grid.appendChild(cell);
  });
  wrap.appendChild(grid);

  if (zone.evacuation_recommended) {
    wrap.appendChild(
      el(
        "p",
        "mt-2.5 rounded-md border border-crit-500/25 bg-crit-500/10 px-2 py-1.5 text-[10.5px] leading-snug text-crit-300",
        "Evacuation recommended — composite risk above 65 threshold.",
      ),
    );
  }

  if (onSelectZone) {
    const btn = el(
      "button",
      "mt-2.5 w-full rounded-lg bg-gradient-to-b from-ember-300 to-ember-500 px-2 py-1.5 text-[11.5px] font-bold text-ink-950",
      "Inspect ward analysis →",
    );
    btn.type = "button";
    btn.addEventListener("click", () => onSelectZone(zone.id));
    wrap.appendChild(btn);
  }
  return wrap;
}

function buildShelterPopup(s, zoneName) {
  const full = s.occupancy_pct >= 90;
  const wrap = el("div", "w-[220px]");
  wrap.appendChild(el("p", "text-[13.5px] font-bold text-mist-50", s.name));
  wrap.appendChild(el("p", "text-[11px] text-mist-500", `Emergency shelter · ${zoneName}`));

  const grid = el("div", "mt-2 grid grid-cols-3 gap-1.5 text-center");
  [
    ["Capacity", fmtInt(s.capacity), null],
    ["Occupied", fmtInt(s.occupancy), null],
    ["Available", fmtInt(s.available), full ? "#ff8a8a" : "#6ee7b7"],
  ].forEach(([lbl, val, color]) => {
    const cell = el("div", "rounded-md bg-white/[0.04] px-1 py-1.5");
    const num = el("p", "num text-[12.5px] font-medium text-mist-50", val);
    if (color) num.style.color = color;
    cell.appendChild(num);
    cell.appendChild(el("p", "text-[8.5px] uppercase tracking-wider text-mist-500", lbl));
    grid.appendChild(cell);
  });
  wrap.appendChild(grid);

  const track = el("div", "mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/10");
  const fill = el("div", "h-full rounded-full");
  fill.style.width = `${Math.min(100, s.occupancy_pct)}%`;
  fill.style.background = full ? "#f04343" : "#34d399";
  track.appendChild(fill);
  wrap.appendChild(track);
  wrap.appendChild(el("p", "mt-1 text-[10.5px] text-mist-400", `${s.occupancy_pct.toFixed(0)}% occupied`));

  if (s.facilities?.length) {
    const fac = el("div", "mt-2 flex flex-wrap gap-1");
    s.facilities.forEach((f) => {
      fac.appendChild(el("span", "rounded border border-white/10 bg-white/5 px-1.5 py-0.5 text-[9.5px] text-mist-300", f));
    });
    wrap.appendChild(fac);
  }
  return wrap;
}

function buildHospitalPopup(h, zoneName) {
  const strained = h.load >= 0.9;
  const wrap = el("div", "w-[200px]");
  wrap.appendChild(el("p", "text-[13px] font-bold text-mist-50", h.name));
  wrap.appendChild(el("p", "text-[11px] capitalize text-mist-500", `${h.status} · trauma level ${h.trauma_level} · ${zoneName}`));
  const list = el("div", "mt-2 space-y-1 text-[11px] text-mist-300");
  [
    ["Beds", fmtInt(h.beds), null],
    ["ICU beds", fmtInt(h.icu_beds), null],
    ["Current load", `${Math.round(h.load * 100)}%`, strained ? "#ff8a8a" : "#6ee7b7"],
  ].forEach(([lbl, val, color]) => {
    const row = el("div", "flex justify-between");
    row.appendChild(el("span", null, lbl));
    const v = el("span", "num font-medium text-mist-100", val);
    if (color) v.style.color = color;
    row.appendChild(v);
    list.appendChild(row);
  });
  wrap.appendChild(list);
  return wrap;
}

function buildIncidentPopup(inc, tmeta, zoneName, onAskCopilot) {
  const wrap = el("div", "w-[250px]");
  const head = el("div", "flex items-center justify-between gap-2");
  head.appendChild(el("span", "font-mono text-[10px] font-medium tracking-wider text-mist-500", inc.id));
  const badge = el("span", "rounded-md px-2 py-0.5 font-mono text-[10px] font-bold", `${inc.priority_tier} · ${inc.priority_label || tmeta.label}`);
  badge.style.background = tmeta.bg;
  badge.style.color = tmeta.hex;
  badge.style.border = `1px solid ${tmeta.hex}55`;
  head.appendChild(badge);
  wrap.appendChild(head);

  wrap.appendChild(el("p", "mt-1.5 text-[13px] font-bold leading-snug text-mist-50", inc.title));
  wrap.appendChild(el("p", "mt-1 text-[11px] text-mist-400", `${zoneName} · ${inc.location_detail}`));

  const grid = el("div", "mt-2 grid grid-cols-3 gap-1.5 text-center");
  [
    ["Affected", fmtInt(inc.people_affected), null],
    ["Trapped", fmtInt(inc.trapped), inc.trapped > 0 ? "#ff8a8a" : null],
    ["Urgency", Math.round(inc.priority_score), null],
  ].forEach(([lbl, val, color]) => {
    const cell = el("div", "rounded-md bg-white/[0.04] px-1 py-1.5");
    const num = el("p", "num text-[12px] font-medium text-mist-50", val);
    if (color) num.style.color = color;
    cell.appendChild(num);
    cell.appendChild(el("p", "text-[8.5px] uppercase tracking-wider text-mist-500", lbl));
    grid.appendChild(cell);
  });
  wrap.appendChild(grid);

  wrap.appendChild(
    el("p", "mt-2 text-[10.5px] text-mist-500", `Reported ${timeAgo(inc.reported_at)} · ${inc.assigned_units?.length || 0} unit(s) assigned`),
  );

  if (onAskCopilot) {
    const btn = el(
      "button",
      "mt-2 w-full rounded-lg border border-ember-500/40 bg-ember-500/15 px-2 py-1.5 text-[11.5px] font-bold text-ember-200",
      "Ask Copilot for tactical brief →",
    );
    btn.type = "button";
    btn.addEventListener("click", () => onAskCopilot(`Brief me on ${inc.id}`));
    wrap.appendChild(btn);
  }
  return wrap;
}

export default function GoogleMapView({
  apiKey,
  state,
  mini = false,
  layers = {},
  selectedZoneId = null,
  onSelectZone = null,
  route = null,
  focus = null,
  onAskCopilot = null,
  className = "",
  zoom = 11,
  center = [DEFAULT_CENTER.lat, DEFAULT_CENTER.lng],
  onReady = null,
  onFallback = null,
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const gmapsRef = useRef(null);
  const infoRef = useRef(null);
  const overlaysRef = useRef([]);
  const [ready, setReady] = useState(false);
  const [mapMode, setMapMode] = useState("dark");

  const show = {
    zones: true,
    incidents: true,
    shelters: true,
    hospitals: !mini,
    resources: false,
    routes: true,
    labels: !mini,
    ...layers,
  };

  const zones = state?.zones || [];
  const incidents = (state?.incidents || []).filter((i) => i.lat != null && i.lng != null);
  const zoneById = useMemo(() => Object.fromEntries(zones.map((z) => [z.id, z])), [zones]);

  // Initialise Google Maps instance
  useEffect(() => {
    let alive = true;
    const prevAuthFailure = window.gm_authFailure;
    window.gm_authFailure = () => {
      if (alive) onFallback?.("Google Maps rejected the API key or billing is not enabled.");
      prevAuthFailure?.();
    };

    loadGoogleMaps(apiKey)
      .then((gmaps) => {
        if (!alive || !containerRef.current) return;
        gmapsRef.current = gmaps;
        const map = new gmaps.Map(containerRef.current, {
          center: { lat: center[0], lng: center[1] },
          zoom,
          minZoom: 9,
          maxZoom: 18,
          mapTypeId: "roadmap",
          styles: DARK_MAP_STYLE,
          disableDefaultUI: true,
          zoomControl: !mini,
          zoomControlOptions: { position: gmaps.ControlPosition.RIGHT_BOTTOM },
          scrollwheel: !mini,
          gestureHandling: mini ? "cooperative" : "greedy",
          backgroundColor: "#080b10",
        });
        mapRef.current = map;
        infoRef.current = new gmaps.InfoWindow({ maxWidth: 280 });
        setReady(true);
        onReady?.(map);
      })
      .catch((err) => {
        if (alive) onFallback?.(err?.message || "Could not load Google Maps.");
      });

    return () => {
      alive = false;
      window.gm_authFailure = prevAuthFailure;
      overlaysRef.current.forEach((o) => o.setMap?.(null));
      overlaysRef.current = [];
      infoRef.current?.close();
      mapRef.current = null;
      gmapsRef.current = null;
    };
  }, [apiKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Update basemap style / mode
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const mode = MAP_MODES.find((m) => m.id === mapMode) || MAP_MODES[0];
    map.setMapTypeId(mode.mapTypeId);
    map.setOptions({ styles: mode.styled ? DARK_MAP_STYLE : [] });
  }, [mapMode, ready]);

  // Smooth pan/zoom on focus changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focus) return;
    map.panTo({ lat: focus.lat, lng: focus.lng });
    if (focus.zoom) map.setZoom(Math.round(focus.zoom));
  }, [focus?.nonce, ready]); // eslint-disable-line react-hooks/exhaustive-deps

  // Fit bounds when route changes
  const routeKey = route?.selected?.recommended_route?.geometry ? JSON.stringify(route.selected.recommended_route.geometry) : "";
  useEffect(() => {
    const map = mapRef.current;
    const gmaps = gmapsRef.current;
    const geo = show.routes ? route?.selected?.recommended_route?.geometry : null;
    if (!map || !gmaps || !geo?.length) return;
    const bounds = new gmaps.LatLngBounds();
    geo.forEach(([lat, lng]) => bounds.extend({ lat, lng }));
    map.fitBounds(bounds, 54);
  }, [routeKey, show.routes, ready]); // eslint-disable-line react-hooks/exhaustive-deps

  // Render overlays
  useEffect(() => {
    const map = mapRef.current;
    const gmaps = gmapsRef.current;
    const info = infoRef.current;
    if (!map || !gmaps || !info || !ready) return;

    overlaysRef.current.forEach((o) => o.setMap?.(null));
    overlaysRef.current = [];
    const add = (overlay) => {
      overlay.setMap(map);
      overlaysRef.current.push(overlay);
      return overlay;
    };

    const routeGeometry = route?.selected?.recommended_route?.geometry;
    const baseGeometry = route?.selected?.baseline_route?.geometry;
    const destination = route?.selected?.shelter;
    const sameRoute = route?.selected?.same_as_baseline;

    // Hazard-aware route
    if (show.routes && routeGeometry?.length) {
      if (baseGeometry?.length && !sameRoute) {
        add(
          new gmaps.Polyline({
            path: baseGeometry.map(([lat, lng]) => ({ lat, lng })),
            strokeOpacity: 0,
            icons: [
              {
                icon: { path: "M 0,-1 0,1", strokeOpacity: 0.7, strokeColor: "#94a3b8", scale: 3 },
                offset: "0",
                repeat: "14px",
              },
            ],
            zIndex: 10,
          }),
        );
      }
      add(
        new gmaps.Polyline({
          path: routeGeometry.map(([lat, lng]) => ({ lat, lng })),
          strokeColor: "#0a0d13",
          strokeOpacity: 0.55,
          strokeWeight: 8,
          zIndex: 11,
        }),
      );
      add(
        new gmaps.Polyline({
          path: routeGeometry.map(([lat, lng]) => ({ lat, lng })),
          strokeColor: "#ffb020",
          strokeOpacity: 0.98,
          strokeWeight: 4,
          zIndex: 12,
        }),
      );
    }

    // Ward risk bubbles
    if (show.zones) {
      zones.forEach((z) => {
        const meta = RISK_META[z.risk_level] || RISK_META.moderate;
        const selected = selectedZoneId === z.id;
        const radiusMeters = (mini ? 650 : 850) + z.risk_score * (mini ? 16 : 22);
        const circle = add(
          new gmaps.Circle({
            center: { lat: z.lat, lng: z.lng },
            radius: radiusMeters,
            strokeColor: meta.hex,
            strokeOpacity: selected ? 1 : 0.78,
            strokeWeight: selected ? 3 : 1.5,
            fillColor: meta.hex,
            fillOpacity: selected ? 0.36 : 0.18 + (z.risk_score / 100) * 0.14,
            clickable: true,
            zIndex: selected ? 30 : 20,
          }),
        );
        circle.addListener("click", () => {
          onSelectZone?.(z.id);
          if (!mini) {
            info.setContent(buildZonePopup(z, meta, onSelectZone));
            info.setPosition({ lat: z.lat, lng: z.lng });
            info.open(map);
          }
        });
      });
    }

    // Shelters
    if (show.shelters) {
      (state?.shelters || []).forEach((s) => {
        const full = s.occupancy_pct >= 90;
        const marker = add(
          new gmaps.Marker({
            position: { lat: s.lat, lng: s.lng },
            icon: makeBadgeIcon(gmaps, { bg: full ? "#f04343" : "#34d399", glyph: "S", size: mini ? 20 : 24 }),
            title: s.name,
            zIndex: 300,
          }),
        );
        if (!mini) {
          marker.addListener("click", () => {
            info.setContent(buildShelterPopup(s, zoneById[s.zone_id]?.name || s.zone_id));
            info.open({ map, anchor: marker });
          });
        }
      });
    }

    // Hospitals
    if (show.hospitals) {
      (state?.hospitals || []).forEach((h) => {
        const strained = h.load >= 0.9;
        const marker = add(
          new gmaps.Marker({
            position: { lat: h.lat, lng: h.lng },
            icon: makeBadgeIcon(gmaps, { bg: strained ? "#f04343" : "#38bdf8", glyph: "+", size: 22 }),
            title: h.name,
            zIndex: 280,
          }),
        );
        marker.addListener("click", () => {
          info.setContent(buildHospitalPopup(h, zoneById[h.zone_id]?.name || h.zone_id));
          info.open({ map, anchor: marker });
        });
      });
    }

    // Incidents
    if (show.incidents) {
      const tierGlyph = { P1: "!", P2: "!!", P3: "•", P4: "·" };
      incidents.forEach((inc) => {
        const tmeta = TIER_META[inc.priority_tier] || TIER_META.P3;
        const resolved = inc.status === "resolved";
        const size = mini ? 18 : inc.priority_tier === "P1" ? 28 : inc.priority_tier === "P2" ? 24 : 20;
        if (inc.priority_tier === "P1" && !resolved) {
          add(
            new gmaps.Circle({
              center: { lat: inc.lat, lng: inc.lng },
              radius: mini ? 420 : 620,
              strokeColor: tmeta.hex,
              strokeOpacity: 0.55,
              strokeWeight: 1.5,
              fillColor: tmeta.hex,
              fillOpacity: 0.12,
              clickable: false,
              zIndex: 490,
            }),
          );
        }
        const marker = add(
          new gmaps.Marker({
            position: { lat: inc.lat, lng: inc.lng },
            icon: makeBadgeIcon(gmaps, {
              bg: resolved ? "#64748b" : tmeta.hex,
              glyph: tierGlyph[inc.priority_tier] || "•",
              size,
              circle: true,
            }),
            title: `${inc.id} · ${inc.title}`,
            zIndex: 500,
          }),
        );
        if (!mini) {
          marker.addListener("click", () => {
            info.setContent(buildIncidentPopup(inc, tmeta, zoneById[inc.zone_id]?.name || inc.zone_id, onAskCopilot));
            info.open({ map, anchor: marker });
          });
        }
      });
    }

    // Field units
    if (show.resources) {
      (state?.resources || []).forEach((r) => {
        const z = zoneById[r.base_zone_id];
        if (!z) return;
        const [dy, dx] = jitter(r.id);
        const color = RESOURCE_COLORS[r.status] || RESOURCE_COLORS.available;
        add(
          new gmaps.Marker({
            position: { lat: z.lat + dy, lng: z.lng + dx },
            icon: {
              path: gmaps.SymbolPath.CIRCLE,
              scale: 5,
              fillColor: color,
              fillOpacity: 1,
              strokeColor: "#06080c",
              strokeWeight: 1.5,
            },
            title: `${r.name} (${r.type_label} · ${r.status}${r.assigned_incident ? ` → ${r.assigned_incident}` : ""})`,
            zIndex: 420,
          }),
        );
      });
    }

    // Destination marker
    if (show.routes && destination) {
      add(
        new gmaps.Marker({
          position: { lat: destination.lat, lng: destination.lng },
          icon: makeBadgeIcon(gmaps, { bg: "#ffb020", glyph: "⌂", size: 26, darkText: false }),
          title: `Destination: ${destination.name}`,
          zIndex: 650,
        }),
      );
    }
  }, [ready, state, layers, selectedZoneId, route, mini]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className={cx("sentinel-gmap isolate overflow-hidden", className || "relative h-full w-full")}>
      <div ref={containerRef} className="h-full w-full" />

      {!mini ? (
        <div className="pointer-events-auto absolute bottom-3 right-14 z-10 flex items-center gap-1 rounded-lg border border-white/10 bg-ink-950/90 p-1 backdrop-blur-md">
          {MAP_MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setMapMode(m.id)}
              className={cx(
                "rounded-md px-2 py-1 text-[10.5px] font-semibold transition-colors",
                mapMode === m.id ? "bg-ember-500 text-ink-950" : "text-mist-400 hover:bg-white/[0.06] hover:text-mist-100",
              )}
            >
              {m.label}
            </button>
          ))}
        </div>
      ) : null}

      <div className="pointer-events-none absolute inset-0 rounded-[inherit] shadow-[inset_0_0_80px_20px_rgba(6,8,12,0.45)]" />
    </div>
  );
}
