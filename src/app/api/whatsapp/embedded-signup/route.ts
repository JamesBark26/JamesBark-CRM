import { NextResponse } from 'next/server'
import { registerWithHub } from '@/lib/meta/forwarding'
import { createClient as createAdminClient } from '@supabase/supabase-js'
import {
  ForbiddenError,
  UnauthorizedError,
  requireRole,
  toErrorResponse,
} from '@/lib/auth/account'
import {
  MetaApiError,
  listWabaPhoneNumbers,
  subscribeWabaToApp,
  verifyPhoneNumber,
} from '@/lib/whatsapp/meta-api'
import {
  exchangeEmbeddedSignupCode,
  getEmbeddedSignupEnv,
  getGrantedWabaIds,
  requestSmbAppDataSync,
} from '@/lib/whatsapp/coexistence'
import { isNumericMetaId } from '@/lib/whatsapp/waba-pairing'
import { encrypt } from '@/lib/whatsapp/encryption'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let _adminClient: any = null
function supabaseAdmin() {
  if (!_adminClient) {
    _adminClient = createAdminClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
    )
  }
  return _adminClient
}

function describeMetaError(err: unknown): { message: string; meta: Record<string, unknown> | null } {
  if (err instanceof MetaApiError) {
    return {
      message: err.details || err.message,
      meta: {
        code: err.code,
        subcode: err.subcode,
        fbtrace_id: err.fbtraceId,
        message: err.message,
      },
    }
  }
  return { message: err instanceof Error ? err.message : String(err), meta: null }
}

function metaFailure(step: string, err: unknown, status = 502) {
  const { message, meta } = describeMetaError(err)
  console.error(`[whatsapp/embedded-signup] ${step} failed:`, message, meta)
  return NextResponse.json(
    { error: `Meta rechazó el paso "${step}": ${message}`, step, meta },
    { status },
  )
}

/**
 * GET /api/whatsapp/embedded-signup
 *
 * Tells the settings page whether the Embedded Signup button can be
 * offered (all env vars present) and returns the public ids it needs.
 */
export async function GET() {
  try {
    await requireRole('admin')
    const env = getEmbeddedSignupEnv()
    return NextResponse.json({
      enabled: env != null,
      app_id: env?.appId ?? null,
      config_id: env?.configId ?? null,
    })
  } catch (error) {
    if (error instanceof UnauthorizedError || error instanceof ForbiddenError) {
      return toErrorResponse(error)
    }
    return NextResponse.json({ enabled: false }, { status: 500 })
  }
}

/**
 * POST /api/whatsapp/embedded-signup
 *
 * Body: { code, waba_id, phone_number_id?, coexistence }
 *
 * Finishes an Embedded Signup run started in the browser:
 *   1. exchange the code for the business integration token
 *   2. resolve + verify the phone number under the WABA
 *   3. subscribe the WABA to the app (webhooks)
 *   4. save the encrypted config for this account
 *   5. coexistence only: request the contacts + history syncs
 *
 * Coexistence numbers are already registered by the WhatsApp Business
 * app, so /register is skipped (Meta's docs say not to call it).
 */
