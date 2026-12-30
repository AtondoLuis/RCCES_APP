"use client";

import {Community,PushControl,ResponseButtons,type Reply} from "@/components/community";
import {parishDay,attendance,massCalendar} from "@/lib/parish-time";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ModuleShell } from "@/components/module-shell";
import { ServerServiceHistory } from "@/components/server-service-history";
import { PhoneLinkForm } from "@/components/auth/phone-link-form";
import { SERVER_CLASSES, serverClassLabel } from "@/lib/server-classes";
import { isCategoryVisible, isServiceVisible, previewVisibility, type PreviewVisibility } from "@/lib/preview-visibility";
import { createClient } from "@/lib/supabase/client";

type Profile = { id: string; full_name: string | null; email: string | null; phone_contact: string | null; phone_verified_at: string | null; person_id: string | null; role: string; parish_id: string | null };
type Person = { id: string; parish_id: string; first_name: string; last_name: string; display_name: string | null; class_id: string | null; gender: string | null; email: string | null; phone: string | null; birth_day: number | null; birth_month: number | null };
type BirthdayPerson = { id: string; first_name: string; last_name: string; display_name: string | null; birth_day: number; birth_month: number };
type Assignment = { mass_id: string; service_id: string; services: { id: string; name: string; category_id: string; active: boolean } | { id: string; name: string; category_id: string; active: boolean }[] | null };
type Commission = { id: string; mass_date: string; mass_time_id: string; title: string; subtitle: string | null; preview_visibility: PreviewVisibility | null };
type MassTime = { id: string; name: string; time: string };
type Notice = { id: string; title: string; description: string; published_at: string; expires_at: string | null; priority: string; activity_id: string | null; announcement_reads: { read_at: string }[] };
type ActivityParticipant = { activity_id: string; community_activities: { id: string; name: string; activity_date: string; start_time: string; status: string } | { id: string; name: string; activity_date: string; start_time: string; status: string }[] | null };
type Attendance = { is_justified:boolean; activity_id: string; status: "pending" | "present" | "absent" };
type FundraisingParticipant = { event_id: string; required_amount: number; fundraising_events: { id: string; name: string; status: string; deadline: string | null } | { id: string; name: string; status: string; deadline: string | null }[] | null };
type Payment = { event_id: string; amount: number; paid_at: string; status: string };
type DailyReading = { reference: string | null; text: string; refrain?: string; ending?: string };
type DailyReadings = { firstReading: DailyReading | null; psalm: DailyReading | null; secondReading: DailyReading | null; gospel: DailyReading | null; source: "CEM" | "EWTN"; sourceUrl: string; diocesanSourceUrl: string; liturgicalColor: string | null };
type PortalData = { profile: Profile; person: Person; commissions: Commission[]; times: MassTime[]; assignments: Assignment[]; notices: Notice[]; activities: ActivityParticipant[]; attendance: Attendance[]; fundraising: FundraisingParticipant[]; payments: Payment[]; birthdays: BirthdayPerson[] };
type PortalNoticeRow = Omit<Notice, "announcement_reads"> & { read_at: string | null };
type PublicNotice = Pick<Notice, "id" | "title" | "description" | "published_at" | "expires_at" | "priority" | "activity_id">;
type CommunityActivity = { id: string; name: string; activity_date: string; start_time: string; status: string };
type AdminPortalData = { uid:string;warning:boolean; parishName: string; commissions: Commission[]; times: MassTime[]; notices: PublicNotice[]; activities: CommunityActivity[]; birthdays: BirthdayPerson[] };

const todayInTijuana = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Tijuana", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const timeInTijuana = () => new Intl.DateTimeFormat("en-GB", { timeZone: "America/Tijuana", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date());
const money = (value: number) => new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" }).format(value);

