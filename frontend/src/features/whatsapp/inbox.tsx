import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle, ArrowLeft, Check, CheckCheck, CheckCircle2, Clock, FileText, Inbox as InboxIcon, Lock, MessageCircle,
  MessageSquarePlus, PanelRightClose, PanelRightOpen, RotateCcw, Search, Send, ShieldCheck, ShieldOff, UserCheck, UserMinus,
} from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/Button";
import { ErrorBoundary } from "@/components/ui/ErrorBoundary";
import { Input, Select, Textarea } from "@/components/ui/Form";
import { Modal } from "@/components/ui/Modal";
import { EmptyState, InlineAlert, LoadingState, errorMessage } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { useSession } from "@/features/auth/session";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { formatCurrency, formatDate } from "@/lib/format";

import { WhatsAppBubble, fillSample, useBannerUrl, useTemplates } from "./templates";

export interface Conversation {
  id: string;
  phone: string;
  name: string;
  customer: string | null;
  customer_name: string;
  status: "open" | "resolved";
  assigned_to: string | null;
  assigned_name: string;
  last_message_at: string | null;
  last_message_preview: string;
  last_inbound_at: string | null;
  unread_count: number;
  window_open: boolean;
  window_ends_at: string | null;
  last_direction: "" | "in" | "out";
  last_status: string;
  last_kind: string;
}
interface ChatMessage {
  id: number;
  direction: "in" | "out";
  kind: string;
  body: string;
  status: "received" | "sent" | "delivered" | "read" | "failed";
  error: string;
  sent_by: string;
  created_at: string;
}
interface Profile {
  phone: string;
  name: string;
  messages: number;
  first_message_at: string | null;
  customer: null | {
    id: string;
    name: string;
    since: string;
    consent_whatsapp: boolean;
    balance: string;
    bills: number;
    total_spent: string;
    last_visit: string | null;
    email: string;
  };
}
type Filter = "open" | "unread" | "mine" | "resolved";

export function useInboxCounts() {
  const session = useSession();
  return useQuery({
    queryKey: session.key("whatsapp", "inbox", "counts"),
    queryFn: () => api<{ open: number; unread: number; mine: number }>("/whatsapp/conversations/counts/"),
    refetchInterval: 10_000,
  });
}

const title = (c: Pick<Conversation, "customer_name" | "name" | "phone">) => c.customer_name || c.name || c.phone;
const initials = (s: string) => {
  const parts = s.replace(/^\+/, "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  if (/^\d/.test(parts[0])) return parts[0].slice(-2);
  return (parts[0][0] + (parts[1]?.[0] ?? "")).toUpperCase();
};
// Avatar colours: identity only (the same person always gets the same colour), text stays readable on each.
const AVATARS = [
  "bg-emerald-100 text-emerald-800", "bg-sky-100 text-sky-800", "bg-amber-100 text-amber-800", "bg-rose-100 text-rose-800",
  "bg-violet-100 text-violet-800", "bg-teal-100 text-teal-800", "bg-orange-100 text-orange-800", "bg-indigo-100 text-indigo-800",
];
const avatarTone = (key: string) => AVATARS[[...key].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 7) % AVATARS.length];

function Avatar({ name, seed, size = "md", online }: { name: string; seed: string; size?: "sm" | "md" | "lg"; online?: boolean }) {
  return (
    <span className="relative inline-flex shrink-0">
      <span className={cn("grid place-items-center rounded-full font-semibold", avatarTone(seed),
        size === "sm" ? "size-8 text-xs" : size === "lg" ? "size-16 text-xl" : "size-11 text-sm")}>
        {initials(name)}
      </span>
      {online && <span className="absolute right-0 bottom-0 size-3 rounded-full border-2 border-white bg-[#25D366]" />}
    </span>
  );
}

