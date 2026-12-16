// Utilidades de horario para citas: zona horaria, horarios y espacios libres.

export interface BookingSettings {
  account_id: string;
  public_enabled: boolean;
  slug: string | null;
  business_name: string | null;
  timezone: string;
  hours: Record<string, [string, string][]>;
  slot_step_min: number;
  capacity: number;
  min_notice_hours: number;
  max_days_ahead: number;
  reminder_hours: number[];
}

export const DEFAULT_SETTINGS: Omit<BookingSettings, "account_id"> = {
  public_enabled: false,
  slug: null,
  business_name: null,
  timezone: "America/Guatemala",
  hours: {
    "1": [["09:00", "18:00"]],
    "2": [["09:00", "18:00"]],
    "3": [["09:00", "18:00"]],
    "4": [["09:00", "18:00"]],
    "5": [["09:00", "18:00"]],
    "6": [["09:00", "13:00"]],
  },
  slot_step_min: 30,
  capacity: 1,
  min_notice_hours: 2,
  max_days_ahead: 30,
  reminder_hours: [24, 2],
};

/** Minutos que la zona está adelantada respecto a UTC en ese instante. */
function tzOffsetMin(date: Date, tz: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(date);
  const g = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(g("year"), g("month") - 1, g("day"), g("hour"), g("minute"), g("second"));
  return Math.round((asUtc - date.getTime()) / 60000);
}

/** "2026-12-20" + "09:30" en la zona → Date (UTC). */
export function zonedToUtc(day: string, time: string, tz: string): Date {
  const [y, m, d] = day.split("-").map(Number);
  const [hh, mm] = time.split(":").map(Number);
  const guess = new Date(Date.UTC(y, m - 1, d, hh, mm));
  const off = tzOffsetMin(guess, tz);
  const first = new Date(guess.getTime() - off * 60000);
  const off2 = tzOffsetMin(first, tz);
  return off2 === off ? first : new Date(guess.getTime() - off2 * 60000);
}

/** Día de la semana (0=domingo) de una fecha "YYYY-MM-DD". */
export function weekday(day: string) {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** Fecha "YYYY-MM-DD" de hoy en la zona. */
export function todayIn(tz: string, base = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(base);
}

export function addDays(day: string, n: number) {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

const toMin = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
};
const toHHMM = (n: number) => `${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`;

export interface Busy {
  starts_at: string;
  ends_at: string;
}

/** Espacios libres ("HH:MM") de un día para una duración. */
export function availableSlots(
  s: Pick<BookingSettings, "timezone" | "hours" | "slot_step_min" | "capacity" | "min_notice_hours" | "max_days_ahead">,
  day: string,
  durationMin: number,
  busy: Busy[],
  now = new Date(),
): string[] {
  const today = todayIn(s.timezone, now);
  if (day < today || day > addDays(today, s.max_days_ahead)) return [];
  const ranges = s.hours[String(weekday(day))] ?? [];
  const earliest = now.getTime() + s.min_notice_hours * 3600_000;
  const out: string[] = [];
  for (const [a, b] of ranges) {
    for (let t = toMin(a); t + durationMin <= toMin(b); t += s.slot_step_min) {
      const start = zonedToUtc(day, toHHMM(t), s.timezone).getTime();
      const end = start + durationMin * 60000;
      if (start < earliest) continue;
      const overlapping = busy.filter(
        (x) => new Date(x.starts_at).getTime() < end && new Date(x.ends_at).getTime() > start,
      ).length;
      if (overlapping < s.capacity) out.push(toHHMM(t));
    }
  }
  return out;
}

export function formatWhen(iso: string, tz: string) {
  const d = new Date(iso);
  const date = d.toLocaleDateString("es-GT", { timeZone: tz, weekday: "long", day: "numeric", month: "long" });
  const time = d.toLocaleTimeString("es-GT", { timeZone: tz, hour: "numeric", minute: "2-digit" });
  return { date: date.charAt(0).toUpperCase() + date.slice(1), time };
}

export function confirmationText(a: { starts_at: string; type_name: string; business?: string | null; name?: string | null }, tz: string) {
  const { date, time } = formatWhen(a.starts_at, tz);
  return [
    `✅ *Cita confirmada*${a.name ? `, ${a.name}` : ""}`,
    "",
    `📌 *Servicio:* ${a.type_name}`,
    `📅 *Fecha:* ${date}`,
    `🕐 *Hora:* ${time}`,
    a.business ? `📍 *Lugar:* ${a.business}` : null,
    "",
    "Si necesitas cambiarla, respóndenos por este chat.",
  ]
    .filter((l) => l !== null)
    .join("\n");
}

export function reminderText(a: { starts_at: string; type_name: string; business?: string | null }, tz: string, hours: number) {
  const { date, time } = formatWhen(a.starts_at, tz);
  const when = hours >= 24 ? "mañana" : "pronto";
  return [
    `⏰ *Recordatorio:* tienes una cita ${when}.`,
    "",
    `📌 ${a.type_name}`,
    `📅 ${date} · 🕐 ${time}`,
    a.business ? `📍 ${a.business}` : null,
    "",
    "Si no puedes asistir, avísanos por aquí. ¡Te esperamos!",
  ]
    .filter((l) => l !== null)
    .join("\n");
}
