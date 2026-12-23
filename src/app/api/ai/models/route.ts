import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { decrypt } from '@/lib/whatsapp/encryption'
import type { AiProvider } from '@/lib/ai/types'
import { normalizeOpenAiCompatibleBaseUrl } from '@/lib/ai/providers/openai-compatible'
import { canReuseStoredAiKey } from '@/lib/ai/stored-key'

/**
 * POST /api/ai/models  (admin+)
 * Body: { provider, base_url?, api_key? }
 * Pregunta al proveedor qué modelos de texto tiene disponibles con esa
 * clave (o la guardada). Devuelve { models: [{ id, name }] }. No guarda nada.
 */
const GEMINI_HOST = 'generativelanguage.googleapis.com'
const SKIP = /(embed|audio|tts|transcri|realtime|image|imagen|vision-preview|live|whisper|dall-e|moderation|search|computer|veo|lyria|omni|robotics|aqa|babbage|davinci|codex|sora|deep-research|native)/i

type Model = { id: string; name: string }

async function getJson(url: string, headers: Record<string, string>) {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(15_000) })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const msg = data?.error?.message ?? data?.error ?? `El proveedor respondió ${res.status}`
    throw new Error(typeof msg === 'string' ? msg : 'Clave rechazada por el proveedor')
  }
  return data
}

export async function POST(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('admin')
    const limit = checkRateLimit(`ai-models:${userId}`, RATE_LIMITS.adminAction)
    if (!limit.success) return rateLimitResponse(limit)

    const body = await request.json().catch(() => null)
    const provider = body?.provider as AiProvider
    if (provider !== 'openai' && provider !== 'anthropic' && provider !== 'openai_compatible') {
      return NextResponse.json({ error: 'Proveedor inválido' }, { status: 400 })
    }
    let baseUrl: string | null = null
    if (provider === 'openai_compatible') {
      try {
        baseUrl = normalizeOpenAiCompatibleBaseUrl(String(body?.base_url ?? ''))
      } catch {
        return NextResponse.json({ error: 'URL del proveedor inválida' }, { status: 400 })
      }
    }

    let key = typeof body?.api_key === 'string' ? body.api_key.trim() : ''
    if (!key) {
      const { data } = await supabase
        .from('ai_configs')
        .select('api_key, provider, base_url')
        .eq('account_id', accountId)
        .maybeSingle()
      const existing = data as { api_key: string; provider: AiProvider; base_url: string | null } | null
      if (!existing?.api_key || !canReuseStoredAiKey(existing, provider, baseUrl)) {
        return NextResponse.json({ error: 'Pega la clave para ver los modelos.' }, { status: 400 })
      }
      try {
        key = decrypt(existing.api_key)
      } catch {
        return NextResponse.json({ error: 'Vuelve a pegar la clave.' }, { status: 400 })
      }
    }

    let models: Model[] = []
    try {
      if (provider === 'openai') {
        const d = await getJson('https://api.openai.com/v1/models', { Authorization: `Bearer ${key}` })
        models = (d.data ?? [])
          .map((m: { id: string }) => m.id)
          .filter((id: string) => /^(gpt-|o\d|chatgpt)/.test(id) && !SKIP.test(id))
          .map((id: string) => ({ id, name: id }))
      } else if (provider === 'anthropic') {
        const d = await getJson('https://api.anthropic.com/v1/models?limit=100', {
          'x-api-key': key,
          'anthropic-version': '2023-06-01',
        })
        models = (d.data ?? []).map((m: { id: string; display_name?: string }) => ({ id: m.id, name: m.display_name ?? m.id }))
      } else if (baseUrl && new URL(baseUrl).hostname === GEMINI_HOST) {
        const d = await getJson(`https://${GEMINI_HOST}/v1beta/models?pageSize=200`, { 'x-goog-api-key': key })
        models = (d.models ?? [])
          .filter(
            (m: { name: string; supportedGenerationMethods?: string[] }) =>
              m.supportedGenerationMethods?.includes('generateContent') && /gemini/.test(m.name) && !SKIP.test(m.name),
          )
          .map((m: { name: string; displayName?: string }) => ({
            id: m.name.replace(/^models\//, ''),
            name: m.displayName ?? m.name.replace(/^models\//, ''),
          }))
      } else if (baseUrl) {
        const d = await getJson(`${baseUrl}/models`, { Authorization: `Bearer ${key}` })
        models = (d.data ?? []).map((m: { id: string }) => ({ id: m.id, name: m.id }))
      }
    } catch (err) {
      return NextResponse.json({ error: err instanceof Error ? err.message : 'No se pudo consultar' }, { status: 400 })
    }

    const seen = new Set<string>()
    models = models.filter((m) => !seen.has(m.id) && seen.add(m.id)).sort((a, b) => b.id.localeCompare(a.id))
    return NextResponse.json({ models })
  } catch (err) {
    return toErrorResponse(err)
  }
}
