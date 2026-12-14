'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { CheckCircle2, Loader2, Smartphone, AlertTriangle, PlugZap } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';

/**
 * "Conectar con Facebook" — Meta Embedded Signup, with WhatsApp Business
 * app coexistence. See src/lib/whatsapp/coexistence.ts for the flow.
 */

type FbLoginResponse = { authResponse?: { code?: string } | null; status?: string };
type FbSdk = {
  init: (opts: Record<string, unknown>) => void;
  login: (cb: (res: FbLoginResponse) => void, opts: Record<string, unknown>) => void;
};
declare global {
  interface Window {
    FB?: FbSdk;
    fbAsyncInit?: () => void;
  }
}

const GRAPH_VERSION = 'v23.0';
const SDK_SRC = 'https://connect.facebook.net/es_LA/sdk.js';

type EsSettings = { enabled: boolean; app_id: string | null; config_id: string | null };
type CoexStatus = {
  onboarding_method: string | null;
  status: string | null;
  history_sync_status: string | null;
  history_sync_progress: number | null;
  history_sync_error: string | null;
  contacts_sync_error: string | null;
  last_account_event: string | null;
};

let sdkPromise: Promise<FbSdk> | null = null;
function loadFacebookSdk(appId: string): Promise<FbSdk> {
  if (sdkPromise) return sdkPromise;
  sdkPromise = new Promise((resolve, reject) => {
    if (window.FB) {
      window.FB.init({ appId, autoLogAppEvents: true, xfbml: false, version: GRAPH_VERSION });
      resolve(window.FB);
      return;
    }
    window.fbAsyncInit = () => {
      if (!window.FB) return reject(new Error('Facebook SDK no disponible'));
      window.FB.init({ appId, autoLogAppEvents: true, xfbml: false, version: GRAPH_VERSION });
      resolve(window.FB);
    };
    const script = document.createElement('script');
    script.src = SDK_SRC;
    script.async = true;
    script.defer = true;
    script.crossOrigin = 'anonymous';
    script.onerror = () => {
      sdkPromise = null;
      reject(new Error('No se pudo cargar el SDK de Facebook (¿bloqueador de anuncios?)'));
    };
    document.body.appendChild(script);
  });
  return sdkPromise;
}

const HISTORY_LABEL: Record<string, string> = {
  pending: 'Pendiente',
  in_progress: 'Importando…',
  completed: 'Completado',
  declined: 'El negocio no compartió el historial',
};

