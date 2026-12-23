"use client";

// Atención al cliente: horario, mensaje fuera de horario, reasignación por
// demora y encuesta de satisfacción.

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/hooks/use-auth";

type Hours = Record<string, [string, string]>;
interface Cfg {
  business_hours: Hours;
  timezone: string;
  away_enabled: boolean;
  away_message: string;
  reassign_minutes: number | null;
  csat_enabled: boolean;
  csat_message: string;
  auto_assign?: boolean;
  enabled?: boolean;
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

const DEFAULTS: Cfg = {
  business_hours: { "1": ["08:00", "18:00"], "2": ["08:00", "18:00"], "3": ["08:00", "18:00"], "4": ["08:00", "18:00"], "5": ["08:00", "18:00"], "6": ["08:00", "13:00"] },
  timezone: "America/Guatemala",
  away_enabled: false,
  away_message: "¡Hola! Gracias por escribirnos. En este momento estamos fuera de horario; te responderemos en cuanto abramos. 🙌",
  reassign_minutes: null,
  csat_enabled: false,
  csat_message: "¡Gracias por escribirnos! ¿Cómo calificarías la atención que recibiste? Responde con un número del 1 (mala) al 5 (excelente).",
};

function Section({ title, desc, children }: { title: string; desc: string; children: ReactNode }) {
  return (
    <section className="rounded-xl border bg-card p-5">
      <h3 className="font-semibold">{title}</h3>
      <p className="mb-4 text-sm text-muted-foreground">{desc}</p>
      {children}
    </section>
  );
}

export function ServiceSettings() {
  const { accountId } = useAuth();
  const [cfg, setCfg] = useState<Cfg | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!accountId) return;
    void fetch("/api/service/settings")
      .then((r) => r.json())
      .then((j) => setCfg({ ...DEFAULTS, ...(j.config ?? {}) }))
      .catch(() => setCfg(DEFAULTS));
  }, [accountId]);

  if (!cfg) {
    return (
      <div className="flex justify-center py-16">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const set = (p: Partial<Cfg>) => setCfg({ ...cfg, ...p });
  const setDay = (d: string, v: [string, string] | null) => {
    const h = { ...cfg.business_hours };
    if (v) h[d] = v;
    else delete h[d];
    set({ business_hours: h });
  };

  const save = async () => {
    setSaving(true);
    try {
      const r = await fetch("/api/service/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(cfg),
      });
      const j = await r.json().catch(() => ({}));
      if (r.ok) toast.success("Atención al cliente guardada");
      else toast.error(j.error ?? "No se pudo guardar");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-semibold">Atención al cliente</h2>
        <p className="text-sm text-muted-foreground">Horario, mensaje cuando están cerrados, reasignación de chats olvidados y encuesta de satisfacción.</p>
      </div>

      <Section title="Horario de atención" desc="Se usa para el mensaje fuera de horario y para la reasignación (sólo reasigna dentro de horario). Zona horaria: Guatemala.">
        <div className="space-y-2">
          {DAYS.map(([d, name]) => {
            const w = cfg.business_hours[d];
            return (
              <div key={d} className="flex flex-wrap items-center gap-3 text-sm">
                <label className="flex w-32 items-center gap-2">
                  <Switch checked={!!w} onCheckedChange={(v) => setDay(d, v ? ["08:00", "18:00"] : null)} />
                  {name}
                </label>
                {w ? (
                  <div className="flex items-center gap-2">
                    <input type="time" value={w[0]} onChange={(e) => setDay(d, [e.target.value, w[1]])} className="h-8 rounded-md border bg-background px-2" />
                    a
                    <input type="time" value={w[1]} onChange={(e) => setDay(d, [w[0], e.target.value])} className="h-8 rounded-md border bg-background px-2" />
                  </div>
                ) : (
                  <span className="text-muted-foreground">Cerrado</span>
                )}
              </div>
            );
          })}
        </div>
      </Section>

      <Section title="Mensaje fuera de horario" desc="Si un cliente escribe cuando están cerrados, le llega este mensaje automático por WhatsApp (una vez cada 12 horas por chat). Si el agente de IA está respondiendo solo, contesta la IA en su lugar.">
        <label className="mb-3 flex items-center gap-2 text-sm font-medium">
          <Switch checked={cfg.away_enabled} onCheckedChange={(v) => set({ away_enabled: v })} /> Activar mensaje fuera de horario
        </label>
        <Textarea rows={3} value={cfg.away_message} onChange={(e) => set({ away_message: e.target.value })} disabled={!cfg.away_enabled} />
      </Section>

      <Section title="Reasignar chats sin respuesta" desc="Si un cliente espera más de este tiempo sin respuesta (dentro de horario), el chat pasa al asesor con menos chats abiertos, y le llega una notificación.">
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <select
            value={cfg.reassign_minutes ?? ""}
            onChange={(e) => set({ reassign_minutes: e.target.value ? Number(e.target.value) : null })}
            className="h-9 rounded-md border bg-background px-2"
          >
            <option value="">No reasignar</option>
            {[5, 10, 15, 30, 60, 120].map((m) => (
              <option key={m} value={m}>
                {m < 60 ? `${m} minutos` : `${m / 60} hora${m > 60 ? "s" : ""}`}
              </option>
            ))}
          </select>
          {cfg.reassign_minutes && !(cfg.enabled && cfg.auto_assign) && (
            <span className="text-xs text-amber-600">
              Requiere activar “Asignar leads automáticamente” en{" "}
              <Link href="/settings?tab=sales" className="underline">Automatización de ventas</Link>.
            </span>
          )}
        </div>
      </Section>

      <Section title="Encuesta de satisfacción" desc="Al marcar un chat de WhatsApp como cerrado, el cliente recibe esta pregunta. Su respuesta (1 a 5) aparece en Analíticas.">
        <label className="mb-3 flex items-center gap-2 text-sm font-medium">
          <Switch checked={cfg.csat_enabled} onCheckedChange={(v) => set({ csat_enabled: v })} /> Activar encuesta al cerrar chat
        </label>
        <Textarea rows={3} value={cfg.csat_message} onChange={(e) => set({ csat_message: e.target.value })} disabled={!cfg.csat_enabled} />
      </Section>

      <div className="flex justify-end">
        <Button onClick={save} disabled={saving}>
          {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          Guardar
        </Button>
      </div>
    </div>
  );
}
