"use client";

// Configuración de citas y reservas: tipos de cita, horario de atención,
// link público de reservas y recordatorios automáticos.

import { useEffect, useState } from "react";
import { Copy, Loader2, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { SettingsPanelHead } from "./settings-panel-head";

interface ApptType {
  id?: string;
  name: string;
  duration_min: number;
  color: string;
  description?: string | null;
  active: boolean;
  _delete?: boolean;
}
interface Settings {
  public_enabled: boolean;
  slug: string | null;
  business_name: string | null;
  timezone: string;
  hours: Record<string, [string, string][]>;
  slot_step_min: number;
  capacity: number;
  min_notice_hours: number;
  max_days_ahead: number;
  reminder_hours: number[];
}

const DAYS: [string, string][] = [
  ["1", "Lunes"],
  ["2", "Martes"],
  ["3", "Miércoles"],
  ["4", "Jueves"],
  ["5", "Viernes"],
  ["6", "Sábado"],
  ["0", "Domingo"],
];
const REMINDERS = [48, 24, 4, 2, 1];

export function AppointmentsSettings() {
  const [s, setS] = useState<Settings | null>(null);
  const [types, setTypes] = useState<ApptType[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    void fetch("/api/appointments/settings")
      .then((r) => r.json())
      .then((j) => {
        setS(j.settings);
        setTypes(j.types ?? []);
      })
      .catch(() => toast.error("No se pudo cargar"));
  }, []);

  if (!s) {
    return (
      <div className="flex justify-center py-10">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const set = (p: Partial<Settings>) => setS({ ...s, ...p });
  const setDay = (d: string, on: boolean) => {
    const hours = { ...s.hours };
    if (on) hours[d] = hours[d]?.length ? hours[d] : [["09:00", "18:00"]];
    else delete hours[d];
    set({ hours });
  };
  const setRange = (d: string, idx: 0 | 1, v: string) => {
    const r: [string, string] = [...(s.hours[d]?.[0] ?? ["09:00", "18:00"])] as [string, string];
    r[idx] = v;
    set({ hours: { ...s.hours, [d]: [r] } });
  };
  const toggleReminder = (h: number) =>
    set({
      reminder_hours: s.reminder_hours.includes(h) ? s.reminder_hours.filter((x) => x !== h) : [...s.reminder_hours, h],
    });

  const updType = (i: number, p: Partial<ApptType>) => setTypes(types.map((t, k) => (k === i ? { ...t, ...p } : t)));

  const link = s.slug && typeof window !== "undefined" ? `${window.location.origin}/reservar/${s.slug}` : null;

  const save = async () => {
    setSaving(true);
    try {
      const r = await fetch("/api/appointments/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ settings: s, types }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? "No se pudo guardar");
      toast.success("Guardado");
      const fresh = await fetch("/api/appointments/settings").then((x) => x.json());
      setS(fresh.settings);
      setTypes(fresh.types ?? []);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <SettingsPanelHead
        title="Citas y reservas"
        description="Define tus servicios, el horario de atención, el link para que los clientes reserven solos y los recordatorios automáticos."
      />

      <Card>
        <CardHeader>
          <CardTitle>Tipos de cita</CardTitle>
          <CardDescription>Ej.: Visita a tienda (30 min), Instalación (60 min), Asesoría (45 min).</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          {types.map((t, i) =>
            t._delete ? null : (
              <div key={t.id ?? `new-${i}`} className="flex flex-wrap items-center gap-2 rounded-md border p-2">
                <input
                  type="color"
                  value={t.color}
                  onChange={(e) => updType(i, { color: e.target.value })}
                  className="h-8 w-8 cursor-pointer rounded border"
                  aria-label="Color"
                />
                <Input
                  value={t.name}
                  onChange={(e) => updType(i, { name: e.target.value })}
                  placeholder="Nombre del servicio"
                  className="h-8 min-w-40 flex-1"
                />
                <div className="flex items-center gap-1 text-xs">
                  <Input
                    type="number"
                    min={5}
                    max={600}
                    value={t.duration_min}
                    onChange={(e) => updType(i, { duration_min: Number(e.target.value) })}
                    className="h-8 w-20"
                  />
                  min
                </div>
                <label className="flex items-center gap-1 text-xs">
                  <input type="checkbox" checked={t.active} onChange={(e) => updType(i, { active: e.target.checked })} />
                  Activo
                </label>
                <button
                  type="button"
                  aria-label="Eliminar"
                  className="rounded p-1 text-muted-foreground hover:text-destructive"
                  onClick={() => (t.id ? updType(i, { _delete: true }) : setTypes(types.filter((_, k) => k !== i)))}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ),
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={() => setTypes([...types, { name: "", duration_min: 30, color: "#6366f1", active: true }])}
          >
            <Plus className="mr-1 h-4 w-4" /> Agregar tipo de cita
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Horario de atención</CardTitle>
          <CardDescription>Solo se ofrecen horas dentro de este horario.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          {DAYS.map(([d, name]) => {
            const on = !!s.hours[d]?.length;
            const r = s.hours[d]?.[0] ?? ["09:00", "18:00"];
            return (
              <div key={d} className="flex flex-wrap items-center gap-3">
                <label className="flex w-28 items-center gap-2">
                  <input type="checkbox" checked={on} onChange={(e) => setDay(d, e.target.checked)} />
                  {name}
                </label>
                {on ? (
                  <div className="flex items-center gap-2">
                    <Input type="time" value={r[0]} onChange={(e) => setRange(d, 0, e.target.value)} className="h-8 w-28" />
                    a
                    <Input type="time" value={r[1]} onChange={(e) => setRange(d, 1, e.target.value)} className="h-8 w-28" />
                  </div>
                ) : (
                  <span className="text-xs text-muted-foreground">Cerrado</span>
                )}
              </div>
            );
          })}
          <div className="grid gap-3 pt-3 sm:grid-cols-2">
            <label className="space-y-1">
              <span className="text-xs font-medium">Intervalo entre horarios (min)</span>
              <Input type="number" min={5} max={240} value={s.slot_step_min} onChange={(e) => set({ slot_step_min: Number(e.target.value) })} className="h-8" />
            </label>
            <label className="space-y-1">
              <span className="text-xs font-medium">Citas a la misma hora</span>
              <Input type="number" min={1} max={50} value={s.capacity} onChange={(e) => set({ capacity: Number(e.target.value) })} className="h-8" />
            </label>
            <label className="space-y-1">
              <span className="text-xs font-medium">Anticipación mínima (horas)</span>
              <Input type="number" min={0} max={720} value={s.min_notice_hours} onChange={(e) => set({ min_notice_hours: Number(e.target.value) })} className="h-8" />
            </label>
            <label className="space-y-1">
              <span className="text-xs font-medium">Reservar hasta (días adelante)</span>
              <Input type="number" min={1} max={365} value={s.max_days_ahead} onChange={(e) => set({ max_days_ahead: Number(e.target.value) })} className="h-8" />
            </label>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Link de reservas para clientes</CardTitle>
          <CardDescription>El cliente elige servicio, fecha y hora libre. La cita aparece en el calendario y avisa al equipo.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <label className="flex items-center gap-2 font-medium">
            <input type="checkbox" checked={s.public_enabled} onChange={(e) => set({ public_enabled: e.target.checked })} />
            Activar link público
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-medium">Nombre que verá el cliente</span>
            <Input value={s.business_name ?? ""} onChange={(e) => set({ business_name: e.target.value })} placeholder="Ej.: James Bark — Tienda Zona 15" className="h-8" />
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-medium">Dirección del link</span>
            <div className="flex items-center gap-1">
              <span className="text-xs text-muted-foreground">/reservar/</span>
              <Input value={s.slug ?? ""} onChange={(e) => set({ slug: e.target.value.toLowerCase() })} placeholder="james-bark" className="h-8" />
            </div>
          </label>
          {link && s.public_enabled && (
            <div className="flex items-center gap-2 rounded-md bg-muted p-2 text-xs">
              <span className="truncate">{link}</span>
              <button
                type="button"
                className="ml-auto shrink-0"
                aria-label="Copiar"
                onClick={() => void navigator.clipboard.writeText(link).then(() => toast.success("Copiado"))}
              >
                <Copy className="h-4 w-4" />
              </button>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Recordatorios automáticos</CardTitle>
          <CardDescription>
            Se envían por el chat del cliente. En WhatsApp solo llegan si el cliente escribió en las últimas 24 horas.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-3 text-sm">
          {REMINDERS.map((h) => (
            <label key={h} className="flex items-center gap-1.5">
              <input type="checkbox" checked={s.reminder_hours.includes(h)} onChange={() => toggleReminder(h)} />
              {h >= 24 ? `${h / 24} día${h > 24 ? "s" : ""} antes` : `${h} hora${h > 1 ? "s" : ""} antes`}
            </label>
          ))}
        </CardContent>
      </Card>

      <Button onClick={() => void save()} disabled={saving}>
        {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
        Guardar
      </Button>
    </div>
  );
}
