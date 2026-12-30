import { useEffect, useMemo, useState } from "react";
import {
  AttributionControl,
  CircleMarker,
  MapContainer,
  Marker,
  Polyline,
  Popup,
  TileLayer,
  Tooltip,
  ZoomControl,
  useMap,
} from "react-leaflet";
import L from "leaflet";
import { RISK_META, TIER_META, fmtInt, timeAgo, cx } from "../lib/format";
import GoogleMapView from "./GoogleMapView";

const GOOGLE_MAPS_API_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY || "").trim();
const MAPBOX_TOKEN = (import.meta.env.VITE_MAPBOX_ACCESS_TOKEN || "").trim();

const MAPBOX_STYLES = [
  { id: "dark-v11", label: "Dark" },
  { id: "streets-v12", label: "Map" },
  { id: "satellite-streets-v12", label: "Sat" },
  { id: "outdoors-v12", label: "Terrain" },
];

const CENTER = [19.068, 72.882];
const RESOURCE_COLORS = { available: "#34d399", deployed: "#ff9d3f", maintenance: "#7b8aa2" };

function markerHtml({ bg, glyph, label, size = 26, pulse = false, shape = "9px", dark = false }) {
  const color = dark ? "#e9eef6" : "#06080c";
  return `<div style="position:relative;width:${size}px;height:${size}px;">
    ${pulse ? `<span style="position:absolute;inset:-5px;border-radius:999px;border:2px solid ${bg};animation:radar 2.4s ease-out infinite;"></span>` : ""}
    <div style="display:flex;align-items:center;justify-content:center;width:${size}px;height:${size}px;border-radius:${shape};background:${bg};border:1.5px solid rgba(255,255,255,.4);box-shadow:0 5px 16px rgba(0,0,0,.6);color:${color};font:800 ${Math.round(size * 0.5)}px/1 'Manrope Variable',sans-serif;letter-spacing:-.02em;">${glyph}</div>
    ${label ? `<span style="position:absolute;left:${size + 4}px;top:50%;transform:translateY(-50%);white-space:nowrap;font:700 10px/1 'Manrope Variable',sans-serif;color:#f1f5fb;background:rgba(8,11,16,.86);padding:3px 6px;border-radius:5px;border:1px solid rgba(255,255,255,.09);">${label}</span>` : ""}
  </div>`;
}

function makeIcon(opts) {
  const size = opts.size || 26;
  return L.divIcon({
    html: markerHtml(opts),
    className: "sentinel-marker",
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    popupAnchor: [0, -size / 2 - 4],
  });
}

function jitter(id, spread = 0.012) {
  let h = 0;
  for (let i = 0; i < id.length; i += 1) h = (h * 31 + id.charCodeAt(i)) % 9973;
  const a = ((h % 360) * Math.PI) / 180;
  const r = (0.35 + ((h * 7) % 61) / 100) * spread;
  return [Math.sin(a) * r, Math.cos(a) * r];
}

function MapEffects({ route, focus, onReady }) {
  const map = useMap();

  useEffect(() => {
    let ro = null;
    const t = setTimeout(() => {
      map.invalidateSize();
      onReady?.(map);
      if (typeof ResizeObserver !== "undefined") {
        ro = new ResizeObserver(() => map.invalidateSize());
        ro.observe(map.getContainer());
      }
    }, 140);
    return () => {
      clearTimeout(t);
      ro?.disconnect();
    };
  }, [map]); // eslint-disable-line react-hooks/exhaustive-deps

  const routeKey = route?.selected?.recommended_route?.geometry ? JSON.stringify(route.selected.recommended_route.geometry) : "";
  useEffect(() => {
    const geo = route?.selected?.recommended_route?.geometry;
    if (!geo?.length) return;
    map.fitBounds(L.latLngBounds(geo.map(([lat, lng]) => [lat, lng])), { padding: [54, 54], maxZoom: 13, animate: true });
  }, [routeKey]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!focus) return;
    map.flyTo([focus.lat, focus.lng], focus.zoom || 12.4, { duration: 0.75 });
  }, [focus?.nonce]); // eslint-disable-line react-hooks/exhaustive-deps

  return null;
}

