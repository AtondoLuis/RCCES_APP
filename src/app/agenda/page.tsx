"use client";
import {Celebration,useMonth} from "@/components/celebration";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { ModuleShell } from "@/components/module-shell";
import { createClient } from "@/lib/supabase/client";

type EventItem = { key: string; id: string; kind: "mass" | "activity" | "event" | "birthday" | "notice"; title: string; date: string; time: string; description: string; eventType?: string };
type Reminder = { id: string; event_key: string; event_date: string; title: string; message: string; send_at: string; audience_type: "all" | "selected"; person_ids: string[]; status: "scheduled" | "sent" | "cancelled" };
type Person = { id: string; first_name: string; last_name: string; display_name: string | null };
type CalendarMass = { id: string; mass_date: string; mass_time_id: string | null; title: string };
type Birthday = { person_id: string; person_name: string; birth_day: number; birth_month: number };
const eventTypes = ["Asamblea", "Crecimiento", "Retiro", "Reunión", "Formación", "Celebración", "Servicio"];
const zone = "America/Tijuana";
const isoDay = (date: Date) => date.toISOString().slice(0, 10);
const utcDate = (date: string) => new Date(date + "T12:00:00Z");
function localParts(value: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(value);
  const get = (key: string) => parts.find((part) => part.type === key)?.value ?? "";
  return { date: get("year") + "-" + get("month") + "-" + get("day"), time: get("hour") + ":" + get("minute") };
}
function moveMonth(month: string, delta: number) {
  const date = utcDate(month + "-01");
  date.setUTCMonth(date.getUTCMonth() + delta);
  return isoDay(date).slice(0, 7);
}
function dateLabel(date: string, options: Intl.DateTimeFormatOptions = { dateStyle: "long" }) {
  return new Intl.DateTimeFormat("es-MX", { ...options, timeZone: "UTC" }).format(utcDate(date));
}
const nameOf = (p: Person) => p.display_name || (p.first_name + " " + p.last_name).trim();