export function WhatsAppEmbeddedSignup() {
  const [settings, setSettings] = useState<EsSettings | null>(null);
  const [status, setStatus] = useState<CoexStatus | null>(null);
  const [busy, setBusy] = useState<null | 'coexistence' | 'new'>(null);
  const [error, setError] = useState<string | null>(null);

  // The popup reports the WABA / phone ids through window messages; the
  // login callback brings the code. Either can arrive first.
  const sessionRef = useRef<{ wabaId: string | null; phoneNumberId: string | null; cancelled: boolean }>(
    { wabaId: null, phoneNumberId: null, cancelled: false },
  );

  const loadStatus = useCallback(async () => {
    const supabase = createClient();
    const { data } = await supabase
      .from('whatsapp_config')
      .select(
        'onboarding_method, status, history_sync_status, history_sync_progress, history_sync_error, contacts_sync_error, last_account_event',
      )
      .maybeSingle();
    setStatus((data as CoexStatus | null) ?? null);
  }, []);

  useEffect(() => {
    fetch('/api/whatsapp/embedded-signup')
      .then((r) => (r.ok ? r.json() : { enabled: false }))
      .then((s: EsSettings) => setSettings(s))
      .catch(() => setSettings({ enabled: false, app_id: null, config_id: null }));
    void loadStatus();
  }, [loadStatus]);

  useEffect(() => {
    function onMessage(event: MessageEvent) {
      if (typeof event.origin !== 'string' || !event.origin.endsWith('facebook.com')) return;
      let data: unknown = event.data;
      if (typeof data === 'string') {
        try {
          data = JSON.parse(data);
        } catch {
          return;
        }
      }
      const msg = data as { type?: string; event?: string; data?: Record<string, string> };
      if (msg?.type !== 'WA_EMBEDDED_SIGNUP') return;
      if (msg.event === 'CANCEL') {
        sessionRef.current.cancelled = true;
        return;
      }
      if (msg.event?.startsWith('FINISH')) {
        sessionRef.current.wabaId = msg.data?.waba_id ?? sessionRef.current.wabaId;
        sessionRef.current.phoneNumberId = msg.data?.phone_number_id ?? sessionRef.current.phoneNumberId;
      }
    }
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  async function waitForWabaId(): Promise<string | null> {
    for (let i = 0; i < 8; i++) {
      if (sessionRef.current.wabaId) return sessionRef.current.wabaId;
      if (sessionRef.current.cancelled) return null;
      await new Promise((r) => setTimeout(r, 250));
    }
    return sessionRef.current.wabaId;
  }

  async function connect(mode: 'coexistence' | 'new') {
    if (!settings?.enabled || !settings.app_id || !settings.config_id) return;
    setError(null);
    setBusy(mode);
    sessionRef.current = { wabaId: null, phoneNumberId: null, cancelled: false };
    try {
      const FB = await loadFacebookSdk(settings.app_id);
      const extras: Record<string, unknown> = { setup: {}, sessionInfoVersion: '3' };
      if (mode === 'coexistence') extras.featureType = 'whatsapp_business_app_onboarding';

      const code = await new Promise<string | null>((resolve) => {
        FB.login((res) => resolve(res.authResponse?.code ?? null), {
          config_id: settings.config_id,
          response_type: 'code',
          override_default_response_type: true,
          extras,
        });
      });
      if (!code) {
        setError('La conexión se canceló o Facebook no devolvió autorización.');
        return;
      }

      // The code expires in ~30s, so don't wait long for the popup's
      // session message: without it the server reads the WABA from the token.
      if (sessionRef.current.cancelled) {
        setError('La conexión se canceló antes de terminar.');
        return;
      }
      const wabaId = sessionRef.current.wabaId ?? (await waitForWabaId());

      const res = await fetch('/api/whatsapp/embedded-signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code,
          waba_id: wabaId ?? undefined,
          phone_number_id: sessionRef.current.phoneNumberId ?? undefined,
          coexistence: mode === 'coexistence',
          page_url: window.location.href,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.success) {
        setError(body.error ?? 'No se pudo completar la conexión.');
        return;
      }
      toast.success(
        mode === 'coexistence'
          ? 'WhatsApp conectado en modo coexistencia. Importando contactos e historial…'
          : 'WhatsApp conectado.',
      );
      // The manual-config panel below reads the saved row on mount.
      setTimeout(() => window.location.reload(), 1200);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  }

  if (!settings) return null;

  const isCoexistence = status?.onboarding_method === 'coexistence';
  const disconnected =
    status?.last_account_event === 'PARTNER_REMOVED' || status?.last_account_event === 'ACCOUNT_OFFBOARDED';

  return (
    <Card className="border-border bg-card">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-foreground">
          <Smartphone className="size-5 text-primary" />
          Conectar con Facebook (coexistencia)
        </CardTitle>
        <CardDescription>
          Conecta el número de la app WhatsApp Business del celular. Tu equipo puede seguir respondiendo
          desde el teléfono y todo queda también en el CRM.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {!settings.enabled && (
          <Alert>
            <AlertTriangle className="size-4" />
            <AlertTitle>Falta configuración del servidor</AlertTitle>
            <AlertDescription>
              Define NEXT_PUBLIC_WA_ES_APP_ID, NEXT_PUBLIC_WA_ES_CONFIG_ID y WA_ES_APP_SECRET en Vercel para
              activar este botón.
            </AlertDescription>
          </Alert>
        )}

        {isCoexistence && (
          <div className="rounded-lg border border-border p-3 text-sm space-y-1">
            <div className="flex items-center gap-2 font-medium text-foreground">
              {disconnected ? (
                <AlertTriangle className="size-4 text-amber-500" />
              ) : (
                <CheckCircle2 className="size-4 text-emerald-500" />
              )}
              {disconnected
                ? 'El número se desconectó desde la app WhatsApp Business'
                : 'Conectado en modo coexistencia'}
            </div>
            <div className="text-muted-foreground">
              Historial de chats:{' '}
              {HISTORY_LABEL[status?.history_sync_status ?? ''] ?? '—'}
              {status?.history_sync_status === 'in_progress' && status.history_sync_progress != null
                ? ` (${status.history_sync_progress}%)`
                : ''}
            </div>
            {status?.history_sync_error && status.history_sync_status !== 'declined' && (
              <div className="text-red-500">Historial: {status.history_sync_error}</div>
            )}
            {status?.contacts_sync_error && (
              <div className="text-red-500">Contactos: {status.contacts_sync_error}</div>
            )}
          </div>
        )}

        {error && (
          <Alert className="border-red-700/50">
            <AlertTriangle className="size-4 text-red-500" />
            <AlertTitle>No se pudo conectar</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        <div className="flex flex-wrap gap-2">
          <Button onClick={() => connect('coexistence')} disabled={!settings.enabled || busy != null}>
            {busy === 'coexistence' ? <Loader2 className="size-4 animate-spin" /> : <Smartphone className="size-4" />}
            {isCoexistence ? 'Reconectar WhatsApp Business' : 'Conectar mi WhatsApp Business'}
          </Button>
          <Button
            variant="outline"
            onClick={() => connect('new')}
            disabled={!settings.enabled || busy != null}
          >
            {busy === 'new' ? <Loader2 className="size-4 animate-spin" /> : <PlugZap className="size-4" />}
            Conectar un número nuevo (solo CRM)
          </Button>
        </div>

        <p className="text-xs text-muted-foreground">
          Al conectar en coexistencia: se desactivan las listas de difusión del celular, se desvinculan los
          dispositivos enlazados (WhatsApp Web) y los chats anteriores solo se pueden responder con plantilla.
        </p>
      </CardContent>
    </Card>
  );
}
