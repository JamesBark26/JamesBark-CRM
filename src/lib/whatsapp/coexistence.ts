/**
 * WhatsApp Business app coexistence + Embedded Signup helpers.
 *
 * Coexistence keeps the WhatsApp Business app on the business's phone
 * working while the same number is connected to the Cloud API. The
 * number is onboarded through Meta's Embedded Signup popup (Facebook
 * Login for Business with a WhatsApp Embedded Signup configuration),
 * which hands the browser a short-lived `code`. The server exchanges
 * that code for a business-integration system-user token, subscribes
 * the WABA to the app and — for coexistence — fires the two one-shot
 * sync requests Meta requires within 24 hours (contacts, then chat
 * history). Docs: "Onboard WhatsApp Business app users".
 *
 * The Embedded Signup app is the Tech Provider app (it may differ from
 * the app used for Messenger / Instagram), so it has its own env vars:
 *
 *   NEXT_PUBLIC_WA_ES_APP_ID     Tech Provider app id (public)
 *   NEXT_PUBLIC_WA_ES_CONFIG_ID  Facebook Login for Business config id (public)
 *   WA_ES_APP_SECRET             that app's secret (server only)
 *
 * Webhook signatures from that app are checked against META_APP_SECRET,
 * which already accepts a comma-separated list — add this app's secret
 * there too.
 */

import { MetaApiError } from './meta-api'

/** Newer than the rest of the client: smb_app_data needs a recent version. */
const GRAPH_VERSION = 'v23.0'
const GRAPH_BASE = `https://graph.facebook.com/${GRAPH_VERSION}`

export interface EmbeddedSignupEnv {
  appId: string
  configId: string
  appSecret: string
}

/** Server-side view of the Embedded Signup settings; null when incomplete. */
export function getEmbeddedSignupEnv(): EmbeddedSignupEnv | null {
  const appId = process.env.NEXT_PUBLIC_WA_ES_APP_ID?.trim()
  const configId = process.env.NEXT_PUBLIC_WA_ES_CONFIG_ID?.trim()
  const appSecret = process.env.WA_ES_APP_SECRET?.trim()
  if (!appId || !configId || !appSecret) return null
  return { appId, configId, appSecret }
}

async function graphError(response: Response, fallback: string): Promise<MetaApiError> {
  let message = fallback
  let envelope:
    | {
        message?: string
        code?: number
        error_subcode?: number
        type?: string
        fbtrace_id?: string
        error_data?: { details?: string }
      }
    | undefined
  try {
    const data = (await response.json()) as { error?: typeof envelope }
    envelope = data.error
    if (envelope?.message) message = envelope.message
  } catch {
    // Non-JSON body — keep the fallback message.
  }
  return new MetaApiError(message, {
    code: typeof envelope?.code === 'number' ? envelope.code : null,
    subcode: typeof envelope?.error_subcode === 'number' ? envelope.error_subcode : null,
    type: envelope?.type ?? null,
    fbtraceId: envelope?.fbtrace_id ?? null,
    httpStatus: response.status,
    details: envelope?.error_data?.details ?? null,
  })
}

/**
 * Exchange the Embedded Signup `code` for the business integration
 * system-user access token. Codes are single-use and expire in ~30s,
 * so this must run as soon as the popup returns.
 */