const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
const listTime = (iso: string | null, lang: string) => {
  if (!iso) return "";
  const d = new Date(iso);
  const now = new Date();
  if (sameDay(d, now)) return d.toLocaleTimeString(lang, { hour: "numeric", minute: "2-digit" });
  const y = new Date(now);
  y.setDate(now.getDate() - 1);
  if (sameDay(d, y)) return new Intl.RelativeTimeFormat(lang, { numeric: "auto" }).format(-1, "day");
  return d.toLocaleDateString(lang, { day: "numeric", month: "short" });
};
const clock = (iso: string, lang: string) => new Date(iso).toLocaleTimeString(lang, { hour: "numeric", minute: "2-digit" });
const dayLabel = (iso: string, lang: string) => {
  const d = new Date(iso);
  const now = new Date();
  const y = new Date(now);
  y.setDate(now.getDate() - 1);
  const rel = new Intl.RelativeTimeFormat(lang, { numeric: "auto" });
  if (sameDay(d, now)) return rel.format(0, "day");
  if (sameDay(d, y)) return rel.format(-1, "day");
  return d.toLocaleDateString(lang, { weekday: "short", day: "numeric", month: "short", year: d.getFullYear() === now.getFullYear() ? undefined : "numeric" });
};
// WhatsApp-like wallpaper: soft dots on warm beige (pure CSS, no image to load).
const WALLPAPER = { backgroundColor: "#efeae2", backgroundImage: "radial-gradient(rgba(17,27,33,0.07) 1px, transparent 1.2px)", backgroundSize: "18px 18px" };

