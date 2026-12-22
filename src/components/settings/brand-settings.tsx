"use client";

// Marca: nombre y logo que ven los asesores de esta empresa en el CRM.

import { useRef, useState } from "react";
import { ImageUp, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/hooks/use-auth";
import { SettingsPanelHead } from "./settings-panel-head";

export function BrandSettings() {
  const { account } = useAuth();
  const [name, setName] = useState(account?.name ?? "");
  const [logo, setLogo] = useState<string | null>(account?.logo_url ?? null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const reload = () => setTimeout(() => window.location.reload(), 600);

  const saveName = async () => {
    if (!name.trim()) return;
    setSaving(true);
    try {
      const r = await fetch("/api/account", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim() }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ?? "No se pudo guardar");
      toast.success("Nombre actualizado");
      reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error");
    } finally {
      setSaving(false);
    }
  };

  const upload = async (file: File) => {
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const r = await fetch("/api/account/logo", { method: "POST", body: fd });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ?? "No se pudo subir");
      setLogo(j.logo_url);
      toast.success("Logo actualizado");
      reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error");
    } finally {
      setUploading(false);
    }
  };

  const removeLogo = async () => {
    const r = await fetch("/api/account/logo", { method: "DELETE" });
    if (r.ok) {
      setLogo(null);
      toast.success("Se usará el logo genérico");
      reload();
    }
  };

  return (
    <div className="space-y-6">
      <SettingsPanelHead
        title="Marca"
        description="El nombre y el logo de tu empresa. Es lo que ven tus asesores en el menú del CRM."
      />
      <Card>
        <CardHeader>
          <CardTitle>Nombre de la marca</CardTitle>
          <CardDescription>Ej.: James Bark, Racepoint, XMotor…</CardDescription>
        </CardHeader>
        <CardContent className="flex gap-2">
          <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={100} className="max-w-sm" />
          <Button onClick={() => void saveName()} disabled={saving || !name.trim() || name === account?.name}>
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Guardar
          </Button>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Logo</CardTitle>
          <CardDescription>PNG, JPG, WEBP o SVG, máximo 2 MB. Ideal cuadrado (512×512).</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={logo || "/logo.png"} alt="" className="h-20 w-20 rounded-xl border bg-white object-contain p-1" />
          <input
            ref={fileRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/svg+xml"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void upload(f);
              e.target.value = "";
            }}
          />
          <Button variant="outline" onClick={() => fileRef.current?.click()} disabled={uploading}>
            {uploading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <ImageUp className="mr-2 h-4 w-4" />}
            Subir logo
          </Button>
          {logo && (
            <Button variant="ghost" onClick={() => void removeLogo()}>
              Quitar logo
            </Button>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