export default function PortalPage() {
  const supabase = useMemo(() => createClient(), []);
  const [data, setData] = useState<PortalData | null>(null);
  const [adminData, setAdminData] = useState<AdminPortalData | null>(null);
  const [revision,change]=useState(0);
  const refresh=()=>change(n=>n+1);
  const [answers,setAnswers]=useState<Reply[]>([]);
  const [partial,warn]=useState<string[]>([]);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const [dailyReadings, setDailyReadings] = useState<DailyReadings | null>(null);
  const [readingsStatus, setReadingsStatus] = useState<"loading" | "ready" | "error">("loading");
  const [today, setToday] = useState("");
  const [openedNoticeId, setOpenedNoticeId] = useState<string | null>(null);

  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("aviso");
    if (id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) setOpenedNoticeId(id);
  }, []);

  useEffect(() => {
    let active = true;
    async function load() {
      if (!supabase) { setError("Supabase no está configurado."); setBusy(false); return; }
      const { data: auth, error: authError } = await supabase.auth.getUser();
      if (authError || !auth.user) { setError(authError?.message ?? "No se pudo verificar la sesión."); setBusy(false); return; }
      const profileResult = await supabase.from("profiles").select("id,full_name,email,phone_contact,phone_verified_at,person_id,role,parish_id").eq("id", auth.user.id).maybeSingle();
      if (profileResult.error || !profileResult.data) {
        setError(profileResult.error?.message ?? "No se pudo verificar el perfil.");
        setBusy(false);
        return;
      }
      const profile = profileResult.data as Profile;
      if (profile.role === "ADMIN") {
        if (!profile.parish_id) { setError("La cuenta ADMIN no tiene una parroquia asignada."); setBusy(false); return; }
        const today = todayInTijuana();
        const [noticeResult, commissionResult, timesResult, activityResult, birthdayResult, parishResult] = await Promise.all([
          supabase.from("announcements").select("id,title,description,published_at,expires_at,priority,activity_id").eq("status", "published").order("published_at", { ascending: false }),
          supabase.from("masses").select("id,mass_date,mass_time_id,title,subtitle,preview_visibility").eq("parish_id", profile.parish_id).eq("status", "published").gte("mass_date", today).order("mass_date"),
          supabase.from("mass_times").select("id,name,time").eq("parish_id", profile.parish_id).order("display_order"),
          supabase.from("community_activities").select("id,name,activity_date,start_time,status").eq("parish_id", profile.parish_id).eq("status", "scheduled").gte("activity_date", today).order("activity_date"),
          supabase.from("people").select("id,first_name,last_name,display_name,birth_day,birth_month").eq("parish_id", profile.parish_id).eq("active", true).not("birth_day", "is", null).not("birth_month", "is", null).order("birth_month").order("birth_day"),
          supabase.from("parishes").select("name").eq("id", profile.parish_id).maybeSingle(),
        ]);
        const failed = [commissionResult, timesResult].find((result) => result.error);
        if(noticeResult.error||activityResult.error||birthdayResult.error||parishResult.error)setError("Algunos datos no se pudieron cargar.");
        if (failed?.error) { setError(failed.error.message); setBusy(false); return; }
        if (!active) return;
        setData(null);setAdminData({uid:profile.id,warning:!!(noticeResult.error||activityResult.error||birthdayResult.error||parishResult.error),
          parishName: parishResult.data?.name ?? "Parroquia",
          commissions: (commissionResult.data ?? []) as Commission[],
          times: (timesResult.data ?? []) as MassTime[],
          notices: (noticeResult.data ?? []) as PublicNotice[],
          activities: (activityResult.data ?? []) as CommunityActivity[],
          birthdays: (birthdayResult.data ?? []) as BirthdayPerson[],
        });
        setBusy(false);
        return;
      }
      if (!profile.person_id) {
        setError("Tu cuenta aún no está vinculada a un servidor. Solicita apoyo a Administración.");
        setBusy(false);
        return;
      }
      const personResult = await supabase.from("people").select("id,parish_id,first_name,last_name,display_name,class_id,gender,email,phone,birth_day,birth_month").eq("id", profile.person_id).maybeSingle();
      if (personResult.error || !personResult.data) {
        setError(personResult.error?.message ?? "No se encontró tu perfil de servidor vinculado.");
        setBusy(false);
        return;
      }
      const person = personResult.data as Person;
      const [assignmentResult, noticeResult, activityResult, attendanceResult, participantResult, paymentResult, birthdayResult,cleaning,answersResult] = await Promise.all([
        supabase.from("mass_assignments").select("mass_id,service_id,services(id,name,category_id,active)").eq("person_id", person.id),
        supabase.rpc("portal_announcements"),
        supabase.from("activity_participants").select("activity_id,community_activities(id,name,activity_date,start_time,status)").eq("server_id", person.id),
        supabase.from("attendance_records").select("activity_id,status,is_justified").eq("server_id", person.id),
        supabase.from("fundraising_participants").select("event_id,required_amount,fundraising_events(id,name,status,deadline)").eq("server_id", person.id),
        supabase.from("fundraising_payments").select("event_id,amount,paid_at,status").eq("server_id", person.id).order("paid_at", { ascending: false }),
        supabase.from("people").select("id,first_name,last_name,display_name,birth_day,birth_month").eq("parish_id", person.parish_id).eq("active", true).not("birth_day", "is", null).not("birth_month", "is", null).order("birth_month").order("birth_day"),
        supabase.from("cleaning_assignments").select("mass_id,service_id,services(id,name,category_id,active)").eq("person_id",person.id).not("mass_id","is",null),
        supabase.rpc("service_responses"),
      ]);
      if(!active)return;
      warn(Object.entries({comisiones:assignmentResult,avisos:noticeResult,actividades:activityResult,asistencias:attendanceResult,aportaciones:participantResult,pagos:paymentResult,cumpleaños:birthdayResult,limpieza:cleaning,respuestas:answersResult}).filter(([,r])=>r.error).map(([name])=>name));
      setAnswers(answersResult.data??[]);
      const assignments = [...assignmentResult.data??[],...cleaning.data??[]] as Assignment[];
      const massIds = [...new Set(assignments.map((item) => item.mass_id))];
      const visibleCommissionIds = massIds.length
        ? await supabase.from("masses").select("id,mass_date,mass_time_id,title,subtitle,preview_visibility").in("id", massIds).eq("status", "published").gte("mass_date", todayInTijuana()).order("mass_date")
        : { data: [], error: null };
      if (visibleCommissionIds.error) { setError(visibleCommissionIds.error.message); setBusy(false); return; }
      const commissions = (visibleCommissionIds.data ?? []) as Commission[];
      const timeIds = [...new Set(commissions.map((mass) => mass.mass_time_id).filter(Boolean))];
      const timesResult = timeIds.length ? await supabase.from("mass_times").select("id,name,time").in("id", timeIds) : { data: [], error: null };
      if (timesResult.error) { setError(timesResult.error.message); setBusy(false); return; }
      if (!active) return;
      setError("");setAdminData(null);
      setData({
        profile, person, commissions, times: (timesResult.data ?? []) as MassTime[], assignments,
        notices: ((noticeResult.data ?? []) as PortalNoticeRow[]).map(({ read_at, ...notice }) => ({
          ...notice, announcement_reads: read_at ? [{ read_at }] : [],
        })), activities: (activityResult.data ?? []) as ActivityParticipant[],
        attendance: (attendanceResult.data ?? []) as Attendance[], fundraising: (participantResult.data ?? []) as FundraisingParticipant[],
        payments: (paymentResult.data ?? []) as Payment[], birthdays: (birthdayResult.data ?? []) as BirthdayPerson[],
      });
      setBusy(false);
    }
    void load().catch(()=>{if(active){setError("Error de conexión. Vuelve a intentar.");setBusy(false)}});
    return () => { active = false; };
  }, [supabase,revision]);

  useEffect(() => {
    function syncDay(){setToday(todayInTijuana())}
    syncDay();
    let last=Date.now();
    const onVisible=()=>{if(!document.hidden){syncDay();if(Date.now()-last>=300000){last=Date.now();change(n=>n+1)}}};
    document.addEventListener("visibilitychange",onVisible);
    return ()=>document.removeEventListener("visibilitychange",onVisible);
  }, []);

  useEffect(() => {
    if (!today) return;
    const controller = new AbortController();
    setReadingsStatus("loading");
    setDailyReadings(null);
    void fetch(`/api/liturgia/lecturas?date=${encodeURIComponent(today)}`, { signal: controller.signal })
      .then((response) => response.ok ? response.json() : Promise.reject(new Error("Daily readings unavailable")))
      .then((result: DailyReadings) => {
        if (!result.firstReading || !result.psalm || !result.gospel) throw new Error("Incomplete daily readings");
        setDailyReadings(result);
        setReadingsStatus("ready");
      })
      .catch(() => { if (!controller.signal.aborted) setReadingsStatus("error"); });
    return () => controller.abort();
  }, [today]);

  async function markAsRead(noticeId: string) {
    if (!supabase || !data) return;
    const result = await supabase.from("announcement_reads").upsert(
      { announcement_id: noticeId, profile_id: data.profile.id, read_at: new Date().toISOString() },
      { onConflict: "announcement_id,profile_id" },
    );
    if (result.error) setError(result.error.message);
    else {
      setError("");
      setSaved("Aviso marcado como leído.");
      setData((current) => current ? { ...current, notices: current.notices.map((notice) => notice.id === noticeId
        ? { ...notice, announcement_reads: [{ read_at: new Date().toISOString() }] } : notice) } : current);
    }
  }

  if (busy) return <ModuleShell><p role="status" className="card-panel p-6">Cargando tu portal...</p></ModuleShell>;
  if (!data && !adminData) return <ModuleShell><section className="card-panel p-6"><h1 className="mb-3 text-2xl font-bold">Mi portal</h1><p role="alert" className="text-red-700">{error || "No se pudo cargar el portal."}</p></section></ModuleShell>;
  if (!today) return <ModuleShell><p role="status" className="card-panel p-6">Cargando la fecha local...</p></ModuleShell>;
  if (adminData) return <AdminPortalView data={adminData} today={today} readings={dailyReadings} readingsStatus={readingsStatus} openedNoticeId={openedNoticeId} />;
  if (!data) return <ModuleShell><section className="card-panel p-6"><h1 className="mb-3 text-2xl font-bold">Portal del servidor</h1><p role="alert" className="text-red-700">{error || "No se pudo cargar el portal."}</p></section></ModuleShell>;

  const { person, profile } = data;
  const notices = data.notices;
  const localTime = timeInTijuana();
  const todayDate = new Date(`${today}T00:00:00.000Z`);
  const year = todayDate.getUTCFullYear();
  const birthdayDates = data.birthdays.map((birthday) => {
    const nextDate = new Date(Date.UTC(year, birthday.birth_month - 1, birthday.birth_day));
    if (nextDate < todayDate) nextDate.setUTCFullYear(year + 1);
    const previousDate = new Date(Date.UTC(year, birthday.birth_month - 1, birthday.birth_day));
    if (previousDate >= todayDate) previousDate.setUTCFullYear(year - 1);
    return { birthday, nextDate, previousDate, daysUntil: Math.round((nextDate.getTime() - todayDate.getTime()) / 86400000), daysSince: Math.round((todayDate.getTime() - previousDate.getTime()) / 86400000) };
  });
  const upcomingBirthdays = birthdayDates.filter((item) => item.daysUntil <= 30).sort((a, b) => a.daysUntil - b.daysUntil);
  const previousBirthdays = birthdayDates.filter((item) => item.daysSince >= 1 && item.daysSince <= 30).sort((a, b) => a.daysSince - b.daysSince);
  const upcomingCommissions = data.commissions.filter((commission) => {
    if (commission.mass_date > today) return true;
    if (commission.mass_date < today) return false;
    const time = data.times.find((item) => item.id === commission.mass_time_id)?.time.slice(0, 5);
    return !time || time >= localTime;
  }).sort((a,b)=>a.mass_date.localeCompare(b.mass_date)||(data.times.find(t=>t.id===a.mass_time_id)?.time??"").localeCompare(data.times.find(t=>t.id===b.mass_time_id)?.time??""));
  const upcomingActivities = data.activities.map((item) => Array.isArray(item.community_activities) ? item.community_activities[0] ?? null : item.community_activities).filter((item): item is NonNullable<typeof item> => !!item && item.status === "scheduled"
    && (item.activity_date > today || (item.activity_date === today && item.start_time.slice(0, 5) >= localTime))).sort((a, b) => a.activity_date.localeCompare(b.activity_date));
  const {present,recorded,attendancePercent}=attendance(data.attendance);
  const history=data.attendance.filter(a=>a.status!=="pending").map(a=>{
    const linked=data.activities.find(t=>t.activity_id===a.activity_id)?.community_activities;
    return {...a,event:Array.isArray(linked)?linked[0]:linked};
  }).sort((a,b)=>(b.event?.activity_date??"").localeCompare(a.event?.activity_date??""));
  const contributions = data.fundraising.map((participant) => {
    const payments = data.payments.filter((payment) => payment.event_id === participant.event_id && payment.status === "active");
    const paid = payments.reduce((sum, payment) => sum + Number(payment.amount), 0);
    const fundraisingEvent = Array.isArray(participant.fundraising_events) ? participant.fundraising_events[0] ?? null : participant.fundraising_events;
    return { ...participant, fundraisingEvent, paid, due: Math.max(0, Number(participant.required_amount) - paid), payments };
  });
  const isCurrentNotice = (notice: { expires_at: string | null }) => !notice.expires_at || parishDay(notice.expires_at) >= today;
  const activeNotices = notices.filter(isCurrentNotice);
  const pastNotices = notices.filter((notice) => !isCurrentNotice(notice)).sort((a, b) => b.published_at.localeCompare(a.published_at)).slice(0, 5);
  const unreadCount = activeNotices.filter((notice) => !notice.announcement_reads.length).length;
  function offline(){
    const parts=["RCCES · Copia del "+today,"Comprueba posibles cambios al volver a conectarte.","MIS SERVICIOS"];
    for(const m of upcomingCommissions){
      const names=data?.assignments.filter(a=>a.mass_id===m.id).map(a=>Array.isArray(a.services)?a.services[0]:a.services).filter(s=>s?.active&&isServiceVisible(m.preview_visibility,s.id)&&isCategoryVisible(m.preview_visibility,s.category_id)).map(s=>s?.name);
      parts.push(m.mass_date+" · "+(data?.times.find(t=>t.id===m.mass_time_id)?.time.slice(0,5)??"")+" · "+m.title,(names??[]).join(", "));
    }
    if(dailyReadings){
      parts.push("LECTURAS DE HOY",dailyReadings.sourceUrl);
      for(const r of [dailyReadings.firstReading,dailyReadings.psalm,dailyReadings.secondReading,dailyReadings.gospel])if(r)parts.push([r.reference,r.refrain,r.text,r.ending].filter(Boolean).join("\n"));
    }else parts.push("Lecturas no disponibles en esta copia.");
    const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([parts.join("\n\n")],{type:"text/plain;charset=utf-8"}));a.download="RCCES-"+today+".txt";a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
  }
  const personName = person.display_name || `${person.first_name} ${person.last_name}`.trim();

  return <ModuleShell><section className="space-y-5">
    <header className="card-panel bg-[#13263d] p-5 text-white sm:p-7">
      <p className="text-sm font-bold uppercase tracking-wide text-amber-200">Portal del servidor</p>
      <h1 className="mt-1 text-2xl font-black sm:text-3xl">Hola, {personName}</h1>
      <p className="mt-2 text-sm text-slate-200">Consulta aquí tus comisiones, avisos, asistencias y aportaciones.</p>
    </header>
    {partial.length>0&&<p role="alert">Sin datos de {partial.join(", ")}. <button onClick={refresh}>Reintentar</button></p>}
    <div className="flex flex-wrap gap-2 text-sm">
    {upcomingCommissions[0]&&<a href="#comisiones" className="card-panel p-3"><b>Próxima misa · {upcomingCommissions[0].mass_date} · {data.times.find(t=>t.id===upcomingCommissions[0].mass_time_id)?.time.slice(0,5)}</b></a>}
    {upcomingBirthdays.some(b=>b.daysUntil===0)&&<a className="card-panel p-3" href="#cumpleanos">🎂 Cumpleaños hoy · {upcomingBirthdays.filter(b=>b.daysUntil===0).length}</a>}
    {!!upcomingActivities.length&&<a href="#asistencias" className="card-panel p-3">{upcomingActivities.length} actividades próximas</a>}
    </div>
    <nav aria-label="Secciones del portal" className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
      {[["#inicio", "Inicio"], ["#lecturas", "Lecturas"], ["#cumpleanos", "Cumpleaños"], ["#comisiones", "Mis comisiones"], ["#historial-servicios", "Mis servicios"], ["#avisos", "Avisos"], ["#asistencias", "Mis asistencias"], ["#aportaciones", "Mis aportaciones"], ["#disponibilidad","Disponibilidad"],["#perfil", "Mi perfil"]].map(([href, label]) => <Link className="rounded-lg border bg-white p-3 text-center text-sm font-bold text-[#13263d] shadow-sm" key={href} href={href}>{label}</Link>)}
    </nav>
    {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-red-800">{error}</p>}
    {saved && <p role="status" className="text-sm font-semibold text-emerald-800">{saved}</p>}

    <section id="inicio" className="grid gap-3 sm:grid-cols-3">
      <a className="card-panel p-4" href="#avisos"><b>Avisos pendientes</b><p className="mt-2 text-2xl font-black">{partial.includes("avisos")?"—":unreadCount}</p></a>
      <a className="card-panel p-4" href="#comisiones"><b>Próximas comisiones</b><p className="mt-2 text-2xl font-black">{partial.some(x=>["comisiones","limpieza"].includes(x))?"—":upcomingCommissions.length}</p></a>
      <a className="card-panel p-4" href="#asistencias"><b>Asistencia registrada</b><p className="mt-2 text-2xl font-black">{attendancePercent === null ? "Sin datos" : `${attendancePercent}%`}</p></a>
    </section>

    <section id="comisiones" className="card-panel scroll-mt-24 p-4 sm:p-6">
      <h2 className="mb-4 text-xl font-bold">Mis próximas comisiones</h2>
      {!upcomingCommissions.length ? <p className="text-slate-600">No tienes comisiones confirmadas próximas.</p> : <div className="grid gap-3 md:grid-cols-2">
        {upcomingCommissions.map((commission) => {
          const visibility = previewVisibility(commission.preview_visibility);
          const time = data.times.find((item) => item.id === commission.mass_time_id);
          const ownAssignments = data.assignments.filter((item) => item.mass_id === commission.id).map((item) => ({
            ...item, service: Array.isArray(item.services) ? item.services[0] ?? null : item.services,
          })).filter((item) => item.service?.active
            && isServiceVisible(visibility, item.service_id) && isCategoryVisible(visibility, item.service.category_id));
          return <article className="rounded-lg border p-4" key={commission.id}>
            <p className="text-sm font-bold text-[#9a7438]">{new Intl.DateTimeFormat("es-MX", { dateStyle: "long", timeZone: "America/Tijuana" }).format(new Date(`${commission.mass_date}T12:00:00`))} · {time?.name ?? time?.time ?? ""}</p>
            <h3 className="mt-1 text-lg font-bold">{commission.title}</h3>
            {commission.subtitle && <p className="text-sm text-slate-600">{commission.subtitle}</p>}
            <div className="mt-3 font-semibold">
              <ul className="mt-2 list-inside list-disc text-sm">{ownAssignments.map((item) => <li key={`${item.mass_id}-${item.service_id}`}>{item.service?.name}</li>)}</ul>
              {!ownAssignments.length && <p className="mt-2 text-sm text-slate-600">No hay servicios visibles para esta comisión.</p>}
            </div>
            {time?.time&&<a className="mt-3 inline-block text-sm underline" download={"RCCES-"+commission.mass_date+".ics"} href={"data:text/calendar;charset=utf-8,"+encodeURIComponent(massCalendar(commission.id,commission.mass_date,time.time))}>Agregar al calendario · aviso 24 h antes</a>}
            {ownAssignments.length>0&&<ResponseButtons reply={answers.find(r=>r.mass_id===commission.id&&r.person_id===person.id)} day={commission.mass_date} time={commission.mass_time_id} refresh={refresh}/>}
          </article>;
        })}
      </div>}
    </section>
    <button disabled={readingsStatus==="loading"||partial.some(k=>["comisiones","limpieza"].includes(k))} onClick={offline}>Guardar {dailyReadings?"servicios y lecturas":"servicios"} sin conexión (.txt)</button>
    <Community today={today} uid={data.profile.id} person={person.id} refresh={refresh}/>
    <PushControl/>
    <details id="lecturas" className="card-panel scroll-mt-24 p-4 sm:p-6">
      <summary className="cursor-pointer list-none text-xl font-bold">Lecturas y Evangelio de hoy</summary>
      <div className="mt-4 space-y-4">
        <p className="text-sm text-slate-600">{new Intl.DateTimeFormat("es-MX", { dateStyle: "full", timeZone: "UTC" }).format(new Date(`${today}T00:00:00.000Z`))}</p>
        {readingsStatus === "loading" && <p role="status" className="text-sm text-slate-600">Cargando lecturas…</p>}
        {readingsStatus === "error" && <p role="status" className="text-sm text-amber-800">No se pudieron cargar las lecturas de hoy. Intenta más tarde.</p>}
        {dailyReadings && <>
          {([
            { title: "Primera lectura", reading: dailyReadings.firstReading },
            { title: "Salmo responsorial", reading: dailyReadings.psalm },
            { title: "Segunda lectura", reading: dailyReadings.secondReading },
            { title: "Evangelio", reading: dailyReadings.gospel },
          ] as { title: string; reading: DailyReading | null }[]).filter((item) => item.reading).map(({ title, reading }) => {
            if (!reading) return null;
            let body = reading.text;
            let refrain = title === "Salmo responsorial" ? reading.refrain?.trim() ?? "" : "";
            if (title === "Salmo responsorial") {
              const match = body.match(/(?:^|\n)\s*R\.\s*([^\n]+)/i);
              if (match) { if (!refrain) refrain = match[1].trim(); body = body.replace(match[0], "").trim(); }
            }
            return <article className="rounded-lg border bg-white p-4" key={title}>
              <h3 className="text-lg font-bold text-[#13263d]">{title}</h3>
              {reading.reference && <p className="mt-2 font-semibold">{reading.reference}</p>}
              {refrain && <p className="mt-3 rounded-lg bg-slate-50 p-3 text-center font-black">R. {refrain}</p>}
              <p className="mt-3 whitespace-pre-line leading-7">{body}</p>
              {reading.ending && <p className="mt-3 border-t pt-3 text-center font-bold">{reading.ending}</p>}
            </article>;
          })}
          <div className="flex flex-wrap gap-x-4 gap-y-2 border-t pt-3 text-sm">
            <a className="font-semibold text-[#1d4f7a] underline" href={dailyReadings.diocesanSourceUrl} target="_blank" rel="noreferrer">Evangelio del Día — Arquidiócesis de Tijuana</a>
            <a className="font-semibold text-[#1d4f7a] underline" href={dailyReadings.sourceUrl} target="_blank" rel="noreferrer">Lecturas — {dailyReadings.source}</a>
          </div>
        </>}
      </div>
    </details>

    <section id="cumpleanos" className="card-panel scroll-mt-24 p-4 sm:p-6">
      <div className="mb-4"><h2 className="text-xl font-bold">Cumpleaños de servidores</h2><p className="mt-1 text-sm text-slate-600">Fechas de la comunidad, sin mostrar el año de nacimiento.</p></div>
      <div className="grid gap-5 sm:grid-cols-2">
        <div><h3 className="mb-2 font-bold">Próximos 30 días</h3>{!upcomingBirthdays.length ? <p className="text-sm text-slate-600">No hay cumpleaños próximos en este periodo.</p> : <ul className="divide-y">{upcomingBirthdays.map(({ birthday, nextDate, daysUntil }) => <li key={birthday.id} className="flex flex-wrap items-center justify-between gap-2 py-2"><span className="font-semibold">{birthday.display_name || `${birthday.first_name} ${birthday.last_name}`.trim()}</span><span className="text-sm text-slate-600">{new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "long", timeZone: "UTC" }).format(nextDate)} · {daysUntil === 0 ? "hoy" : daysUntil === 1 ? "mañana" : `en ${daysUntil} días`}</span></li>)}</ul>}</div>
        <div><h3 className="mb-2 font-bold">Cumpleaños anteriores · últimos 30 días</h3>{!previousBirthdays.length ? <p className="text-sm text-slate-600">No hubo cumpleaños anteriores en este periodo.</p> : <ul className="divide-y">{previousBirthdays.map(({ birthday, previousDate, daysSince }) => <li key={birthday.id} className="flex flex-wrap items-center justify-between gap-2 py-2"><span className="font-semibold">{birthday.display_name || `${birthday.first_name} ${birthday.last_name}`.trim()}</span><span className="text-sm text-slate-600">{new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "long", timeZone: "UTC" }).format(previousDate)} · {daysSince === 1 ? "ayer" : `hace ${daysSince} días`}</span></li>)}</ul>}</div>
      </div>
    </section>



    <ServerServiceHistory />

    <section id="avisos" className="card-panel scroll-mt-24 p-4 sm:p-6">
      {openedNoticeId && <OpenedNotice notices={notices} id={openedNoticeId} />}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2"><h2 className="text-xl font-bold">Avisos y actividades</h2>{unreadCount > 0 && <span className="rounded-full bg-amber-100 px-3 py-1 text-sm font-bold text-amber-900">{unreadCount} sin leer</span>}</div>
      <details open className="rounded-lg border p-3">
        <summary className="cursor-pointer font-semibold">Avisos actuales ({activeNotices.length})</summary>
        {!activeNotices.length ? <p className="mt-3 text-sm text-slate-600">No hay avisos actuales.</p> : <div className="mt-3 space-y-3">{activeNotices.map((notice) => <NoticeCard key={notice.id} notice={notice} isRead={notice.announcement_reads.length > 0} onMarkRead={notice.announcement_reads.length ? undefined : () => void markAsRead(notice.id)} relatedHref={notice.activity_id ? "#asistencias" : undefined} />)}</div>}
      </details>
      <details className="mt-3 rounded-lg border p-3">
        <summary className="cursor-pointer font-semibold">Avisos pasados ({pastNotices.length})</summary>
        {!pastNotices.length ? <p className="mt-3 text-sm text-slate-600">No hay avisos pasados.</p> : <div className="mt-3 space-y-3">{pastNotices.map((notice) => <NoticeCard key={notice.id} notice={notice} isRead={notice.announcement_reads.length > 0} onMarkRead={notice.announcement_reads.length ? undefined : () => void markAsRead(notice.id)} relatedHref={notice.activity_id ? "#asistencias" : undefined} />)}</div>}
      </details>
      <h3 className="mt-6 font-bold">Próximas actividades</h3>
      {!upcomingActivities.length ? <p className="mt-2 text-sm text-slate-600">No tienes actividades próximas convocadas.</p> : <ul className="mt-2 divide-y">{upcomingActivities.map((activity) => <li className="py-2" key={activity.id}><b>{activity.name}</b> · {activity.activity_date} · {activity.start_time.slice(0, 5)}</li>)}</ul>}
    </section>

    <section id="asistencias" className="card-panel scroll-mt-24 p-4 sm:p-6">
      <div className="flex flex-wrap items-end justify-between gap-3"><div><h2 className="text-xl font-bold">Mis asistencias</h2><p className="mt-1 text-sm text-slate-600">Historial personal y porcentaje sobre asistencias capturadas.</p></div><p className="text-2xl font-black">{attendancePercent === null ? "—" : `${attendancePercent}%`}</p></div>
      <details className="my-3"><summary>Historial por actividad ({history.length})</summary><p className="text-sm">Las faltas justificadas y los pendientes no afectan el porcentaje.</p>{history.map(a=><p key={a.activity_id} className="border-t py-2">{a.event?.activity_date} · {a.event?.name??"Actividad"} · {a.status==="present"?"Presente":a.is_justified?"Falta justificada":"Falta"}</p>)}</details>
      {!recorded.length ? <p className="mt-3 text-sm text-slate-600">Sin registros para calcular el porcentaje.</p> : <p className="mt-2 text-sm">{present} presentes de {recorded.length} registros.</p>}
      {upcomingActivities.length > 0 && <div className="mt-3"><h3 className="font-bold">Convocatorias próximas</h3><ul className="mt-1 list-inside list-disc text-sm">{upcomingActivities.map((activity) => <li key={activity.id}>{activity.name} · {activity.activity_date}</li>)}</ul></div>}
    </section>

    {partial.some(x=>x==="pagos"||x==="aportaciones")?<p id="aportaciones">Saldo no disponible.</p>:<section id="aportaciones" className="card-panel scroll-mt-24 p-4 sm:p-6">
      <h2 className="mb-1 text-xl font-bold">Mis aportaciones</h2><p className="mb-4 text-sm text-slate-600">Consulta de eventos e historial personal. No se pueden registrar pagos desde el portal.</p>
      {!contributions.length ? <p className="text-slate-600">No tienes aportaciones asignadas.</p> : <div className="space-y-3">{contributions.map((item) => <article className="rounded-lg border p-4" key={item.event_id}>
        <h3 className="font-bold">{item.fundraisingEvent?.name ?? "Evento"}</h3><p className="mt-1 text-sm">Asignado: {money(Number(item.required_amount))} · Aportado: {money(item.paid)} · Pendiente: {money(item.due)}</p>
        {!item.payments.length ? <p className="mt-2 text-sm text-slate-600">Sin pagos registrados.</p> : <ul className="mt-2 text-sm">{item.payments.map((payment, index) => <li key={`${payment.event_id}-${payment.paid_at}-${index}`}>{payment.paid_at}: {money(Number(payment.amount))} · {payment.status === "active" ? "Registrado" : "Anulado"}</li>)}</ul>}
      </article>)}</div>}
    </section>}

    <section id="perfil" className="card-panel scroll-mt-24 p-4 sm:p-6">
      <h2 className="mb-4 text-xl font-bold">Mi perfil</h2>
      <dl className="grid gap-3 sm:grid-cols-2">
        <div><dt className="text-sm font-bold text-slate-600">Nombre</dt><dd>{profile.full_name || personName}</dd></div>
        <div><dt className="text-sm font-bold text-slate-600">Clase o grupo</dt><dd>{serverClassLabel(person.class_id as (typeof SERVER_CLASSES)[number]["id"] | null)}</dd></div>
        <div><dt className="text-sm font-bold text-slate-600">Celular de contacto</dt><dd>{profile.phone_contact || person.phone || "No registrado"} · {profile.phone_verified_at ? "verificado" : "no verificado"}</dd></div>
        <div><dt className="text-sm font-bold text-slate-600">Correo</dt><dd>{profile.email || person.email || "No registrado"}</dd></div>
        {person.gender && <div><dt className="text-sm font-bold text-slate-600">Género</dt><dd>{person.gender}</dd></div>}
      </dl>
      <PhoneLinkForm /><p className="mt-4 text-sm text-slate-500">Los datos administrativos solo pueden modificarse desde Administración.</p>
    </section>
  </section></ModuleShell>;
}