/** Interakt-style shared inbox: chats | conversation | customer details. */
export function InboxTab({ apiReady, onSetup }: { apiReady: boolean; onSetup: () => void }) {
  const { t, i18n } = useTranslation();
  const session = useSession();
  const [filter, setFilter] = useState<Filter>("open");
  const [search, setSearch] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [showProfile, setShowProfile] = useState(true);
  const counts = useInboxCounts();
  const query = filter === "unread" ? { unread: 1 } : filter === "mine" ? { mine: 1, status: "open" } : { status: filter };
  const list = useQuery({
    queryKey: session.key("whatsapp", "inbox", "list", filter, search),
    queryFn: () => api<{ results: Conversation[] }>("/whatsapp/conversations/", { query: { ...query, search, page_size: 100 } }),
    refetchInterval: 5_000,
  });
  const rows = list.data?.results ?? [];
  const current = rows.find((c) => c.id === openId) ?? null;

  if (!apiReady) {
    return (
      <div className="grid min-h-[28rem] place-items-center rounded-2xl border border-line bg-white p-6" style={WALLPAPER}>
        <div className="max-w-sm rounded-2xl bg-white p-6 text-center shadow-card">
          <span className="mx-auto mb-3 grid size-14 place-items-center rounded-full bg-[#25D366] text-white"><MessageCircle className="size-7" /></span>
          <EmptyState title={t("whatsapp.inbox.notConnected")} hint={t("whatsapp.inbox.notConnectedHint")} action={<Button onClick={onSetup}>{t("whatsapp.tabs.setup")}</Button>} />
        </div>
      </div>
    );
  }

  return (
    <div className={cn(
      "grid h-[calc(100dvh-14rem)] min-h-[34rem] overflow-hidden rounded-2xl border border-line bg-white shadow-card",
      "md:grid-cols-[22rem_1fr]", current && showProfile && "xl:grid-cols-[22rem_1fr_18rem]",
    )}>
      {/* ---------------- chats */}
      <aside className={cn("flex min-h-0 flex-col border-line md:border-r", openId && "hidden md:flex")}>
        <div className="space-y-3 border-b border-line px-4 pt-4 pb-3">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-ink">{t("whatsapp.inbox.chats")}</h2>
            <Button size="sm" className="rounded-full bg-[#25D366] hover:bg-[#1ebe5b] active:bg-[#1ebe5b]" icon={<MessageSquarePlus className="size-4" />} onClick={() => setStarting(true)}>
              {t("whatsapp.inbox.newChat")}
            </Button>
          </div>
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" />
            <Input className="rounded-full border-transparent bg-surface pl-9 focus:bg-white" value={search} onChange={(e) => setSearch(e.target.value)}
              placeholder={t("whatsapp.inbox.search")} aria-label={t("whatsapp.inbox.search")} />
          </div>
          <div role="tablist" className="scrollbar-none -mx-1 flex gap-1 overflow-x-auto px-1">
            {(["open", "unread", "mine", "resolved"] as const).map((k) => {
              const n = k === "resolved" ? 0 : (counts.data?.[k] ?? 0);
              return (
                <button key={k} role="tab" type="button" aria-selected={filter === k} onClick={() => setFilter(k)}
                  className={cn("inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors",
                    filter === k ? "bg-[#e7f8ee] text-[#0b6b4f]" : "text-muted hover:bg-surface hover:text-ink")}>
                  {t(`whatsapp.inbox.filters.${k}`)}
                  {n > 0 && <span className={cn("rounded-full px-1.5 text-[10.5px] tabular", k === "unread" ? "bg-[#25D366] text-white" : "bg-surface text-muted")}>{n}</span>}
                </button>
              );
            })}
          </div>
        </div>
        <ul className="min-h-0 flex-1 overflow-y-auto py-1">
          {list.isPending && <li><LoadingState /></li>}
          {!list.isPending && rows.length === 0 && (
            <li className="flex flex-col items-center gap-2 px-6 py-12 text-center">
              <InboxIcon className="size-8 text-subtle" />
              <p className="text-[13px] text-muted">{search ? t("whatsapp.inbox.noMatch") : t("whatsapp.inbox.empty")}</p>
            </li>
          )}
          {rows.map((c) => (
            <li key={c.id} className="px-2">
              <ChatRow c={c} active={openId === c.id} lang={i18n.language} onClick={() => setOpenId(c.id)} />
            </li>
          ))}
        </ul>
      </aside>

      {/* ---------------- conversation */}
      <section className={cn("min-h-0 min-w-0", !openId && "hidden md:block")}>
        {current ? (
          <ErrorBoundary resetKey={current.id}>
            <ChatPane key={current.id} conv={current} onBack={() => setOpenId(null)} profileOpen={showProfile} onToggleProfile={() => setShowProfile((v) => !v)} />
          </ErrorBoundary>
        ) : openId ? (
          <LoadingState />
        ) : (
          <Welcome counts={counts.data} onNew={() => setStarting(true)} />
        )}
      </section>

      {/* ---------------- customer details */}
      {current && showProfile && (
        <aside className="hidden min-h-0 overflow-y-auto border-l border-line xl:block">
          <ProfilePanel conv={current} />
        </aside>
      )}
      {starting && <NewChatModal onClose={() => setStarting(false)} onStarted={(c) => { setStarting(false); setFilter("open"); setSearch(""); setOpenId(c.id); }} />}
    </div>
  );
}

function ChatRow({ c, active, lang, onClick }: { c: Conversation; active: boolean; lang: string; onClick: () => void }) {
  const { t } = useTranslation();
  const unread = c.unread_count > 0;
  return (
    <button type="button" onClick={onClick} aria-current={active || undefined}
      className={cn("relative flex w-full gap-3 rounded-xl px-2.5 py-2.5 text-left transition-colors",
        active ? "bg-[#f0faf4]" : "hover:bg-surface")}>
      {active && <span className="absolute top-2 bottom-2 left-0 w-[3px] rounded-full bg-[#25D366]" />}
      <Avatar name={title(c)} seed={c.phone} online={c.window_open} />
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-2">
          <span className={cn("truncate text-[14px] text-ink", unread ? "font-bold" : "font-semibold")}>{title(c)}</span>
          <span className={cn("shrink-0 text-[11px]", unread ? "font-semibold text-[#1aa851]" : "text-muted")}>{listTime(c.last_message_at, lang)}</span>
        </span>
        <span className="mt-0.5 flex items-center gap-1.5">
          {c.last_direction === "out" && <Ticks status={c.last_status as ChatMessage["status"]} small />}
          {c.last_kind === "template" && <FileText className="size-3.5 shrink-0 text-muted" aria-label={t("whatsapp.inbox.template")} />}
          <span className={cn("min-w-0 flex-1 truncate text-[12.5px]", unread ? "font-medium text-ink" : "text-muted")}>
            {c.last_message_preview.replace(/[*_]/g, "").replace(/\s+/g, " ")}
          </span>
          {unread && <span className="grid min-w-5 shrink-0 place-items-center rounded-full bg-[#25D366] px-1.5 text-[11px] font-bold text-white tabular">{c.unread_count}</span>}
          {!unread && c.assigned_name && (
            <span title={c.assigned_name} className="grid size-5 shrink-0 place-items-center rounded-full bg-surface text-[9px] font-bold text-muted ring-1 ring-line">{initials(c.assigned_name)}</span>
          )}
        </span>
      </span>
    </button>
  );
}

