import { useEffect } from "react";
import { createPortal } from "react-dom";
import { Loader2, X, Inbox } from "lucide-react";
import {
  cx, RISK_META, TIER_META, STATUS_META, ALERT_META, RESOURCE_STATUS_META, clamp,
} from "../lib/format";

export function Panel({ className, children, ...rest }) {
  return (
    <section className={cx("panel", className)} {...rest}>
      {children}
    </section>
  );
}

export function PanelHeader({ title, subtitle, icon: Icon, action, className, iconClass }) {
  return (
    <header className={cx("flex items-start justify-between gap-3 px-5 pt-4 pb-3", className)}>
      <div className="flex items-start gap-3 min-w-0">
        {Icon ? (
          <span className={cx("mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/[0.07] bg-white/[0.04] text-ember-400", iconClass)}>
            <Icon size={16} strokeWidth={2.1} />
          </span>
        ) : null}
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-mist-50 leading-tight">{title}</h2>
          {subtitle ? <p className="mt-0.5 text-xs text-mist-400 leading-snug">{subtitle}</p> : null}
        </div>
      </div>
      {action ? <div className="shrink-0 flex items-center gap-2">{action}</div> : null}
    </header>
  );
}

export function Pill({ children, meta, className, dot = false, title }) {
  return (
    <span
      title={title}
      className={cx(
        "inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-semibold leading-4 whitespace-nowrap",
        meta?.bg || "bg-white/[0.05]",
        meta?.border || "border-white/10",
        meta?.text || "text-mist-200",
        className,
      )}
    >
      {dot && meta?.dot ? <span className={cx("h-1.5 w-1.5 rounded-full", meta.dot)} /> : null}
      {children}
    </span>
  );
}

export function TierPill({ tier, score, className, showScore = false }) {
  const meta = TIER_META[tier] || TIER_META.P3;
  return (
    <Pill meta={meta} className={cx("font-mono tracking-wide", className)} dot>
      {tier}
      {showScore && Number.isFinite(score) ? <span className="opacity-80">· {Math.round(score)}</span> : null}
    </Pill>
  );
}

export function RiskPill({ level, label, className, dot = true }) {
  const meta = RISK_META[level] || RISK_META.moderate;
  return (
    <Pill meta={meta} className={className} dot={dot}>
      {label || meta.label}
    </Pill>
  );
}

export function StatusPill({ status, className }) {
  const meta = STATUS_META[status] || STATUS_META.open;
  return (
    <Pill meta={meta} className={className} dot>
      {meta.label}
    </Pill>
  );
}

export function AlertPill({ level, className }) {
  const meta = ALERT_META[level] || ALERT_META.yellow;
  return (
    <Pill meta={meta} className={cx("uppercase tracking-wider font-mono text-[10px]", className)} dot>
      {meta.label}
    </Pill>
  );
}

export function ResourcePill({ status, className }) {
  const meta = RESOURCE_STATUS_META[status] || RESOURCE_STATUS_META.available;
  return (
    <Pill meta={meta} className={className} dot>
      {meta.label}
    </Pill>
  );
}

export function Spinner({ size = 14, className }) {
  return <Loader2 size={size} className={cx("animate-spin", className)} />;
}

export function Progress({ value, tone = "#ff7a1a", track = "bg-white/[0.06]", className, height = "h-1.5" }) {
  const pct = clamp(Number(value) || 0, 0, 100);
  return (
    <div className={cx("w-full overflow-hidden rounded-full", track, height, className)}>
      <div
        className="h-full rounded-full transition-[width] duration-700 ease-out"
        style={{ width: `${pct}%`, background: tone, boxShadow: `0 0 12px ${tone}55` }}
      />
    </div>
  );
}

