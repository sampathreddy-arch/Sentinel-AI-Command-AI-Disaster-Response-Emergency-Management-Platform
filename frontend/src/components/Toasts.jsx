import { CheckCircle2, Info, TriangleAlert, X } from "lucide-react";
import { useApp } from "../lib/store";
import { cx } from "../lib/format";

const KIND = {
  success: { icon: CheckCircle2, ring: "border-ok-400/35", accent: "bg-ok-400", iconColor: "text-ok-300" },
  error: { icon: TriangleAlert, ring: "border-crit-400/40", accent: "bg-crit-400", iconColor: "text-crit-300" },
  warning: { icon: TriangleAlert, ring: "border-ember-400/40", accent: "bg-ember-400", iconColor: "text-ember-300" },
  info: { icon: Info, ring: "border-white/10", accent: "bg-sky-400", iconColor: "text-sky-300" },
};

export default function Toasts() {
  const { toasts, dismissToast } = useApp();
  if (!toasts.length) return null;
  return (
    <div className="pointer-events-none fixed bottom-4 left-4 z-[200] flex w-[min(380px,calc(100vw-2rem))] flex-col gap-2">
      {toasts.map((toast) => {
        const kind = KIND[toast.kind] || KIND.info;
        const Icon = kind.icon;
        return (
          <div
            key={toast.id}
            role="status"
            className={cx(
              "pointer-events-auto relative flex items-start gap-3 overflow-hidden rounded-xl border bg-ink-850/95 px-4 py-3 shadow-[0_20px_50px_-12px_rgba(0,0,0,0.8)] backdrop-blur-xl animate-[fade-up_0.25s_cubic-bezier(0.16,1,0.3,1)_both]",
              kind.ring,
            )}
          >
            <span className={cx("absolute inset-y-0 left-0 w-[3px]", kind.accent)} />
            <Icon size={17} className={cx("mt-0.5 shrink-0", kind.iconColor)} />
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-semibold text-mist-50">{toast.title}</p>
              {toast.message ? <p className="mt-0.5 text-xs leading-relaxed text-mist-400">{toast.message}</p> : null}
            </div>
            <button type="button" onClick={() => dismissToast(toast.id)} className="rounded p-0.5 text-mist-500 hover:bg-white/5 hover:text-white" aria-label="Dismiss notification">
              <X size={14} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
