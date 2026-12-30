import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from "recharts";

export const CHART = {
  grid: "rgba(255,255,255,0.055)",
  axis: "#65758e",
  ember: "#ff9d3f",
  orange: "#ff7a1a",
  red: "#ff5c5c",
  green: "#34d399",
  amber: "#ffc53d",
  sky: "#38bdf8",
  violet: "#a78bfa",
  muted: "#8493aa",
};

const TICK = { fill: CHART.axis, fontSize: 10, fontFamily: "IBM Plex Mono, monospace" };

export function ChartTooltip({ active, payload, label, formatter, labelKey }) {
  if (!active || !payload?.length) return null;
  const heading = labelKey && payload[0]?.payload?.[labelKey] !== undefined ? payload[0].payload[labelKey] : label;
  return (
    <div className="max-w-[260px] rounded-lg border border-white/10 bg-ink-850/97 px-3 py-2 shadow-[0_16px_40px_-8px_rgba(0,0,0,0.8)] backdrop-blur">
      {heading !== undefined && heading !== null && heading !== "" ? (
        <p className="mb-1.5 font-mono text-[10px] uppercase tracking-wider text-mist-500">{heading}</p>
      ) : null}
      <div className="space-y-1">
        {payload.map((p, i) => (
          <div key={`${p.dataKey}-${i}`} className="flex items-center justify-between gap-4 text-[11.5px]">
            <span className="flex items-center gap-1.5 text-mist-300">
              <span className="h-2 w-2 shrink-0 rounded-sm" style={{ background: p.color || p.fill || p.payload?.fill || CHART.ember }} />
              {p.name}
            </span>
            <span className="num font-medium text-mist-50">
              {formatter ? formatter(p.value, p) : typeof p.value === "number" ? Math.round(p.value * 10) / 10 : p.value}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------ Risk trend */
export function RiskTrendChart({ data, height = 240, threshold = 65 }) {
  if (!data?.length) return null;
  return (
    <div style={{ height }} className="w-full">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -22 }}>
          <defs>
            <linearGradient id="riskArea" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={CHART.ember} stopOpacity={0.42} />
              <stop offset="60%" stopColor={CHART.orange} stopOpacity={0.12} />
              <stop offset="100%" stopColor={CHART.orange} stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke={CHART.grid} vertical={false} />
          <XAxis dataKey="label" tick={TICK} tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={26} />
          <YAxis domain={[0, 100]} tick={TICK} tickLine={false} axisLine={false} width={44} ticks={[0, 25, 50, 75, 100]} />
          <Tooltip
            content={
              <ChartTooltip
                formatter={(value, p) => (p.dataKey === "risk" ? `${Number(value).toFixed(1)} / 100` : value)}
              />
            }
            cursor={{ stroke: "rgba(255,255,255,0.14)", strokeDasharray: "3 3" }}
          />
          <ReferenceLine
            y={threshold}
            stroke={CHART.red}
            strokeDasharray="4 4"
            strokeOpacity={0.65}
            label={{ value: "EVAC THRESHOLD 65", position: "insideTopRight", fill: "#ff8a8a", fontSize: 9, fontFamily: "IBM Plex Mono, monospace", offset: 8 }}
          />
          <Area
            type="monotone"
            dataKey="risk"
            name="Composite risk"
            stroke={CHART.ember}
            strokeWidth={2.2}
            fill="url(#riskArea)"
            dot={false}
            activeDot={{ r: 4, fill: "#ffb020", stroke: "#0a0d13", strokeWidth: 2 }}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

/* ------------------------------------------------------ Generic helpers */
export function DonutChart({ data, height = 180, innerRadius = 52, outerRadius = 76, centerLabel, centerSub }) {
  const total = data.reduce((sum, d) => sum + (Number(d.value) || 0), 0);
  return (
    <div className="relative" style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie
            data={data}
            dataKey="value"
            nameKey="name"
            innerRadius={innerRadius}
            outerRadius={outerRadius}
            paddingAngle={2}
            stroke="none"
            isAnimationActive={false}
          >
            {data.map((entry) => (
              <Cell key={entry.name} fill={entry.color} />
            ))}
          </Pie>
          <Tooltip content={<ChartTooltip formatter={(v) => `${v} (${total ? Math.round((v / total) * 100) : 0}%)`} />} />
        </PieChart>
      </ResponsiveContainer>
      {centerLabel !== undefined ? (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="num text-2xl font-medium leading-none text-mist-50">{centerLabel}</span>
          {centerSub ? <span className="mt-1 font-mono text-[9px] uppercase tracking-[0.14em] text-mist-500">{centerSub}</span> : null}
        </div>
      ) : null}
    </div>
  );
}

export function FeatureImportanceChart({ data, height = 240 }) {
  const rows = [...(data || [])].sort((a, b) => b.importance_pct - a.importance_pct);
  return (
    <div style={{ height }} className="w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} layout="vertical" margin={{ top: 4, right: 28, bottom: 0, left: 8 }} barCategoryGap={8}>
          <CartesianGrid stroke={CHART.grid} horizontal={false} />
          <XAxis type="number" tick={TICK} tickLine={false} axisLine={false} domain={[0, "dataMax"]} unit="%" />
          <YAxis
            type="category"
            dataKey="label"
            tick={{ ...TICK, fontSize: 10.5 }}
            tickLine={false}
            axisLine={false}
            width={122}
          />
          <Tooltip
            content={
              <ChartTooltip
                formatter={(value, p) => `${Number(value).toFixed(1)}% · coef ${p.payload.coefficient > 0 ? "+" : ""}${p.payload.coefficient}`}
              />
            }
            cursor={{ fill: "rgba(255,255,255,0.035)" }}
          />
          <Bar dataKey="importance_pct" name="Importance" radius={[0, 5, 5, 0]} isAnimationActive={false}>
            {rows.map((row, i) => (
              <Cell key={row.key} fill={row.coefficient >= 0 ? (i === 0 ? CHART.orange : CHART.ember) : CHART.sky} fillOpacity={0.9 - i * 0.08} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function CalibrationChart({ data, height = 220 }) {
  return (
    <div style={{ height }} className="w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -20 }} barGap={2}>
          <CartesianGrid stroke={CHART.grid} vertical={false} />
          <XAxis dataKey="label" tick={TICK} tickLine={false} axisLine={false} />
          <YAxis tick={TICK} tickLine={false} axisLine={false} width={44} domain={[0, 1]} ticks={[0, 0.25, 0.5, 0.75, 1]} />
          <Tooltip
            content={<ChartTooltip formatter={(v) => `${Math.round(Number(v) * 100)}%`} />}
            cursor={{ fill: "rgba(255,255,255,0.035)" }}
          />
          <Bar dataKey="predicted" name="Predicted" fill={CHART.ember} radius={[4, 4, 0, 0]} isAnimationActive={false} />
          <Bar dataKey="observed" name="Observed" fill={CHART.sky} radius={[4, 4, 0, 0]} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function RiskScatterChart({ data, height = 280 }) {
  const groups = ["severe", "high", "moderate", "low"];
  const colorFor = { severe: CHART.red, high: CHART.ember, moderate: CHART.amber, low: CHART.green };
  return (
    <div style={{ height }} className="w-full">
      <ResponsiveContainer width="100%" height="100%">
        <ScatterChart margin={{ top: 12, right: 16, bottom: 8, left: -16 }}>
          <CartesianGrid stroke={CHART.grid} />
          <XAxis
            type="number"
            dataKey="vulnerability"
            name="Vulnerability index"
            domain={[0.2, 0.95]}
            tick={TICK}
            tickLine={false}
            axisLine={false}
            tickFormatter={(v) => Number(v).toFixed(1)}
            label={{ value: "VULNERABILITY INDEX", position: "insideBottomRight", offset: 2, fill: CHART.axis, fontSize: 9, fontFamily: "IBM Plex Mono, monospace" }}
          />
          <YAxis
            type="number"
            dataKey="risk_score"
            name="Risk score"
            domain={[0, 100]}
            tick={TICK}
            tickLine={false}
            axisLine={false}
            width={44}
            label={{ value: "RISK SCORE", angle: -90, position: "insideLeft", offset: 22, fill: CHART.axis, fontSize: 9, fontFamily: "IBM Plex Mono, monospace" }}
          />
          <ZAxis type="number" dataKey="population" range={[70, 380]} name="Population" />
          <Tooltip
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null;
              const p = payload[0].payload;
              return (
                <div className="rounded-lg border border-white/10 bg-ink-850/97 px-3 py-2 text-[11.5px] shadow-xl">
                  <p className="font-semibold text-mist-50">{p.name}</p>
                  <p className="mt-0.5 text-mist-400">
                    Risk <span className="num text-mist-100">{p.risk_score.toFixed(1)}</span> · vuln{" "}
                    <span className="num text-mist-100">{p.vulnerability.toFixed(2)}</span>
                  </p>
                  <p className="text-mist-400">
                    Pop <span className="num text-mist-100">{p.population.toLocaleString("en-IN")}</span> · ML{" "}
                    <span className="num text-mist-100">{p.ml_flood_prob}%</span> · BN <span className="num text-mist-100">{p.bn_prob}%</span>
                  </p>
                </div>
              );
            }}
          />
          {groups.map((g) => (
            <Scatter
              key={g}
              name={g}
              data={data.filter((d) => d.risk_level === g)}
              fill={colorFor[g]}
              fillOpacity={0.82}
              stroke={colorFor[g]}
              isAnimationActive={false}
            />
          ))}
        </ScatterChart>
      </ResponsiveContainer>
    </div>
  );
}

export function MiniBarChart({ data, xKey = "label", yKey = "value", color = CHART.ember, height = 150, unit = "", domain }) {
  return (
    <div style={{ height }} className="w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 6, right: 6, bottom: 0, left: -24 }}>
          <CartesianGrid stroke={CHART.grid} vertical={false} />
          <XAxis dataKey={xKey} tick={TICK} tickLine={false} axisLine={false} />
          <YAxis tick={TICK} tickLine={false} axisLine={false} width={44} domain={domain || [0, "dataMax"]} />
          <Tooltip
            content={<ChartTooltip formatter={(v) => `${v}${unit}`} />}
            cursor={{ fill: "rgba(255,255,255,0.035)" }}
          />
          <Bar dataKey={yKey} name="Count" radius={[4, 4, 0, 0]} isAnimationActive={false}>
            {data.map((entry, i) => (
              <Cell key={i} fill={entry.color || color} fillOpacity={0.9} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function CalibrationLine({ data, height = 200 }) {
  // kept for compatibility; not used
  return null;
}

export { Line };
