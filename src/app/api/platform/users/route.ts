// GET /api/platform/users — todos los usuarios del CRM y su empresa.
import { NextResponse } from "next/server";
import { platformErrorResponse, requirePlatformAdmin } from "@/lib/platform/admin";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { db } = await requirePlatformAdmin();
    const [{ data: profiles }, { data: accounts }, { data: admins }] = await Promise.all([
      db.from("profiles").select("user_id, email, full_name, account_id, account_role, created_at").order("created_at"),
      db.from("accounts").select("id, name, is_company"),
      db.from("platform_admins").select("user_id"),
    ]);
    const acc = new Map((accounts ?? []).map((a) => [a.id, a]));
    const adminIds = new Set((admins ?? []).map((a) => a.user_id));
    const users = (profiles ?? []).map((p) => {
      const a = acc.get(p.account_id);
      return {
        email: p.email,
        name: p.full_name,
        role: p.account_role,
        company: a?.is_company ? a.name : null,
        super_admin: adminIds.has(p.user_id),
        created_at: p.created_at,
      };
    });
    return NextResponse.json({ users });
  } catch (err) {
    return platformErrorResponse(err);
  }
}