export async function POST(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('admin')

    const limit = checkRateLimit(`whatsapp-admin:${userId}`, RATE_LIMITS.whatsappAdmin)
    if (!limit.success) return rateLimitResponse(limit)

    const env = getEmbeddedSignupEnv()
    if (!env) {
      return NextResponse.json(
        {
          error:
            'La conexión con Facebook no está configurada en el servidor. Faltan NEXT_PUBLIC_WA_ES_APP_ID, NEXT_PUBLIC_WA_ES_CONFIG_ID o WA_ES_APP_SECRET.',
        },
        { status: 503 },
      )
    }

    const body = (await request.json().catch(() => null)) as {
      code?: unknown
      waba_id?: unknown
      phone_number_id?: unknown
      coexistence?: unknown
      page_url?: unknown
    } | null

    const code = typeof body?.code === 'string' ? body.code.trim() : ''
    let wabaId = typeof body?.waba_id === 'string' ? body.waba_id.trim() : ''
    const requestedPhoneId =
      typeof body?.phone_number_id === 'string' ? body.phone_number_id.trim() : ''
    const coexistence = body?.coexistence === true

    if (!code) {
      return NextResponse.json({ error: 'Falta el código de autorización de Facebook.' }, { status: 400 })
    }
    if (wabaId && !isNumericMetaId(wabaId)) {
      return NextResponse.json({ error: 'Identificador de cuenta de WhatsApp inválido.' }, { status: 400 })
    }
    if (requestedPhoneId && !isNumericMetaId(requestedPhoneId)) {
      return NextResponse.json({ error: 'Identificador de número inválido.' }, { status: 400 })
    }

    // 1. Code → token. Must happen right away: codes expire in ~30s.
    let accessToken: string
    try {
      const site = process.env.NEXT_PUBLIC_SITE_URL?.trim().replace(/\/+$/, '')
      const pageUrl = typeof body?.page_url === 'string' ? body.page_url : ''
      const redirectUris = site
        ? [`${site}/`, ...(pageUrl.startsWith(`${site}/`) ? [pageUrl] : [])]
        : []
      accessToken = await exchangeEmbeddedSignupCode({ code, env, redirectUris })
    } catch (err) {
      return metaFailure('intercambio de código', err, 400)
    }

    // The popup's session message (which carries the WABA id) does not
    // always reach the page. Fall back to the WABA(s) granted to the token.
    if (!wabaId) {
      let granted: string[]
      try {
        granted = await getGrantedWabaIds({ accessToken, env })
      } catch (err) {
        return metaFailure('identificar la cuenta de WhatsApp', err)
      }
      if (granted.length !== 1) {
        return NextResponse.json(
          {
            error:
              granted.length === 0
                ? 'Facebook no compartió ninguna cuenta de WhatsApp con la app. Vuelve a conectar y completa todos los pasos de la ventana.'
                : 'Se compartieron varias cuentas de WhatsApp. Vuelve a conectar y elige solo la cuenta de este número.',
          },
          { status: 400 },
        )
      }
      wabaId = granted[0]
    }

    // 2. Which number? Coexistence onboarding only reports the WABA id,
    // so list the numbers under it. A freshly converted business app
    // account holds exactly one.
    let phoneNumberId = requestedPhoneId
    if (!phoneNumberId) {
      let numbers
      try {
        numbers = await listWabaPhoneNumbers({ wabaId, accessToken })
      } catch (err) {
        return metaFailure('listar números', err)
      }
      if (numbers.length === 0) {
        return NextResponse.json(
          { error: 'La cuenta de WhatsApp conectada no tiene ningún número.' },
          { status: 400 },
        )
      }
      if (numbers.length > 1) {
        return NextResponse.json(
          {
            error:
              'La cuenta de WhatsApp tiene varios números. Conecta de nuevo eligiendo un solo número.',
            numbers: numbers.map((n) => ({
              id: n.id,
              display_phone_number: n.display_phone_number ?? null,
            })),
          },
          { status: 409 },
        )
      }
      phoneNumberId = numbers[0].id
    }

    // One number ↔ one account (see POST /api/whatsapp/config, issue #136).
    const { data: claimed, error: claimedError } = await supabaseAdmin()
      .from('whatsapp_config')
      .select('account_id')
      .eq('phone_number_id', phoneNumberId)
      .neq('account_id', accountId)
      .maybeSingle()
    if (claimedError) {
      console.error('[whatsapp/embedded-signup] ownership check failed:', claimedError)
      return NextResponse.json({ error: 'No se pudo validar el número.' }, { status: 500 })
    }
    if (claimed) {
      return NextResponse.json(
        { error: 'Este número ya está conectado a otra cuenta del CRM.' },
        { status: 409 },
      )
    }

    let phoneInfo
    try {
      phoneInfo = await verifyPhoneNumber({ phoneNumberId, accessToken })
    } catch (err) {
      return metaFailure('verificar número', err)
    }

    // 3. Webhooks. Without this subscription Meta delivers nothing.
    try {
      await subscribeWabaToApp({ wabaId, accessToken })
    } catch (err) {
      return metaFailure('suscribir la cuenta a la app', err)
    }

    // 4. Save.
    const { data: existing } = await supabase
      .from('whatsapp_config')
      .select('id, verify_token')
      .eq('account_id', accountId)
      .maybeSingle()

    let encryptedToken: string
    try {
      encryptedToken = encrypt(accessToken)
    } catch (err) {
      console.error('[whatsapp/embedded-signup] encryption failed:', err)
      return NextResponse.json(
        { error: 'No se pudo cifrar el token. Revisa ENCRYPTION_KEY en el servidor.' },
        { status: 500 },
      )
    }

    const now = new Date().toISOString()
    const row = {
      phone_number_id: phoneNumberId,
      waba_id: wabaId,
      access_token: encryptedToken,
      verify_token: existing?.verify_token ?? null,
      status: 'connected',
      connected_at: now,
      // Business app numbers are registered by the phone app itself.
      registered_at: coexistence ? now : null,
      subscribed_apps_at: now,
      last_registration_error: null,
      onboarding_method: coexistence ? 'coexistence' : 'embedded_signup',
      coexistence_onboarded_at: coexistence ? now : null,
      contacts_sync_request_id: null,
      contacts_sync_error: null,
      history_sync_request_id: null,
      history_sync_error: null,
      history_sync_status: coexistence ? 'pending' : null,
      history_sync_progress: null,
      last_account_event: null,
      last_account_event_at: null,
      updated_at: now,
    }

    if (existing) {
      const { error } = await supabase.from('whatsapp_config').update(row).eq('account_id', accountId)
      if (error) {
        console.error('[whatsapp/embedded-signup] update failed:', error)
        return NextResponse.json({ error: 'No se pudo guardar la configuración.' }, { status: 500 })
      }
    } else {
      const { error } = await supabase
        .from('whatsapp_config')
        .insert({ account_id: accountId, user_id: userId, ...row })
      if (error) {
        console.error('[whatsapp/embedded-signup] insert failed:', error)
        return NextResponse.json({ error: 'No se pudo guardar la configuración.' }, { status: 500 })
      }
    }

    // Multiempresa: si este CRM no es el hub, se registra para que el hub
    // le reenvíe los eventos de su WABA (antes de pedir el historial).
    await registerWithHub([{ id: wabaId, channel: 'whatsapp' }], phoneInfo?.verified_name ?? null)

    // 5. Coexistence syncs — contacts first, then history (Meta's order).
    // Each is one-shot; failures are recorded, not fatal: the number is
    // already connected and live messages flow regardless.
    let contactsSync: { request_id: string | null; error: string | null } | null = null
    let historySync: { request_id: string | null; error: string | null } | null = null
    if (coexistence) {
      contactsSync = { request_id: null, error: null }
      try {
        contactsSync.request_id = await requestSmbAppDataSync({
          phoneNumberId,
          accessToken,
          syncType: 'smb_app_state_sync',
        })
      } catch (err) {
        contactsSync.error = describeMetaError(err).message
        console.error('[whatsapp/embedded-signup] contacts sync failed:', contactsSync.error)
      }

      historySync = { request_id: null, error: null }
      try {
        historySync.request_id = await requestSmbAppDataSync({
          phoneNumberId,
          accessToken,
          syncType: 'history',
        })
      } catch (err) {
        historySync.error = describeMetaError(err).message
        console.error('[whatsapp/embedded-signup] history sync failed:', historySync.error)
      }

      const { error: syncSaveError } = await supabase
        .from('whatsapp_config')
        .update({
          contacts_sync_request_id: contactsSync.request_id,
          contacts_sync_error: contactsSync.error,
          history_sync_request_id: historySync.request_id,
          history_sync_error: historySync.error,
          history_sync_status: historySync.error ? null : 'in_progress',
          updated_at: new Date().toISOString(),
        })
        .eq('account_id', accountId)
      if (syncSaveError) {
        console.error('[whatsapp/embedded-signup] saving sync ids failed:', syncSaveError)
      }
    }

    return NextResponse.json({
      success: true,
      coexistence,
      phone_info: phoneInfo,
      waba_id: wabaId,
      contacts_sync: contactsSync,
      history_sync: historySync,
    })
  } catch (error) {
    if (error instanceof UnauthorizedError || error instanceof ForbiddenError) {
      return toErrorResponse(error)
    }
    console.error('[whatsapp/embedded-signup] unexpected error:', error)
    return NextResponse.json({ error: 'Error interno del servidor.' }, { status: 500 })
  }
}
