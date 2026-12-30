"use client";
import {PeriodReport} from "@/components/period-report";

import { type FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { ModuleShell } from "@/components/module-shell";
import { createClient } from "@/lib/supabase/client";
import { SERVER_CLASSES } from "@/lib/server-classes";

type ActivityType={id:string;name:string;active:boolean};
type Activity={id:string;name:string;activity_date:string;start_time:string;status:string;capture_status:string;activity_type_id:string;description:string|null};
type Person={id:string;first_name:string;last_name:string;display_name:string|null;active:boolean;class_id:string|null};
type Participant={server_id:string};
type RecordRow={server_id:string;status:"pending"|"present"|"absent";is_justified:boolean;justification:string|null};
const activityColumns = "id,name,activity_date,start_time,status,capture_status,activity_type_id,description";

export default function AttendancePage(){
 const supabase=useMemo(()=>createClient(),[]);
 const [types,setTypes]=useState<ActivityType[]>([]); const [activities,setActivities]=useState<Activity[]>([]);
 const [people,setPeople]=useState<Person[]>([]); const [participants,setParticipants]=useState<Participant[]>([]);
 const [records,setRecords]=useState<RecordRow[]>([]); const [selectedActivity,setSelectedActivity]=useState("");
 const [typeId,setTypeId]=useState(""); const [name,setName]=useState(""); const [date,setDate]=useState(""); const [time,setTime]=useState("19:00");
 const [query,setQuery]=useState(""); const [classFilter,setClassFilter]=useState(""); const [error,setError]=useState(""); const [saved,setSaved]=useState("");
 const [statusFilter,setStatusFilter]=useState("active");
 const [canManage,setCanManage]=useState(false);
 const [editingActivity,setEditingActivity]=useState<Activity | null>(null);
 const [savingActivity,setSavingActivity]=useState(false); const [savingJustificationId,setSavingJustificationId]=useState(""); const [openJustificationId,setOpenJustificationId]=useState("");
 const [activityNotes,setActivityNotes]=useState(""); const [savingNotes,setSavingNotes]=useState(false); const [today,setToday]=useState("");

 const loadCurrentProfile=useCallback(async()=>{
  if(!supabase)return null;
  const {data:userData,error:userError}=await supabase.auth.getUser();
  if(userError||!userData.user){setError(userError?.message??"No se pudo verificar la sesión.");return null;}
  const profile=await supabase.from("profiles").select("role,parish_id").eq("id",userData.user.id).maybeSingle();
  if(profile.error||!profile.data){setError(profile.error?.message??"No se encontró el perfil activo.");return null;}
  return { ...profile.data, id: userData.user.id };
 },[supabase]);

 const load=useCallback(async()=>{
  if(!supabase)return;
  const profile=await loadCurrentProfile();
  if(!profile?.role)return;
  const permission=await supabase.rpc("has_app_permission",{p_permission:"attendance.manage"});
  if(permission.error){setError(permission.error.message);return;}
  setCanManage(permission.data===true);
  const [typeRes,activityRes,peopleRes]=await Promise.all([
   supabase.from("activity_types").select("id,name,active").order("display_order"),
   supabase.from("community_activities").select(activityColumns).order("activity_date",{ascending:false}),
   supabase.from("people").select("id,first_name,last_name,display_name,active,class_id").order("first_name"),
  ]);
  if(typeRes.error||activityRes.error||peopleRes.error)setError(typeRes.error?.message||activityRes.error?.message||peopleRes.error?.message||"");
  setTypes((typeRes.data??[])as ActivityType[]);setActivities((activityRes.data??[])as Activity[]);setPeople((peopleRes.data??[])as Person[]);
 },[loadCurrentProfile,supabase]);
 useEffect(()=>{const timer=window.setTimeout(()=>{void load();},0);return()=>window.clearTimeout(timer);},[load]);
 useEffect(()=>{
  if(!supabase||!selectedActivity)return;
  void Promise.all([
   supabase.from("activity_participants").select("server_id").eq("activity_id",selectedActivity),
   supabase.from("attendance_records").select("server_id,status,is_justified,justification").eq("activity_id",selectedActivity),
  ]).then(([p,r])=>{
   if(p.error||r.error)setError(p.error?.message||r.error?.message||"");else{
    setParticipants((p.data??[])as Participant[]);setRecords((r.data??[])as RecordRow[]);
   }
  });
 },[selectedActivity,supabase]);

 function startEditing(activity: Activity) {
  setError("");
  setSaved("");
  setEditingActivity(activity);
  setTypeId(activity.activity_type_id);
  setName(activity.name);
  setDate(activity.activity_date);
  setTime(activity.start_time);
 }

 function resetActivityForm() {
  setEditingActivity(null);
  setTypeId("");
  setName("");
  setDate("");
  setTime("19:00");
 }

 async function saveActivity(event: FormEvent<HTMLFormElement>) {
  event.preventDefault();
  if (!supabase || !canManage || savingActivity || !typeId || !name.trim() || !date || !time) return;
  setError("");
  setSaved("");
  setSavingActivity(true);
  try {
   const profile = await loadCurrentProfile();
   if (!profile?.parish_id) return;
   const details = { activity_type_id: typeId, name: name.trim(), activity_date: date, start_time: time };
   const table = supabase.from("community_activities");
   if (editingActivity) {
    const result = await table.update({ ...details, updated_by: profile.id, updated_at: new Date().toISOString() })
     .eq("id", editingActivity.id)
     .eq("parish_id", profile.parish_id)
     .eq("activity_type_id", editingActivity.activity_type_id)
     .eq("name", editingActivity.name)
     .eq("activity_date", editingActivity.activity_date)
     .eq("start_time", editingActivity.start_time)
     .select("id").maybeSingle();
    if (result.error) {
     setError(result.error.message);
     return;
    }
    if (!result.data) {
     await load();
     setError("No se pudo guardar. Cancela la edición y vuelve a abrir la actividad para cargar sus datos actuales.");
     return;
    }
    resetActivityForm();
    setSaved("Actividad actualizada");
   } else {
    const result = await table.insert({ ...details, parish_id: profile.parish_id, status: "scheduled", capture_status: "pending" }).select("id").single();
    if (result.error) {
     setError(result.error.message);
     return;
    }
    setName("");
    setDate("");
    setSelectedActivity(result.data.id);
    setSaved("Actividad creada");
   }
   await load();
  } finally {
   setSavingActivity(false);
  }
 }
 async function addParticipant(serverId:string){
  if(!supabase||!selectedActivity)return;
  const result=await supabase.from("activity_participants").insert({activity_id:selectedActivity,server_id:serverId});
  if(result.error)setError(result.error.message);else{
   setParticipants((current)=>current.some((p)=>p.server_id===serverId)?current:[...current,{server_id:serverId}]);
  }
 }
 async function toggle(serverId:string,present:boolean){
  if(!supabase||!selectedActivity)return;
  const result=await supabase.rpc("toggle_attendance",{p_activity_id:selectedActivity,p_server_id:serverId,p_present:present});
  if(result.error)setError(result.error.message);else{
   setSaved("Asistencia guardada");setOpenJustificationId("");
   setRecords((current)=>{const previous=current.find((r)=>r.server_id===serverId);const next=current.filter((r)=>r.server_id!==serverId);return [...next,{server_id:serverId,status:present?"present":"absent",is_justified:present?false:(previous?.is_justified??false),justification:present?null:(previous?.justification??null)}];});
  }
 }
 function updateJustification(serverId:string,patch:Partial<Pick<RecordRow,"is_justified"|"justification">>){
  setRecords((current)=>current.map((record)=>record.server_id===serverId?{...record,...patch}:record));
 }
 async function showJustification(serverId:string){
  if(!supabase||!selectedActivity||!canManage)return;
  if(openJustificationId===serverId){setOpenJustificationId("");return;}
  const record=records.find((item)=>item.server_id===serverId);
  if(record?.status!=="absent"){
   const result=await supabase.rpc("toggle_attendance",{p_activity_id:selectedActivity,p_server_id:serverId,p_present:false});
   if(result.error){setError(result.error.message);return;}
   setRecords((current)=>{const next=current.filter((item)=>item.server_id!==serverId);return [...next,{server_id:serverId,status:"absent",is_justified:true,justification:null}];});
  }else{
   updateJustification(serverId,{is_justified:true});
  }
  setError("");setOpenJustificationId(serverId);
 }
 async function saveJustification(serverId:string){
  if(!supabase||!selectedActivity||!canManage||savingJustificationId)return;
  const record=records.find((item)=>item.server_id===serverId);
  if(!record||record.status!=="absent")return;
  setSavingJustificationId(serverId);setError("");setSaved("");
  try{
   const result=await supabase.rpc("set_attendance_justification",{
    p_activity_id:selectedActivity,p_server_id:serverId,p_is_justified:record.is_justified,p_justification:record.justification,
   });
   if(result.error){setError(result.error.message);return;}
   setRecords((current)=>current.map((item)=>item.server_id===serverId?{...item,justification:record.is_justified?(record.justification?.trim()||null):null}:item));
   setSaved("Justificación guardada");
  }finally{setSavingJustificationId("");}
 }
 async function closeCapture(){
  if(!supabase||!selectedActivity||!window.confirm("¿Cerrar la captura? Los convocados no marcados se registrarán como ausentes."))return;
  const result=await supabase.rpc("close_attendance_capture",{p_activity_id:selectedActivity});
  if(result.error)setError(result.error.message);else{
   setSaved("Captura cerrada");await load();
   const refreshed=await supabase.from("attendance_records").select("server_id,status,is_justified,justification").eq("activity_id",selectedActivity);
   if(refreshed.error)setError(refreshed.error.message);else setRecords((refreshed.data??[])as RecordRow[]);
  }
 }
 async function saveActivityNotes(){
  if(!supabase||!selectedActivity||!canManage||savingNotes)return;
  const profile=await loadCurrentProfile();
  if(!profile?.parish_id)return;
  setSavingNotes(true);setError("");setSaved("");
  try{
   const result=await supabase.from("community_activities").update({description:activityNotes.trim()||null,updated_by:profile.id,updated_at:new Date().toISOString()}).eq("id",selectedActivity).eq("parish_id",profile.parish_id).select("id").maybeSingle();
   if(result.error){setError(result.error.message);return;}
   if(!result.data){setError("No se pudo guardar la nota de esta actividad.");return;}
   setActivities((current)=>current.map((activity)=>activity.id===selectedActivity?{...activity,description:activityNotes.trim()||null}:activity));
   setSaved("Notas guardadas");
  }finally{setSavingNotes(false);}
 }
 const visiblePeople=people.filter((person)=>participants.some((p)=>p.server_id===person.id))
  .filter((person)=>statusFilter==="all"||(statusFilter==="active"?person.active:!person.active))
  .filter((person)=>!query||`${person.first_name} ${person.last_name} ${person.display_name??""}`.toLowerCase().includes(query.toLowerCase()))
  .filter((person)=>!classFilter||person.class_id===classFilter);
 const presentCount=records.filter((r)=>r.status==="present").length;
 const absentCount=records.filter((r)=>r.status==="absent").length;
 const selectedActivityData=activities.find((activity)=>activity.id===selectedActivity);
 useEffect(()=>{
  const parts=new Intl.DateTimeFormat("en-US",{timeZone:"America/Tijuana",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());
  setToday(`${parts.find((part)=>part.type==="year")?.value}-${parts.find((part)=>part.type==="month")?.value}-${parts.find((part)=>part.type==="day")?.value}`);
 },[]);
 useEffect(()=>{setActivityNotes(selectedActivityData?.description??"");},[selectedActivityData?.id,selectedActivityData?.description]);
 const dateLabel=(value:string)=>new Intl.DateTimeFormat("es-MX",{timeZone:"America/Tijuana",weekday:"long",day:"numeric",month:"long",year:"numeric"}).format(new Date(`${value}T12:00:00`));
 function exportAttendanceCsv(){
  if(!selectedActivityData)return;
  const rows=[["Servidor","Estado","Justificado","Justificación","Actividad","Fecha"],...participants.map((participant)=>{
   const person=people.find((item)=>item.id===participant.server_id);
   const record=records.find((item)=>item.server_id===participant.server_id);
   const status=record?.status??"pending";
   return[person?.display_name||`${person?.first_name??""} ${person?.last_name??""}`,status,record?.is_justified?"Sí":"No",record?.justification??"",selectedActivityData.name,selectedActivityData.activity_date];
  })];
  const content=rows.map((row)=>row.map((value)=>`"${String(value).replaceAll("\"","\"\"")}"`).join(",")).join("\r\n");
  const url=URL.createObjectURL(new Blob(["\ufeff",content],{type:"text/csv;charset=utf-8"}));
  const link=document.createElement("a");link.href=url;link.download="reporte-asistencia.csv";link.click();window.setTimeout(()=>URL.revokeObjectURL(url),1000);
 }

 const attendancePanel=selectedActivity&&<>
   <div className="no-print mb-4 flex flex-wrap items-center gap-3"><div className="card-panel px-4 py-3"><b>{presentCount}</b> presentes · <b>{absentCount}</b> ausentes · <b>{participants.length}</b> convocados</div><input placeholder="Buscar servidor" value={query} onChange={(e)=>setQuery(e.target.value)} /><select value={classFilter} onChange={(e)=>setClassFilter(e.target.value)}><option value="">Todas las clases</option>{SERVER_CLASSES.map((item)=><option key={item.id} value={item.id}>{item.label}</option>)}</select><select value={statusFilter} onChange={(e)=>setStatusFilter(e.target.value)}><option value="active">Activos</option><option value="inactive">Inactivos</option><option value="all">Todos</option></select>{canManage&&selectedActivityData?.capture_status!=="closed"&&<button className="button-link border" onClick={()=>void closeCapture()}>Guardar y cerrar</button>}</div>
   <section className="no-print mb-4 card-panel p-4">
    <label className="block"><span className="mb-2 block font-bold">Notas de la actividad</span><textarea rows={3} maxLength={2000} value={activityNotes} disabled={!canManage||savingNotes} onChange={(event)=>setActivityNotes(event.target.value)} placeholder="Captura notas sobre esta actividad o su asistencia..."/></label>
    {canManage&&<button type="button" className="button-link primary mt-3" disabled={savingNotes} onClick={()=>void saveActivityNotes()}>{savingNotes?"Guardando…":"Guardar notas"}</button>}
   </section>
   {canManage&&<section className="no-print mb-5 card-panel p-4"><h2 className="mb-3 font-bold">Convocar servidores</h2><button className="button-link border mb-2" onClick={()=>{for(const person of people.filter((p)=>p.active&&!participants.some((entry)=>entry.server_id===p.id)))void addParticipant(person.id);}}>Añadir todos los activos</button><div className="grid max-h-52 gap-2 overflow-y-auto sm:grid-cols-2 lg:grid-cols-3">{people.filter((p)=>p.active&&!participants.some((entry)=>entry.server_id===p.id)).map((person)=><button key={person.id} type="button" className="rounded border p-2 text-left" onClick={()=>void addParticipant(person.id)}>{person.display_name||`${person.first_name} ${person.last_name}`}</button>)}</div></section>}
   <section className="grid gap-2">{visiblePeople.map((person)=>{
    const record=records.find((item)=>item.server_id===person.id);
    const present=record?.status==="present";
    const justified=record?.status==="absent"&&record.is_justified;
    const rowName=person.display_name||person.first_name+" "+person.last_name;
    return <div key={person.id}>
     <div className={"flex min-h-14 min-w-0 items-center gap-2 rounded-lg border px-3 py-2 "+(present?"border-emerald-600 bg-emerald-50":justified?"border-orange-500 bg-orange-50":"bg-white")}>
      <span className="min-w-0 flex-1 truncate font-bold" title={rowName}>{rowName}</span>
      <button type="button" disabled={!canManage} onClick={()=>void toggle(person.id,!present)} className={"min-h-10 shrink-0 rounded-lg px-3 text-sm font-bold "+(present?"bg-emerald-600 text-white":"border border-emerald-600 bg-white text-emerald-700")}>Asistió</button>
      {!present&&<button type="button" disabled={!canManage||savingJustificationId===person.id} onClick={()=>void showJustification(person.id)} className={"min-h-9 shrink-0 rounded-lg px-2 text-xs font-bold "+(justified?"bg-orange-500 text-white":"border border-orange-500 bg-white text-orange-700")}>{justified?"Justificada":"Justificar"}</button>}
     </div>
     {!present&&record?.status==="absent"&&openJustificationId===person.id&&<div className="mt-1 rounded-lg border border-orange-200 bg-orange-50 p-3">
      <label className="block"><span className="mb-1 block text-sm font-semibold">¿Por qué no asistió?</span><textarea rows={2} maxLength={2000} value={record.justification??""} disabled={!canManage||savingJustificationId===person.id} onChange={(event)=>updateJustification(person.id,{justification:event.target.value})} placeholder="Ej.: Fuera de la ciudad, enfermedad, trabajo..." /></label>
      {canManage&&<button type="button" className="button-link primary mt-2" disabled={savingJustificationId===person.id} onClick={()=>void saveJustification(person.id)}>{savingJustificationId===person.id?"Guardando…":"Guardar justificación"}</button>}
     </div>}
    </div>;
   })}</section>
 </>;
 return <ModuleShell>
  <PeriodReport kind="Asistencias"/>
  <div className="mb-5 flex flex-wrap items-end justify-between gap-3"><div><p className="text-sm font-bold uppercase tracking-wide text-[#b18b4a]">Comunidad</p><h1 className="text-2xl font-bold">Asistencias</h1></div>{selectedActivity&&<div className="no-print flex gap-2"><button className="border bg-white" onClick={exportAttendanceCsv}>Exportar CSV</button><button className="border bg-white" onClick={()=>window.print()}>Exportar PDF</button></div>}</div>
  {error&&<div className="mb-4 rounded border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
  {saved&&<div className="mb-4 rounded border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">{saved}</div>}
  {canManage&&<section className="no-print mb-5 card-panel p-4">
   <h2 className="mb-3 font-bold">{editingActivity ? "Editar actividad" : "Nueva actividad"}</h2>
   <form onSubmit={saveActivity}>
    <fieldset disabled={savingActivity}>
     <div className="grid gap-3 md:grid-cols-5">
      <select aria-label="Tipo de actividad" required value={typeId} onChange={(e) => setTypeId(e.target.value)}>
       <option value="">Tipo</option>
       {types.filter((type) => type.active || type.id === editingActivity?.activity_type_id).map((type) =>
        <option key={type.id} value={type.id}>{type.name}{type.active ? "" : " (inactivo)"}</option>
       )}
      </select>
      <input aria-label="Nombre" className="md:col-span-2" placeholder="Nombre" required value={name} onChange={(e) => setName(e.target.value)} />
      <input aria-label="Fecha" type="date" required value={date} onChange={(e) => setDate(e.target.value)} />
      <input aria-label="Hora" type="time" step="any" required value={time} onChange={(e) => setTime(e.target.value)} />
     </div>
     <div className="mt-3 flex gap-2">
      <button type="submit" className="button-link primary" disabled={!name.trim()}>
       {savingActivity ? "Guardando…" : editingActivity ? "Guardar cambios" : "Crear actividad"}
      </button>
      {editingActivity && <button type="button" className="button-link border" onClick={() => { resetActivityForm(); setError(""); }}>Cancelar</button>}
     </div>
    </fieldset>
   </form>
  </section>}
  <section className="no-print mb-5 space-y-3">
   {([
    { key: "current", title: "Actividades actuales", list: activities.filter((activity) => activity.activity_date === today && activity.status === "scheduled") },
    { key: "future", title: "Actividades futuras", list: activities.filter((activity) => activity.activity_date > today && activity.status === "scheduled").sort((a,b) => a.activity_date.localeCompare(b.activity_date)) },
    { key: "past", title: "Actividades pasadas", list: activities.filter((activity) => activity.activity_date < today || activity.status !== "scheduled").sort((a,b) => b.activity_date.localeCompare(a.activity_date)) },
   ]).map((group) => <details key={group.key} className="card-panel p-4">
    <summary className="cursor-pointer text-base font-bold">{group.title} <span className="ml-1 text-sm font-normal text-slate-500">({group.list.length})</span></summary>
    <div className="mt-3 grid gap-2">
     {group.list.length ? group.list.map((activity) => <div key={activity.id} className="space-y-2">
      <button type="button" aria-expanded={selectedActivity === activity.id} disabled={savingActivity || Boolean(editingActivity)} onClick={() => setSelectedActivity((current) => current === activity.id ? "" : activity.id)} className={`flex min-h-12 w-full flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left ${selectedActivity === activity.id ? "border-[#13263d] bg-slate-100" : "bg-white"}`}>
       <span className="flex min-w-0 flex-wrap items-center gap-2"><span className="font-semibold">{activity.name}</span><span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">{types.find((type) => type.id === activity.activity_type_id)?.name ?? "Actividad"}</span></span><span className="text-sm text-slate-600">{dateLabel(activity.activity_date)} · {activity.start_time.slice(0,5)}</span>
      </button>
      {selectedActivity === activity.id && selectedActivityData?.id === activity.id && attendancePanel}
     </div>) : <p className="text-sm text-slate-500">No hay actividades en esta sección.</p>}
    </div>
   </details>)}
  </section>

 </ModuleShell>;
}
