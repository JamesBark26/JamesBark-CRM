"use client";

// Instagram sin página de Facebook (inicio de sesión de Instagram).
// Para marcas cuyo Instagram no está vinculado a su página.

import { useEffect, useState } from "react";
import { AtSign, CheckCircle2, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

interface Conn {
  instagram_username: string | null;
  status: string;
  connected_at: string | null;
  instagram_token_expires_at: string | null;
}

const ERRORS: Record<string, string> = {
  not_configured: "Falta la configuración de la app de Meta.",
  no_instagram: "No se recibió ninguna cuenta de Instagram. Al iniciar sesión, selecciona la cuenta de Instagram de la marca.",
  forbidden: "Solo un administrador puede conectar Instagram.",
  cancelled: "Se canceló el inicio de sesión de Instagram.",
  bad_state: "La sesión expiró. Intenta de nuevo.",
  exchange_failed: "Meta no aceptó la conexión. Revisa que la cuenta de Instagram sea profesional y que quien inicia sesión tenga rol en la app (mientras Meta aprueba la revisión).",
  in_use: "Esa cuenta de Instagram ya está conectada en otra empresa.",
  save_failed: "No se pudo guardar la conexión.",
  missing_code: "Instagram no devolvió el código. Intenta de nuevo.",
};

export function InstagramLoginCard({ canEdit }: { canEdit: boolean }) {
  const [loading, setLoading] = useState(true);
  const [configured, setConfigured] = useState(false);
  const [conn, setConn] = useState<Conn | null>(null);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    const r = await fetch("/api/instagram/connection");
    const j = await r.json().catch(() => ({}));
    setConfigured(!!j.configured);
    setConn(j.connection ?? null);
    setLoading(false);
  };

  useEffect(() => {
    void load();
    const p = new URLSearchParams(window.location.search);
    const err = p.get("ig_error");
    if (err) toast.error(ERRORS[err] ?? "No se pudo conectar Instagram");
    if (p.get("ig_connected")) toast.success("Instagram conectado");
  }, []);

  const disconnect = async () => {
    if (!confirm("¿Desconectar este Instagram? Las conversaciones se conservan.")) return;
    setBusy(true);
    const r = await fetch("/api/instagram/connection", { method: "DELETE" });
    setBusy(false);
    if (r.ok) {
      toast.success("Instagram desconectado");
      setConn(null);
    } else toast.error("No se pudo desconectar");
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-foreground">
          <AtSign className="size-4" /> Instagram sin página de Facebook
        </CardTitle>
        <CardDescription className="text-muted-foreground">
          Para marcas cuyo Instagram no está vinculado a su página de Facebook. Se inicia sesión directamente con la
          cuenta de Instagram (debe ser profesional).
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {loading ? (
          <Loader2 className="size-4 animate-spin text-muted-foreground" />
        ) : conn ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3">
            <span className="flex items-center gap-2 font-medium">
              <CheckCircle2 className="size-4 text-green-600" /> Conectado: @{conn.instagram_username ?? "instagram"}
            </span>
            {canEdit && (
              <Button variant="outline" size="sm" onClick={() => void disconnect()} disabled={busy}>
                Desconectar
              </Button>
            )}
          </div>
        ) : (
          <>
            {!configured && (
              <p className="rounded-md bg-amber-500/10 p-2 text-xs text-amber-700 dark:text-amber-400">
                Pendiente: falta activar este tipo de conexión en la app de Meta. El botón funcionará cuando esté listo.
              </p>
            )}
            <Button
              disabled={!canEdit || !configured}
              onClick={() => {
                window.location.href = "/api/instagram/connect";
              }}
            >
              <AtSign className="mr-2 size-4" /> Iniciar sesión con Instagram
            </Button>
          </>
        )}
      </CardContent>
    </Card>
  );
}