export default function AgendaPage() {
  const supabase = useMemo(() => createClient(), []);
  const [today, setToday] = useState("");
  const [month, setMonth] = useState("");
  const [day, setDay] = useState("");
  const [parish, setParish] = useState("");
  const [manage, setManage] = useState(false);
  const [manageMasses, setManageMasses] = useState(false);
  const [massError, setMassError] = useState("");
  const [massView, setMassView] = useState(false);
  const [events, setEvents] = useState<EventItem[]>([]);
  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [people, setPeople] = useState<Person[]>([]);
  const [selected, setSelected] = useState<EventItem | null>(null);
  const [editing, setEditing] = useState<EventItem | null>(null);
  const [eventForm, setEventForm] = useState<{ title: string; date: string; time: string; description: string; type: string; customType: string } | null>(null);
  const reminderFormRef = useRef<HTMLFormElement>(null);
  const [reminderId, setReminderId] = useState<string | null>(null);
  const [sendDate, setSendDate] = useState("");
  const [sendTime, setSendTime] = useState("08:00");
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [audience, setAudience] = useState<"all" | "selected">("all");
  const [recipients, setRecipients] = useState<string[]>([]);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState("");

  useEffect(() => {
    const now = localParts(new Date()).date;
    setToday(now); setMonth(now.slice(0, 7));
  }, []);

  useEffect(() => {
    if (!supabase) { setError("Supabase no está configurado."); setLoading(false); return; }
    let active = true;
    async function loadAccess() {
      const { data: auth, error: authError } = await supabase!.auth.getUser();
      if (authError || !auth.user) throw new Error("No se pudo verificar la sesión.");
      const [profile, permission, commissionPermission] = await Promise.all([
        supabase!.from("profiles").select("parish_id").eq("id", auth.user.id).single(),
        supabase!.rpc("has_app_permission", { p_permission: "notices.manage" }),
        supabase!.rpc("has_app_permission", { p_permission: "commissions.manage" }),
      ]);
      if (profile.error || !profile.data?.parish_id || permission.error) throw new Error(profile.error?.message || permission.error?.message || "Perfil sin parroquia.");
      if (active) { setParish(profile.data.parish_id); setManage(permission.data === true); setManageMasses(commissionPermission.data === true); }
    }
    void loadAccess().catch((e: Error) => { if (active) { setError(e.message); setLoading(false); } });
    return () => { active = false; };
  }, [supabase]);

  useEffect(() => {
    if (!supabase || !parish || !month) return;
    let active = true;
    const db = supabase;
    const start = month + "-01";
    const end = moveMonth(month, 1) + "-01";
    async function load() {
      setLoading(true); setError("");
      const [masses, times, activities, custom, reminderRows, persons, birthdays, notices] = await Promise.all([
        db.rpc("agenda_masses", { p_start: start, p_end: end }),
        db.from("mass_times").select("id,time").eq("parish_id", parish),
        db.from("community_activities").select("id,name,activity_date,start_time,description").eq("parish_id", parish).eq("status", "scheduled").gte("activity_date", start).lt("activity_date", end).order("activity_date"),
        db.from("agenda_events").select("id,title,event_date,event_time,description,event_type").eq("parish_id", parish).gte("event_date", start).lt("event_date", end),
        manage ? db.from("agenda_reminders").select("id,event_key,event_date,title,message,send_at,audience_type,person_ids,status").eq("parish_id", parish).gte("event_date", start).lt("event_date", end) : Promise.resolve({ data: [], error: null }),
        manage ? db.from("people").select("id,first_name,last_name,display_name").eq("parish_id", parish).eq("active", true).order("first_name") : Promise.resolve({ data: [], error: null }),
        db.rpc("agenda_birthdays"),
        db.from("announcements").select("id,title,description,published_at").eq("parish_id", parish)
          .eq("status", "published").lte("published_at", new Date().toISOString())
          .gte("published_at", start + "T00:00:00Z").lt("published_at", end + "T12:00:00Z").order("published_at"),
      ]);
      if (!active) return;
      setMassError(masses.error ? "No se pudieron consultar las misas de Comisiones." : "");
      const failed = [times, activities, custom, reminderRows, persons, birthdays, notices].some(result => result.error);
      if (failed) setError("Algunas secciones de la agenda no se pudieron cargar. Actualiza para reintentar.");
      const timeMap = new Map<string, string>((times.data ?? []).map((t) => [t.id as string, t.time as string]));
      const items: EventItem[] = [
        ...((masses.data ?? []) as CalendarMass[]).map((m) => ({ key: "mass:" + m.id, id: m.id, kind: "mass" as const, title: m.title, date: m.mass_date, time: (m.mass_time_id ? timeMap.get(m.mass_time_id) ?? "" : "").slice(0, 5), description: "" })),
        ...(notices.data ?? []).flatMap((n) => {
          if (!n.published_at) return [];
          const published = localParts(new Date(n.published_at));
          if (!published.date.startsWith(month)) return [];
          return [{ key: "notice:" + n.id, id: n.id, kind: "notice" as const, title: n.title,
            date: published.date, time: published.time, description: n.description ?? "" }];
        }),
        ...(activities.data ?? []).map((a) => ({ key: "activity:" + a.id, id: a.id, kind: "activity" as const, title: a.name, date: a.activity_date, time: a.start_time.slice(0, 5), description: a.description ?? "" })),
        ...(custom.data ?? []).map((e) => ({ key: "event:" + e.id, id: e.id, kind: "event" as const, title: e.title, date: e.event_date, time: (e.event_time ?? "").slice(0, 5), description: e.description, eventType: e.event_type ?? undefined })),
        ...((birthdays.data ?? []) as Birthday[]).filter((b) => b.birth_month === Number(month.slice(5, 7))).map((b) => {
          // In non-leap years, February 29 birthdays appear on February 28.
          const lastDay = new Date(utcDate(end).getTime() - 86400000).getUTCDate();
          const date = month + "-" + String(Math.min(b.birth_day, lastDay)).padStart(2, "0");
          return { key: "birthday:" + b.person_id, id: b.person_id, kind: "birthday" as const,
            title: "Cumpleaños de " + b.person_name, date, time: "", description: "" };
        }),
      ];
      setEvents(items.sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time)));
      setReminders((reminderRows.data ?? []) as Reminder[]);
      setPeople((persons.data ?? []) as Person[]);
      setLoading(false);
    }
    void load().catch((e: Error) => { if (active) { setError(e.message); setLoading(false); } });
    return () => { active = false; };
  }, [supabase, parish, month, manage, revision]);

  useEffect(() => { if (selected) reminderFormRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }); }, [selected]);

  const liturgy=useMonth(month);
  const first = month ? utcDate(month + "-01") : null;
  const offset = first ? (first.getUTCDay() + 6) % 7 : 0;
  const days = month ? new Date(utcDate(moveMonth(month, 1) + "-01").getTime() - 86400000).getUTCDate() : 0;
  const monthMasses = events.filter(event => event.kind === "mass");
  const visibleEvents = events.filter((event) => day ? event.date === day : event.date >= today);
  const kinds = { mass: "Misa", activity: "Actividad", event: "Evento", birthday: "Cumpleaños", notice: "Aviso" };

  function changeMonth(delta: number) {
    setMonth((current) => moveMonth(current, delta)); setDay(""); setSelected(null); setEventForm(null); setFeedback("");
  }
  function openReminder(event: EventItem) {
    const existing = reminders.find((r) => r.event_key === event.key && r.status === "scheduled");
    const local = existing ? localParts(new Date(existing.send_at)) : null;
    setSelected(event); setEventForm(null); setReminderId(existing?.id ?? null);
    setSendDate(local?.date ?? event.date); setSendTime(local?.time ?? "08:00");
    setTitle(existing?.title ?? ("Recordatorio: " + event.title).slice(0, 180));
    setMessage(existing?.message ?? (event.title + " · " + dateLabel(event.date) + (event.time ? " · " + event.time : "")));
    setAudience(existing?.audience_type ?? "all"); setRecipients(existing?.person_ids ?? []);
    setError(""); setFeedback("");
  }
  async function saveReminder(event: FormEvent) {
    event.preventDefault();
    if (!supabase || !selected || busy) return;
    setBusy(true); setError(""); setFeedback("");
    const result = await supabase.rpc("schedule_agenda_reminder", {
      p_id: reminderId, p_event_key: selected.key, p_event_date: selected.date,
      p_title: title, p_message: message, p_send_date: sendDate, p_send_time: sendTime,
      p_audience: audience, p_people: audience === "selected" ? recipients : [],
    });
    setBusy(false);
    if (result.error) setError(result.error.message);
    else { setSelected(null); setFeedback("Recordatorio programado."); setRevision((n) => n + 1); }
  }
  async function cancelReminder(id: string) {
    if (!supabase || busy || !window.confirm("¿Cancelar este recordatorio?")) return;
    setBusy(true); setError(""); setFeedback("");
    const result = await supabase.rpc("cancel_agenda_reminder", { p_id: id });
    setBusy(false);
    if (result.error) setError(result.error.message);
    else { setSelected(null); setFeedback("Recordatorio cancelado."); setRevision((n) => n + 1); }
  }
  function openEvent(event?: EventItem) {
    setEditing(event ?? null); setSelected(null); setError(""); setFeedback("");
    const knownType = event?.eventType && eventTypes.includes(event.eventType) ? event.eventType : "";
    setEventForm(event ? { title: event.title, date: event.date, time: event.time, description: event.description,
      type: knownType || (event.eventType ? "Otro" : ""), customType: knownType ? "" : event.eventType ?? "" } :
      { title: "", date: day || (month === today.slice(0, 7) ? today : month + "-01"), time: "", description: "", type: "", customType: "" });
  }
  async function saveEvent(event: FormEvent) {
    event.preventDefault();
    if (!supabase || !eventForm || !parish || busy) return;
    setBusy(true); setError(""); setFeedback("");
    const eventType = (eventForm.type === "Otro" ? eventForm.customType : eventForm.type).trim();
    if (!eventType || eventType.length > 80) { setBusy(false); setError("Indica un tipo de evento válido."); return; }
    const values = { title: eventForm.title.trim(), event_date: eventForm.date, event_time: eventForm.time || null, description: eventForm.description.trim(), event_type: eventType };
    const result = editing
      ? await supabase.from("agenda_events").update({ ...values, updated_at: new Date().toISOString() }).eq("id", editing.id).eq("parish_id", parish)
      : await supabase.from("agenda_events").insert({ ...values, parish_id: parish });
    setBusy(false);
    if (result.error) setError(result.error.message);
    else {
      setEventForm(null); setEditing(null); setDay(""); setMonth(eventForm.date.slice(0, 7));
      setFeedback("Evento guardado. Si cambiaste su fecha, hora o título, programa de nuevo su recordatorio.");
      setRevision((n) => n + 1);
    }
  }

  return <ModuleShell><section className="space-y-5">
    <header className="card-panel p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h1 className="text-2xl font-bold">Agenda parroquial</h1><p className="mt-1 text-sm text-slate-600">Misas, avisos, actividades, eventos y cumpleaños · hora de Tijuana</p></div>
        {manage && <button className="primary" onClick={() => openEvent()}>+ Nuevo evento</button>}
      </div>
    </header>
    {error && <p role="alert" className="rounded border border-red-200 bg-red-50 p-3 text-red-800">{error}</p>}
    {feedback && <p role="status" className="text-emerald-800">{feedback}</p>}
    {month && <section className="card-panel p-3 sm:p-6">
      <div className="mb-4 flex items-center justify-between gap-2">
        <button aria-label="Mes anterior" onClick={() => changeMonth(-1)}>‹</button>
        <h2 className="text-center text-lg font-bold capitalize">{dateLabel(month + "-01", { month: "long", year: "numeric" })}</h2>
        <button aria-label="Mes siguiente" onClick={() => changeMonth(1)}>›</button>
      </div>
      <div className="grid grid-cols-7 gap-1">
        {["L", "M", "M", "J", "V", "S", "D"].map((label, i) => <span key={i} className="text-center text-xs font-bold text-slate-500">{label}</span>)}
        {Array.from({ length: offset }, (_, i) => <span key={"blank" + i}/>)}
        {Array.from({ length: days }, (_, i) => {
          const date = month + "-" + String(i + 1).padStart(2, "0");
          const count = events.filter((item) => item.date === date).length;
          return <button style={{borderBottom:"4px solid "+(liturgy(date).color??"transparent")}} title={liturgy(date).label} key={date} aria-label={date + ", "+liturgy(date).label+", " + count + " eventos"} aria-pressed={day === date}
            onClick={() => { setDay(day === date ? "" : date); setSelected(null); setEventForm(null); }}
            className={"min-h-12 rounded border px-1 py-1 text-sm " + (day === date ? "bg-[#13263d] text-white" : date === today ? "border-amber-500 bg-amber-50" : "bg-white")}>
            <span>{i + 1}</span>{count > 0 && <span className="block text-xs font-bold">{count} •</span>}{events.some((item) => item.date === date && item.kind === "mass") && <span className="block text-xs font-semibold" aria-label="Hay misa">⛪ Misa</span>}{events.some((item) => item.date === date && item.kind === "birthday") && <span aria-label="Hay cumpleaños" className="block text-xs">🎂</span>}
          </button>;
        })}
      </div>
    </section>}
    {day && <Celebration key={day} date={day} label={liturgy(day).label}/> }
    {eventForm && manage && <form className="card-panel space-y-3 p-4 sm:p-6" onSubmit={(e) => void saveEvent(e)}>
      <h2 className="text-xl font-bold">{editing ? "Editar evento" : "Nuevo evento"}</h2>
      <label>Tipo de evento<select required value={eventForm.type} onChange={(e) => setEventForm({ ...eventForm, type: e.target.value })}>
        <option value="">Selecciona un tipo</option>
        {eventTypes.map((type) => <option key={type} value={type}>{type}</option>)}
        <option value="Otro">Otro</option>
      </select></label>
      {eventForm.type === "Otro" && <label>Especifica el tipo<input required maxLength={80} value={eventForm.customType} onChange={(e) => setEventForm({ ...eventForm, customType: e.target.value })}/></label>}
      <label>Título<input required maxLength={180} value={eventForm.title} onChange={(e) => setEventForm({ ...eventForm, title: e.target.value })}/></label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label>Fecha<input required type="date" value={eventForm.date} onChange={(e) => setEventForm({ ...eventForm, date: e.target.value })}/></label>
        <label>Hora opcional<input type="time" value={eventForm.time} onChange={(e) => setEventForm({ ...eventForm, time: e.target.value })}/></label>
      </div>
      <label>Descripción<textarea maxLength={10000} value={eventForm.description} onChange={(e) => setEventForm({ ...eventForm, description: e.target.value })}/></label>
      <div className="flex gap-2"><button className="primary" disabled={busy}>Guardar evento</button><button type="button" onClick={() => setEventForm(null)}>Cerrar</button></div>
    </form>}
    <section className="card-panel p-4 sm:p-6">
      <button type="button" className="flex w-full items-center justify-between gap-3 text-left" aria-expanded={massView} onClick={() => setMassView(!massView)}>
        <span className="text-lg font-bold">⛪ Misas de Comisiones · {monthMasses.length} este mes</span>
        <span>{massView ? "Cerrar" : "Ver misas"}</span>
      </button>
      {massError && <p role="alert">{massError} <button onClick={() => setRevision(n => n + 1)}>Reintentar</button></p>}
      {massView && <div className="mt-3 space-y-2">
        {loading ? <p>Cargando misas…</p> : !monthMasses.length ? <p>No hay misas confirmadas o realizadas este mes.</p> :
          monthMasses.map(mass => <article key={mass.id} className="rounded-lg border p-3">
            <p className="text-sm">{dateLabel(mass.date)}{mass.time && " · " + mass.time}</p>
            <h3 className="font-bold">{mass.title}</h3>
            <button type="button" className="underline" onClick={() => setDay(mass.date)}>Ver día en agenda</button>
            {manageMasses && <a className="ml-3 underline" href={"/comisiones/" + mass.id}>Ver comisión</a>}
          </article>)}
      </div>}
    </section>
    <section className="card-panel p-4 sm:p-6">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-bold">{day ? dateLabel(day) : "Próximos eventos del mes"}</h2>
        {day && <button onClick={() => setDay("")}>Ver próximos</button>}
      </div>
      {loading ? <p role="status">Cargando agenda...</p> : !visibleEvents.length ? <p className="text-slate-600">No hay eventos para mostrar.</p> :
        <div className="space-y-3">{visibleEvents.map((event) => {
          const pending = reminders.find((r) => r.event_key === event.key && r.status === "scheduled");
          return <article key={event.key} className="rounded-lg border p-3">
            <p className="text-sm text-slate-600">{dateLabel(event.date)}{event.time && " · " + event.time} · {kinds[event.kind]}{event.kind === "event" && event.eventType ? " · " + event.eventType : ""}</p>
            <h3 className="font-bold">{event.kind === "birthday" && "🎂 "}{event.title}</h3>
            {event.description && <p className="mt-1 whitespace-pre-wrap text-sm">{event.description}</p>}
            {manage && event.kind !== "notice" && <div className="mt-3 flex flex-wrap gap-2">
              <button onClick={() => openReminder(event)}>{pending ? "Editar recordatorio" : "Programar recordatorio"}</button>
              {event.kind === "event" && <button onClick={() => openEvent(event)}>Editar evento</button>}
              {pending && <span className="self-center text-sm text-emerald-800">Programado: {localParts(new Date(pending.send_at)).date} {localParts(new Date(pending.send_at)).time}</span>}
            </div>}
          </article>;
        })}</div>}
    </section>
    {selected && manage && <form ref={reminderFormRef} className="card-panel scroll-mt-24 space-y-3 p-4 sm:p-6" onSubmit={(e) => void saveReminder(e)}>
      <h2 className="text-xl font-bold">{reminderId ? "Editar recordatorio" : "Programar recordatorio"}</h2>
      <p className="text-sm text-slate-600">{selected.title} · {dateLabel(selected.date)}</p>
      <label>Título del aviso<input required maxLength={180} value={title} onChange={(e) => setTitle(e.target.value)}/></label>
      <label>Mensaje<textarea required maxLength={10000} rows={4} value={message} onChange={(e) => setMessage(e.target.value)}/></label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label>Enviar el día<input required type="date" max={selected.date} value={sendDate} onChange={(e) => setSendDate(e.target.value)}/></label>
        <label>Hora de la mañana<input required type="time" min="05:00" max="11:59" value={sendTime} onChange={(e) => setSendTime(e.target.value)}/></label>
      </div>
      <label>Destinatarios<select value={audience} onChange={(e) => setAudience(e.target.value as "all" | "selected")}><option value="all">Todos</option><option value="selected">Servidores seleccionados</option></select></label>
      {audience === "selected" && <fieldset className="max-h-56 overflow-auto rounded border p-3"><legend>Servidores</legend>
        {people.map((p) => <label key={p.id} className="checkbox-field"><input type="checkbox" checked={recipients.includes(p.id)} onChange={(e) => setRecipients(e.target.checked ? [...recipients, p.id] : recipients.filter((id) => id !== p.id))}/>{nameOf(p)}</label>)}
      </fieldset>}
      <div className="flex flex-wrap gap-2"><button className="primary" disabled={busy || (audience === "selected" && !recipients.length)}>Guardar recordatorio</button>
        {reminderId && <button type="button" disabled={busy} onClick={() => void cancelReminder(reminderId)}>Cancelar recordatorio</button>}
        <button type="button" onClick={() => setSelected(null)}>Cerrar</button></div>
    </form>}
    {manage && <details className="card-panel p-4 sm:p-6"><summary className="cursor-pointer text-lg font-bold">Historial de recordatorios del mes</summary>
      {!reminders.length ? <p className="mt-3">No hay recordatorios.</p> : <ul className="mt-3 divide-y">{reminders.map((r) =>
        <li key={r.id} className="py-2"><b>{r.title}</b> · {localParts(new Date(r.send_at)).date} {localParts(new Date(r.send_at)).time} · {r.status === "scheduled" ? "Programado" : r.status === "sent" ? "Enviado" : "Cancelado"}</li>)}</ul>}
    </details>}
  </section></ModuleShell>;
}