export default function MapView(props) {
  const [gmapsError, setGmapsError] = useState(null);

  if (MAPBOX_TOKEN) {
    return <LeafletMapView {...props} mapboxToken={MAPBOX_TOKEN} />;
  }

  if (GOOGLE_MAPS_API_KEY && !gmapsError) {
    return (
      <GoogleMapView
        {...props}
        apiKey={GOOGLE_MAPS_API_KEY}
        onFallback={(reason) => setGmapsError(reason || "Google Maps unavailable")}
      />
    );
  }

  return <LeafletMapView {...props} />;
}

function LeafletMapView({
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
  center = CENTER,
  onReady = null,
  mapboxToken = "",
}) {
  const [mapboxStyle, setMapboxStyle] = useState("dark-v11");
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

  const routeGeometry = route?.selected?.recommended_route?.geometry;
  const baseGeometry = route?.selected?.baseline_route?.geometry;
  const origin = route?.origin;
  const destination = route?.selected?.shelter;
  const sameRoute = route?.selected?.same_as_baseline;

  const tierGlyph = { P1: "!", P2: "!!", P3: "•", P4: "·" };

  return (
    <div className={cx("isolate overflow-hidden", className || "relative h-full w-full")}>
      <MapContainer
        center={center}
        zoom={zoom}
        minZoom={9}
        maxZoom={18}
        zoomControl={false}
        attributionControl={false}
        scrollWheelZoom={!mini}
        dragging
        className={cx("h-full w-full", mapboxToken ? "sentinel-mapbox" : "sentinel-map")}
        preferCanvas={false}
      >
        {mapboxToken ? (
          <TileLayer
            key={mapboxStyle}
            url={`https://api.mapbox.com/styles/v1/mapbox/${mapboxStyle}/tiles/{z}/{x}/{y}?access_token=${encodeURIComponent(mapboxToken)}`}
            tileSize={512}
            zoomOffset={-1}
            attribution='&copy; <a href="https://www.mapbox.com/about/maps/">Mapbox</a> &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
            maxZoom={19}
          />
        ) : (
          <TileLayer
            url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
            maxZoom={19}
          />
        )}
        <AttributionControl prefix={false} position="bottomright" />
        {!mini ? <ZoomControl position="bottomright" /> : null}
        <MapEffects route={show.routes ? route : null} focus={focus} onReady={onReady} />

        {/* Hazard-aware route */}
        {show.routes && routeGeometry?.length ? (
          <>
            {baseGeometry?.length && !sameRoute ? (
              <Polyline
                positions={baseGeometry}
                pathOptions={{ color: "#94a3b8", weight: 3, opacity: 0.65, dashArray: "7 8", lineCap: "round" }}
              >
                <Tooltip sticky>Fastest path (Dijkstra baseline)</Tooltip>
              </Polyline>
            ) : null}
            <Polyline
              positions={routeGeometry}
              pathOptions={{ color: "#0a0d13", weight: 8, opacity: 0.55, lineCap: "round" }}
            />
            <Polyline
              positions={routeGeometry}
              pathOptions={{ color: "#ffb020", weight: 4, opacity: 0.98, lineCap: "round", lineJoin: "round" }}
            >
              <Tooltip sticky>
                {origin?.name} → {destination?.name} · {route.selected.recommended_route.total_time_min} min · hazard exposure{" "}
                {Math.round(route.selected.recommended_route.hazard_exposure * 100)}%
              </Tooltip>
            </Polyline>
          </>
        ) : null}

        {/* Zone risk bubbles */}
        {show.zones
          ? zones.map((z) => {
              const meta = RISK_META[z.risk_level] || RISK_META.moderate;
              const selected = selectedZoneId === z.id;
              const radius = (mini ? 9 : 13) + z.risk_score * (mini ? 0.24 : 0.34);
              return (
                <CircleMarker
                  key={z.id}
                  center={[z.lat, z.lng]}
                  radius={radius}
                  pathOptions={{
                    color: meta.hex,
                    weight: selected ? 3 : 1.4,
                    opacity: selected ? 1 : 0.78,
                    fillColor: meta.hex,
                    fillOpacity: selected ? 0.4 : 0.2 + (z.risk_score / 100) * 0.16,
                  }}
                  eventHandlers={{
                    click: () => onSelectZone?.(z.id),
                  }}
                >
                  <Tooltip direction="top" offset={[0, -4]} opacity={1}>
                    <div className="min-w-[120px]">
                      <div className="flex items-center justify-between gap-3">
                        <span className="font-semibold text-mist-50">{z.name}</span>
                        <span className="font-mono text-[10px]" style={{ color: meta.hex }}>
                          {meta.label.toUpperCase()}
                        </span>
                      </div>
                      <div className="mt-1 flex items-center justify-between gap-3 text-[11px] text-mist-300">
                        <span>Risk score</span>
                        <span className="num font-medium text-mist-50">{z.risk_score.toFixed(1)} / 100</span>
                      </div>
                      {z.evacuation_recommended ? (
                        <div className="mt-1 font-mono text-[9px] uppercase tracking-wider text-crit-300">▲ Evacuation recommended</div>
                      ) : null}
                    </div>
                  </Tooltip>
                  {!mini ? (
                    <Popup>
                      <div className="w-[230px]">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="text-[14px] font-bold text-mist-50">{z.name}</p>
                            <p className="text-[11px] text-mist-500">Ward {z.ward} · {fmtInt(z.population)} residents</p>
                          </div>
                          <span
                            className="rounded-md px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide"
                            style={{ background: meta.soft, color: meta.hex, border: `1px solid ${meta.hex}55` }}
                          >
                            {meta.label}
                          </span>
                        </div>
                        <div className="mt-2.5 flex items-baseline gap-1.5">
                          <span className="num text-3xl font-medium leading-none" style={{ color: meta.hex }}>
                            {z.risk_score.toFixed(1)}
                          </span>
                          <span className="text-[11px] text-mist-500">/ 100 risk score</span>
                        </div>
                        <div className="mt-2.5 border-t border-white/10 pt-2">
                          <p className="font-mono text-[9px] uppercase tracking-wider text-mist-500">Primary drivers</p>
                          <div className="mt-1.5 flex flex-wrap gap-1">
                            {z.drivers?.slice(0, 4).map((d) => (
                              <span key={d} className="rounded border border-white/10 bg-white/5 px-1.5 py-0.5 text-[10px] text-mist-300">
                                {d}
                              </span>
                            ))}
                          </div>
                        </div>
                        <div className="mt-2.5 grid grid-cols-3 gap-1.5 text-center">
                          <div className="rounded-md bg-white/[0.04] px-1 py-1.5">
                            <p className="num text-[12px] font-medium text-mist-100">{Math.round(z.trigger_prob * 100)}%</p>
                            <p className="text-[8.5px] uppercase tracking-wider text-mist-500">Trigger</p>
                          </div>
                          <div className="rounded-md bg-white/[0.04] px-1 py-1.5">
                            <p className="num text-[12px] font-medium text-mist-100">{Math.round(z.ml_flood_prob * 100)}%</p>
                            <p className="text-[8.5px] uppercase tracking-wider text-mist-500">ML prob</p>
                          </div>
                          <div className="rounded-md bg-white/[0.04] px-1 py-1.5">
                            <p className="num text-[12px] font-medium text-mist-100">{Math.round(z.confidence * 100)}%</p>
                            <p className="text-[8.5px] uppercase tracking-wider text-mist-500">Confidence</p>
                          </div>
                        </div>
                        {z.evacuation_recommended ? (
                          <p className="mt-2.5 rounded-md border border-crit-500/25 bg-crit-500/10 px-2 py-1.5 text-[10.5px] leading-snug text-crit-300">
                            Evacuation recommended — composite risk above 65 threshold.
                          </p>
                        ) : null}
                        {onSelectZone ? (
                          <button
                            type="button"
                            onClick={() => onSelectZone(z.id)}
                            className="mt-2.5 w-full rounded-lg bg-gradient-to-b from-ember-300 to-ember-500 px-2 py-1.5 text-[11.5px] font-bold text-ink-950"
                          >
                            Inspect ward analysis →
                          </button>
                        ) : null}
                      </div>
                    </Popup>
                  ) : null}
                </CircleMarker>
              );
            })
          : null}

        {/* Shelters */}
        {show.shelters
          ? (state?.shelters || []).map((s) => {
              const full = s.occupancy_pct >= 90;
              return (
                <Marker
                  key={s.id}
                  position={[s.lat, s.lng]}
                  icon={makeIcon({
                    bg: full ? "#f04343" : "#34d399",
                    glyph: "S",
                    label: show.labels ? s.name.replace(/,.*/, "") : null,
                    size: mini ? 20 : 24,
                    shape: "7px",
                  })}
                  zIndexOffset={300}
                >
                  {!mini ? (
                    <Popup>
                      <div className="w-[220px]">
                        <p className="text-[13.5px] font-bold text-mist-50">{s.name}</p>
                        <p className="text-[11px] text-mist-500">Emergency shelter · {zoneById[s.zone_id]?.name || s.zone_id}</p>
                        <div className="mt-2 grid grid-cols-3 gap-1.5 text-center">
                          <div className="rounded-md bg-white/[0.04] px-1 py-1.5">
                            <p className="num text-[12.5px] font-medium text-mist-50">{fmtInt(s.capacity)}</p>
                            <p className="text-[8.5px] uppercase tracking-wider text-mist-500">Capacity</p>
                          </div>
                          <div className="rounded-md bg-white/[0.04] px-1 py-1.5">
                            <p className="num text-[12.5px] font-medium text-mist-50">{fmtInt(s.occupancy)}</p>
                            <p className="text-[8.5px] uppercase tracking-wider text-mist-500">Occupied</p>
                          </div>
                          <div className="rounded-md bg-white/[0.04] px-1 py-1.5">
                            <p className="num text-[12.5px] font-medium" style={{ color: full ? "#ff8a8a" : "#6ee7b7" }}>
                              {fmtInt(s.available)}
                            </p>
                            <p className="text-[8.5px] uppercase tracking-wider text-mist-500">Available</p>
                          </div>
                        </div>
                        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                          <div
                            className="h-full rounded-full"
                            style={{ width: `${Math.min(100, s.occupancy_pct)}%`, background: full ? "#f04343" : "#34d399" }}
                          />
                        </div>
                        <p className="mt-1 text-[10.5px] text-mist-400">{s.occupancy_pct.toFixed(0)}% occupied</p>
                        <div className="mt-2 flex flex-wrap gap-1">
                          {s.facilities?.map((f) => (
                            <span key={f} className="rounded border border-white/10 bg-white/5 px-1.5 py-0.5 text-[9.5px] text-mist-300">
                              {f}
                            </span>
                          ))}
                        </div>
                      </div>
                    </Popup>
                  ) : null}
                </Marker>
              );
            })
          : null}

        {/* Hospitals */}
        {show.hospitals
          ? (state?.hospitals || []).map((h) => {
              const strained = h.load >= 0.9;
              return (
                <Marker
                  key={h.id}
                  position={[h.lat, h.lng]}
                  icon={makeIcon({ bg: strained ? "#f04343" : "#38bdf8", glyph: "+", size: 22, shape: "7px", pulse: strained })}
                  zIndexOffset={280}
                >
                  <Popup>
                    <div className="w-[200px]">
                      <p className="text-[13px] font-bold text-mist-50">{h.name}</p>
                      <p className="text-[11px] capitalize text-mist-500">
                        {h.status} · trauma level {h.trauma_level} · {zoneById[h.zone_id]?.name || h.zone_id}
                      </p>
                      <div className="mt-2 space-y-1 text-[11px] text-mist-300">
                        <div className="flex justify-between">
                          <span>Beds</span>
                          <span className="num text-mist-100">{fmtInt(h.beds)}</span>
                        </div>
                        <div className="flex justify-between">
                          <span>ICU beds</span>
                          <span className="num text-mist-100">{fmtInt(h.icu_beds)}</span>
                        </div>
                        <div className="flex justify-between">
                          <span>Current load</span>
                          <span className="num font-medium" style={{ color: strained ? "#ff8a8a" : "#6ee7b7" }}>
                            {Math.round(h.load * 100)}%
                          </span>
                        </div>
                      </div>
                    </div>
                  </Popup>
                </Marker>
              );
            })
          : null}

        {/* Incidents */}
        {show.incidents
          ? incidents.map((inc) => {
              const tmeta = TIER_META[inc.priority_tier] || TIER_META.P3;
              const resolved = inc.status === "resolved";
              const size = mini ? 18 : inc.priority_tier === "P1" ? 28 : inc.priority_tier === "P2" ? 24 : 20;
              return (
                <Marker
                  key={inc.id}
                  position={[inc.lat, inc.lng]}
                  icon={makeIcon({
                    bg: resolved ? "#64748b" : tmeta.hex,
                    glyph: tierGlyph[inc.priority_tier] || "•",
                    label: show.labels && inc.priority_tier === "P1" && !resolved ? `${inc.id} · ${inc.priority_tier}` : null,
                    size,
                    shape: "999px",
                    pulse: inc.priority_tier === "P1" && !resolved,
                  })}
                  zIndexOffset={500}
                >
                  {!mini ? (
                    <Popup>
                      <div className="w-[250px]">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-[10px] font-medium tracking-wider text-mist-500">{inc.id}</span>
                          <span
                            className="rounded-md px-2 py-0.5 font-mono text-[10px] font-bold"
                            style={{ background: tmeta.bg, color: tmeta.hex, border: `1px solid ${tmeta.hex}55` }}
                          >
                            {inc.priority_tier} · {inc.priority_label || tmeta.label}
                          </span>
                        </div>
                        <p className="mt-1.5 text-[13px] font-bold leading-snug text-mist-50">{inc.title}</p>
                        <p className="mt-1 text-[11px] text-mist-400">
                          {zoneById[inc.zone_id]?.name || inc.zone_id} · {inc.location_detail}
                        </p>
                        <div className="mt-2 grid grid-cols-3 gap-1.5 text-center">
                          <div className="rounded-md bg-white/[0.04] px-1 py-1.5">
                            <p className="num text-[12px] font-medium text-mist-50">{fmtInt(inc.people_affected)}</p>
                            <p className="text-[8.5px] uppercase tracking-wider text-mist-500">Affected</p>
                          </div>
                          <div className="rounded-md bg-white/[0.04] px-1 py-1.5">
                            <p className="num text-[12px] font-medium" style={{ color: inc.trapped > 0 ? "#ff8a8a" : undefined }}>
                              {fmtInt(inc.trapped)}
                            </p>
                            <p className="text-[8.5px] uppercase tracking-wider text-mist-500">Trapped</p>
                          </div>
                          <div className="rounded-md bg-white/[0.04] px-1 py-1.5">
                            <p className="num text-[12px] font-medium text-mist-50">{Math.round(inc.priority_score)}</p>
                            <p className="text-[8.5px] uppercase tracking-wider text-mist-500">Urgency</p>
                          </div>
                        </div>
                        <p className="mt-2 text-[10.5px] text-mist-500">
                          Reported {timeAgo(inc.reported_at)} · {inc.assigned_units?.length || 0} unit(s) assigned
                        </p>
                        {onAskCopilot ? (
                          <button
                            type="button"
                            onClick={() => onAskCopilot(`Brief me on ${inc.id}`)}
                            className="mt-2 w-full rounded-lg border border-ember-500/40 bg-ember-500/15 px-2 py-1.5 text-[11.5px] font-bold text-ember-200"
                          >
                            Ask Copilot for tactical brief →
                          </button>
                        ) : null}
                      </div>
                    </Popup>
                  ) : null}
                </Marker>
              );
            })
          : null}

        {/* Field units */}
        {show.resources
          ? (state?.resources || []).map((r) => {
              const z = zoneById[r.base_zone_id];
              if (!z) return null;
              const [dy, dx] = jitter(r.id);
              const color = RESOURCE_COLORS[r.status] || RESOURCE_COLORS.available;
              return (
                <CircleMarker key={r.id} center={[z.lat + dy, z.lng + dx]} radius={4.5} pathOptions={{ color: "#06080c", weight: 1.5, fillColor: color, fillOpacity: 1 }}>
                  <Tooltip direction="top" offset={[0, -4]} opacity={1}>
                    <div>
                      <p className="font-semibold text-mist-50">{r.name}</p>
                      <p className="text-[10.5px] text-mist-400">
                        {r.type_label} · {r.status}
                        {r.assigned_incident ? ` → ${r.assigned_incident}` : ""}
                      </p>
                    </div>
                  </Tooltip>
                </CircleMarker>
              );
            })
          : null}

        {/* Active route origin / destination halo */}
        {show.routes && destination ? (
          <Marker
            position={[destination.lat, destination.lng]}
            icon={makeIcon({ bg: "#ffb020", glyph: "⌂", size: 26, shape: "8px", dark: true, pulse: true })}
            zIndexOffset={650}
          />
        ) : null}
      </MapContainer>

      {mapboxToken && !mini ? (
        <div className="pointer-events-auto absolute bottom-3 right-12 z-[450] flex items-center gap-1 rounded-lg border border-white/10 bg-ink-950/90 p-1 backdrop-blur-md">
          {MAPBOX_STYLES.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setMapboxStyle(m.id)}
              className={cx(
                "rounded-md px-2 py-1 text-[10.5px] font-semibold transition-colors",
                mapboxStyle === m.id ? "bg-ember-500 text-ink-950" : "text-mist-400 hover:bg-white/[0.06] hover:text-mist-100",
              )}
            >
              {m.label}
            </button>
          ))}
        </div>
      ) : null}

      {/* subtle vignette */}
      <div className="pointer-events-none absolute inset-0 rounded-[inherit] shadow-[inset_0_0_80px_20px_rgba(6,8,12,0.55)]" />
    </div>
  );
}

