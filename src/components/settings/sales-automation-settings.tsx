"use client";

// Automatización de ventas: embudo de leads nuevos, reglas fijas de etapas,
// asignación por rotación equitativa y aviso de chats estancados.

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { SettingsPanelHead } from "./settings-panel-head";

interface Stage { id: string; name: string; position: number }
interface Pipeline { id: string; name: string; stages: Stage[] }
interface Member { user_id: string; full_name: string; email: string; account_role: string }
interface Config {
  enabled: boolean;
  pipeline_id: string | null;
  new_stage_id: string | null;
  product_sent_stage_id: string | null;
  order_stage_id: string | null;
  auto_assign: boolean;
  agent_ids: string[];
  stale_days: number;
}

function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="flex cursor-pointer items-center gap-3 text-sm font-medium">
      <input type="checkbox" className="h-4 w-4" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

function StageSelect({
  label, help, value, stages, onChange, emptyLabel,
}: {
  label: string; help: string; value: string | null; stages: Stage[];
  onChange: (v: string | null) => void; emptyLabel: string;
}) {
  return (
    <label className="block space-y-1 text-sm">
      <span className="font-medium">{label}</span>
      <select
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value || null)}
        className="h-9 w-full rounded-md border bg-background px-2"
      >
        <option value="">{emptyLabel}</option>
        {stages.map((s) => (
          <option key={s.id} value={s.id}>{s.name}</option>
        ))}
      </select>
      <span className="block text-xs text-muted-foreground">{help}</span>
    </label>
  );
}

export function SalesAutomationSettings() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [cfg, setCfg] = useState<Config | null>(null);
  const [pipelines, setPipelines] = useState<Pipeline[]>([]);
  const [members, setMembers] = useState<Member[]>([]);

  useEffect(() => {
    void (async () => {
      try {
        const res = await fetch("/api/sales/automation");
        const json = await res.json();
        if (!res.ok) throw new Error(json.error ?? "Error");
        setCfg(json.config);
        setPipelines(json.pipelines ?? []);
        setMembers(json.members ?? []);
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Error");
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  if (loading || !cfg) {
    return (
      <div className="flex justify-center py-10">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const set = (patch: Partial<Config>) => setCfg({ ...cfg, ...patch });
  const pipeline = pipelines.find((p) => p.id === cfg.pipeline_id);
  const stages = pipeline?.stages ?? [];

  const save = async () => {
    setSaving(true);
    try {
      const res = await fetch("/api/sales/automation", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(cfg),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "No se pudo guardar");
      toast.success("Automatización guardada");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error");
    } finally {
      setSaving(false);
    }
  };

  const toggleAgent = (id: string) =>
    set({
      agent_ids: cfg.agent_ids.includes(id) ? cfg.agent_ids.filter((a) => a !== id) : [...cfg.agent_ids, id],
    });

  return (
    <div className="space-y-6">
      <SettingsPanelHead
        title="Automatización de ventas"
        description="Cada lead nuevo entra solo al embudo, clasificado por canal (WhatsApp, Facebook, Instagram), se asigna a un asesor por turno y avanza de etapa con reglas fijas."
      />

      <Card>
        <CardHeader>
          <CardTitle>Embudo de leads</CardTitle>
          <CardDescription>Las tarjetas solo avanzan; nunca regresan a una etapa anterior.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <Toggle checked={cfg.enabled} onChange={(v) => set({ enabled: v })} label="Activar automatización" />

          <label className="block space-y-1 text-sm">
            <span className="font-medium">Embudo (pipeline)</span>
            <select
              value={cfg.pipeline_id ?? ""}
              onChange={(e) =>
                set({ pipeline_id: e.target.value || null, new_stage_id: null, product_sent_stage_id: null, order_stage_id: null })
              }
              className="h-9 w-full rounded-md border bg-background px-2"
            >
              <option value="">— Elige un embudo —</option>
              {pipelines.map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
            {!pipelines.length && (
              <span className="block text-xs text-muted-foreground">Primero crea un embudo en Pipelines.</span>
            )}
          </label>

          {pipeline && (
            <div className="grid gap-4 sm:grid-cols-3">
              <StageSelect
                label="Lead nuevo entra a"
                help="Cuando escribe un cliente nuevo."
                value={cfg.new_stage_id}
                stages={stages}
                emptyLabel="Primera etapa"
                onChange={(v) => set({ new_stage_id: v })}
              />
              <StageSelect
                label="Al enviar un producto"
                help="Botón Enviar del inventario."
                value={cfg.product_sent_stage_id}
                stages={stages}
                emptyLabel="No mover"
                onChange={(v) => set({ product_sent_stage_id: v })}
              />
              <StageSelect
                label="Al crear una orden"
                help="Además, el valor de la tarjeta = total de la orden."
                value={cfg.order_stage_id}
                stages={stages}
                emptyLabel="No mover"
                onChange={(v) => set({ order_stage_id: v })}
              />
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Asignación automática</CardTitle>
          <CardDescription>
            Rotación equitativa: cada lead nuevo va al siguiente asesor de la lista. Sin selección, entran todos los miembros (excepto solo lectura).
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <Toggle checked={cfg.auto_assign} onChange={(v) => set({ auto_assign: v })} label="Asignar leads automáticamente" />
          <div className="grid gap-2 sm:grid-cols-2">
            {members.map((m) => (
              <label key={m.user_id} className="flex items-center gap-2 rounded-md border p-2 text-sm">
                <input type="checkbox" checked={cfg.agent_ids.includes(m.user_id)} onChange={() => toggleAgent(m.user_id)} />
                <span className="min-w-0">
                  <span className="block truncate font-medium">{m.full_name || m.email}</span>
                  <span className="block truncate text-xs text-muted-foreground">{m.email} · {m.account_role}</span>
                </span>
              </label>
            ))}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Chats estancados</CardTitle>
          <CardDescription>Las tarjetas abiertas sin mensajes en este tiempo se marcan en rojo en el embudo.</CardDescription>
        </CardHeader>
        <CardContent>
          <label className="flex items-center gap-2 text-sm">
            Avisar después de
            <Input
              type="number"
              min={1}
              max={60}
              value={cfg.stale_days}
              onChange={(e) => set({ stale_days: Number(e.target.value) })}
              className="h-9 w-20"
            />
            días sin actividad
          </label>
        </CardContent>
      </Card>

      <Button onClick={() => void save()} disabled={saving}>
        {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
        Guardar
      </Button>
    </div>
  );
}