export function ScoreRing({ value, size = 96, stroke = 8, color = "#ff7a1a", label, sublabel, track = "rgba(255,255,255,0.07)" }) {
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const pct = clamp(Number(value) || 0, 0, 100);
  return (
    <div className="relative inline-flex shrink-0 items-center justify-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke={track} strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - pct / 100)}
          style={{ transition: "stroke-dashoffset 800ms cubic-bezier(0.16,1,0.3,1)", filter: `drop-shadow(0 0 6px ${color}66)` }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="num text-[22px] font-medium leading-none text-mist-50" style={{ fontSize: size * 0.25 }}>
          {label ?? Math.round(pct)}
        </span>
        {sublabel ? <span className="mt-0.5 font-mono text-[9px] uppercase tracking-[0.14em] text-mist-500">{sublabel}</span> : null}
      </div>
    </div>
  );
}

export function IconButton({ label, children, className, ...rest }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cx(
        "inline-flex h-9 w-9 items-center justify-center rounded-lg border border-white/[0.07] bg-white/[0.03] text-mist-300 transition-colors hover:border-white/15 hover:bg-white/[0.07] hover:text-white disabled:opacity-40",
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}

export function EmptyState({ icon: Icon = Inbox, title, message, action, className }) {
  return (
    <div className={cx("flex flex-col items-center justify-center px-6 py-12 text-center", className)}>
      <span className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border border-white/[0.07] bg-white/[0.03] text-mist-500">
        <Icon size={22} />
      </span>
      <p className="text-sm font-semibold text-mist-200">{title}</p>
      {message ? <p className="mt-1 max-w-sm text-xs leading-relaxed text-mist-500">{message}</p> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

function useDismiss(open, onClose) {
  useEffect(() => {
    if (!open) return undefined;
    const handler = (event) => {
      if (event.key === "Escape") onClose?.();
    };
    window.addEventListener("keydown", handler);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", handler);
      document.body.style.overflow = previous;
    };
  }, [open, onClose]);
}

export function Modal({ open, onClose, title, subtitle, icon: Icon, children, footer, maxWidth = "max-w-2xl" }) {
  useDismiss(open, onClose);
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-[120] flex items-start justify-center overflow-y-auto p-4 sm:p-6">
      <div className="fixed inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} aria-hidden />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={cx(
          "relative my-auto w-full animate-[fade-up_0.25s_cubic-bezier(0.16,1,0.3,1)_both] rounded-2xl border border-white/[0.09] bg-ink-850 shadow-[0_40px_100px_-20px_rgba(0,0,0,0.85)]",
          maxWidth,
        )}
      >
        <div className="flex items-start justify-between gap-4 border-b border-white/[0.06] px-6 py-4">
          <div className="flex items-start gap-3">
            {Icon ? (
              <span className="mt-0.5 flex h-9 w-9 items-center justify-center rounded-xl border border-ember-500/25 bg-ember-500/10 text-ember-400">
                <Icon size={18} />
              </span>
            ) : null}
            <div>
              <h3 className="text-base font-semibold text-mist-50">{title}</h3>
              {subtitle ? <p className="mt-0.5 text-xs text-mist-400">{subtitle}</p> : null}
            </div>
          </div>
          <IconButton label="Close dialog" onClick={onClose} className="shrink-0">
            <X size={16} />
          </IconButton>
        </div>
        <div className="max-h-[calc(100vh-14rem)] overflow-y-auto px-6 py-5">{children}</div>
        {footer ? (
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-white/[0.06] bg-ink-900/50 px-6 py-4 rounded-b-2xl">
            {footer}
          </div>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}

export function Drawer({ open, onClose, title, subtitle, icon: Icon, children, footer, width = "max-w-[520px]", headerExtra }) {
  useDismiss(open, onClose);
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-[100]">
      <div className="absolute inset-0 bg-black/65 backdrop-blur-[3px]" onClick={onClose} aria-hidden />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={cx(
          "absolute right-0 top-0 flex h-full w-full flex-col border-l border-white/[0.09] bg-ink-900 shadow-[-30px_0_80px_-20px_rgba(0,0,0,0.8)] animate-[slide-in_0.28s_cubic-bezier(0.16,1,0.3,1)_both]",
          width,
        )}
      >
        <header className="flex items-start justify-between gap-3 border-b border-white/[0.07] px-5 py-4">
          <div className="flex items-start gap-3 min-w-0">
            {Icon ? (
              <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-ember-500/25 bg-ember-500/10 text-ember-400">
                <Icon size={18} />
              </span>
            ) : null}
            <div className="min-w-0">
              <h3 className="truncate text-[15px] font-semibold text-mist-50">{title}</h3>
              {subtitle ? <div className="mt-0.5 text-xs text-mist-400">{subtitle}</div> : null}
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {headerExtra}
            <IconButton label="Close panel" onClick={onClose}>
              <X size={16} />
            </IconButton>
          </div>
        </header>
        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer ? <footer className="border-t border-white/[0.07] bg-ink-850/70 px-5 py-3.5">{footer}</footer> : null}
      </aside>
    </div>,
    document.body,
  );
}
