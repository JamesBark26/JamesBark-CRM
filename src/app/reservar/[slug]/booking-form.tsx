"use client";

import { useEffect, useMemo, useState } from "react";
import { CalendarCheck, Loader2 } from "lucide-react";

interface ApptType { id: string; name: string; duration_min: number; color: string; description: string | null }
interface Info { business_name: string | null; timezone: string; max_days_ahead: number; open_days: number[]; types: ApptType[] }

function addDays(day: string, n: number) {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

export function BookingForm({ slug }: { slug: string }) {
  const [info, setInfo] = useState<Info | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [typeId, setTypeId] = useState("");
  const [day, setDay] = useState("");
  const [slots, setSlots] = useState<string[] | null>(null);
  const [time, setTime] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [notes, setNotes] = useState("");
  const [website, setWebsite] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ type: string; date: string; time: string; business: string | null } | null>(null);

  useEffect(() => {
    void fetch(`/api/public/booking/${encodeURIComponent(slug)}`)
      .then(async (r) => {
        if (!r.ok) return setNotFound(true);
        const j = (await r.json()) as Info;
        setInfo(j);
        if (j.types[0]) setTypeId(j.types[0].id);
      })
      .catch(() => setNotFound(true));
  }, [slug]);

  const days = useMemo(() => {
    if (!info) return [];
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: info.timezone }).format(new Date());
    const out: string[] = [];
    for (let i = 0; i <= Math.min(info.max_days_ahead, 60) && out.length < 21; i++) {
      const d = addDays(today, i);
      const [y, m, dd] = d.split("-").map(Number);
      if (info.open_days.includes(new Date(Date.UTC(y, m - 1, dd)).getUTCDay())) out.push(d);
    }
    return out;
  }, [info]);

  useEffect(() => {
    if (!day && days[0]) setDay(days[0]);
  }, [days, day]);

  useEffect(() => {
    if (!typeId || !day) return;
    setSlots(null);
    setTime("");
    void fetch(`/api/public/booking/${encodeURIComponent(slug)}/slots?type_id=${typeId}&day=${day}`)
      .then((r) => r.json())
      .then((j) => setSlots(j.slots ?? []))
      .catch(() => setSlots([]));
  }, [slug, typeId, day]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!time) return setError("Elige una hora");
    setSending(true);
    try {
      const r = await fetch(`/api/public/booking/${encodeURIComponent(slug)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type_id: typeId, day, time, name, phone, notes, website }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? "No se pudo reservar");
      setDone(j);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error");
      if (typeId && day) {
        void fetch(`/api/public/booking/${encodeURIComponent(slug)}/slots?type_id=${typeId}&day=${day}`)
          .then((r) => r.json())
          .then((j) => setSlots(j.slots ?? []));
      }
    } finally {
      setSending(false);
    }
  };

  const card = "rounded-2xl bg-background p-6 shadow-sm";

  if (notFound) return <div className={card}><p className="text-center text-muted-foreground">Este link de reservas no está disponible.</p></div>;
  if (!info) return <div className="flex justify-center py-20"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;

  if (done) {
    return (
      <div className={`${card} space-y-3 text-center`}>
        <CalendarCheck className="mx-auto h-12 w-12 text-green-600" />
        <h1 className="text-xl font-bold">¡Cita reservada!</h1>
        <p><b>{done.type}</b></p>
        <p>{done.date} · {done.time}</p>
        {done.business && <p className="text-muted-foreground">{done.business}</p>}
        <p className="pt-2 text-sm text-muted-foreground">Te contactaremos por WhatsApp si hay algún cambio.</p>
      </div>
    );
  }

  const dayLabel = (d: string) => {
    const [y, m, dd] = d.split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1, dd));
    return {
      wd: dt.toLocaleDateString("es-GT", { weekday: "short", timeZone: "UTC" }),
      n: dd,
      mo: dt.toLocaleDateString("es-GT", { month: "short", timeZone: "UTC" }),
    };
  };

  return (
    <form onSubmit={submit} className={`${card} space-y-5`}>
      <div>
        <p className="text-sm text-muted-foreground">Reserva tu cita</p>
        <h1 className="text-2xl font-bold">{info.business_name || "Reservar"}</h1>
      </div>

      {!info.types.length ? (
        <p className="text-muted-foreground">No hay servicios disponibles por ahora.</p>
      ) : (
        <>
          <div className="space-y-2">
            <p className="text-sm font-semibold">1. Servicio</p>
            <div className="grid gap-2">
              {info.types.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTypeId(t.id)}
                  className={`rounded-lg border-2 p-3 text-left ${typeId === t.id ? "border-primary bg-primary/5" : "border-transparent bg-muted/50"}`}
                >
                  <span className="mr-2 inline-block h-2.5 w-2.5 rounded-full" style={{ background: t.color }} />
                  <b>{t.name}</b> <span className="text-sm text-muted-foreground">· {t.duration_min} min</span>
                  {t.description && <p className="mt-1 text-xs text-muted-foreground">{t.description}</p>}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-sm font-semibold">2. Fecha</p>
            <div className="flex gap-2 overflow-x-auto pb-1">
              {days.map((d) => {
                const l = dayLabel(d);
                return (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setDay(d)}
                    className={`flex w-14 shrink-0 flex-col items-center rounded-lg border py-2 text-xs ${day === d ? "border-primary bg-primary text-primary-foreground" : "bg-background"}`}
                  >
                    <span className="capitalize">{l.wd}</span>
                    <span className="text-lg font-bold">{l.n}</span>
                    <span className="capitalize">{l.mo}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-sm font-semibold">3. Hora</p>
            {slots === null ? (
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            ) : !slots.length ? (
              <p className="text-sm text-muted-foreground">No hay horarios libres este día. Prueba otra fecha.</p>
            ) : (
              <div className="grid grid-cols-4 gap-2">
                {slots.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setTime(s)}
                    className={`rounded-lg border py-2 text-sm font-medium ${time === s ? "border-primary bg-primary text-primary-foreground" : "bg-background"}`}
                  >
                    {s}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-2">
            <p className="text-sm font-semibold">4. Tus datos</p>
            <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Nombre completo" className="h-11 w-full rounded-lg border bg-background px-3" />
            <input required type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="WhatsApp (ej. 5555 5555)" className="h-11 w-full rounded-lg border bg-background px-3" />
            <textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Comentario (opcional)" rows={2} className="w-full rounded-lg border bg-background p-3" />
            <input tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} className="hidden" aria-hidden="true" />
          </div>

          {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}

          <button type="submit" disabled={sending || !time} className="flex h-12 w-full items-center justify-center rounded-lg bg-primary font-semibold text-primary-foreground disabled:opacity-50">
            {sending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Confirmar reserva
          </button>
        </>
      )}
    </form>
  );
}