function Welcome({ counts, onNew }: { counts?: { open: number; unread: number; mine: number }; onNew: () => void }) {
  const { t } = useTranslation();
  const tips = [
    { icon: Clock, text: t("whatsapp.inbox.tip24h") },
    { icon: FileText, text: t("whatsapp.inbox.tipTemplate") },
    { icon: UserCheck, text: t("whatsapp.inbox.tipAssign") },
  ];
  return (
    <div className="grid h-full place-items-center p-6" style={WALLPAPER}>
      <div className="w-full max-w-md rounded-2xl bg-white/95 p-7 text-center shadow-card backdrop-blur">
        <span className="mx-auto grid size-16 place-items-center rounded-full bg-gradient-to-br from-[#25D366] to-[#128C7E] text-white shadow-[0_8px_20px_-8px_rgba(18,140,126,0.8)]">
          <MessageCircle className="size-8" strokeWidth={2.2} />
        </span>
        <h3 className="mt-4 text-lg font-bold text-ink">{t("whatsapp.inbox.welcomeTitle")}</h3>
        <p className="mt-1 text-[13px] text-muted">{t("whatsapp.inbox.pick")}</p>
        {counts && (
          <div className="mt-5 grid grid-cols-3 gap-2">
            {([["open", counts.open], ["unread", counts.unread], ["mine", counts.mine]] as const).map(([k, n]) => (
              <div key={k} className="rounded-xl bg-surface px-2 py-2.5">
                <p className="text-xl font-bold tabular text-ink">{n}</p>
                <p className="text-[11px] text-muted">{t(`whatsapp.inbox.filters.${k}`)}</p>
              </div>
            ))}
          </div>
        )}
        <ul className="mt-5 space-y-2.5 text-left">
          {tips.map(({ icon: Icon, text }) => (
            <li key={text} className="flex items-start gap-2.5 text-[12.5px] text-muted">
              <span className="mt-px grid size-6 shrink-0 place-items-center rounded-full bg-[#e7f8ee] text-[#0b6b4f]"><Icon className="size-3.5" /></span>
              {text}
            </li>
          ))}
        </ul>
        <Button className="mt-5 rounded-full" icon={<MessageSquarePlus className="size-4" />} onClick={onNew}>{t("whatsapp.inbox.newChat")}</Button>
      </div>
    </div>
  );
}

