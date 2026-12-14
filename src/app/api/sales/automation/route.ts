// GET  /api/sales/automation — configuración + embudos, etapas y asesores
// PUT  /api/sales/automation — guarda la configuración (admin)
import { NextResponse } from "next/server";
import { getCurrentAccount, requireRole, toErrorResponse } from "@/lib/auth/account";

export const dynamic = "force-dynamic";

const COLS =
  "enabled, pipeline_id, new_stage_id, product_sent_stage_id, order_stage_id, auto_assign, agent_ids, stale_days";

export async function GET() {
  try {
    const ctx = await getCurrentAccount();
    const db = ctx.supabase;
    const [{ data: cfg }, { data: pipelines }, { data: members }] = await Promise.all([
      db.from("sales_automation").select(COLS).eq("account_id", ctx.accountId).maybeSingle(),
      db.from("pipelines").select("id, name, stages:pipeline_stages(id, name, position)").eq("account_id", ctx.accountId).order("created_at"),
      db.from("profiles").select("user_id, full_name, email, account_role").eq("account_id", ctx.accountId).order("full_name"),
    ]);
    return NextResponse.json({
      config: cfg ?? {
        enabled: false,
        pipeline_id: null,
        new_stage_id: null,
        product_sent_stage_id: null,
        order_stage_id: null,
        auto_assign: false,
        agent_ids: [],
        stale_days: 2,
      },
      pipelines: (pipelines ?? []).map((p) => ({
        ...p,
        stages: [...((p as { stages?: { position: number }[] }).stages ?? [])].sort((a, b) => a.position - b.position),
      })),
      members: (members ?? []).filter((m) => m.account_role !== "viewer"),
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function PUT(request: Request) {
  try {
    const ctx = await requireRole("admin");
    const b = (await request.json()) as Record<string, unknown>;
    const uuid = (v: unknown) =>
      typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v) ? v : null;
    const row = {
      account_id: ctx.accountId,
      enabled: b.enabled === true,
      pipeline_id: uuid(b.pipeline_id),
      new_stage_id: uuid(b.new_stage_id),
      product_sent_stage_id: uuid(b.product_sent_stage_id),
      order_stage_id: uuid(b.order_stage_id),
      auto_assign: b.auto_assign === true,
      agent_ids: Array.isArray(b.agent_ids) ? b.agent_ids.map(uuid).filter(Boolean) : [],
      stale_days: Math.min(60, Math.max(1, Math.round(Number(b.stale_days) || 2))),
      updated_at: new Date().toISOString(),
    };
    const { error } = await ctx.supabase.from("sales_automation").upsert(row, { onConflict: "account_id" });
    if (error) throw error;
    return NextResponse.json({ ok: true });
  } catch (err) {
    return toErrorResponse(err);
  }
}
