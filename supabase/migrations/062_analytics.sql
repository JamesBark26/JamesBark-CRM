-- Analíticas por empresa. Sólo la llama el servidor (service role) después
-- de validar que el usuario es admin de esa empresa.
CREATE OR REPLACE FUNCTION crm_analytics(
  p_account UUID,
  p_from TIMESTAMPTZ,
  p_to TIMESTAMPTZ,
  p_channel TEXT DEFAULT NULL,
  p_tz TEXT DEFAULT 'America/Guatemala'
) RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  result JSONB;
  v_pipeline UUID;
  v_stale INT;
BEGIN
  SELECT pipeline_id, stale_days INTO v_pipeline, v_stale FROM sales_automation WHERE account_id = p_account;
  IF v_pipeline IS NULL THEN
    SELECT id INTO v_pipeline FROM pipelines WHERE account_id = p_account ORDER BY created_at LIMIT 1;
  END IF;

  WITH conv AS (
    SELECT c.* FROM conversations c
    WHERE c.account_id = p_account AND (p_channel IS NULL OR c.channel = p_channel)
  ),
  msg AS (
    SELECT m.id, m.conversation_id, m.sender_type, m.created_at, c.channel
    FROM messages m JOIN conv c ON c.id = m.conversation_id
    WHERE m.created_at >= p_from AND m.created_at < p_to
      AND COALESCE(m.source, '') <> 'history'
  ),
  first_resp AS (
    -- Primera respuesta del negocio tras el primer mensaje del cliente,
    -- para conversaciones creadas en el rango.
    SELECT c.id, c.assigned_agent_id,
      EXTRACT(EPOCH FROM (
        (SELECT min(a.created_at) FROM messages a WHERE a.conversation_id = c.id AND a.sender_type = 'agent'
           AND a.created_at > fc.t)
        - fc.t)) / 60.0 AS minutes
    FROM conv c
    CROSS JOIN LATERAL (
      SELECT min(m.created_at) AS t FROM messages m WHERE m.conversation_id = c.id AND m.sender_type = 'customer'
    ) fc
    WHERE c.created_at >= p_from AND c.created_at < p_to AND fc.t IS NOT NULL
  ),
  last_msg AS (
    SELECT DISTINCT ON (m.conversation_id) m.conversation_id, m.sender_type
    FROM messages m JOIN conv c ON c.id = m.conversation_id
    WHERE c.status <> 'closed'
    ORDER BY m.conversation_id, m.created_at DESC
  ),
  ord AS (
    SELECT o.* FROM crm_orders o
    LEFT JOIN conversations c ON c.id = o.conversation_id
    WHERE o.account_id = p_account AND o.created_at >= p_from AND o.created_at < p_to
      AND (p_channel IS NULL OR c.channel = p_channel)
  ),
  appt AS (
    SELECT a.* FROM appointments a
    WHERE a.account_id = p_account AND a.starts_at >= p_from AND a.starts_at < p_to
  )
  SELECT jsonb_build_object(
    'summary', jsonb_build_object(
      'new_conversations', (SELECT count(*) FROM conv WHERE created_at >= p_from AND created_at < p_to),
      'inbound', (SELECT count(*) FROM msg WHERE sender_type = 'customer'),
      'outbound', (SELECT count(*) FROM msg WHERE sender_type = 'agent'),
      'avg_first_response_min', (SELECT round(avg(minutes)::numeric, 1) FROM first_resp WHERE minutes IS NOT NULL),
      'median_first_response_min', (SELECT round((percentile_cont(0.5) WITHIN GROUP (ORDER BY minutes))::numeric, 1) FROM first_resp WHERE minutes IS NOT NULL),
      'unanswered_now', (SELECT count(*) FROM last_msg WHERE sender_type = 'customer'),
      'orders', (SELECT count(*) FROM ord),
      'sales_total', (SELECT COALESCE(sum(total), 0) FROM ord),
      'appointments', (SELECT count(*) FROM appt),
      'appointments_done', (SELECT count(*) FROM appt WHERE status = 'done'),
      'appointments_no_show', (SELECT count(*) FROM appt WHERE status = 'no_show'),
      'appointments_cancelled', (SELECT count(*) FROM appt WHERE status = 'cancelled')
    ),
    'daily', (
      SELECT COALESCE(jsonb_agg(d ORDER BY d->>'day'), '[]'::jsonb) FROM (
        SELECT jsonb_build_object(
          'day', to_char(date_trunc('day', created_at AT TIME ZONE p_tz), 'YYYY-MM-DD'),
          'inbound', count(*) FILTER (WHERE sender_type = 'customer'),
          'outbound', count(*) FILTER (WHERE sender_type = 'agent'),
          'whatsapp', count(*) FILTER (WHERE sender_type = 'customer' AND channel = 'whatsapp'),
          'messenger', count(*) FILTER (WHERE sender_type = 'customer' AND channel = 'messenger'),
          'instagram', count(*) FILTER (WHERE sender_type = 'customer' AND channel = 'instagram')
        ) AS d
        FROM msg GROUP BY date_trunc('day', created_at AT TIME ZONE p_tz)
      ) x
    ),
    'heatmap', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object('dow', dow, 'hour', hr, 'count', n)), '[]'::jsonb) FROM (
        SELECT EXTRACT(DOW FROM created_at AT TIME ZONE p_tz)::int AS dow,
               EXTRACT(HOUR FROM created_at AT TIME ZONE p_tz)::int AS hr,
               count(*) AS n
        FROM msg WHERE sender_type = 'customer' GROUP BY 1, 2
      ) h
    ),
    'channels', (
      SELECT COALESCE(jsonb_object_agg(ch, n), '{}'::jsonb) FROM (
        SELECT COALESCE(channel, 'whatsapp') AS ch, count(*) AS n FROM conv
        WHERE created_at >= p_from AND created_at < p_to GROUP BY 1
      ) c
    ),
    'agents', (
      SELECT COALESCE(jsonb_agg(a ORDER BY (a->>'sales_total')::numeric DESC, (a->>'chats')::int DESC), '[]'::jsonb) FROM (
        SELECT jsonb_build_object(
          'user_id', p.user_id,
          'name', COALESCE(NULLIF(p.full_name, ''), p.email),
          'chats', (SELECT count(DISTINCT c.id) FROM conv c WHERE c.assigned_agent_id = p.user_id
                      AND EXISTS (SELECT 1 FROM msg m WHERE m.conversation_id = c.id)),
          'avg_first_response_min', (SELECT round(avg(f.minutes)::numeric, 1) FROM first_resp f
                      WHERE f.assigned_agent_id = p.user_id AND f.minutes IS NOT NULL),
          'orders', (SELECT count(*) FROM ord o WHERE o.created_by = p.user_id),
          'sales_total', (SELECT COALESCE(sum(o.total), 0) FROM ord o WHERE o.created_by = p.user_id),
          'appointments', (SELECT count(*) FROM appt ap WHERE ap.assigned_user = p.user_id)
        ) AS a
        FROM profiles p
        WHERE p.account_id = p_account AND p.account_role <> 'viewer'
          AND NOT EXISTS (SELECT 1 FROM platform_admins pa WHERE pa.user_id = p.user_id)
      ) ag
    ),
    'funnel', (
      SELECT jsonb_build_object(
        'pipeline', (SELECT name FROM pipelines WHERE id = v_pipeline),
        'stages', COALESCE((
          SELECT jsonb_agg(jsonb_build_object(
            'name', s.name, 'color', s.color,
            'count', (SELECT count(*) FROM deals d WHERE d.stage_id = s.id AND d.status = 'open'
                        AND (p_channel IS NULL OR d.source_channel = p_channel)),
            'value', (SELECT COALESCE(sum(d.value), 0) FROM deals d WHERE d.stage_id = s.id AND d.status = 'open'
                        AND (p_channel IS NULL OR d.source_channel = p_channel))
          ) ORDER BY s.position)
          FROM pipeline_stages s WHERE s.pipeline_id = v_pipeline
        ), '[]'::jsonb),
        'stale', (
          SELECT count(*) FROM deals d JOIN conversations c ON c.id = d.conversation_id
          WHERE d.pipeline_id = v_pipeline AND d.status = 'open'
            AND (p_channel IS NULL OR d.source_channel = p_channel)
            AND COALESCE(c.last_message_at, d.updated_at) < now() - make_interval(days => COALESCE(v_stale, 2))
        ),
        'won', (SELECT count(*) FROM deals d WHERE d.pipeline_id = v_pipeline AND d.status = 'won'
                  AND d.updated_at >= p_from AND d.updated_at < p_to),
        'lost', (SELECT count(*) FROM deals d WHERE d.pipeline_id = v_pipeline AND d.status = 'lost'
                  AND d.updated_at >= p_from AND d.updated_at < p_to)
      )
    )
  ) INTO result;
  RETURN result;
