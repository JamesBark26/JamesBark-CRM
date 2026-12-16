"use client";

// Panel para agendar una cita desde el chat y ver las citas del cliente.

import { useCallback, useEffect, useState } from "react";
import { CalendarPlus, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

interface ApptType { id: string; name: string; duration_min: number; color: string; active: boolean }
interface Appt {
  id: string;
  starts_at: string;
  status: string;
  type?: { name?: string; color?: string } | null;
}

const STATUS: Record<string, string> = {
  confirmed: "Confirmada",
  cancelled: "Cancelada",
  done: "Realizada",
  no_show: "No asistió",
};

function todayLocal() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Guatemala" }).format(new Date());
}

export function AppointmentPanel({
  open,
  onOpenChange,
  conversationId,
  onSendText,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  conversationId: string;
  onSendText: (text: string) => void;
}) {
  const [types, setTypes] = useState<ApptType[]>([]);
  const [tz, setTz] = useState("America/Guatemala");
  const [typeId, setTypeId] = useState("");
  const [day, setDay] = useState(todayLocal());
  const [slots, setSlots] = useState<string[] | null>(null);
  const [time, setTime] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [list, setList] = useState<Appt[]>([]);

  const loadList = useCallback(async () => {
    const r = await fetch(`/api/appointments?conversation_id=${conversationId}`);
    const j = await r.json().catch(() => ({}));
    if (r.ok) setList(j.appointments ?? []);
  }, [conversationId]);

  useEffect(() => {
    if (!open) return;
    void (async () => {
      const r = await fetch("/api/appointments/settings");
      const j = await r.json().catch(() => ({}));
      if (r.ok) {
        const act = (j.types ?? []).filter((t: ApptType) => t.active);
        setTypes(act);
        setTz(j.settings?.timezone ?? "America/Guatemala");
        setTypeId((cur) => cur || act[0]?.id || "");
      }
    })();
    void loadList();
  }, [open, loadList]);

  useEffect(() => {
    if (!open || !typeId || !day) return;
    setSlots(null);
    setTime("");
    void fetch(`/api/appointments/slots?type_id=${typeId}&day=${day}`)
      .then((r) => r.json())
      .then((j) => setSlots(j.slots ?? []))
      .catch(() => setSlots([]));
  }, [open, typeId, day]);

  const save = async () => {
    if (!typeId || !time) return;
    setSaving(true);
    try {
      const r = await fetch("/api/appointments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type_id: typeId, day, time, notes: notes || null, conversation_id: conversationId }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? "No se pudo agendar");
      onSendText(j.message);
      toast.success("Cita agendada y confirmación enviada");
      setNotes("");
      setTime("");
      void loadList();
      setSlots((s) => s?.filter((x) => x !== time) ?? null);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error");
    } finally {
      setSaving(false);
    }
  };

  const setStatus = async (id: string, status: string) => {
    const r = await fetch(`/api/appointments/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    if (r.ok) {
      toast.success("Cita actualizada");
      if (status === "cancelled") onSendText("❌ Tu cita fue cancelada. Si quieres agendar otra fecha, escríbenos por aquí.");
      void loadList();
    } else toast.error("No se pudo actualizar");
  };

  const fmt = (iso: string) =>
    new Date(iso).toLocaleString("es-GT", { timeZone: tz, weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full gap-0 p-0 sm:max-w-md">
        <SheetHeader className="border-b p-4">
          <SheetTitle>Agendar cita</SheetTitle>
        </SheetHeader>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 text-sm">
          {!types.length ? (
            <p className="rounded-md bg-muted p-3 text-muted-foreground">
              Aún no hay tipos de cita. Créalos en Configuración → Citas y reservas.
            </p>
          ) : (
            <>
              <label className="block space-y-1">
                <span className="font-medium">Servicio</span>
                <select
                  value={typeId}
                  onChange={(e) => setTypeId(e.target.value)}
                  className="h-9 w-full rounded-md border bg-background px-2"
                >
                  {types.map((t) => (
                    <option key={t.id} value={t.id}>{t.name} ({t.duration_min} min)</option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1">
                <span className="font-medium">Fecha</span>
                <Input type="date" value={day} min={todayLocal()} onChange={(e) => setDay(e.target.value)} />
              </label>
              <div className="space-y-1">
                <span className="font-medium">Hora disponible</span>
                {slots === null ? (
                  <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                ) : !slots.length ? (
                  <p className="text-xs text-muted-foreground">No hay horarios libres ese día.</p>
                ) : (
                  <div className="grid grid-cols-4 gap-1.5">
                    {slots.map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => setTime(s)}
                        className={cn(
                          "rounded-md border py-1.5 text-xs font-medium",
                          time === s ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted",
                        )}
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Nota interna (opcional)" />
              <Button className="w-full" disabled={!time || saving} onClick={() => void save()}>
                {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CalendarPlus className="mr-2 h-4 w-4" />}
                Agendar y enviar confirmación
              </Button>
            </>
          )}

          {list.length > 0 && (
            <div className="space-y-2 border-t pt-4">
              <p className="text-xs font-semibold text-muted-foreground">Citas de este cliente</p>
              {list.map((a) => (
                <div key={a.id} className="rounded-md border p-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium">{a.type?.name ?? "Cita"}</span>
                    <span className="text-xs text-muted-foreground">{STATUS[a.status] ?? a.status}</span>
                  </div>
                  <p className="text-xs text-muted-foreground">{fmt(a.starts_at)}</p>
                  {a.status === "confirmed" && (
                    <div className="mt-1 flex gap-2 text-xs">
                      <button type="button" className="text-green-700 hover:underline" onClick={() => void setStatus(a.id, "done")}>Realizada</button>
                      <button type="button" className="text-amber-700 hover:underline" onClick={() => void setStatus(a.id, "no_show")}>No asistió</button>
                      <button type="button" className="text-red-600 hover:underline" onClick={() => void setStatus(a.id, "cancelled")}>Cancelar</button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
