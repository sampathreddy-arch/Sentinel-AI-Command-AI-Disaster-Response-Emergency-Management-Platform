import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  ArrowUp, BookOpen, Bot, ChevronRight, CircleGauge, RotateCcw, Sparkles, User, Zap,
} from "lucide-react";
import { useApp } from "../lib/store";
import { cx, titleCase } from "../lib/format";
import { Drawer, Spinner } from "./ui";

let msgSeq = 0;
const nextId = () => `m-${++msgSeq}`;

function buildGreeting(state) {
  const top = state?.zones?.[0];
  const scenario = state?.scenario;
  const lines = [
    `**Sentinel Copilot online.** I answer from the live operational picture, the hazard-aware route planner and the SOP knowledge base — no guessing.`,
    scenario
      ? `Right now: **${scenario.name}** · ${state.kpis.severe_zones} severe wards · ${state.kpis.active_incidents} active incidents${top ? ` · highest risk **${top.name} (${Math.round(top.risk_score)}/100)**` : ""}.`
      : null,
    `Ask me to explain a risk score, compare wards, plan an evacuation, triage an incident, or find constrained resources.`,
  ];
  return lines.filter(Boolean).join("\n\n");
}

function defaultPrompts(state) {
  const top = state?.zones?.[0];
  if (!top) return ["Summarise the current situation"];
  const prompts = [
    "Summarise the current situation",
    `Why is ${top.name} rated ${top.risk_label.toLowerCase()}?`,
    `Plan an evacuation for ${top.name}`,
    "What resources are most constrained?",
  ];
  const p1 = state?.incidents?.find((i) => i.priority_tier === "P1" && i.status !== "resolved");
  if (p1) prompts.push(`Brief me on ${p1.id}`);
  return prompts;
}

function AssistantMeta({ meta }) {
  if (!meta) return null;
  const isLlm = meta.mode === "llm";
  return (
    <div className="mt-3 space-y-2.5 border-t border-white/[0.06] pt-2.5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[10px] uppercase tracking-[0.12em] text-mist-500">
        <span className={cx("inline-flex items-center gap-1 rounded px-1.5 py-0.5", isLlm ? "bg-ok-400/10 text-ok-300" : "bg-ember-500/10 text-ember-300")}>
          <Zap size={10} /> {isLlm ? "LLM narrative" : "Local reasoning"}
        </span>
        <span className="inline-flex items-center gap-1">
          <CircleGauge size={10} /> {meta.intent?.replace("_", " ")} · {Math.round((meta.confidence || 0) * 100)}%
        </span>
        <span>{meta.latency_ms} ms</span>
      </div>
      {meta.citations?.length ? (
        <div className="flex items-start gap-1.5 text-[11px] leading-relaxed text-mist-400">
          <BookOpen size={12} className="mt-0.5 shrink-0 text-mist-500" />
          <span>{meta.citations.join(" · ")}</span>
        </div>
      ) : null}
      {meta.sources?.length ? (
        <details className="group">
          <summary className="cursor-pointer list-none font-mono text-[10px] uppercase tracking-[0.14em] text-mist-500 hover:text-mist-300">
            Retrieved SOPs ({meta.sources.length}) <ChevronRight size={10} className="inline transition-transform group-open:rotate-90" />
          </summary>
          <div className="mt-2 space-y-1.5">
            {meta.sources.map((src) => (
              <div key={src.id} className="rounded-lg border border-white/[0.06] bg-white/[0.025] px-2.5 py-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-[11.5px] font-semibold text-mist-200">{src.title}</span>
                  <span className="shrink-0 font-mono text-[9.5px] text-ember-400/80">{src.id}</span>
                </div>
                <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-mist-500">{src.excerpt}</p>
              </div>
            ))}
          </div>
        </details>
      ) : null}
    </div>
  );
}