END $$;
REVOKE ALL ON FUNCTION crm_analytics(UUID, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, TEXT) FROM PUBLIC, anon, authenticated;

-- Comparativo de empresas para el Super Admin.
CREATE OR REPLACE FUNCTION platform_analytics(p_from TIMESTAMPTZ, p_to TIMESTAMPTZ) RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(jsonb_agg(x ORDER BY (x->>'inbound')::int DESC), '[]'::jsonb) FROM (
    SELECT jsonb_build_object(
      'account_id', a.id,
      'name', a.name,
      'logo_url', a.logo_url,
      'new_conversations', (SELECT count(*) FROM conversations c WHERE c.account_id = a.id AND c.created_at >= p_from AND c.created_at < p_to),
      'inbound', (SELECT count(*) FROM messages m JOIN conversations c ON c.id = m.conversation_id
                  WHERE c.account_id = a.id AND m.sender_type = 'customer' AND m.created_at >= p_from AND m.created_at < p_to
                    AND COALESCE(m.source, '') <> 'history'),
      'outbound', (SELECT count(*) FROM messages m JOIN conversations c ON c.id = m.conversation_id
                  WHERE c.account_id = a.id AND m.sender_type = 'agent' AND m.created_at >= p_from AND m.created_at < p_to
                    AND COALESCE(m.source, '') <> 'history'),
      'orders', (SELECT count(*) FROM crm_orders o WHERE o.account_id = a.id AND o.created_at >= p_from AND o.created_at < p_to),
      'sales_total', (SELECT COALESCE(sum(o.total), 0) FROM crm_orders o WHERE o.account_id = a.id AND o.created_at >= p_from AND o.created_at < p_to),
      'appointments', (SELECT count(*) FROM appointments ap WHERE ap.account_id = a.id AND ap.starts_at >= p_from AND ap.starts_at < p_to)
    ) AS x
    FROM accounts a WHERE a.is_company
  ) t;
$$;
REVOKE ALL ON FUNCTION platform_analytics(TIMESTAMPTZ, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