function AdminPortalView({ data, today, readings, readingsStatus, openedNoticeId }: { data: AdminPortalData; today: string; readings: DailyReadings | null; readingsStatus: "loading" | "ready" | "error"; openedNoticeId: string | null }) {
  const localTime = timeInTijuana();
  const todayDate = new Date(today + "T00:00:00.000Z");
  const birthdays = data.birthdays.map((birthday) => {
    const nextDate = new Date(Date.UTC(todayDate.getUTCFullYear(), birthday.birth_month - 1, birthday.birth_day));
    if (nextDate < todayDate) nextDate.setUTCFullYear(nextDate.getUTCFullYear() + 1);
    return { birthday, nextDate, daysUntil: Math.round((nextDate.getTime() - todayDate.getTime()) / 86400000) };
  }).filter((item) => item.daysUntil <= 30).sort((a, b) => a.daysUntil - b.daysUntil);
  const commissions = data.commissions.filter((commission) => commission.mass_date > today || (commission.mass_date === today
    && (data.times.find((time) => time.id === commission.mass_time_id)?.time.slice(0, 5) ?? "") >= localTime));
  const activities = data.activities.filter((activity) => activity.activity_date > today
    || (activity.activity_date === today && activity.start_time.slice(0, 5) >= localTime));
  const isCurrentNotice = (notice: PublicNotice) => !notice.expires_at || parishDay(notice.expires_at) >= today;
  const activeNotices = data.notices.filter(isCurrentNotice);
  const pastNotices = data.notices.filter((notice) => !isCurrentNotice(notice)).sort((a, b) => b.published_at.localeCompare(a.published_at)).slice(0, 5);
  const dateLabel = (date: string) => new Intl.DateTimeFormat("es-MX", { dateStyle: "long", timeZone: "America/Tijuana" }).format(new Date(date + "T12:00:00"));
  return <ModuleShell><section className="space-y-5">
    <header className="card-panel bg-[#13263d] p-5 text-white sm:p-7">
      <p className="text-sm font-bold uppercase tracking-wide text-amber-200">Mi portal · Administración</p>
      <h1 className="mt-1 text-2xl font-black sm:text-3xl">Hola, Administrador</h1>
      <p className="mt-2 text-sm text-slate-200">{data.parishName} · Información general de la parroquia.</p>
    </header>
    <nav aria-label="Secciones del portal" className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
      {[["#lecturas", "Lecturas"], ["#cumpleanos", "Cumpleaños"], ["#comisiones", "Comisiones"], ["#avisos", "Avisos"], ["#actividades", "Actividades"]].map(([href, label]) => <Link className="rounded-lg border bg-white p-3 text-center text-sm font-bold text-[#13263d] shadow-sm" key={href} href={href}>{label}</Link>)}
    </nav>
    <details id="lecturas" className="card-panel scroll-mt-24 p-4 sm:p-6">
      <summary className="cursor-pointer list-none text-xl font-bold">Lecturas y Evangelio de hoy</summary>
      <div className="mt-4 space-y-4">
        <p className="text-sm text-slate-600">{new Intl.DateTimeFormat("es-MX", { dateStyle: "full", timeZone: "UTC" }).format(todayDate)}</p>
        {readingsStatus === "loading" && <p role="status" className="text-sm text-slate-600">Cargando lecturas…</p>}
        {readingsStatus === "error" && <p role="status" className="text-sm text-amber-800">No se pudieron cargar las lecturas de hoy. Intenta más tarde.</p>}
        {readings && <>
          {([
            { title: "Primera lectura", reading: readings.firstReading },
            { title: "Salmo responsorial", reading: readings.psalm },
            { title: "Segunda lectura", reading: readings.secondReading },
            { title: "Evangelio", reading: readings.gospel },
          ] as { title: string; reading: DailyReading | null }[]).filter((item) => item.reading).map(({ title, reading }) => {
            if (!reading) return null;
            let body = reading.text;
            let refrain = title === "Salmo responsorial" ? reading.refrain?.trim() ?? "" : "";
            if (title === "Salmo responsorial") {
              const match = body.match(/(?:^|\n)\s*R\.\s*([^\n]+)/i);
              if (match) { if (!refrain) refrain = match[1].trim(); body = body.replace(match[0], "").trim(); }
            }
            return <article className="rounded-lg border bg-white p-4" key={title}>
              <h3 className="text-lg font-bold text-[#13263d]">{title}</h3>
              {reading.reference && <p className="mt-2 font-semibold">{reading.reference}</p>}
              {refrain && <p className="mt-3 rounded-lg bg-slate-50 p-3 text-center font-black">R. {refrain}</p>}
              <p className="mt-3 whitespace-pre-line leading-7">{body}</p>
              {reading.ending && <p className="mt-3 border-t pt-3 text-center font-bold">{reading.ending}</p>}
            </article>;
          })}
          <div className="flex flex-wrap gap-x-4 gap-y-2 border-t pt-3 text-sm">
            <a className="font-semibold text-[#1d4f7a] underline" href={readings.diocesanSourceUrl} target="_blank" rel="noreferrer">Evangelio del Día — Arquidiócesis de Tijuana</a>
            <a className="font-semibold text-[#1d4f7a] underline" href={readings.sourceUrl} target="_blank" rel="noreferrer">Lecturas — {readings.source}</a>
          </div>
        </>}
      </div>
    </details>
    {data.warning&&<p role="alert">Algunos datos no se pudieron cargar.</p>}
    <Community today={today} uid={data.uid} refresh={()=>{}}/>
    <PushControl/>
    <section id="cumpleanos" className="card-panel scroll-mt-24 p-4 sm:p-6">
      <h2 className="mb-3 text-xl font-bold">Próximos cumpleaños de servidores</h2>
      {!birthdays.length ? <p className="text-sm text-slate-600">No hay cumpleaños próximos en los siguientes 30 días.</p> : <ul className="divide-y">{birthdays.map(({ birthday, nextDate, daysUntil }) => <li className="flex flex-wrap justify-between gap-2 py-2" key={birthday.id}><b>{birthday.display_name || [birthday.first_name, birthday.last_name].filter(Boolean).join(" ")}</b><span className="text-sm text-slate-600">{new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "long", timeZone: "UTC" }).format(nextDate)} · {daysUntil === 0 ? "hoy" : daysUntil === 1 ? "mañana" : "en " + daysUntil + " días"}</span></li>)}</ul>}
    </section>
    <section id="comisiones" className="card-panel scroll-mt-24 p-4 sm:p-6">
      <h2 className="mb-3 text-xl font-bold">Próximas comisiones publicadas</h2>
      {!commissions.length ? <p className="text-sm text-slate-600">No hay comisiones próximas publicadas.</p> : <ul className="divide-y">{commissions.map((commission) => <li className="flex flex-wrap items-center justify-between gap-2 py-3" key={commission.id}><div><b>{commission.title}</b><p className="text-sm text-slate-600">{dateLabel(commission.mass_date)} · {data.times.find((time) => time.id === commission.mass_time_id)?.name ?? ""}</p></div><Link className="font-semibold text-[#1d4f7a] underline" href={"/comisiones/" + commission.id + "/preview"}>Ver preview</Link></li>)}</ul>}
    </section>
    <section id="avisos" className="card-panel scroll-mt-24 p-4 sm:p-6">
      {openedNoticeId && <OpenedNotice notices={data.notices} id={openedNoticeId} />}
      <h2 className="mb-3 text-xl font-bold">Avisos</h2>
      <details open className="rounded-lg border p-3">
        <summary className="cursor-pointer font-semibold">Avisos actuales ({activeNotices.length})</summary>
        {!activeNotices.length ? <p className="mt-3 text-sm text-slate-600">No hay avisos actuales.</p> : <div className="mt-3 space-y-3">{activeNotices.map((notice) => <NoticeCard key={notice.id} notice={notice} />)}</div>}
      </details>
      <details className="mt-3 rounded-lg border p-3">
        <summary className="cursor-pointer font-semibold">Avisos pasados ({pastNotices.length})</summary>
        {!pastNotices.length ? <p className="mt-3 text-sm text-slate-600">No hay avisos pasados.</p> : <div className="mt-3 space-y-3">{pastNotices.map((notice) => <NoticeCard key={notice.id} notice={notice} />)}</div>}
      </details>
    </section>
    <section id="actividades" className="card-panel scroll-mt-24 p-4 sm:p-6">
      <h2 className="mb-3 text-xl font-bold">Próximas actividades</h2>
      {!activities.length ? <p className="text-sm text-slate-600">No hay actividades próximas programadas.</p> : <ul className="divide-y">{activities.map((activity) => <li className="py-3" key={activity.id}><b>{activity.name}</b><p className="text-sm text-slate-600">{dateLabel(activity.activity_date)} · {activity.start_time.slice(0, 5)}</p></li>)}</ul>}
    </section>
  </section></ModuleShell>;
}

