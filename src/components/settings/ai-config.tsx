'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { toast } from 'sonner';
import { Loader2, CheckCircle2, Trash2, Eye, EyeOff, ChevronRight, RefreshCw } from 'lucide-react';
import { useAuth } from '@/hooks/use-auth';
import { canEditSettings } from '@/lib/auth/roles';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { AiKnowledgeCard } from './ai-knowledge';
import { AI_PROVIDER_DEFAULT_MODEL } from '@/lib/ai/defaults';
import type { AiProvider } from '@/lib/ai/types';
import type { AccountMember } from '@/types';
import { fetchAccountMembers, memberLabel } from '@/lib/account/members';
import { useTranslations } from 'next-intl';

const MASKED_KEY = '••••••••••••••••';

// Radix Select can't use an empty-string item value, so the "leave
// unassigned" choice gets a sentinel that maps to null in the payload.
const HANDOFF_QUEUE = '__queue__';

const GEMINI_HOST = 'generativelanguage.googleapis.com';
const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/openai';
const OTHER_MODEL = '__other__';

type Brand = 'openai' | 'anthropic' | 'gemini' | 'custom';
type ModelOption = { id: string; name: string; tag?: string };

const BRANDS: { id: Brand; label: string; hint: string }[] = [
  { id: 'openai', label: 'OpenAI (ChatGPT)', hint: 'Clave de platform.openai.com' },
  { id: 'anthropic', label: 'Anthropic (Claude)', hint: 'Clave de console.anthropic.com' },
  { id: 'gemini', label: 'Google (Gemini)', hint: 'Clave de aistudio.google.com · tiene plan gratis' },
  { id: 'custom', label: 'Otro compatible', hint: 'Groq, OpenRouter, etc.' },
];

// Recomendados mientras no se consulta la cuenta (los nombres cambian seguido;
// con “Ver modelos de mi cuenta” se traen los reales).
const SUGGESTED: Record<Brand, ModelOption[]> = {
  openai: [
    { id: 'gpt-5.4-mini', name: 'GPT-5.4 mini', tag: 'rápido y económico' },
    { id: 'gpt-5.5', name: 'GPT-5.5', tag: 'más inteligente' },
  ],
  anthropic: [
    { id: 'claude-haiku-5-5', name: 'Claude Haiku 5.5', tag: 'rápido y económico' },
    { id: 'claude-sonnet-5-5', name: 'Claude Sonnet 5.5', tag: 'equilibrado' },
    { id: 'claude-opus-5-5', name: 'Claude Opus 5.5', tag: 'más inteligente' },
  ],
  gemini: [
    { id: 'gemini-3.5-flash-lite', name: 'Gemini 3.5 Flash-Lite', tag: 'rápido y económico' },
    { id: 'gemini-3.6-flash', name: 'Gemini 3.6 Flash', tag: 'equilibrado' },
    { id: 'gemini-3.1-pro-preview', name: 'Gemini 3.1 Pro', tag: 'más inteligente' },
  ],
  custom: [],
};

const KEY_PLACEHOLDER: Record<AiProvider, string> = {
  openai: 'sk-...',
  anthropic: 'sk-ant-...',
  openai_compatible: 'your-api-key',
};