function ChatPane({ conv, onBack, profileOpen, onToggleProfile }: { conv: Conversation; onBack: () => void; profileOpen: boolean; onToggleProfile: () => void }) {
  const { t, i18n } = useTranslation();
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const [text, setText] = useState("");
  const [picking, setPicking] = useState(false);
  const bottom = useRef<HTMLDivElement>(null);
  const key = session.key("whatsapp", "inbox", "messages", conv.id);
  const msgs = useQuery({ queryKey: key, queryFn: () => api<ChatMessage[]>(`/whatsapp/conversations/${conv.id}/messages/`), refetchInterval: 4_000 });
  const refresh = () => qc.invalidateQueries({ queryKey: session.key("whatsapp", "inbox") });

  // Opening the chat marks it read.
  useEffect(() => {
    if (conv.unread_count > 0) void api(`/whatsapp/conversations/${conv.id}/read/`, { method: "POST" }).then(refresh);
  }, [conv.id, conv.unread_count]); // eslint-disable-line react-hooks/exhaustive-deps
  // Braces matter: newer browsers return a Promise from scrollIntoView, and React must not get it back as a cleanup.
  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "end" });
  }, [msgs.data?.length]);

  const reply = useMutation({
    mutationFn: () => api<ChatMessage>(`/whatsapp/conversations/${conv.id}/reply/`, { method: "POST", body: { text } }),
    onSuccess: async (m) => {
      if (m.status === "failed") toast.error(m.error);
      else setText("");
      await refresh();
    },
    onError: (e) => toast.error(errorMessage(e, t)),
  });
  const act = useMutation({
    mutationFn: (p: { path: string; body: object }) => api<Conversation>(`/whatsapp/conversations/${conv.id}/${p.path}/`, { method: "POST", body: p.body }),
    onSuccess: refresh,
    onError: (e) => toast.error(errorMessage(e, t)),
  });
  const mine = conv.assigned_to === session.me.user.id;
  const hoursLeft = conv.window_ends_at ? Math.max(0, Math.ceil((new Date(conv.window_ends_at).getTime() - Date.now()) / 3_600_000)) : 0;
  const send = () => text.trim() && !reply.isPending && reply.mutate();

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex items-center gap-3 border-b border-line bg-white px-3 py-2.5 sm:px-4">
        <button type="button" className="-ml-1 rounded-full p-1.5 hover:bg-surface md:hidden" onClick={onBack} aria-label={t("common.back")}><ArrowLeft className="size-5" /></button>
        <Avatar name={title(conv)} seed={conv.phone} online={conv.window_open} />
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold text-ink">{title(conv)}</p>
          <p className="flex items-center gap-1.5 truncate text-xs text-muted">
            <span className="tabular">{conv.phone}</span>
            {conv.assigned_name && <><span aria-hidden>·</span>{t("whatsapp.inbox.assignedTo", { name: conv.assigned_name })}</>}
          </p>
        </div>
        <span className={cn("hidden items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold lg:inline-flex",
          conv.window_open ? "bg-[#e7f8ee] text-[#0b6b4f]" : "bg-warning-50 text-warning-700")}>
          {conv.window_open ? <Clock className="size-3" /> : <Lock className="size-3" />}
          {conv.window_open ? t("whatsapp.inbox.windowChip", { count: hoursLeft }) : t("whatsapp.inbox.templateOnly")}
        </span>
        <IconBtn label={mine ? t("whatsapp.inbox.unassign") : t("whatsapp.inbox.assignMe")} busy={act.isPending && act.variables?.path === "assign"}
          onClick={() => act.mutate({ path: "assign", body: { me: !mine } })}>
          {mine ? <UserMinus className="size-4" /> : <UserCheck className="size-4" />}
        </IconBtn>
        <Button size="sm" variant={conv.status === "open" ? "secondary" : "ghost"} className="rounded-full"
          icon={conv.status === "open" ? <CheckCircle2 className="size-4 text-[#1aa851]" /> : <RotateCcw className="size-4" />}
          loading={act.isPending && act.variables?.path === "status"}
          onClick={() => act.mutate({ path: "status", body: { status: conv.status === "open" ? "resolved" : "open" } })}>
          <span className="hidden sm:inline">{conv.status === "open" ? t("whatsapp.inbox.resolve") : t("whatsapp.inbox.reopen")}</span>
        </Button>
        <span className="hidden xl:inline-flex">
          <IconBtn label={t("whatsapp.inbox.details")} onClick={onToggleProfile}>
            {profileOpen ? <PanelRightClose className="size-4" /> : <PanelRightOpen className="size-4" />}
          </IconBtn>
        </span>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-4 sm:px-8" style={WALLPAPER}>
        {msgs.isPending && <LoadingState />}
        {msgs.data?.length === 0 && (
          <p className="mx-auto mt-8 w-fit rounded-lg bg-white/90 px-3 py-1.5 text-center text-xs text-muted shadow-sm">{t("whatsapp.inbox.noMessages")}</p>
        )}
        <div className="space-y-1">
          {msgs.data?.map((m, i, all) => {
            const prev = all[i - 1];
            const newDay = !prev || !sameDay(new Date(prev.created_at), new Date(m.created_at));
            const grouped = !newDay && prev.direction === m.direction;
            const out = m.direction === "out";
            return (
              <div key={m.id}>
                {newDay && (
                  <div className="my-3 flex justify-center">
                    <span className="rounded-lg bg-white/95 px-3 py-1 text-[11px] font-semibold text-muted uppercase shadow-sm">{dayLabel(m.created_at, i18n.language)}</span>
                  </div>
                )}
                <div className={cn("flex", out ? "justify-end" : "justify-start", !grouped && "pt-1.5")}>
                  <div className={cn(
                    "relative max-w-[min(78%,34rem)] px-3 pt-1.5 pb-1 text-[13.5px] leading-relaxed text-ink shadow-[0_1px_0.5px_rgba(11,20,26,0.13)]",
                    out ? "bg-[#d9fdd3]" : "bg-white",
                    "rounded-xl", !grouped && (out ? "rounded-tr-[4px]" : "rounded-tl-[4px]"),
                  )}>
                    {m.kind === "template" && (
                      <p className="mb-1 flex items-center gap-1 text-[10.5px] font-semibold tracking-wide text-[#128C7E] uppercase"><FileText className="size-3" />{t("whatsapp.inbox.template")}</p>
                    )}
                    <p className="break-words whitespace-pre-wrap"><Formatted text={m.body} /></p>
                    <p className="mt-0.5 flex items-center justify-end gap-1 text-[10.5px] text-muted">
                      {out && m.sent_by && <span className="mr-1 max-w-32 truncate">{m.sent_by}</span>}
                      {clock(m.created_at, i18n.language)}
                      {out && <Ticks status={m.status} />}
                    </p>
                    {m.status === "failed" && <p className="mt-1 flex items-start gap-1 border-t border-danger-700/15 pt-1 text-[11px] text-danger-700"><AlertCircle className="mt-px size-3 shrink-0" />{m.error}</p>}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
        <div ref={bottom} />
      </div>

      <footer className="border-t border-line bg-[#f7f5f2] px-3 py-2.5 sm:px-4">
        {conv.window_open ? (
          <div className="flex items-end gap-2">
            <IconBtn label={t("whatsapp.inbox.sendTemplate")} onClick={() => setPicking(true)}><FileText className="size-5" /></IconBtn>
            <Textarea rows={1} className="max-h-36 min-h-11 flex-1 resize-none rounded-3xl border-transparent bg-white px-4 py-2.5 shadow-sm"
              value={text} placeholder={t("whatsapp.inbox.type")} aria-label={t("whatsapp.inbox.type")}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  send();
                }
              }} />
            <button type="button" onClick={send} disabled={!text.trim() || reply.isPending} aria-label={t("whatsapp.send")}
              className="grid size-11 shrink-0 place-items-center rounded-full bg-[#25D366] text-white shadow-sm transition-colors hover:bg-[#1ebe5b] disabled:bg-[#25D366]/40">
              <Send className="size-5" />
            </button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-3 rounded-xl bg-white px-3 py-2.5 shadow-sm">
            <Lock className="size-4 shrink-0 text-warning-700" />
            <p className="min-w-0 flex-1 text-xs text-muted">{t("whatsapp.inbox.windowClosed")}</p>
            <Button size="sm" className="rounded-full" icon={<FileText className="size-4" />} onClick={() => setPicking(true)}>{t("whatsapp.inbox.sendTemplate")}</Button>
          </div>
        )}
      </footer>
      {picking && <TemplatePicker conv={conv} onClose={() => setPicking(false)} onSent={() => { setPicking(false); void refresh(); }} />}
    </div>
  );
}

