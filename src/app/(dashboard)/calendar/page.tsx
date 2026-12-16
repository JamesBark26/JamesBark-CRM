"use client";

// Calendario de citas: vista semanal, filtro por asesor y acciones rápidas.

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, Link2, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface Appt {
  id: string;
  starts_at: string;
  ends_at: string;
  status: string;
  source: string;
  conversation_id: string | null;
  assigned_user: string | null;
  customer_name: string | null;
  customer_phone: string | null;
  notes: string | null;
  type?: { name?: string; color?: string } | null;
  contact?: { name?: string; phone?: string } | null;
}
interface Member { user_id: string; full_name: string | null; email: string }

const STATUS: Record<string, { label: string; cls: string }> = {
  confirmed: { label: "Confirmada", cls: "bg-blue-500/15 text-blue-700" },
  done: { label: "Realizada", cls: "bg-green-500/15 text-green-700" },
  no_show: { label: "No asistió", cls: "bg-amber-500/15 text-amber-700" },
  cancelled: { label: "Cancelada", cls: "bg-red-500/15 text-red-600 line-through" },
};

function ymd(d: Date, tz: string) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(d);
}
function addDays(day: string, n: number) {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
function mondayOf(day: string) {
  const [y, m, d] = day.split("-").map(Number);
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return addDays(day, -((wd + 6) % 7));
}

export default function CalendarPage() {
  const router = useRouter();
  const [tz, setTz] = useState("America/Guatemala");
  const [slug, setSlug] = useState<string | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [week, setWeek] = useState(() => mondayOf(ymd(new Date(), "America/Guatemala")));
  const [appts, setAppts] = useState<Appt[] | null>(null);
  const [agent, setAgent] = useState("");
  const [showCancelled, setShowCancelled] = useState(false);
  const [selected, setSelected] = useState<Appt | null>(null);

  useEffect(() => {
    void fetch("/api/appointments/settings")
      .then((r) => r.json())
      .then((j) => {
        if (j.settings?.timezone) setTz(j.settings.timezone);
        setSlug(j.settings?.public_enabled ? j.settings.slug : null);
        setMembers(j.members ?? []);
      })
      .catch(() => {});
  }, []);

  const load = useCallback(async () => {
    setAppts(null);
    // Rango amplio (±1 día) para cubrir la zona horaria; se agrupa por día local.
    const from = new Date(`${addDays(week, -1)}T00:00:00Z`).toISOString();
    const to = new Date(`${addDays(week, 8)}T00:00:00Z`).toISOString();
    const r = await fetch(`/api/appointments?from=${from}&to=${to}`);
    const j = await r.json().catch(() => ({}));
    setAppts(r.ok ? j.appointments ?? [] : []);
  }, [week]);

  useEffect(() => {
    void load();
  }, [load]);

  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(week, i)), [week]);
  const today = ymd(new Date(), tz);

  const byDay = useMemo(() => {
    const m = new Map<string, Appt[]>(days.map((d) => [d, []]));
    for (const a of appts ?? []) {
      if (!showCancelled && a.status === "cancelled") continue;
      if (agent && a.assigned_user !== agent) continue;
      const d = ymd(new Date(a.starts_at), tz);
      m.get(d)?.push(a);
    }
    return m;
  }, [appts, days, tz, agent, showCancelled]);

  const time = (iso: string) => new Date(iso).toLocaleTimeString("es-GT", { timeZone: tz, hour: "numeric", minute: "2-digit" });
  const memberName = (id: string | null) => {
    const m = members.find((x) => x.user_id === id);
    return m ? m.full_name || m.email : "Sin asignar";
  };

  const setStatus = async (a: Appt, status: string) => {
    const r = await fetch(`/api/appointments/${a.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    if (!r.ok) return toast.error("No se pudo actualizar");
    toast.success("Cita actualizada");
    setSelected(null);
    void load();
  };

  const copyLink = async () => {
    if (!slug) return;
    const url = `${window.location.origin}/reservar/${slug}`;
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Link de reservas copiado");
    } catch {
      toast.message(url);
    }
  };

  const label = (d: string) => {
    const [y, m, dd] = d.split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1, dd));
    return {
      wd: dt.toLocaleDateString("es-GT", { weekday: "short", timeZone: "UTC" }),
      n: dd,
    };
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b px-4 py-3">
        <h1 className="mr-2 text-lg font-bold">Calendario de citas</h1>
        <Button variant="outline" size="icon" onClick={() => setWeek(addDays(week, -7))} aria-label="Semana anterior">
          <ChevronLeft className="h-4 w-4" />
        </Button>
        <Button variant="outline" size="sm" onClick={() => setWeek(mondayOf(today))}>Hoy</Button>
        <Button variant="outline" size="icon" onClick={() => setWeek(addDays(week, 7))} aria-label="Semana siguiente">
          <ChevronRight className="h-4 w-4" />
        </Button>
        <span className="text-sm text-muted-foreground">
          {new Date(`${week}T12:00:00Z`).toLocaleDateString("es-GT", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}
        </span>
        <select value={agent} onChange={(e) => setAgent(e.target.value)} className="ml-auto h-9 rounded-md border bg-background px-2 text-sm">
          <option value="">Todos los asesores</option>
          {members.map((m) => (
            <option key={m.user_id} value={m.user_id}>{m.full_name || m.email}</option>
          ))}
        </select>
        <label className="flex items-center gap-1.5 text-xs">
          <input type="checkbox" checked={showCancelled} onChange={(e) => setShowCancelled(e.target.checked)} />
          Ver canceladas
        </label>
        {slug && (
          <Button size="sm" onClick={() => void copyLink()}>
            <Link2 className="mr-1 h-4 w-4" /> Copiar link de reservas
          </Button>
        )}
      </div>

      {appts === null ? (
        <div className="flex flex-1 items-center justify-center">
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        </div>
      ) : (
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-2 overflow-auto p-3 md:grid-cols-7">
          {days.map((d) => {
            const l = label(d);
            const list = byDay.get(d) ?? [];
            return (
              <div key={d} className={cn("flex min-h-40 flex-col rounded-xl border bg-muted/30", d === today && "border-primary")}>
                <div className="flex items-baseline gap-1.5 border-b px-3 py-2">
                  <span className="text-xs uppercase text-muted-foreground">{l.wd}</span>
                  <span className={cn("text-lg font-bold", d === today && "text-primary")}>{l.n}</span>
                  <span className="ml-auto text-xs text-muted-foreground">{list.length || ""}</span>
                </div>
                <div className="flex-1 space-y-1.5 p-2">
                  {list.map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => setSelected(a)}
                      className="w-full rounded-md border-l-4 bg-background p-2 text-left text-xs shadow-sm hover:shadow"
                      style={{ borderLeftColor: a.type?.color ?? "#6366f1" }}
                    >
                      <p className="font-semibold">{time(a.starts_at)} · {a.type?.name ?? "Cita"}</p>
                      <p className="truncate">{a.customer_name || a.contact?.name || a.customer_phone || "Cliente"}</p>
                      <span className={cn("mt-0.5 inline-block rounded px-1 text-[10px]", STATUS[a.status]?.cls)}>
                        {STATUS[a.status]?.label}
                        {a.source === "link" ? " · por link" : ""}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {selected && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setSelected(null)}>
          <div className="w-full max-w-sm space-y-3 rounded-xl bg-background p-4 text-sm shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div>
              <p className="text-base font-bold">{selected.type?.name ?? "Cita"}</p>
              <p className="text-muted-foreground">
                {new Date(selected.starts_at).toLocaleString("es-GT", { timeZone: tz, dateStyle: "full", timeStyle: "short" })}
              </p>
            </div>
            <div className="space-y-1">
              <p><b>Cliente:</b> {selected.customer_name || selected.contact?.name || "—"}</p>
              <p><b>Teléfono:</b> {selected.customer_phone || selected.contact?.phone || "—"}</p>
              <p><b>Asesor:</b> {memberName(selected.assigned_user)}</p>
              <p><b>Estado:</b> {STATUS[selected.status]?.label}</p>
              {selected.notes && <p><b>Notas:</b> {selected.notes}</p>}
            </div>
            <div className="flex flex-wrap gap-2">
              {selected.conversation_id && (
                <Button size="sm" variant="outline" onClick={() => router.push(`/inbox?c=${selected.conversation_id}`)}>Abrir chat</Button>
              )}
              {selected.status === "confirmed" && (
                <>
                  <Button size="sm" variant="outline" onClick={() => void setStatus(selected, "done")}>Realizada</Button>
                  <Button size="sm" variant="outline" onClick={() => void setStatus(selected, "no_show")}>No asistió</Button>
                  <Button size="sm" variant="destructive" onClick={() => void setStatus(selected, "cancelled")}>Cancelar</Button>
                </>
              )}
              {selected.status !== "confirmed" && (
                <Button size="sm" variant="outline" onClick={() => void setStatus(selected, "confirmed")}>Volver a confirmar</Button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