export function AiConfig() {
  const { accountId, accountRole, profileLoading } = useAuth();
  const canEdit = accountRole ? canEditSettings(accountRole) : false;
  const t = useTranslations('Settings.aiConfig');

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [removing, setRemoving] = useState(false);

  const [configured, setConfigured] = useState(false);
  const [provider, setProvider] = useState<AiProvider>('openai');
  const [model, setModel] = useState(AI_PROVIDER_DEFAULT_MODEL.openai);
  const [baseUrl, setBaseUrl] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [keyEdited, setKeyEdited] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const [hasStoredKey, setHasStoredKey] = useState(false);
  const [embeddingsKey, setEmbeddingsKey] = useState('');
  const [embeddingsKeyEdited, setEmbeddingsKeyEdited] = useState(false);
  const [hasStoredEmbeddingsKey, setHasStoredEmbeddingsKey] = useState(false);
  const [systemPrompt, setSystemPrompt] = useState('');
  const [isActive, setIsActive] = useState(false);
  const [autoReplyEnabled, setAutoReplyEnabled] = useState(false);
  const [maxPerConversation, setMaxPerConversation] = useState(3);
  // Empty string = leave unassigned (shared queue).
  const [handoffAgentId, setHandoffAgentId] = useState('');
  const [members, setMembers] = useState<AccountMember[]>([]);

  // Guard keyed on the account (not a bare boolean) so an in-place
  // account switch — ownership transfer, multi-account membership —
  // refetches instead of showing the previous account's config. Mirrors
  // the loadedAccountIdRef pattern in whatsapp-config.tsx.
  const loadedAccountIdRef = useRef<string | null>(null);

  const fetchConfig = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/ai/config');
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? t('loadFailed'));
        return;
      }
      if (data.configured) {
        setConfigured(true);
        setProvider(data.provider);
        setModel(data.model);
        setBaseUrl(data.base_url ?? '');
        setSystemPrompt(data.system_prompt ?? '');
        setIsActive(data.is_active);
        setAutoReplyEnabled(data.auto_reply_enabled);
        setMaxPerConversation(data.auto_reply_max_per_conversation ?? 3);
        setHandoffAgentId(data.handoff_agent_id ?? '');
        setHasStoredKey(Boolean(data.has_key));
        setApiKey(data.has_key ? MASKED_KEY : '');
        setKeyEdited(false);
        setHasStoredEmbeddingsKey(Boolean(data.has_embeddings_key));
        setEmbeddingsKey(data.has_embeddings_key ? MASKED_KEY : '');
        setEmbeddingsKeyEdited(false);
      }
    } catch {
      toast.error(t('loadFailed'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!accountId || loadedAccountIdRef.current === accountId) return;
    loadedAccountIdRef.current = accountId;
    void fetchConfig();
    // Members populate the handoff-target picker. Best-effort — on an
    // older deployment without the endpoint the picker just shows the
    // queue option.
    void fetchAccountMembers().then(setMembers);
  }, [accountId, fetchConfig]);

  // ---- Proveedor visible (Gemini usa el formato compatible con OpenAI) ----
  const brand: Brand =
    provider === 'openai_compatible'
      ? baseUrl.includes(GEMINI_HOST) ? 'gemini' : 'custom'
      : provider;
  const [customModel, setCustomModel] = useState(false);
  const [fetchedModels, setFetchedModels] = useState<ModelOption[] | null>(null);
  const [loadingModels, setLoadingModels] = useState(false);

  const selectBrand = (b: Brand) => {
    setFetchedModels(null);
    setCustomModel(false);
    if (b === 'gemini') {
      setProvider('openai_compatible');
      setBaseUrl(GEMINI_BASE);
      setModel(SUGGESTED.gemini[0].id);
    } else if (b === 'custom') {
      setProvider('openai_compatible');
      if (baseUrl.includes(GEMINI_HOST)) setBaseUrl('');
      setModel('');
      setCustomModel(true);
    } else {
      setProvider(b);
      setModel(SUGGESTED[b][0].id);
    }
  };

  const modelOptions: ModelOption[] = (() => {
    const list = fetchedModels ?? SUGGESTED[brand];
    if (model && !customModel && !list.some((m) => m.id === model)) return [{ id: model, name: model }, ...list];
    return list;
  })();

  const loadModels = async () => {
    setLoadingModels(true);
    try {
      const res = await fetch('/api/ai/models', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider,
          base_url: provider === 'openai_compatible' ? baseUrl.trim() : null,
          api_key: keyEdited ? apiKey.trim() : undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error ?? 'No se pudieron cargar los modelos');
        return;
      }
      const tags = new Map(SUGGESTED[brand].map((m) => [m.id, m.tag]));
      const list: ModelOption[] = (data.models ?? []).map((m: ModelOption) => ({ ...m, tag: tags.get(m.id) }));
      setFetchedModels(list);
      toast.success(`${list.length} modelos encontrados en tu cuenta.`);
    } catch {
      toast.error('No se pudieron cargar los modelos');
    } finally {
      setLoadingModels(false);
    }
  };

  const keyPayload = () => (keyEdited ? apiKey.trim() : undefined);

  // undefined = leave unchanged; '' typed = null (clear); text = set.
  const embeddingsKeyPayload = () =>
    embeddingsKeyEdited ? embeddingsKey.trim() || null : undefined;

  const buildBody = () => ({
    provider,
    model: model.trim(),
    base_url: provider === 'openai_compatible' ? baseUrl.trim() : null,
    api_key: keyPayload(),
    embeddings_api_key: embeddingsKeyPayload(),
    system_prompt: systemPrompt.trim() || null,
    is_active: isActive,
    auto_reply_enabled: autoReplyEnabled,
    auto_reply_max_per_conversation: maxPerConversation,
    handoff_agent_id: handoffAgentId || null,
  });

  const handleTest = async () => {
    setTesting(true);
    try {
      const res = await fetch('/api/ai/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider,
          model: model.trim(),
          base_url: provider === 'openai_compatible' ? baseUrl.trim() : null,
          api_key: keyPayload(),
        }),
      });
      const data = await res.json();
      if (res.ok) toast.success(t('testSuccess'));
      else toast.error(data.error ?? t('testRejected'));
    } catch {
      toast.error(t('testNetworkError'));
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async () => {
    if (!model.trim()) {
      toast.error(t('missingModel'));
      return;
    }
    if (provider === 'openai_compatible' && !baseUrl.trim()) {
      toast.error(t('missingBaseUrl'));
      return;
    }
    if (!configured && !keyEdited) {
      toast.error(t('missingApiKey'));
      return;
    }
    setSaving(true);
    try {
      const res = await fetch('/api/ai/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildBody()),
      });
      const data = await res.json();
      if (res.ok) {
        toast.success(t('saveSuccess'));
        await fetchConfig();
      } else {
        toast.error(data.error ?? t('saveFailed'));
      }
    } catch {
      toast.error(t('saveFailed'));
    } finally {
      setSaving(false);
    }
  };

  const handleRemove = async () => {
    setRemoving(true);
    try {
      const res = await fetch('/api/ai/config', { method: 'DELETE' });
      if (res.ok) {
        toast.success(t('removeSuccess'));
        setConfigured(false);
        setBaseUrl('');
        setHasStoredKey(false);
        setApiKey('');
        setKeyEdited(false);
        setIsActive(false);
        setAutoReplyEnabled(false);
        setSystemPrompt('');
        setHandoffAgentId('');
      } else {
        const data = await res.json();
        toast.error(data.error ?? t('removeFailed'));
      }
    } catch {
      toast.error(t('removeFailed'));
    } finally {
      setRemoving(false);
    }
  };

  // Prender / apagar el agente desde la tarjeta de estado (guarda al instante).
  const quickToggle = async (patch: { is_active?: boolean; auto_reply_enabled?: boolean }) => {
    if (!configured) {
      toast.error('Primero completa el paso 1 y guarda.');
      return;
    }
    setSaving(true);
    try {
      const res = await fetch('/api/ai/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...buildBody(), api_key: undefined, embeddings_api_key: undefined, ...patch }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        if (patch.is_active !== undefined) setIsActive(patch.is_active);
        if (patch.auto_reply_enabled !== undefined) setAutoReplyEnabled(patch.auto_reply_enabled);
        toast.success('Listo, cambio guardado.');
      } else toast.error(data.error ?? t('saveFailed'));
    } catch {
      toast.error(t('saveFailed'));
    } finally {
      setSaving(false);
    }
  };

  if (loading || profileLoading) {
    return (
      <div className="flex items-center justify-center py-16 text-muted-foreground">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Cargando…
      </div>
    );
  }

  const disabled = !canEdit || saving;
  const step1Done = configured && hasStoredKey;
  const step2Done = systemPrompt.trim().length > 20;
  const step3Done = configured && isActive;

  const status = !configured
    ? { label: 'Sin configurar', tone: 'bg-muted text-muted-foreground', text: 'Completa los pasos de abajo para empezar.' }
    : !isActive
      ? { label: 'Apagado', tone: 'bg-amber-500/15 text-amber-600', text: 'El agente está guardado pero no está ayudando a nadie.' }
      : autoReplyEnabled
        ? { label: 'Respondiendo solo', tone: 'bg-emerald-500/15 text-emerald-600', text: 'Responde a los clientes automáticamente y pasa el chat a una persona cuando no puede ayudar.' }
        : { label: 'Solo sugiere', tone: 'bg-sky-500/15 text-sky-600', text: 'Tus asesores ven el botón “Redactar con IA” en los chats; no responde solo.' };

  return (
    <div className="space-y-5">
      {!canEdit && (
        <p className="rounded-md border border-border bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
          {t('adminOnlyConfig')}
        </p>
      )}

      {/* Estado */}
      <div className="rounded-xl border bg-card p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <p className="text-sm text-muted-foreground">Estado del agente</p>
              <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${status.tone}`}>{status.label}</span>
            </div>
            <p className="mt-1 text-sm">{status.text}</p>
            {configured && (
              <p className="mt-1 text-xs text-muted-foreground">
                Usando {BRANDS.find((x) => x.id === brand)?.label} · {model}
              </p>
            )}
          </div>
          <div className="flex flex-col gap-2">
            <label className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2 text-sm">
              <span className="font-medium">Agente encendido</span>
              <Switch checked={isActive} onCheckedChange={(v) => void quickToggle({ is_active: v, ...(v ? {} : { auto_reply_enabled: false }) })} disabled={disabled || !configured} />
            </label>
            <label className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2 text-sm">
              <span className="font-medium">Responder solo</span>
              <Switch checked={autoReplyEnabled} onCheckedChange={(v) => void quickToggle({ auto_reply_enabled: v })} disabled={disabled || !configured || !isActive} />
            </label>
          </div>
        </div>
      </div>

      {/* Paso 1 */}
      <Step n={1} done={step1Done} title="Conectar la IA" desc="Escoge el proveedor, pega tu clave y elige el modelo. La clave se guarda cifrada y no se vuelve a mostrar.">
        <div className="space-y-4">
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {BRANDS.map((b) => (
              <button
                key={b.id}
                type="button"
                disabled={disabled}
                onClick={() => selectBrand(b.id)}
                className={`rounded-lg border p-3 text-left text-sm transition ${brand === b.id ? 'border-primary bg-primary/5 ring-1 ring-primary' : 'hover:bg-muted/50'}`}
              >
                <p className="font-semibold">{b.label}</p>
                <p className="text-xs text-muted-foreground">{b.hint}</p>
              </button>
            ))}
          </div>

          {brand === 'gemini' && (
            <p className="rounded-md bg-sky-500/10 px-3 py-2 text-xs text-sky-700 dark:text-sky-300">
              Saca tu clave gratis en <b>aistudio.google.com</b> → “Get API key”. El plan gratis tiene límite de mensajes por minuto y por día, y Google puede usar esos datos para mejorar sus productos; el plan de pago no.
            </p>
          )}

          {brand === 'custom' && (
            <div className="space-y-2">
              <Label htmlFor="ai-base-url">{t('baseUrl')}</Label>
              <Input id="ai-base-url" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder="https://api.example.com/v1" disabled={disabled} autoComplete="off" />
              <p className="text-xs text-muted-foreground">{t('baseUrlHint')}</p>
            </div>
          )}

          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="ai-key">Clave de la IA</Label>
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Input
                    id="ai-key"
                    type={showKey ? 'text' : 'password'}
                    value={apiKey}
                    onChange={(e) => {
                      setApiKey(e.target.value);
                      setKeyEdited(true);
                    }}
                    onBlur={() => {
                      if (keyEdited && apiKey.trim().length > 15) void loadModels();
                    }}
                    onFocus={() => {
                      if (!keyEdited && hasStoredKey) {
                        setApiKey('');
                        setKeyEdited(true);
                      }
                    }}
                    placeholder={brand === 'gemini' ? 'AIza...' : KEY_PLACEHOLDER[provider]}
                    disabled={disabled}
                    autoComplete="off"
                  />
                  <button
                    type="button"
                    onClick={() => setShowKey((v) => !v)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                    tabIndex={-1}
                  >
                    {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                <Button variant="outline" onClick={handleTest} disabled={disabled || testing}>
                  {testing ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CheckCircle2 className="mr-2 h-4 w-4" />}
                  Probar
                </Button>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label htmlFor="ai-model">Modelo</Label>
                <button type="button" onClick={() => void loadModels()} disabled={disabled || loadingModels} className="flex items-center gap-1 text-xs text-primary hover:underline disabled:opacity-50">
                  {loadingModels ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />}
                  Ver modelos de mi cuenta
                </button>
              </div>
              <Select
                value={customModel ? OTHER_MODEL : model || undefined}
                onValueChange={(v) => {
                  if (v === OTHER_MODEL) {
                    setCustomModel(true);
                  } else {
                    setCustomModel(false);
                    setModel(v ?? "");
                  }
                }}
                disabled={disabled}
              >
                <SelectTrigger id="ai-model"><SelectValue placeholder="Escoge un modelo" /></SelectTrigger>
                <SelectContent>
                  {modelOptions.map((m) => (
                    <SelectItem key={m.id} value={m.id}>
                      {m.name}
                      {m.tag ? ` — ${m.tag}` : ''}
                    </SelectItem>
                  ))}
                  <SelectItem value={OTHER_MODEL}>Otro… (escribirlo)</SelectItem>
                </SelectContent>
              </Select>
              {customModel && (
                <Input value={model} onChange={(e) => setModel(e.target.value)} placeholder="nombre-exacto-del-modelo" disabled={disabled} />
              )}
              <p className="text-xs text-muted-foreground">
                {fetchedModels ? `${fetchedModels.length} modelos disponibles en tu cuenta.` : 'Recomendados. Pega tu clave para ver todos los de tu cuenta.'}
              </p>
            </div>
          </div>

          <details className="group rounded-lg border px-3 py-2">
            <summary className="flex cursor-pointer items-center gap-1 text-sm font-medium text-muted-foreground">
              <ChevronRight className="h-4 w-4 transition group-open:rotate-90" /> Búsqueda inteligente (opcional)
            </summary>
            <div className="mt-3 space-y-2 pb-1">
              <Label htmlFor="ai-embeddings-key">Clave de OpenAI para búsqueda inteligente</Label>
              <Input
                id="ai-embeddings-key"
                type="password"
                value={embeddingsKey}
                onChange={(e) => {
                  setEmbeddingsKey(e.target.value);
                  setEmbeddingsKeyEdited(true);
                }}
                onFocus={() => {
                  if (!embeddingsKeyEdited && hasStoredEmbeddingsKey) {
                    setEmbeddingsKey('');
                    setEmbeddingsKeyEdited(true);
                  }
                }}
                placeholder="sk-... (OpenAI)"
                disabled={disabled}
                autoComplete="off"
              />
              <p className="text-xs text-muted-foreground">
                Ayuda al agente a encontrar mejor la información del paso 2 aunque el cliente use otras palabras. Sin ella, busca por palabras exactas.
                {provider === 'openai' ? ' Puede ser la misma clave de arriba.' : ''}
              </p>
            </div>
          </details>
        </div>
      </Step>

      {/* Paso 2 */}
      <Step n={2} done={step2Done} title="Qué sabe tu agente" desc="Cuéntale sobre tu negocio como se lo explicarías a un vendedor nuevo.">
        <div className="space-y-2">
          <Label htmlFor="ai-prompt">Sobre tu negocio e instrucciones</Label>
          <Textarea
            id="ai-prompt"
            value={systemPrompt}
            onChange={(e) => setSystemPrompt(e.target.value)}
            placeholder={'Ejemplo:\nSomos James Bark, tienda de ropa y accesorios para mascotas en Guatemala.\nHorario: lunes a sábado de 9:00 a 18:00.\nEnvíos a toda Guatemala en 24-48 h.\nSé amable, breve y usa “usted”.\nNo prometas descuentos; si el cliente quiere pagar o pide algo que no sabes, pasa el chat a un asesor.'}
            rows={8}
            disabled={disabled}
          />
        </div>
        <div className="mt-4">
          <AiKnowledgeCard
            accountId={accountId}
            canEdit={canEdit}
            hasEmbeddingsKey={embeddingsKeyEdited ? embeddingsKey.trim().length > 0 : hasStoredEmbeddingsKey}
          />
        </div>
      </Step>

      {/* Paso 3 */}
      <Step n={3} done={step3Done} title="Cómo se comporta" desc="Decide si el agente solo ayuda a tus asesores o si también responde solo.">
        <div className="space-y-3">
          <label className="flex items-center justify-between gap-4 rounded-lg border p-3">
            <div>
              <p className="text-sm font-medium">Encender el agente</p>
              <p className="text-xs text-muted-foreground">Tus asesores ven el botón “Redactar con IA” en cada chat.</p>
            </div>
            <Switch checked={isActive} onCheckedChange={setIsActive} disabled={disabled} />
          </label>
          <label className="flex items-center justify-between gap-4 rounded-lg border p-3">
            <div>
              <p className="text-sm font-medium">Responder solo a los clientes</p>
              <p className="text-xs text-muted-foreground">Contesta los mensajes nuevos cuando el chat no tiene asesor asignado ni lo atiende un flujo.</p>
            </div>
            <Switch checked={autoReplyEnabled} onCheckedChange={setAutoReplyEnabled} disabled={disabled || !isActive} />
          </label>

          <div className={`grid gap-4 rounded-lg border p-3 sm:grid-cols-2 ${!autoReplyEnabled ? 'opacity-50' : ''}`}>
            <div className="space-y-2">
              <Label htmlFor="ai-max">¿Cuántas veces responde antes de pasar a una persona?</Label>
              <Input
                id="ai-max"
                type="number"
                min={1}
                max={20}
                value={maxPerConversation}
                onChange={(e) => setMaxPerConversation(Math.min(20, Math.max(1, Number(e.target.value) || 1)))}
                disabled={disabled || !autoReplyEnabled}
                className="w-24"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="ai-handoff">¿A quién le pasa el chat?</Label>
              <Select
                value={handoffAgentId || HANDOFF_QUEUE}
                onValueChange={(v) => setHandoffAgentId(!v || v === HANDOFF_QUEUE ? '' : v)}
                disabled={disabled || !autoReplyEnabled}
              >
                <SelectTrigger id="ai-handoff"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={HANDOFF_QUEUE}>A cualquier asesor disponible</SelectItem>
                  {members.map((m) => (
                    <SelectItem key={m.user_id} value={m.user_id}>{memberLabel(m)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        </div>
      </Step>

      {/* Guardar */}
      <div className="sticky bottom-0 z-10 flex items-center justify-between gap-3 rounded-xl border bg-background/95 p-3 backdrop-blur">
        {configured ? (
          <Button variant="ghost" onClick={handleRemove} disabled={!canEdit || removing} className="text-destructive hover:text-destructive">
            {removing ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Trash2 className="mr-2 h-4 w-4" />}
            Borrar configuración
          </Button>
        ) : (
          <span className="text-xs text-muted-foreground">Al terminar, guarda y luego pruébalo en la pestaña “Probar”.</span>
        )}
        <Button onClick={handleSave} disabled={disabled}>
          {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          Guardar cambios
        </Button>
      </div>
    </div>
  );
}

function Step({
  n,
  done,
  title,
  desc,
  children,
}: {
  n: number;
  done: boolean;
  title: string;
  desc: string;
  children: ReactNode;
}) {
  return (
    <section className="rounded-xl border bg-card p-5">
      <div className="mb-4 flex items-start gap-3">
        <span
          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-bold ${done ? 'bg-emerald-500 text-white' : 'bg-primary/10 text-primary'}`}
        >
          {done ? <CheckCircle2 className="h-4 w-4" /> : n}
        </span>
        <div>
          <h3 className="font-semibold">Paso {n}: {title}</h3>
          <p className="text-sm text-muted-foreground">{desc}</p>
        </div>
      </div>
      {children}
    </section>
  );
}