/** WhatsApp formatting: *bold* and _italic_. */
function Formatted({ text }: { text: string }) {
  const parts = text.split(/(\*[^*\n]+\*|_[^_\n]+_)/g);
  return (
    <>
      {parts.map((p, i) =>
        /^\*[^*]+\*$/.test(p) ? <strong key={i}>{p.slice(1, -1)}</strong> : /^_[^_]+_$/.test(p) ? <em key={i} className="text-muted">{p.slice(1, -1)}</em> : p,
      )}
    </>
  );
}

function IconBtn({ label, onClick, busy, children }: { label: string; onClick: () => void; busy?: boolean; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} disabled={busy} aria-label={label} title={label}
      className="grid size-9 shrink-0 place-items-center rounded-full text-muted transition-colors hover:bg-surface hover:text-ink disabled:opacity-50">
      {children}
    </button>
  );
}

function Ticks({ status, small }: { status: ChatMessage["status"]; small?: boolean }) {
  const cls = small ? "size-3.5 shrink-0" : "size-3.5";
  if (status === "failed") return <AlertCircle className={cn(cls, "text-danger-700")} />;
  if (status === "read") return <CheckCheck className={cn(cls, "text-[#34B7F1]")} />;
  if (status === "delivered") return <CheckCheck className={cn(cls, "text-muted")} />;
  return <Check className={cn(cls, "text-muted")} />;
}