function OpenedNotice({ notices, id }: { notices: PublicNotice[]; id: string }) {
  const notice = notices.find((item) => item.id === id);
  useEffect(() => {
    document.getElementById("aviso-abierto")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [id]);
  return <div id="aviso-abierto" className="mb-4 scroll-mt-24 rounded-lg border border-blue-300 p-3">
    <p className="mb-2 text-sm font-bold">Aviso de la notificación</p>
    {notice ? <NoticeCard notice={notice} /> : <p role="status">Este aviso ya no está disponible o tu cuenta no tiene acceso.</p>}
  </div>;
}

function NoticeCard({ notice, isRead, onMarkRead, relatedHref }: { notice: PublicNotice; isRead?: boolean; onMarkRead?: () => void; relatedHref?: string }) {
  return <article className={"rounded-lg border p-4 " + (isRead === false ? "border-amber-300 bg-amber-50" : "bg-white")}>
    <div className="flex flex-wrap items-start justify-between gap-2"><div><p className="text-xs font-bold uppercase text-slate-500">{notice.priority} · {notice.published_at ? new Date(notice.published_at).toLocaleDateString("es-MX") : ""}</p><h3 className="mt-1 text-lg font-bold">{notice.title}</h3></div>{onMarkRead && <button className="border bg-white" onClick={onMarkRead}>Marcar leído</button>}</div>
    <p className="mt-2 whitespace-pre-wrap text-sm">{notice.description}</p>
    {notice.expires_at && <p className="mt-2 text-xs text-slate-500">Vence: {new Date(notice.expires_at).toLocaleDateString("es-MX")}</p>}
    {relatedHref && <a className="mt-2 inline-block font-semibold text-[#13263d] underline" href={relatedHref}>Ver actividades relacionadas</a>}
  </article>;
}

