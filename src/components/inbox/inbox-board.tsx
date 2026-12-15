"use client";

// Vista "Embudo" de la bandeja: los chats como tarjetas en columnas por
// etapa del pipeline (estilo kanban). Arrastrar una tarjeta a otra
// columna mueve su etapa; tocarla abre el chat.

import { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2, Search, ShoppingCart } from "lucide-react";
import { toast } from "sonner";

import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { cn } from "@/lib/utils";
import type { Conversation } from "@/types";

interface Stage { id: string; name: string; position: number; color: string }
interface Pipeline { id: string; name: string; stages: Stage[] }
interface DealRow {
  id: string;
  stage_id: string;
  value: number;
  conversation_id: string | null;
  status: string | null;
  created_at: string;
}
interface Member { user_id: string; full_name: string | null; email: string }

const CHANNEL: Record<string, { label: string; letter: string; cls: string }> = {
  whatsapp: { label: "WhatsApp", letter: "W", cls: "bg-green-500" },
  messenger: { label: "Facebook", letter: "f", cls: "bg-blue-600" },
  instagram: { label: "Instagram", letter: "IG", cls: "bg-gradient-to-tr from-amber-400 via-pink-500 to-purple-600" },
};

const money = (n: number) =>
  `Q${Number(n || 0).toLocaleString("es-GT", { maximumFractionDigits: 2 })}`;