function ProfilePanel({ conv }: { conv: Conversation }) {
  const { t, i18n } = useTranslation();
  const session = useSession();
  const q = useQuery({ queryKey: session.key("whatsapp", "inbox", "profile", conv.id), queryFn: () => api<Profile>(`/whatsapp/conversations/${conv.id}/profile/`) });
  const p = q.data;
  const c = p?.customer;
  const due = c ? Number(c.balance) : 0;
  return (
    <div className="space-y-5 p-5">
      <div className="flex flex-col items-center text-center">
        <Avatar name={title(conv)} seed={conv.phone} size="lg" />
        <p className="mt-3 font-semibold text-ink">{title(conv)}</p>
        <p className="text-xs text-muted tabular">{conv.phone}</p>
        {c ? (
          <span className={cn("mt-2 inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold",
            c.consent_whatsapp ? "bg-[#e7f8ee] text-[#0b6b4f]" : "bg-surface text-muted")}>
            {c.consent_whatsapp ? <ShieldCheck className="size-3" /> : <ShieldOff className="size-3" />}
            {c.consent_whatsapp ? t("whatsapp.inbox.optedIn") : t("whatsapp.inbox.notOptedIn")}
          </span>
        ) : (
          q.data && <span className="mt-2 rounded-full bg-surface px-2.5 py-0.5 text-[11px] font-semibold text-muted">{t("whatsapp.inbox.notCustomer")}</span>
        )}
      </div>
      {q.isPending && <LoadingState />}
      {c && (
        <div className="grid grid-cols-2 gap-2">
          <Fact label={t("whatsapp.inbox.due")} value={formatCurrency(c.balance, i18n.language)} tone={due > 0 ? "danger" : undefined} />
          <Fact label={t("whatsapp.inbox.spent")} value={formatCurrency(c.total_spent, i18n.language)} />
          <Fact label={t("whatsapp.inbox.bills")} value={String(c.bills)} />
          <Fact label={t("whatsapp.inbox.lastVisit")} value={c.last_visit ? formatDate(c.last_visit, i18n.language) : "—"} />
        </div>
      )}
      {p && (
        <dl className="space-y-2 border-t border-line pt-4 text-[12.5px]">
          {c && <Row label={t("whatsapp.inbox.customerSince")} value={formatDate(c.since, i18n.language)} />}
          <Row label={t("whatsapp.inbox.messages")} value={String(p.messages)} />
          {p.first_message_at && <Row label={t("whatsapp.inbox.firstChat")} value={formatDate(p.first_message_at, i18n.language)} />}
          <Row label={t("common.status")} value={conv.status === "open" ? t("whatsapp.inbox.filters.open") : t("whatsapp.inbox.filters.resolved")} />
          {conv.assigned_name && <Row label={t("whatsapp.inbox.assigned")} value={conv.assigned_name} />}
        </dl>
      )}
    </div>
  );
}

