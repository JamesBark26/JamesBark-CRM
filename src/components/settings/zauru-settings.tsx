"use client";

// Zauru por marca: usuario de API, entidad y bodega para el inventario.

import { useEffect, useState } from "react";
import { CheckCircle2, Loader2, PlugZap } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { SettingsPanelHead } from "./settings-panel-head";

interface Cfg {
  enabled: boolean;
  user_email: string;
  has_token: boolean;
  entity_id: string;
  entity_name: string;
  agency_id: string;
  agency_name: string;
  payee_id: string;
  legacy: boolean;
}
interface TestResult {
  entity_id: number | null;
  agencies: { id: number; name: string }[];
  agencies_status: number;
  items_ok: boolean;
  items_status: number;
}

export function ZauruSettings() {
  const [cfg, setCfg] = useState<Cfg | null>(null);
  const [token, setToken] = useState("");
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [test, setTest] = useState<TestResult | null>(null);

  useEffect(() => {
    void fetch("/api/zauru/settings")
      .then((r) => r.json())
      .then((j) =>
        setCfg({
          enabled: !!j.enabled,
          user_email: j.user_email ?? "",
          has_token: !!j.has_token,
          entity_id: j.entity_id ?? "",
          entity_name: j.entity_name ?? "",
          agency_id: j.agency_id ?? "",
          agency_name: j.agency_name ?? "",
          payee_id: j.payee_id ?? "",
          legacy: !!j.legacy,
        }),
      )
      .catch(() => toast.error("No se pudo cargar"));
  }, []);

  if (!cfg) {
    return (
      <div className="flex justify-center py-10">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      </div>
    );
  }
  const set = (p: Partial<Cfg>) => setCfg({ ...cfg, ...p });

  const runTest = async () => {
    setTesting(true);
    setTest(null);
    try {
      const r = await fetch("/api/zauru/settings/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ user_email: cfg.user_email, user_token: token || undefined }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? "No se pudo conectar");
      setTest(j);
      if (j.entity_id && !cfg.entity_id) set({ entity_id: String(j.entity_id) });
      toast.success("Conexión correcta");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error");
    } finally {
      setTesting(false);
    }
  };

  const save = async () => {
    setSaving(true);
    try {
      const r = await fetch("/api/zauru/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...cfg, user_token: token || undefined }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? "No se pudo guardar");
      toast.success("Zauru guardado");
      setToken("");
      set({ has_token: cfg.has_token || !!token, legacy: false });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <SettingsPanelHead
        title="Zauru (inventario)"
        description="Conecta el ERP Zauru de esta marca para ver productos con foto, precio y existencia dentro del chat. Si la marca no usa Zauru, déjalo desactivado."
      />

      <Card>
        <CardHeader>
          <CardTitle>Acceso a Zauru</CardTitle>
          <CardDescription>
            Usa un usuario de Zauru exclusivo para el CRM, con acceso solo a la empresa de esta marca y permisos de
            Agencias, E-commerce, Órdenes de venta y Clientes.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <label className="flex items-center gap-2 font-medium">
            <input type="checkbox" checked={cfg.enabled} onChange={(e) => set({ enabled: e.target.checked })} />
            Usar Zauru en esta marca
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-medium">Correo del usuario de Zauru</span>
            <Input value={cfg.user_email} onChange={(e) => set({ user_email: e.target.value })} placeholder="crm@empresa.com" className="max-w-sm" />
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-medium">API key (X-User-Token)</span>
            <Input
              type="password"
              autoComplete="off"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder={cfg.has_token ? "•••••••• guardada (escribe una nueva para cambiarla)" : "Pega la API key"}
              className="max-w-sm"
            />
          </label>
          <Button variant="outline" onClick={() => void runTest()} disabled={testing || !cfg.user_email}>
            {testing ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <PlugZap className="mr-2 h-4 w-4" />}
            Probar conexión
          </Button>
          {test && (
            <div className="space-y-1 rounded-md bg-muted p-3 text-xs">
              <p className="flex items-center gap-1 font-medium text-green-700">
                <CheckCircle2 className="h-4 w-4" /> Conectado. Entidad activa: {test.entity_id ?? "—"}
              </p>
              <p>Bodegas: {test.agencies_status === 200 ? `${test.agencies.length} encontradas` : `sin permiso (HTTP ${test.agencies_status})`}</p>
              <p>Productos (e-commerce): {test.items_ok ? "OK" : `sin permiso (HTTP ${test.items_status})`}</p>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Empresa y bodega</CardTitle>
          <CardDescription>
            La entidad evita mezclar empresas: si Zauru está en otra, el CRM no muestra el inventario. La bodega define
            de dónde sale la existencia.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 text-sm sm:grid-cols-2">
          <label className="space-y-1">
            <span className="text-xs font-medium">ID de la entidad (empresa) en Zauru</span>
            <Input value={cfg.entity_id} onChange={(e) => set({ entity_id: e.target.value.replace(/\D/g, "") })} placeholder="Ej.: 1440" />
          </label>
          <label className="space-y-1">
            <span className="text-xs font-medium">Nombre de la entidad</span>
            <Input value={cfg.entity_name} onChange={(e) => set({ entity_name: e.target.value })} placeholder="Ej.: BRANDROOM" />
          </label>
          <label className="space-y-1 sm:col-span-2">
            <span className="text-xs font-medium">Bodega / tienda</span>
            {test?.agencies.length ? (
              <select
                value={cfg.agency_id}
                onChange={(e) => {
                  const a = test.agencies.find((x) => String(x.id) === e.target.value);
                  set({ agency_id: e.target.value, agency_name: a?.name ?? "" });
                }}
                className="h-9 w-full rounded-md border bg-background px-2"
              >
                <option value="">— Elige la bodega —</option>
                {test.agencies.map((a) => (
                  <option key={a.id} value={a.id}>{a.name} ({a.id})</option>
                ))}
              </select>
            ) : (
              <Input
                value={cfg.agency_id}
                onChange={(e) => set({ agency_id: e.target.value.replace(/\D/g, "") })}
                placeholder={cfg.agency_name ? `${cfg.agency_name}` : "Toca “Probar conexión” para elegirla de la lista"}
              />
            )}
            {cfg.agency_name && <span className="text-xs text-muted-foreground">Actual: {cfg.agency_name}</span>}
          </label>
          <label className="space-y-1">
            <span className="text-xs font-medium">ID del cliente por defecto (opcional)</span>
            <Input value={cfg.payee_id} onChange={(e) => set({ payee_id: e.target.value.replace(/\D/g, "") })} placeholder="Vacío = Consumidor final" />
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