export function MapLegend({ layers = {}, compact = false }) {
  const show = { hospitals: true, resources: false, routes: true, ...layers };
  return (
    <div className={cx("flex flex-wrap items-center gap-x-4 gap-y-1.5", compact ? "text-[10px]" : "text-[11px]")}>
      <span className="flex items-center gap-1.5 text-mist-400">
        <span className="h-2.5 w-2.5 rounded-full border border-crit-400/70 bg-crit-500/40" /> Severe
      </span>
      <span className="flex items-center gap-1.5 text-mist-400">
        <span className="h-2.5 w-2.5 rounded-full border border-ember-400/70 bg-ember-500/40" /> High
      </span>
      <span className="flex items-center gap-1.5 text-mist-400">
        <span className="h-2.5 w-2.5 rounded-full border border-amber-300/70 bg-amber-400/30" /> Moderate
      </span>
      <span className="flex items-center gap-1.5 text-mist-400">
        <span className="h-2.5 w-2.5 rounded-full border border-ok-400/70 bg-ok-400/30" /> Low
      </span>
      <span className="flex items-center gap-1.5 text-mist-400">
        <span className="flex h-3.5 w-3.5 items-center justify-center rounded-[4px] bg-ok-400 text-[8px] font-black text-ink-950">S</span> Shelter
      </span>
      {show.hospitals ? (
        <span className="flex items-center gap-1.5 text-mist-400">
          <span className="flex h-3.5 w-3.5 items-center justify-center rounded-[4px] bg-sky-400 text-[9px] font-black text-ink-950">+</span> Hospital
        </span>
      ) : null}
      <span className="flex items-center gap-1.5 text-mist-400">
        <span className="flex h-3.5 w-3.5 items-center justify-center rounded-full bg-ember-400 text-[8px] font-black text-ink-950">!</span> Incident
      </span>
      {show.resources ? (
        <>
          <span className="flex items-center gap-1.5 text-mist-400">
            <span className="h-2 w-2 rounded-full bg-ok-400" /> Unit available
          </span>
          <span className="flex items-center gap-1.5 text-mist-400">
            <span className="h-2 w-2 rounded-full bg-ember-400" /> Unit deployed
          </span>
        </>
      ) : null}
      {show.routes ? (
        <span className="flex items-center gap-1.5 text-mist-400">
          <span className="h-[3px] w-5 rounded-full bg-ember-300" /> Evacuation route
        </span>
      ) : null}
    </div>
  );
}