function Fact({ label, value, tone }: { label: string; value: string; tone?: "danger" }) {
  return (
    <div className="rounded-xl bg-surface px-3 py-2.5">
      <p className="text-[11px] text-muted">{label}</p>
      <p className={cn("truncate text-sm font-semibold tabular", tone === "danger" ? "text-danger-700" : "text-ink")}>{value}</p>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-muted">{label}</dt>
      <dd className="truncate font-medium text-ink">{value}</dd>
    </div>
  );
}

function TemplatePicker({ conv, onClose, onSent }: { conv: Conversation; onClose: () => void; onSent: () => void }) {
  const { t } = useTranslation();
  const session = useSession();
  const toast = useToast();
  const tpls = useTemplates();
  const approved = (tpls.data ?? []).filter((x) => x.meta_status === "APPROVED" && x.template_name && !x.template_name.startsWith("bill_receipt"));
  const [id, setId] = useState("");
  const tpl = approved.find((x) => x.id === id);
  const banner = useBannerUrl(tpl);
  const send = useMutation({
    mutationFn: () => api<ChatMessage>(`/whatsapp/conversations/${conv.id}/template/`, { method: "POST", body: { template: id } }),
    onSuccess: (m) => {
      if (m.status === "failed") toast.error(m.error);
      onSent();
    },
    onError: (e) => toast.error(errorMessage(e, t)),
  });
  const samples = { name: title(conv), shop: session.membership?.organization.name ?? "", due: "…", phone: conv.phone };
  return (
    <Modal open onClose={onClose} title={t("whatsapp.inbox.sendTemplate")}
      footer={<><Button variant="secondary" onClick={onClose}>{t("common.cancel")}</Button><Button icon={<Send className="size-4" />} loading={send.isPending} disabled={!tpl} onClick={() => send.mutate()}>{t("whatsapp.send")}</Button></>}>
      <div className="space-y-3">
        {approved.length === 0 && !tpls.isPending ? (
          <InlineAlert tone="warning">{t("whatsapp.noApprovedTemplates")}</InlineAlert>
        ) : (
          <Select value={id} onChange={(e) => setId(e.target.value)} aria-label={t("whatsapp.approvedTemplate")}>
            <option value="">{t("whatsapp.pickTemplate")}</option>
            {approved.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </Select>
        )}
        {tpl && <WhatsAppBubble header={tpl.header_type === "TEXT" ? tpl.header_text : undefined} banner={banner} body={fillSample(tpl.message, tpl.variables, samples)} footer={tpl.footer} buttons={tpl.buttons} />}
      </div>
    </Modal>
  );
}

function NewChatModal({ onClose, onStarted }: { onClose: () => void; onStarted: (c: Conversation) => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [phone, setPhone] = useState("");
  const start = useMutation({
    mutationFn: () => api<Conversation>("/whatsapp/conversations/start/", { method: "POST", body: { phone } }),
    onSuccess: onStarted,
    onError: (e) => toast.error(errorMessage(e, t)),
  });
  return (
    <Modal open onClose={onClose} size="sm" title={t("whatsapp.inbox.newChat")} description={t("whatsapp.inbox.newChatHelp")}
      footer={<><Button variant="secondary" onClick={onClose}>{t("common.cancel")}</Button><Button loading={start.isPending} disabled={phone.replace(/\D/g, "").length < 10} onClick={() => start.mutate()}>{t("whatsapp.inbox.startChat")}</Button></>}>
      <Input type="tel" autoFocus value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="98765 43210" aria-label={t("whatsapp.testTo")} />
      <p className="mt-2 flex items-start gap-1.5 text-xs text-muted"><Lock className="mt-px size-3.5 shrink-0" />{t("whatsapp.inbox.windowClosed")}</p>
    </Modal>
  );
}