function initials(s?: string | null) {
  const parts = (s ?? "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  return ((parts[0][0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase();
}

function when(iso?: string | null) {
  if (!iso) return "";
  const d = new Date(iso);
  const now = new Date();
  const days = Math.floor((now.setHours(0, 0, 0, 0) - new Date(d).setHours(0, 0, 0, 0)) / 86_400_000);
  if (days <= 0) return d.toLocaleTimeString("es-GT", { hour: "numeric", minute: "2-digit" });
  if (days < 7) {
    const w = d.toLocaleDateString("es-GT", { weekday: "long" });
    return w.charAt(0).toUpperCase() + w.slice(1);
  }
  return d.toLocaleDateString("es-GT", { day: "2-digit", month: "2-digit", year: "numeric" });
}

const channelOf = (c: Conversation) =>
  ((c as unknown as { channel?: string }).channel ??
    (c.contact as unknown as { channel?: string } | undefined)?.channel ??
    "whatsapp") as string;

export function InboxBoard({
  conversations,
  onSelect,
}: {
  conversations: Conversation[];
  onSelect: (c: Conversation) => void;
}) {
  const supabase = useMemo(() => createClient(), []);
  const { accountId } = useAuth();
  const [pipelines, setPipelines] = useState<Pipeline[]>([]);
  const [pipelineId, setPipelineId] = useState<string | null>(null);
  const [deals, setDeals] = useState<DealRow[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [loading, setLoading] = useState(true);
  const [dragOver, setDragOver] = useState<string | null>(null);

  const [q, setQ] = useState("");
  const [fChannel, setFChannel] = useState("");
  const [fTag, setFTag] = useState("");
  const [fAgent, setFAgent] = useState("");
  const [fStatus, setFStatus] = useState("active");

  // Embudos, etapas, asesores y el embudo por defecto de la automatización.
  useEffect(() => {
    if (!accountId) return;
    void (async () => {
      const [{ data: pl }, { data: mem }, { data: cfg }] = await Promise.all([
        supabase
          .from("pipelines")
          .select("id, name, stages:pipeline_stages(id, name, position, color)")
          .eq("account_id", accountId)
          .order("created_at"),
        supabase.from("profiles").select("user_id, full_name, email").eq("account_id", accountId),
        supabase.from("sales_automation").select("pipeline_id").eq("account_id", accountId).maybeSingle(),
      ]);
      const list = ((pl ?? []) as Pipeline[]).map((p) => ({
        ...p,
        stages: [...(p.stages ?? [])].sort((a, b) => a.position - b.position),
      }));
      setPipelines(list);
      setMembers((mem ?? []) as Member[]);
      let saved: string | null = null;
      try {
        saved = localStorage.getItem("inbox-board-pipeline");
      } catch {
        /* noop */
      }
      const pick =
        list.find((p) => p.id === saved)?.id ??
        list.find((p) => p.id === cfg?.pipeline_id)?.id ??
        list[0]?.id ??
        null;
      setPipelineId(pick);
      if (!pick) setLoading(false);
    })();
  }, [supabase, accountId]);

  const loadDeals = useCallback(async () => {
    if (!pipelineId) return;
    const { data } = await supabase
      .from("deals")
      .select("id, stage_id, value, conversation_id, status, created_at")
      .eq("pipeline_id", pipelineId)
      .not("conversation_id", "is", null)
      .order("created_at", { ascending: false });
    setDeals((data ?? []) as DealRow[]);
    setLoading(false);
  }, [supabase, pipelineId]);

  useEffect(() => {
    void loadDeals();
    if (!pipelineId) return;
    // Refresca cuando cambian tarjetas (reglas automáticas u otros asesores).
    const ch = supabase
      .channel(`inbox-board-${pipelineId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "deals", filter: `pipeline_id=eq.${pipelineId}` },
        () => void loadDeals(),
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(ch);
    };
  }, [supabase, pipelineId, loadDeals]);

  const pipeline = pipelines.find((p) => p.id === pipelineId) ?? null;
  const stages = pipeline?.stages ?? [];

  // Tarjeta más reciente por chat.
  const dealByConv = useMemo(() => {
    const m = new Map<string, DealRow>();
    for (const d of deals) if (d.conversation_id && !m.has(d.conversation_id)) m.set(d.conversation_id, d);
    return m;
  }, [deals]);

  const allTags = useMemo(() => {
    const m = new Map<string, string>();
    for (const c of conversations) for (const t of c.contact?.tags ?? []) m.set(t.id, t.name);
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1], "es"));
  }, [conversations]);

  const memberName = useCallback(
    (uid?: string | null) => {
      const m = members.find((x) => x.user_id === uid);
      return m ? m.full_name || m.email : null;
    },
    [members],
  );

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return conversations.filter((c) => {
      if (fStatus === "active" && c.status === "closed") return false;
      if (fStatus && fStatus !== "active" && c.status !== fStatus) return false;
      if (fChannel && channelOf(c) !== fChannel) return false;
      if (fAgent === "none" && c.assigned_agent_id) return false;
      if (fAgent && fAgent !== "none" && c.assigned_agent_id !== fAgent) return false;
      if (fTag && !(c.contact?.tags ?? []).some((t) => t.id === fTag)) return false;
      if (needle) {
        const hay = `${c.contact?.name ?? ""} ${c.contact?.phone ?? ""} ${c.contact?.email ?? ""}`.toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    });
  }, [conversations, q, fChannel, fTag, fAgent, fStatus]);

  // Chats sin tarjeta en este embudo van a la primera columna.
  const columns = useMemo(() => {
    const by = new Map<string, Conversation[]>(stages.map((s) => [s.id, []]));
    for (const c of filtered) {
      const d = dealByConv.get(c.id);
      const sid = d && by.has(d.stage_id) ? d.stage_id : stages[0]?.id;
      if (sid) by.get(sid)!.push(c);
    }
    for (const list of by.values()) {
      list.sort((a, b) => (b.last_message_at ?? "").localeCompare(a.last_message_at ?? ""));
    }
    return by;
  }, [filtered, stages, dealByConv]);

  const moveTo = async (convId: string, stageId: string) => {
    if (!pipelineId) return;
    const current = dealByConv.get(convId);
    if (current?.stage_id === stageId) return;
    // Optimista.
    setDeals((prev) =>
      current
        ? prev.map((d) => (d.id === current.id ? { ...d, stage_id: stageId } : d))
        : [
            { id: `tmp-${convId}`, stage_id: stageId, value: 0, conversation_id: convId, status: "open", created_at: new Date().toISOString() },
            ...prev,
          ],
    );
    const res = await fetch("/api/sales/deal-stage", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ conversation_id: convId, pipeline_id: pipelineId, stage_id: stageId }),
    });
    if (!res.ok) {
      toast.error("No se pudo mover el chat");
    }
    void loadDeals();
  };

  if (!loading && !pipelines.length) {
    return (
      <div className="flex flex-1 items-center justify-center p-8 text-center text-sm text-muted-foreground">
        Crea un embudo con sus etapas en Pipelines para ver tus chats en columnas.
      </div>
    );
  }

  const selectCls = "h-8 rounded-full border bg-background px-3 text-xs";

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Barra superior: embudo + filtros + búsqueda */}
      <div className="flex flex-wrap items-center gap-2 border-b px-4 py-3">
        <select
          value={pipelineId ?? ""}
          onChange={(e) => {
            setPipelineId(e.target.value);
            setLoading(true);
            try {
              localStorage.setItem("inbox-board-pipeline", e.target.value);
            } catch {
              /* noop */
            }
          }}
          className="h-9 rounded-md border bg-background px-3 text-sm font-medium"
        >
          {pipelines.map((p) => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
        </select>

        <span className="ml-2 text-xs text-muted-foreground">Filtrar por:</span>
        <select value={fChannel} onChange={(e) => setFChannel(e.target.value)} className={selectCls}>
          <option value="">Conexiones</option>
          <option value="whatsapp">WhatsApp</option>
          <option value="messenger">Facebook</option>
          <option value="instagram">Instagram</option>
        </select>
        <select value={fTag} onChange={(e) => setFTag(e.target.value)} className={selectCls}>
          <option value="">Etiquetas</option>
          {allTags.map(([id, name]) => (
            <option key={id} value={id}>{name}</option>
          ))}
        </select>
        <select value={fAgent} onChange={(e) => setFAgent(e.target.value)} className={selectCls}>
          <option value="">Agentes</option>
          <option value="none">Sin asignar</option>
          {members.map((m) => (
            <option key={m.user_id} value={m.user_id}>{m.full_name || m.email}</option>
          ))}
        </select>
        <select value={fStatus} onChange={(e) => setFStatus(e.target.value)} className={selectCls}>
          <option value="active">Estado: activos</option>
          <option value="open">Abiertos</option>
          <option value="pending">Pendientes</option>
          <option value="closed">Cerrados</option>
          <option value="">Todos</option>
        </select>

        <div className="relative ml-auto w-full sm:w-72">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Buscar por nombre, teléfono o correo"
            className="h-9 w-full rounded-md border bg-background pl-9 pr-3 text-sm"
          />
        </div>
      </div>

      {/* Columnas */}
      {loading ? (
        <div className="flex flex-1 items-center justify-center">
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 gap-4 overflow-x-auto p-4">
          {stages.map((s) => {
            const list = columns.get(s.id) ?? [];
            const total = list.reduce((sum, c) => sum + Number(dealByConv.get(c.id)?.value ?? 0), 0);
            return (
              <div
                key={s.id}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(s.id);
                }}
                onDragLeave={() => setDragOver((v) => (v === s.id ? null : v))}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(null);
                  const id = e.dataTransfer.getData("text/conversation");
                  if (id) void moveTo(id, s.id);
                }}
                className={cn(
                  "flex h-full w-80 shrink-0 flex-col rounded-xl bg-muted/40",
                  dragOver === s.id && "ring-2 ring-primary",
                )}
              >
                <div className="border-b-[3px] px-3 pb-2 pt-3" style={{ borderColor: s.color || "#94a3b8" }}>
                  <p className="flex items-baseline gap-2 text-sm font-bold uppercase">
                    <span className="truncate">{s.name}</span>
                    <span className="font-medium text-muted-foreground">{list.length}</span>
                  </p>
                  <p className="flex items-center gap-1 text-xs text-muted-foreground">
                    Valor total de carritos <ShoppingCart className="h-3 w-3 text-primary" />
                    <span className="font-semibold text-primary">{money(total)}</span>
                  </p>
                </div>

                <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-2">
                  {list.map((c) => {
                    const ch = CHANNEL[channelOf(c)] ?? CHANNEL.whatsapp;
                    const name = c.contact?.name || c.contact?.phone || "Sin nombre";
                    const agent = memberName(c.assigned_agent_id);
                    const value = dealByConv.get(c.id)?.value ?? 0;
                    const avatar = c.contact?.avatar_url;
                    return (
                      <div
                        key={c.id}
                        draggable
                        onDragStart={(e) => {
                          e.dataTransfer.setData("text/conversation", c.id);
                          e.dataTransfer.effectAllowed = "move";
                        }}
                        onClick={() => onSelect(c)}
                        className="cursor-pointer rounded-lg border bg-background p-3 shadow-sm transition hover:shadow-md"
                      >
                        <div className="flex gap-3">
                          <div className="relative h-11 w-11 shrink-0">
                            {avatar ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={avatar} alt="" className="h-11 w-11 rounded-full object-cover" />
                            ) : (
                              <div className="flex h-11 w-11 items-center justify-center rounded-full bg-muted text-sm font-bold">
                                {initials(name)}
                              </div>
                            )}
                            <span
                              title={ch.label}
                              className={cn(
                                "absolute -bottom-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full px-0.5 text-[8px] font-bold text-white ring-2 ring-background",
                                ch.cls,
                              )}
                            >
                              {ch.letter}
                            </span>
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-start justify-between gap-2">
                              <p className="truncate text-sm font-semibold">{name}</p>
                              <span className="shrink-0 text-[11px] text-muted-foreground">{when(c.last_message_at)}</span>
                            </div>
                            <div className="flex items-center justify-between">
                              <span className="flex items-center gap-1 text-xs font-semibold text-primary">
                                <ShoppingCart className="h-3 w-3" /> {money(value)}
                              </span>
                              {c.unread_count > 0 && (
                                <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-green-500 px-1 text-[10px] font-bold text-white">
                                  {c.unread_count}
                                </span>
                              )}
                            </div>
                            <p className="mt-0.5 truncate text-xs text-muted-foreground">{c.last_message_text ?? ""}</p>
                          </div>
                        </div>
                        <div className="mt-2 flex items-center justify-between gap-2">
                          <div className="flex min-w-0 flex-wrap gap-1">
                            {(c.contact?.tags ?? []).slice(0, 2).map((t) => (
                              <span
                                key={t.id}
                                className="max-w-[8rem] truncate rounded-full border px-2 py-0.5 text-[10px] font-medium"
                                style={{ borderColor: t.color, color: t.color }}
                              >
                                {t.name}
                              </span>
                            ))}
                          </div>
                          {agent ? (
                            <span
                              title={agent}
                              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-[10px] font-bold text-primary-foreground"
                            >
                              {initials(agent)}
                            </span>
                          ) : (
                            <span className="shrink-0 text-[10px] text-muted-foreground">Sin asignar</span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                  {!list.length && (
                    <p className="py-6 text-center text-xs text-muted-foreground">Sin chats</p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