export default function CopilotDrawer() {
  const { copilotOpen, setCopilotOpen, copilotSeed, state, sendChat } = useApp();
  const navigate = useNavigate();
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const scrollRef = useRef(null);
  const inputRef = useRef(null);
  const seededRef = useRef(0);
  const lastSeedNonce = useRef(null);

  const greeting = useMemo(() => buildGreeting(state), [state?.scenario?.id, state?.scenario?.name, state?.kpis?.severe_zones, state?.kpis?.active_incidents]); // eslint-disable-line react-hooks/exhaustive-deps

  const startNewChat = useCallback(() => {
    setMessages([{ id: nextId(), role: "assistant", text: greeting, meta: null }]);
    setInput("");
    setSending(false);
  }, [greeting]);

  // Initialise conversation when first opened (or refresh empty conversation).
  useEffect(() => {
    if (copilotOpen && messages.length === 0) {
      setMessages([{ id: nextId(), role: "assistant", text: greeting, meta: null }]);
    }
  }, [copilotOpen, messages.length, greeting]);

  const send = useCallback(
    async (raw) => {
      const text = (raw ?? input).trim();
      if (!text || sending) return;
      setInput("");
      setSending(true);
      setMessages((prev) => [...prev, { id: nextId(), role: "user", text }]);
      try {
        const res = await sendChat(text);
        setMessages((prev) => [...prev, { id: nextId(), role: "assistant", text: res.answer, meta: res }]);
      } catch (err) {
        setMessages((prev) => [
          ...prev,
          {
            id: nextId(),
            role: "assistant",
            text: `I could not complete that request: **${err.message}**. Check that the backend is running, then try again.`,
            meta: null,
            error: true,
          },
        ]);
      } finally {
        setSending(false);
      }
    },
    [input, sending, sendChat],
  );

  // Auto-ask a question handed over from another screen (e.g. "Ask Copilot" buttons).
  useEffect(() => {
    if (!copilotOpen || !copilotSeed) return;
    if (lastSeedNonce.current === copilotSeed.nonce) return;
    lastSeedNonce.current = copilotSeed.nonce;
    if (!messages.length) {
      setMessages([{ id: nextId(), role: "assistant", text: greeting, meta: null }]);
    }
    send(copilotSeed.text);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [copilotOpen, copilotSeed]);

  useEffect(() => {
    if (copilotOpen) {
      seededRef.current += 1;
      const t = setTimeout(() => inputRef.current?.focus(), 260);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [copilotOpen]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
    }
  }, [messages, sending]);

  const lastAssistant = [...messages].reverse().find((m) => m.role === "assistant" && m.meta);
  const chips = lastAssistant?.meta?.suggestions?.length ? lastAssistant.meta.suggestions : messages.length <= 1 ? defaultPrompts(state) : [];

  const handleAction = (route) => {
    setCopilotOpen(false);
    navigate(route);
  };

  return (
    <Drawer
      open={copilotOpen}
      onClose={() => setCopilotOpen(false)}
      title="Sentinel Copilot"
      subtitle={<span className="flex items-center gap-2">Grounded in live state · {state?.model_info?.corpus?.documents ?? 11} SOPs · BM25 retrieval</span>}
      icon={Sparkles}
      width="max-w-[500px]"
      headerExtra={
        <button type="button" onClick={startNewChat} className="btn-ghost btn-sm" title="Start a new conversation">
          <RotateCcw size={13} /> New chat
        </button>
      }
      footer={
        <div className="space-y-2.5">
          {chips.length ? (
            <div className="flex flex-wrap gap-1.5">
              {chips.slice(0, 4).map((chip) => (
                <button
                  key={chip}
                  type="button"
                  disabled={sending}
                  onClick={() => send(chip)}
                  className="rounded-full border border-white/[0.08] bg-white/[0.03] px-2.5 py-1 text-[11px] font-medium text-mist-300 transition-colors hover:border-ember-500/40 hover:text-white disabled:opacity-50"
                >
                  {chip}
                </button>
              ))}
            </div>
          ) : null}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              send();
            }}
            className="flex items-end gap-2 rounded-xl border border-white/10 bg-ink-850 px-3 py-2 transition-colors focus-within:border-ember-500/50"
          >
            <textarea
              ref={inputRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  send();
                }
              }}
              rows={1}
              placeholder="Ask about risk, incidents, resources or evacuation…"
              className="max-h-28 min-h-[24px] flex-1 resize-none bg-transparent py-1 text-[13px] text-mist-100 placeholder:text-mist-600 focus:outline-none"
            />
            <button
              type="submit"
              disabled={!input.trim() || sending}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-ember-300 to-ember-600 text-ink-950 transition-opacity disabled:opacity-35"
              aria-label="Send message"
            >
              {sending ? <Spinner size={14} /> : <ArrowUp size={16} strokeWidth={2.6} />}
            </button>
          </form>
          <p className="text-center font-mono text-[9.5px] uppercase tracking-[0.14em] text-mist-600">
            Answers are grounded in live model output · verify life-safety decisions
          </p>
        </div>
      }
    >
      <div ref={scrollRef} className="space-y-4">
        {messages.map((msg) =>
          msg.role === "user" ? (
            <div key={msg.id} className="flex justify-end gap-2.5">
              <div className="max-w-[85%] rounded-2xl rounded-br-md border border-ember-500/25 bg-ember-500/[0.12] px-3.5 py-2.5 text-[13px] leading-relaxed text-mist-50">
                {msg.text}
              </div>
              <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/[0.05] text-mist-300">
                <User size={13} />
              </span>
            </div>
          ) : (
            <div key={msg.id} className="flex gap-2.5">
              <span className={cx(
                "mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border",
                msg.error ? "border-crit-500/30 bg-crit-500/10 text-crit-300" : "border-ember-500/25 bg-ember-500/10 text-ember-400",
              )}>
                <Bot size={14} />
              </span>
              <div className="min-w-0 flex-1 rounded-2xl rounded-tl-md border border-white/[0.07] bg-ink-850/90 px-4 py-3">
                <div className="md">
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>{msg.text}</ReactMarkdown>
                </div>
                <AssistantMeta meta={msg.meta} />
                {msg.meta?.actions?.length ? (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {msg.meta.actions.map((action) => (
                      <button
                        key={action.route + action.label}
                        type="button"
                        onClick={() => handleAction(action.route)}
                        className="btn-outline btn-sm"
                      >
                        {action.label} <ChevronRight size={12} />
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            </div>
          ),
        )}
        {sending ? (
          <div className="flex gap-2.5">
            <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-ember-500/25 bg-ember-500/10 text-ember-400">
              <Bot size={14} />
            </span>
            <div className="flex items-center gap-2.5 rounded-2xl rounded-tl-md border border-white/[0.07] bg-ink-850/90 px-4 py-3 text-xs text-mist-400">
              <span className="flex gap-1">
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-ember-400 [animation-delay:-0.25s]" />
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-ember-400 [animation-delay:-0.1s]" />
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-ember-400" />
              </span>
              Reasoning over live state & SOPs…
            </div>
          </div>
        ) : null}
      </div>
    </Drawer>
  );
}