export async function exchangeEmbeddedSignupCode(args: {
  code: string
  env: EmbeddedSignupEnv
  /** Extra redirect_uri candidates (e.g. the page that opened the popup). */
  redirectUris?: string[]
}): Promise<string> {
  const { code, env } = args
  // Meta binds the code to the redirect_uri of the dialog that issued it.
  // With the JS SDK that is usually none at all, but depending on the
  // browser path it can be the SDK's login_success page or the page URL.
  // A failed validation (subcode 36008) does not burn the code, so try
  // the candidates in order and stop at the first success.
  // Codes issued through the JS SDK (FB.login) are validated against an
  // EMPTY redirect_uri: the parameter must be present with no value.
  const candidates: Array<string | null> = [
    '',
    null,
    // The JS SDK's popup uses its cross-domain arbiter as redirect_uri.
    'https://staticxx.facebook.com/x/connect/xd_arbiter/?version=46',
    ...(args.redirectUris ?? []),
    'https://www.facebook.com/connect/login_success.html',
  ]
  const seen = new Set<string>()
  let lastError: MetaApiError | null = null
  let firstError: MetaApiError | null = null
  for (const redirectUri of candidates) {
    const key = redirectUri === null ? '<none>' : redirectUri
    if (seen.has(key)) continue
    seen.add(key)
    const url = new URL(`${GRAPH_BASE}/oauth/access_token`)
    url.searchParams.set('client_id', env.appId)
    url.searchParams.set('client_secret', env.appSecret)
    url.searchParams.set('code', code)
    if (redirectUri != null) url.searchParams.set('redirect_uri', redirectUri)
    const response = await fetch(url.toString(), { method: 'GET' })
    if (response.ok) {
      const data = (await response.json()) as { access_token?: string }
      if (data.access_token) return data.access_token
      throw new MetaApiError('Meta token exchange returned no access_token', {
        httpStatus: response.status,
      })
    }
    lastError = await graphError(response, `Meta token exchange failed: ${response.status}`)
    // A wrong candidate fails as a redirect_uri mismatch (36008) or as
    // "domain isn't included in the app's domains"; keep trying, and
    // report the first, most telling error if all fail.
    firstError ??= lastError
    console.warn('[coexistence] code exchange attempt failed', {
      redirect_uri: redirectUri,
      code: lastError.code,
      subcode: lastError.subcode,
      message: lastError.message,
    })
  }
  throw firstError ?? lastError ?? new MetaApiError('Meta token exchange failed', { httpStatus: 0 })
}

/**
 * WABA ids the business granted to this token. Used when the popup's
 * WA_EMBEDDED_SIGNUP session message never reached the page (blocked
 * window messaging, popup closed early, browser quirks): the token's
 * granular scopes still name the WhatsApp Business Account(s).
 */
export async function getGrantedWabaIds(args: {
  accessToken: string
  env: EmbeddedSignupEnv
}): Promise<string[]> {
  const { accessToken, env } = args
  const url = new URL(`${GRAPH_BASE}/debug_token`)
  url.searchParams.set('input_token', accessToken)
  url.searchParams.set('access_token', `${env.appId}|${env.appSecret}`)
  const response = await fetch(url.toString(), { method: 'GET' })
  if (!response.ok) {
    throw await graphError(response, `Meta debug_token failed: ${response.status}`)
  }
  const data = (await response.json()) as {
    data?: { granular_scopes?: Array<{ scope?: string; target_ids?: string[] }> }
  }
  const ids = new Set<string>()
  for (const s of data.data?.granular_scopes ?? []) {
    if (s.scope === 'whatsapp_business_management' || s.scope === 'whatsapp_business_messaging') {
      for (const id of s.target_ids ?? []) ids.add(id)
    }
  }
  return [...ids]
}

export type SmbSyncType = 'smb_app_state_sync' | 'history'

/**
 * Ask Meta to start syncing the business app's contacts
 * (`smb_app_state_sync`) or chat history (`history`). Each can be called
 * only once per onboarding, within 24h of it. Results arrive through
 * the matching webhook fields. Returns Meta's `request_id`.
 */
export async function requestSmbAppDataSync(args: {
  phoneNumberId: string
  accessToken: string
  syncType: SmbSyncType
}): Promise<string | null> {
  const { phoneNumberId, accessToken, syncType } = args
  const response = await fetch(`${GRAPH_BASE}/${phoneNumberId}/smb_app_data`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ messaging_product: 'whatsapp', sync_type: syncType }),
  })
  if (!response.ok) {
    throw await graphError(response, `Meta smb_app_data (${syncType}) failed: ${response.status}`)
  }
  const data = (await response.json()) as { request_id?: string }
  return data.request_id ?? null
}

export interface PhonePlatformStatus {
  isOnBizApp: boolean | null
  platformType: string | null
}

/**
 * Whether the number is in coexistence mode. Success is
 * `is_on_biz_app: true` with `platform_type: "CLOUD_API"`.
 */
export async function getPhonePlatformStatus(args: {
  phoneNumberId: string
  accessToken: string
}): Promise<PhonePlatformStatus> {
  const { phoneNumberId, accessToken } = args
  const response = await fetch(
    `${GRAPH_BASE}/${phoneNumberId}?fields=is_on_biz_app,platform_type`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  )
  if (!response.ok) {
    throw await graphError(response, `Meta phone status failed: ${response.status}`)
  }
  const data = (await response.json()) as { is_on_biz_app?: boolean; platform_type?: string }
  return {
    isOnBizApp: typeof data.is_on_biz_app === 'boolean' ? data.is_on_biz_app : null,
    platformType: data.platform_type ?? null,
  }
}
