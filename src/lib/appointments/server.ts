// Lógica de servidor compartida por las APIs de citas.
import type { SupabaseClient } from "@supabase/supabase-js";
import { availableSlots, DEFAULT_SETTINGS, zonedToUtc, type BookingSettings } from "./time";

export async function loadSettings(db: SupabaseClient, accountId: string): Promise<BookingSettings> {
  const { data } = await db.from("booking_settings").select("*").eq("account_id", accountId).maybeSingle();
  return { ...DEFAULT_SETTINGS, ...(data ?? {}), account_id: accountId } as BookingSettings;
}

export async function busyForDay(db: SupabaseClient, accountId: string, day: string, tz: string) {
  const from = zonedToUtc(day, "00:00", tz);
  const to = new Date(from.getTime() + 36 * 3600_000);
  const { data } = await db
    .from("appointments")
    .select("starts_at, ends_at")
    .eq("account_id", accountId)
    .eq("status", "confirmed")
    .lt("starts_at", to.toISOString())
    .gt("ends_at", new Date(from.getTime() - 12 * 3600_000).toISOString());
  return data ?? [];
}

export async function slotsFor(db: SupabaseClient, accountId: string, typeId: string, day: string) {
  const s = await loadSettings(db, accountId);
  const { data: type } = await db
    .from("appointment_types")
    .select("id, duration_min, active")
    .eq("id", typeId)
    .eq("account_id", accountId)
    .maybeSingle();
  if (!type || !type.active) return { settings: s, slots: [] as string[] };
  const busy = await busyForDay(db, accountId, day, s.timezone);
  return { settings: s, slots: availableSlots(s, day, type.duration_min, busy), duration: type.duration_min };
}

/** true si el espacio sigue libre (re-chequeo al guardar). */
export async function slotStillFree(
  db: SupabaseClient,
  accountId: string,
  startsAt: Date,
  endsAt: Date,
  capacity: number,
) {
  const { count } = await db
    .from("appointments")
    .select("id", { count: "exact", head: true })
    .eq("account_id", accountId)
    .eq("status", "confirmed")
    .lt("starts_at", endsAt.toISOString())
    .gt("ends_at", startsAt.toISOString());
  return (count ?? 0) < capacity;
}

export const APPT_COLS =
  "id, type_id, contact_id, conversation_id, assigned_user, starts_at, ends_at, status, customer_name, customer_phone, notes, source, created_at, type:appointment_types(name, color, duration_min), contact:contacts(name, phone)";
