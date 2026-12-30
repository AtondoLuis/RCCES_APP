"use client";
import {parishDay} from "@/lib/parish-time";
import {Coordination} from "@/components/coordination";
import {Releases} from "@/components/community";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toPng } from "html-to-image";
import { CalendarDays, Copy, Download, Image as ImageIcon, LogOut, Plus, Save, Search, Send, Settings, Users } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { NavigationIcon } from "@/components/navigation-icon";
import { ThemeToggle } from "@/components/theme-toggle";
import { MobileNavigation } from "@/components/mobile-navigation";
import { CommissionAssignmentPicker, isExternalAssignment } from "@/components/commission-assignment-picker";
import { AutoAssignmentControls } from "@/components/auto-assignment-controls";
import { assignedMassServiceNames, canAssignToService } from "@/lib/commission-assignments";
import { previewAssignmentNames, repeatedPersonIds } from "@/lib/commission-preview";
import { isCategoryVisible, isServiceVisible, previewVisibility, togglePreviewVisibility, visibleByDefault, type PreviewVisibility } from "@/lib/preview-visibility";
import { countPeopleByStatus, countPeopleSummary } from "@/lib/dashboard-metrics";

import { fixedServiceText, isMassService, getRequiredAssignmentCount, hasFixedAssignmentCount, assignmentRows, isValidRequiredServers } from "@/lib/service-rules";
import { statusLabel, statusTransitions } from "@/lib/commission-status";

import { permissionsFor, canViewCommission, canAccessPath, type AppRole } from "@/lib/permissions";
import { matchesPeopleFilter, matchesCommissionFilter, type PeopleStatusFilter } from "@/lib/list-filters";
import { SERVER_CLASSES, serverClassLabel, type ServerClassFilter, type ServerClassId } from "@/lib/server-classes";
type Role = AppRole;
type Category = { id: string; name: string; display_order: number };
type Service = { id: string; stable_key: string | null; slug: string | null; category_id: string; name: string; allow_multiple_people: boolean; required_servers: number; active: boolean; display_order: number };
type Person = { id: string; parish_id: string; first_name: string; last_name: string; display_name: string | null; phone: string | null; whatsapp: string | null; email: string | null; gender: string | null; birth_day: number | null; birth_month: number | null; active: boolean; notes: string | null; class_id: ServerClassId | null; services: string[] };
type MassTime = { id: string; name: string; time: string; active: boolean; display_order: number };
type Parish = { id: string; name: string; logo_url: string | null; patron_image_url: string | null; address: string | null; phone: string | null };
type SettingsRow = { women_clothing: string | null; men_clothing: string | null; general_clothing: string | null; default_notes: string | null; allow_multiple_services: boolean };
type Mass = { id?: string; parish_id: string; mass_date: string; mass_time_id: string; title: string; subtitle: string | null; liturgical_cycle: string | null; status: string; liturgical_text_title: string | null; liturgical_text: string | null; liturgical_text_reference: string | null; image_url: string | null; notes: string | null; preview_visibility?: PreviewVisibility };
type Availability = { person_id: string; mass_date: string; mass_time_id: string | null; status: "available" | "unavailable" | "pending" };
type AssignmentMap = Record<string, string[]>;
type DailyReading = { reference: string | null; text: string; refrain?: string; ending?: string };
type DailyReadings = { firstReading: DailyReading | null; psalm: DailyReading | null; secondReading: DailyReading | null; gospel: DailyReading | null; source: "CEM" | "EWTN"; sourceUrl: string; diocesanSourceUrl: string; liturgicalColor: string | null };

const parishId = "00000000-0000-0000-0000-000000000001";
const blankSettings: SettingsRow = { women_clothing: "", men_clothing: "", general_clothing: "", default_notes: "", allow_multiple_services: false };
const emptyMass = (timeId = ""): Mass => ({ parish_id: parishId, mass_date: parishDay(), mass_time_id: timeId, title: "Domingo del Tiempo Ordinario", subtitle: "", liturgical_cycle: "", status: "draft", liturgical_text_title: "", liturgical_text: "", liturgical_text_reference: "", image_url: "", notes: "", preview_visibility: visibleByDefault });

export default function Dashboard() {
  const pathname = usePathname() || "/";
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);
  const previewRef = useRef<HTMLDivElement>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [role, setRole] = useState<Role>("LECTOR");
  const [canManageCommissionOverride, setCanManageCommissionOverride] = useState(false);
  const [parish, setParish] = useState<Parish>({ id: parishId, name: "Parroquia", logo_url: null, patron_image_url: null, address: null, phone: null });
  const [settings, setSettings] = useState<SettingsRow>(blankSettings);
  const [categories, setCategories] = useState<Category[]>([]);
  const [services, setServices] = useState<Service[]>([]);
  const [people, setPeople] = useState<Person[]>([]);
  const [massTimes, setMassTimes] = useState<MassTime[]>([]);
  const [masses, setMasses] = useState<Mass[]>([]);
  const [availability, setAvailability] = useState<Availability[]>([]);
  const [mass, setMass] = useState<Mass>(emptyMass());
  const [assignments, setAssignments] = useState<AssignmentMap>({});
  const [externalNames, setExternalNames] = useState<Record<string, string>>({});
  const [editingUnlocked, setEditingUnlocked] = useState(false);
  const [originalStatus, setOriginalStatus] = useState("draft");
  const [query, setQuery] = useState("");
  const [saved, setSaved] = useState("Cambios pendientes");
  const canEdit = permissionsFor(role).editCommissions || canManageCommissionOverride;
  const canEditCurrent = canEdit && (originalStatus !== "finished" || permissionsFor(role).reopenCompleted);
  const canAdmin = permissionsFor(role).manageConfiguration;
  const massId = pathname.match(/^\/comisiones\/([^/]+)/)?.[1];
  const personId = pathname.match(/^\/servidores\/([^/]+)/)?.[1];

  const loadAll = useCallback(async () => {
    if (!supabase) { setError("Supabase no está configurado. Define NEXT_PUBLIC_SUPABASE_URL y NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY."); setLoading(false); return; }
    setLoading(true); setError("");
    const { data: userData } = await supabase.auth.getUser();
    const profileRes = userData.user ? await supabase.from("profiles").select("role,active,parish_id").eq("id", userData.user.id).maybeSingle() : { data: null, error: null };
    if (profileRes.error || !profileRes.data?.active || !profileRes.data.parish_id) { setError("No se pudo verificar el perfil activo."); setLoading(false); return; }
    const currentRole = profileRes.data.role as Role;
    const ownerParishId = profileRes.data.parish_id as string;
    const commissionPermission = await supabase.rpc("has_app_permission", { p_permission: "commissions.manage" });
    if (commissionPermission.error) { setError(commissionPermission.error.message); setLoading(false); return; }
    const canManageByPermission = commissionPermission.data === true;
    setCanManageCommissionOverride(canManageByPermission);
    setRole(currentRole);
    let massQuery = supabase.from("masses").select("*").eq("parish_id", ownerParishId);
    if (!permissionsFor(currentRole).editCommissions && !canManageByPermission) massQuery = massQuery.eq("status", "published");
    const [parishRes, catRes, svcRes, peopleRes, timesRes, settingsRes, massesRes, availabilityRes] = await Promise.all([
      supabase.from("parishes").select("*").eq("id", ownerParishId).single(),
      supabase.from("service_categories").select("*").order("display_order"),
      supabase.from("services").select("*").order("display_order"),
      supabase.from("people").select("*, person_services(service_id)").eq("parish_id", ownerParishId).order("first_name"),
      supabase.from("mass_times").select("*").eq("parish_id", ownerParishId).order("display_order"),
      supabase.from("parish_settings").select("women_clothing, men_clothing, general_clothing, default_notes, allow_multiple_services").eq("parish_id", ownerParishId).maybeSingle(),
      massQuery.order("mass_date", { ascending: false }),
      supabase.from("person_availability").select("person_id, mass_date, mass_time_id, status"),
    ]);
    const firstError = [parishRes, catRes, svcRes, peopleRes, timesRes, settingsRes, massesRes, availabilityRes].find((r) => r.error)?.error;
    if (firstError) setError(firstError.message);
    if (profileRes.data?.role) setRole(profileRes.data.role as Role);
    if (parishRes.data) setParish(parishRes.data as Parish);
    setCategories((catRes.data ?? []) as Category[]);
    setServices((svcRes.data ?? []) as Service[]);
    setPeople(((peopleRes.data ?? []) as Array<Person & { person_services?: { service_id: string }[] }>).map((p) => ({ ...p, services: p.person_services?.map((s) => s.service_id) ?? [] })));
    setMassTimes((timesRes.data ?? []) as MassTime[]);
    setSettings((settingsRes.data ?? blankSettings) as SettingsRow);
    setMasses((massesRes.data ?? []) as Mass[]);
    setAvailability((availabilityRes.data ?? []) as Availability[]);
    setMass((current) => current.mass_time_id ? current : { ...emptyMass(timesRes.data?.[0]?.id ?? ""), parish_id: ownerParishId });
    setLoading(false);
  }, [supabase]);

  const loadMass = useCallback(async (id: string) => {
    if (!supabase) return;
    setLoading(true);
    const [massRes, assignRes, externalRes] = await Promise.all([
      supabase.from("masses").select("*").eq("id", id).single(),
      supabase.from("mass_assignments").select("service_id, person_id, display_order").eq("mass_id", id).order("display_order"),
      supabase.from("mass_external_assignments").select("id,service_id,display_order,external_name").eq("mass_id", id).order("display_order"),
    ]);
    if (massRes.error || assignRes.error || externalRes.error) {
      setError(massRes.error?.message || assignRes.error?.message || externalRes.error?.message || "Error al cargar comisión");
      setLoading(false); return;
    }
    if (massRes.data) { setMass(massRes.data as Mass); setOriginalStatus(massRes.data.status); setEditingUnlocked(false); }
    const next: AssignmentMap = {};
    assignRes.data?.forEach((row) => { (next[row.service_id] ??= [])[row.display_order] = row.person_id; });
    const names: Record<string, string> = {};
    externalRes.data?.forEach((row) => {
      const key = "external:" + row.id;
      (next[row.service_id] ??= [])[row.display_order] = key;
      names[key] = row.external_name;
    });
    setExternalNames(names);
    if (massRes.data) {
      const cleaning = await supabase.from("cleaning_assignments").select("service_id,person_id,display_order").eq("mass_id", id).order("display_order");
      if (cleaning.error) { setError(cleaning.error.message); setLoading(false); return; }
      cleaning.data?.forEach((row) => { if (row.service_id) (next[row.service_id] ??= [])[row.display_order] = row.person_id; });
    }
    setAssignments(next); setLoading(false);
  }, [supabase]);

  useEffect(() => { window.setTimeout(() => { void loadAll(); }, 0); }, [loadAll]);
  useEffect(() => {
    if (massId && massId !== "nueva" && massId !== mass.id) window.setTimeout(() => { void loadMass(massId); }, 0);
    if (pathname === "/comisiones/nueva") { window.setTimeout(() => { setMass({ ...emptyMass(massTimes[0]?.id ?? ""), parish_id: parish.id }); setAssignments({}); setExternalNames({}); setOriginalStatus("draft"); setEditingUnlocked(false); }, 0); }
  }, [loadMass, mass.id, massId, pathname, massTimes, parish.id]);
  async function saveMass(nextStatus?: string) {
    if (!supabase || !canEditCurrent) return;
    if (["finished", "published"].includes(originalStatus) && !editingUnlocked && !nextStatus) return;
    const rows = assignmentRows(assignments, services);
    if (rows.some((row) => isExternalAssignment(row.person_id) && !externalNames[row.person_id]?.trim())) {
      setError("Falta el nombre de un servidor externo."); return;
    }
    const savedRows = rows.map((row) => isExternalAssignment(row.person_id)
      ? { service_id: row.service_id, display_order: row.display_order, external_name: externalNames[row.person_id] }
      : row);
    const savingMass = { ...mass, status: nextStatus ?? mass.status };
    setSaved("Guardando...");
    const payload = { p_mass_id: mass.id ?? null, p_parish_id: parish.id, p_mass_date: mass.mass_date, p_mass_time_id: mass.mass_time_id, p_title: mass.title, p_subtitle: mass.subtitle, p_liturgical_cycle: mass.liturgical_cycle, p_status: savingMass.status, p_liturgical_text_title: mass.liturgical_text_title, p_liturgical_text: mass.liturgical_text, p_liturgical_text_reference: mass.liturgical_text_reference, p_image_url: mass.image_url, p_notes: mass.notes, p_assignments: savedRows, p_preview_visibility: previewVisibility(mass.preview_visibility) };
    const { data, error: rpcError } = await supabase.rpc("save_mass_with_external_assignments", payload);
    if (rpcError) { setSaved("Error al guardar"); setError(`No se pudo guardar la comisión completa: ${rpcError.message}`); return; }
    setMass(savingMass); setOriginalStatus(savingMass.status); setEditingUnlocked(false); setSaved("Guardado en Supabase"); await loadAll(); router.push(`/comisiones/${String(data)}/editar`);
  }

  function label(person?: Person) { return person ? person.display_name || `${person.first_name} ${person.last_name}`.trim() : "Sin asignar"; }
  function peopleFor(service: Service) {
    return people.filter((p) => p.active && p.services.includes(service.id)
      && label(p).toLowerCase().includes(query.toLowerCase())
      && canAssignToService(assignments, service.id, p.id, settings.allow_multiple_services, services))
      .map((p) => { const av = availability.find((a) => a.person_id === p.id && a.mass_date === mass.mass_date && (!a.mass_time_id || a.mass_time_id === mass.mass_time_id)); const state = av?.status === "unavailable" ? "No disponible" : av?.status === "pending" ? "Pendiente" : "Disponible"; return { ...p, state }; });
  }
  function changeAssignment(service: Service, index: number, value: string) { const picked = peopleFor(service).find((p) => p.id === value); if (picked?.state === "No disponible" && !window.confirm("Esta persona está marcada como No disponible. ¿Deseas asignarla de todos modos?")) return; if (value && (assignments[service.id] ?? []).some((id, i) => i !== index && id === value)) return; const current = assignments[service.id] ?? []; const next = [...current]; next[index] = value; setAssignments({ ...assignments, [service.id]: next }); setSaved("Cambios pendientes"); }
  function changeExternalName(service: Service, index: number, name: string) {
    const current = assignments[service.id]?.[index] ?? "";
    const key = isExternalAssignment(current) ? current : "external:" + crypto.randomUUID();
    setExternalNames((previous) => ({ ...previous, [key]: name }));
    changeAssignment(service, index, key);
  }
  function assignmentName(id: string) {
    return isExternalAssignment(id) ? externalNames[id] || "Nombre externo" : label(people.find((p) => p.id === id));
  }
  function changeVisibility(kind: "category" | "service", id: string) {
    setMass((current) => ({ ...current, preview_visibility: togglePreviewVisibility(current.preview_visibility, kind, id) }));
    setSaved("Cambios pendientes");
  }
  async function exportPng(downloadOnly = false) {
    if (!previewRef.current) return null;
    await Promise.all(Array.from(previewRef.current.querySelectorAll("img")).map((img) => img.decode().catch(() => undefined)));
    const { scrollWidth, scrollHeight } = previewRef.current;
    const dataUrl = await toPng(previewRef.current, {
      pixelRatio: 2, backgroundColor: "#ffffff", width: scrollWidth, height: scrollHeight,
    });
    const blob = await (await fetch(dataUrl)).blob();
    const file = new File([blob], `comision-${mass.mass_date}.png`, { type: "image/png" });
    if (downloadOnly) { const link = document.createElement("a"); link.href = dataUrl; link.download = file.name; link.click(); }
    return file;
  }
  async function shareImage() {
    const file = await exportPng(false); if (!file) return;
    const text = `Comisiones para la Santa Misa\n${parish.name}\n${formatDate(mass.mass_date)} ${timeName(massTimes, mass.mass_time_id)}`;
    if (navigator.canShare?.({ files: [file] })) { await navigator.share({ title: "Comisiones para la Santa Misa", text, files: [file] }); return; }
    await exportPng(true); window.open(`https://wa.me/?text=${encodeURIComponent(`${text}\nAdjunta la imagen PNG descargada.`)}`, "_blank");
  }

  if (loading) return <Shell role={role} patronImageUrl={parish.patron_image_url}><State text="Cargando..." /></Shell>;
  if (error) return <Shell role={role} patronImageUrl={parish.patron_image_url}><State text={`Error al cargar: ${error}`} /></Shell>;
  return <Shell role={role} patronImageUrl={parish.patron_image_url} onLogout={async () => { await supabase?.auth.signOut(); router.push("/login"); }}>
    {pathname === "/" && <Home masses={masses.filter((m) => canViewCommission(role, m.status))} people={people} services={services} massTimes={massTimes} parishId={parish.id} />}
    {pathname==="/comisiones" && canEdit && <Coordination people={people} masses={masses} services={services} times={massTimes} parish={parish.id} multiple={settings.allow_multiple_services}/>}
    {pathname.startsWith("/comisiones") && <Commissions role={role} path={pathname} masses={masses} mass={mass} setMass={setMass} massTimes={massTimes} services={services} categories={categories} assignments={assignments} setAssignments={setAssignments} peopleFor={peopleFor} personName={assignmentName} externalNames={externalNames} onExternalName={changeExternalName} query={query} setQuery={setQuery} canEdit={canEditCurrent && (!["published", "finished"].includes(originalStatus) || editingUnlocked)} canManage={canEditCurrent} onUnlock={() => { if (originalStatus !== "published" || window.confirm("Esta comisión ya está confirmada. ¿Deseas modificarla?")) setEditingUnlocked(true); }} onStatusChange={(status) => { if (window.confirm(`¿Cambiar la comisión a ${statusLabel(status)}? Se guardarán los cambios actuales.`)) void saveMass(status); }} saved={saved} onSave={() => void saveMass()} onDuplicate={() => { setMass({ ...mass, id: undefined, mass_date: parishDay() }); router.push("/comisiones/nueva"); }} onChange={changeAssignment} onVisibilityChange={changeVisibility} previewRef={previewRef} parish={parish} settings={settings} onDownload={() => void exportPng(true)} onShare={() => void shareImage()} assignmentTools={canEditCurrent && (!["published", "finished"].includes(originalStatus) || editingUnlocked) && mass.parish_id === parish.id ? <AutoAssignmentControls key={`${mass.id ?? "new"}:${mass.mass_date}:${mass.mass_time_id}`} parishId={parish.id} massId={mass.id} date={mass.mass_date} massTimeId={mass.mass_time_id} time={massTimes.find((time) => time.id === mass.mass_time_id)?.time ?? ""} people={people} services={services} categories={categories} assignments={assignments} allowMultipleServices={settings.allow_multiple_services} onGenerated={(next) => { setAssignments(next); setSaved("Cambios pendientes"); setQuery(""); }}/> : null} />}
    {pathname.startsWith("/servidores") && <PeopleView parishId={parish.id} canEdit={permissionsFor(role).editPeople} personId={personId} people={people} services={services} categories={categories} reload={loadAll} />}
    {pathname === "/admin/servicios" && <ServicesAdmin canAdmin={canAdmin} categories={categories} services={services} reload={loadAll} />}
    {pathname === "/admin/horarios" && <TimesAdmin canAdmin={canAdmin} massTimes={massTimes} reload={loadAll} />}
    {pathname === "/admin/parroquia" && <ParishAdmin canAdmin={canAdmin} parish={parish} reload={loadAll} />}
    {pathname === "/admin/configuracion" && <SettingsAdmin canAdmin={canAdmin} settings={settings} reload={loadAll} />}
  </Shell>;
}

export function Shell({ children, role, patronImageUrl, onLogout }: { children: React.ReactNode; role: Role; patronImageUrl?: string | null; onLogout?: () => void }) {
  const currentPath = usePathname() || "/";
  const supabase = useMemo(() => createClient(), []);
  const [extraPermissions, setExtraPermissions] = useState<Set<string>>(new Set());
  const [permissionError, setPermissionError] = useState("");
  useEffect(() => {
    if (!supabase) return;
    let active = true;
    void Promise.all(["portal.view", "commissions.view_own", "treasury.view", "attendance.manage", "attendance.view_all", "notices.manage", "users.manage_permissions"].map((permission) =>
      supabase.rpc("has_app_permission", { p_permission: permission }).then((result) => ({ permission, ...result })),
    )).then((results) => {
      if (!active) return;
      const failed = results.find((result) => result.error);
      if (failed?.error) { setPermissionError(failed.error.message); return; }
      setExtraPermissions(new Set(results.filter((result) => result.data === true).map((result) => result.permission)));
    });
    return () => { active = false; };
  }, [supabase]);
  const allNav: [string, string][] = [["/portal", "Mi portal"], ["/agenda", "Agenda"], ["/comisiones", "Comisiones"], ["/servidores", "Servidores"], ["/admin/tesoreria", "Tesorería"], ["/asistencias", "Asistencias"], ["/admin/avisos", "Avisos"], ["/admin/usuarios/permisos", "Permisos de usuarios"], ["/admin/servicios", "Servicios"], ["/admin/horarios", "Horarios"], ["/admin/parroquia", "Parroquia"], ["/admin/configuracion", "Configuración"], ["/admin/usuarios", "Usuarios"], ["/reportes/servicios", "Reporte de servicios"]];
  const nav = allNav.filter(([href]) => href === "/agenda" ? extraPermissions.has("portal.view") || extraPermissions.has("notices.manage")
    : href === "/portal" ? extraPermissions.has("portal.view")
    : href === "/comisiones" && role === "SERVIDOR" ? extraPermissions.has("commissions.view_own")
    : canAccessPath(role, href)
    || (href === "/admin/tesoreria" && extraPermissions.has("treasury.view"))
    || (href === "/asistencias" && (extraPermissions.has("attendance.manage") || extraPermissions.has("attendance.view_all")))
    || (href === "/admin/avisos" && extraPermissions.has("notices.manage"))
    || (href === "/admin/usuarios/permisos" && extraPermissions.has("users.manage_permissions")));
  return <div className="app-shell min-h-screen bg-[#f7f8fa] text-slate-900"><header className="sticky top-0 z-20 border-b border-slate-200 bg-white print:hidden"><div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2 px-4 py-2 sm:px-8"><Link href="/" className="inline-flex max-w-full min-w-0 items-center gap-2 font-serif text-xl font-bold text-[#13263d]"><HeaderPatronImage key={patronImageUrl ?? ""} src={patronImageUrl}/><span>Santo Toribio Romo</span></Link><div className="flex items-center gap-2 md:order-last"><Releases/><ThemeToggle/>{onLogout && <button onClick={onLogout} className="border border-slate-300 bg-white text-slate-700" aria-label="Salir"><LogOut size={17}/></button>}</div><nav className="hidden flex-wrap items-center gap-2 text-sm font-semibold text-slate-600 md:flex">{nav.map(([href, name]) => <Link key={href} href={href} className={`nav-link ${currentPath === href || currentPath.startsWith(`${href}/`) ? "nav-link-active" : ""}`}><NavigationIcon href={href}/>{name}</Link>)}<span className="status-pill">{role}</span></nav></div>{permissionError && <p role="alert" className="mx-auto max-w-[1440px] px-4 pb-2 text-xs text-red-700 sm:px-8">No se pudieron cargar algunos permisos de menú: {permissionError}</p>}</header><main className="mx-auto max-w-[1440px] px-4 py-7 sm:px-8 print:p-0">{children}</main><MobileNavigation key={currentPath} nav={nav} path={currentPath} role={role}/></div>;
}
function HeaderPatronImage({ src }: { src?: string | null }) {
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const imageRef = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const image = imageRef.current;
    if (image?.complete) {
      if (image.naturalWidth > 0) setLoaded(true);
      else setFailed(true);
    }
  }, [src]);
  if (!src || failed) return null;
  // Parish image URLs are configurable, as in the existing commission preview.
  // eslint-disable-next-line @next/next/no-img-element
  return <img ref={imageRef} src={src} alt="Santo Patrono" width={36} height={36} onLoad={() => setLoaded(true)} onError={() => setFailed(true)} className={`${loaded ? "" : "hidden"} h-7 w-7 shrink-0 object-contain sm:h-9 sm:w-9`}/>;
}
function State({ text }: { text: string }) { return <div className="card-panel p-6 text-slate-600">{text}</div>; }
function formatDate(date: string) { return new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "long", year: "numeric" }).format(new Date(`${date}T12:00:00`)); }
function formatBirthday(day: number | null, month: number | null) { return day && month ? new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(Date.UTC(2024, month - 1, day))) : "Sin registrar"; }
function timeName(times: MassTime[], id: string) { return times.find((t) => t.id === id)?.name ?? "Sin hora"; }
function Field({ label, children }: { label: string; children: React.ReactNode }) { return <label className="block"><span className="mb-1 block text-sm font-bold text-slate-700">{label}</span>{children}</label>; }
function Home({ masses, people, services, massTimes, parishId }: { masses: Mass[]; people: Person[]; services: Service[]; massTimes: MassTime[]; parishId: string }) {
  const peopleCounts = countPeopleByStatus(people, parishId);
  const groups = [
    { title: "Próximas comisiones", entries: masses.filter((mass) => mass.status === "draft" || mass.status === "published"), empty: "No hay próximas comisiones." },
    { title: "Realizadas", entries: masses.filter((mass) => mass.status === "finished"), empty: "No hay comisiones realizadas." },
    { title: "Canceladas", entries: masses.filter((mass) => mass.status === "cancelled"), empty: "No hay comisiones canceladas." },
  ];
  return <>
    <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
      <div><p className="text-sm font-bold uppercase tracking-wide text-[#b18b4a]">Panel de coordinación</p><h1 className="text-3xl font-bold text-[#13263d]">Comisiones para la Santa Misa</h1></div>
      <Link className="button-link primary bg-[#13263d] text-sm text-white hover:bg-[#1d3a5b]" href="/comisiones/nueva"><Plus size={17}/> Nueva comisión</Link>
    </div>
    <div className="grid gap-4 md:grid-cols-3"><Stat label="Comisiones" value={String(masses.length)} icon={<CalendarDays/>}/><Stat label="Servidores" value={`${peopleCounts.active} activos · ${peopleCounts.inactive} inactivos`} icon={<Users/>}/><Stat label="Servicios" value={String(services.length)} icon={<Settings/>}/></div>
    {groups.map((group) => <section key={group.title} className="mt-7 rounded-lg border bg-white p-5">
      <h2 className="mb-4 text-lg font-bold">{group.title}</h2>
      {group.entries.length ? group.entries.map((mass) => <Link key={mass.id} href={`/comisiones/${mass.id}`} className="flex flex-wrap items-center justify-between gap-2 border-t py-3 text-sm hover:text-[#13263d]">
        <span className="font-semibold">{mass.title}</span><span>{formatDate(mass.mass_date)} · {timeName(massTimes, mass.mass_time_id)}</span>
      </Link>) : <p className="text-sm text-slate-500">{group.empty}</p>}
    </section>)}
  </>;
}
function Stat({ label, value, icon }: { label: string; value: string; icon: React.ReactNode }) { return <div className="flex items-center gap-4 rounded-lg border bg-white p-5"><span className="text-[#13263d]">{icon}</span><div><p className="text-xs uppercase text-slate-500">{label}</p><p className="text-2xl font-black text-[#13263d]">{value}</p></div></div>; }

function Commissions(props: { role?: string; path: string; masses: Mass[]; mass: Mass; setMass: React.Dispatch<React.SetStateAction<Mass>>; massTimes: MassTime[]; services: Service[]; categories: Category[]; assignments: AssignmentMap; setAssignments: (a: AssignmentMap) => void; peopleFor: (s: Service) => Array<Person & { state: string }>; personName: (id: string) => string; externalNames: Record<string, string>; onExternalName: (s: Service, i: number, name: string) => void; query: string; setQuery: (q: string) => void; canEdit: boolean; canManage?: boolean; onUnlock?: () => void; onStatusChange?: (status: string) => void; saved: string; onSave: () => void; onDuplicate: () => void; onChange: (s: Service, i: number, p: string) => void; onVisibilityChange?: (kind: "category" | "service", id: string) => void; previewRef: React.RefObject<HTMLDivElement | null>; parish: Parish; settings: SettingsRow; onDownload: () => void; onShare: () => void; assignmentTools?: React.ReactNode }) {
  const [dateFilter, setDateFilter] = useState("");
  const [timeFilter, setTimeFilter] = useState("");
  const [personFilter, setPersonFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("active");
  const [liturgyStatus, setLiturgyStatus] = useState("");
  const [liturgicalColor, setLiturgicalColor] = useState<string | null>(null);
  const [dailyReadings, setDailyReadings] = useState<DailyReadings | null>(null);
  const [readingsStatus, setReadingsStatus] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const liturgyRequest = useRef<AbortController | null>(null);
  useEffect(() => () => { liturgyRequest.current?.abort(); liturgyRequest.current = null; }, [props.path]);
  useEffect(() => {
    const date = props.mass.mass_date;
    if (!date) { setDailyReadings(null); setReadingsStatus("idle"); return; }
    const controller = new AbortController();
    setDailyReadings(null);
    setReadingsStatus("loading");
    void fetch(`/api/liturgia/lecturas?date=${encodeURIComponent(date)}`, { signal: controller.signal })
      .then((response) => response.ok ? response.json() : Promise.reject(new Error("Daily readings unavailable")))
      .then((data: DailyReadings) => {
        if (!data.firstReading || !data.psalm || !data.gospel) throw new Error("Incomplete daily readings");
        setDailyReadings(data);
        if (data.liturgicalColor) setLiturgicalColor(data.liturgicalColor.toUpperCase());
        setReadingsStatus("ready");
      })
      .catch(() => { if (!controller.signal.aborted) setReadingsStatus("error"); });
    return () => controller.abort();
  }, [props.mass.mass_date]);

  useEffect(() => {
    const date = props.mass.mass_date;
    if (!date) { setLiturgicalColor(null); return; }
    const controller = new AbortController();
    setLiturgicalColor(null);
    void fetch(`/api/liturgia/color?date=${encodeURIComponent(date)}`, { signal: controller.signal })
      .then((response) => response.ok ? response.json() : Promise.reject(new Error("Liturgical color lookup failed")))
      .then((data: { color?: unknown }) => {
        if (typeof data.color === "string") setLiturgicalColor(data.color.toUpperCase());
      })
      .catch(() => { if (!controller.signal.aborted) setLiturgicalColor(null); });
    return () => controller.abort();
  }, [props.mass.mass_date]);

  async function changeDate(date: string) {
    liturgyRequest.current?.abort();
    liturgyRequest.current = null;
    const snapshot = props.mass;
    props.setMass((current) => ({ ...current, mass_date: date }));
    if (!date) { setLiturgyStatus(""); return; }
    const controller = new AbortController();
    liturgyRequest.current = controller;
    setLiturgyStatus("Cargando información litúrgica...");
    const timeout = window.setTimeout(() => controller.abort(), 12000);
    try {
      const response = await fetch(`/api/liturgia?date=${encodeURIComponent(date)}`, { signal: controller.signal });
      if (!response.ok) throw new Error("Liturgical lookup failed");
      const data: { celebration?: unknown; subtitle?: unknown } = await response.json();
      if (typeof data.celebration !== "string" || !data.celebration.trim()
        || (data.subtitle !== null && typeof data.subtitle !== "string")) throw new Error("Invalid liturgical response");
      if (controller.signal.aborted) return;
      const celebration = data.celebration;
      const subtitle = data.subtitle as string | null;
      props.setMass((current) => current.mass_date !== date || current.id !== snapshot.id ? current : {
        ...current,
        title: current.title === snapshot.title ? celebration : current.title,
        subtitle: current.subtitle === snapshot.subtitle ? subtitle : current.subtitle,
      });
      setLiturgyStatus("Información litúrgica cargada");
    } catch {
      if (liturgyRequest.current === controller) setLiturgyStatus("No se pudo obtener la información litúrgica automáticamente.");
    } finally {
      window.clearTimeout(timeout);
    }
  }
  if (props.path === "/comisiones") {
    const filtered = props.masses.filter((m) => (!dateFilter || m.mass_date === dateFilter) && (!timeFilter || m.mass_time_id === timeFilter) && matchesCommissionFilter(m, props.role ?? "ADMIN", statusFilter) && (!personFilter || m.title.toLowerCase().includes(personFilter.toLowerCase())));
    return <><div className="mb-5 flex flex-wrap justify-between gap-3"><h1 className="text-2xl font-bold">Comisiones</h1>{permissionsFor(props.role ?? "ADMIN").createCommission && <Link className="button-link primary bg-[#13263d] text-sm text-white hover:bg-[#1d3a5b]" href="/comisiones/nueva"><Plus size={17}/> Nueva comisión</Link>}</div><div className="mb-5 grid gap-3 card-panel p-4 md:grid-cols-4"><input type="date" value={dateFilter} onChange={(e) => setDateFilter(e.target.value)} /><select value={timeFilter} onChange={(e) => setTimeFilter(e.target.value)}><option value="">Todos los horarios</option>{props.massTimes.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select><input placeholder="Persona o celebración" value={personFilter} onChange={(e) => setPersonFilter(e.target.value)} /><select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}><option value="active">Activas</option><option value="draft">Borrador</option><option value="published">Confirmadas</option><option value="finished">Realizadas</option><option value="cancelled">Canceladas</option><option value="all">Todas</option></select></div>{filtered.length ? filtered.map((m) => <Link key={m.id} href={`/comisiones/${m.id}`} className="mb-3 grid gap-2 card-panel p-4 text-sm transition hover:border-[#13263d] hover:shadow-md md:grid-cols-4"><b>{formatDate(m.mass_date)}</b><span>{timeName(props.massTimes, m.mass_time_id)}</span><span>{m.title}</span><StatusBadge status={m.status}/></Link>) : <State text="No hay datos" />}</>;
  }
  const previewOnly = props.path.endsWith("/preview") || (props.path !== "/comisiones/nueva" && /^\/comisiones\/[^/]+$/.test(props.path));
  const statusActions = <div className="mb-4 flex flex-wrap items-center gap-2"><StatusBadge status={props.mass.status}/>{props.canManage && <>{!props.canEdit && <button onClick={props.onUnlock}>{props.mass.status === "finished" ? "Editar de todos modos" : "Modificar comisión"}</button>}{statusTransitions(props.mass.status, props.role ?? "ADMIN").map((status) => <button key={status} onClick={() => props.onStatusChange?.(status)}>{status === "published" ? "Confirmar comisión" : status === "finished" ? "Marcar como realizada" : status === "cancelled" ? "Cancelar" : props.mass.status === "cancelled" ? "Reactivar como borrador" : props.mass.status === "finished" ? "Reabrir" : "Volver a borrador"}</button>)}</>}</div>;
  if (props.role === "SERVIDOR") return <div className="mx-auto max-w-[780px]"><WhatsAppScheduleImage {...props} liturgicalColor={liturgicalColor} /></div>;
  return <div className={previewOnly ? "mx-auto max-w-[780px] space-y-4" : "flex flex-col gap-5"}>
    {previewOnly && <div className="col-span-full">{statusActions}</div>}
    {!previewOnly && <details className="card-panel p-5"><summary className="cursor-pointer list-none text-xl font-bold">{props.mass.id ? "Crear o editar comisión" : "Crear comisión"} <span className="ml-2 text-sm font-normal text-slate-500">{props.saved}</span></summary>
      <div className="mt-4">{statusActions}</div>
      <div className="grid gap-4 sm:grid-cols-2"><Field label="Fecha"><input disabled={!props.canEdit} type="date" value={props.mass.mass_date} onChange={(e) => void changeDate(e.target.value)}/></Field><Field label="Hora"><select disabled={!props.canEdit} value={props.mass.mass_time_id} onChange={(e) => props.setMass({ ...props.mass, mass_time_id: e.target.value })}>{props.massTimes.filter((t) => t.active).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></Field><Field label="Celebración"><input disabled={!props.canEdit} value={props.mass.title} onChange={(e) => props.setMass({ ...props.mass, title: e.target.value })}/></Field><Field label="Subtítulo"><input disabled={!props.canEdit} value={props.mass.subtitle ?? ""} onChange={(e) => props.setMass({ ...props.mass, subtitle: e.target.value })}/></Field><Field label="Estado"><select disabled={!props.canManage} value={props.mass.status} onChange={(e) => props.onStatusChange?.(e.target.value)}>{[props.mass.status, ...statusTransitions(props.mass.status, props.role ?? "ADMIN")].map((status) => <option key={status} value={status}>{statusLabel(status)}</option>)}</select></Field></div>
      <p role="status" aria-live="polite" className="mt-3 text-sm text-slate-600">{liturgyStatus}</p>
      {props.assignmentTools}
      <div className="relative my-5"><Search className="absolute left-3 top-3 text-slate-400" size={17}/><input className="w-full rounded-lg border bg-slate-50 py-2.5 pl-10" placeholder="Buscar servidor..." value={props.query} onChange={(e) => props.setQuery(e.target.value)}/></div>
      {props.categories.map((cat) => <div key={cat.id} className="mb-5"><div className="mb-2 flex flex-wrap items-center justify-between gap-2"><h2 className="text-xs font-black uppercase tracking-wide text-[#b18b4a]">{cat.name}</h2>{props.canEdit && <button type="button" className="text-xs font-semibold text-[#13263d] underline" onClick={() => props.onVisibilityChange?.("category", cat.id)}>{isCategoryVisible(props.mass.preview_visibility, cat.id) ? "Ocultar en preview" : "Mostrar en preview"}</button>}</div>{props.services.filter((s) => s.active && s.category_id === cat.id).map((s) => <div key={s.id} className="mb-3 rounded-lg border bg-slate-50 p-3"><div className="mb-2 flex justify-between"><b>{s.name}</b><div className="flex flex-wrap gap-2">{props.canEdit && <button type="button" className="text-xs font-semibold text-[#13263d] underline" onClick={() => props.onVisibilityChange?.("service", s.id)}>{isServiceVisible(props.mass.preview_visibility, s.id) ? "Ocultar en preview" : "Mostrar en preview"}</button>}{s.allow_multiple_people && !hasFixedAssignmentCount(s) && props.canEdit && <button onClick={() => props.setAssignments({ ...props.assignments, [s.id]: [...(props.assignments[s.id] ?? []), ""] })} className="text-sm font-bold text-[#13263d]">Agregar</button>}</div></div>{fixedServiceText(s) && <p>Todos</p>}{Array.from({ length: getRequiredAssignmentCount(s, props.assignments[s.id]?.length ?? 0) }).map((_, i) => <CommissionAssignmentPicker key={`${s.id}-${i}`} label={`${s.name} - Servidor ${i + 1}`}
  disabled={!props.canEdit} value={props.assignments[s.id]?.[i] ?? ""}
  externalName={props.externalNames?.[props.assignments[s.id]?.[i] ?? ""]}
  currentLabel={props.personName(props.assignments[s.id]?.[i] ?? "")}
  options={props.peopleFor(s).filter((p) => !(props.assignments[s.id] ?? []).some((id, index) => index !== i && id === p.id)).map((p) => {
    const assignedServices = assignedMassServiceNames(props.assignments, s.id, p.id, props.services);
    return { id: p.id, label: `${p.display_name || `${p.first_name} ${p.last_name}`} - ${assignedServices.length ? `Asignado a ${assignedServices.join(", ")}` : p.state}` };
  })}
  onChange={(id) => props.onChange(s, i, id)} onExternalName={(name) => props.onExternalName(s, i, name)}/>)}{getRequiredAssignmentCount(s, props.assignments[s.id]?.length) > (props.assignments[s.id] ?? []).filter(Boolean).length && <p role="status" className="text-sm text-amber-800">Faltan {getRequiredAssignmentCount(s, props.assignments[s.id]?.length) - (props.assignments[s.id] ?? []).filter(Boolean).length} servidores para completar {s.name}.</p>}</div>)}</div>)}
      <Field label="Notas"><textarea disabled={!props.canEdit} rows={3} value={props.mass.notes ?? ""} onChange={(e) => props.setMass({ ...props.mass, notes: e.target.value })}/></Field>
      {props.canEdit && <div className="mt-5 flex flex-wrap gap-2"><button onClick={props.onSave} className="inline-flex min-h-11 items-center gap-2 rounded-lg primary bg-[#13263d] px-4 text-sm font-bold text-white"><Save size={17}/> Guardar</button><button onClick={props.onDuplicate} className="inline-flex min-h-11 items-center gap-2 rounded-lg border px-4 text-sm font-bold"><Copy size={17}/> Duplicar</button><button type="button" className="button-link border bg-white" onClick={() => { const panel = document.getElementById("preview-accordion") as HTMLDetailsElement | null; if (panel) { panel.open = true; panel.scrollIntoView({ behavior: "smooth", block: "start" }); } }}>Preview</button></div>}
    </details>}
    {previewOnly && <div className="mb-4 flex flex-wrap gap-2">{props.canEdit && <><Link className="button-link primary" href={`/comisiones/${props.mass.id}/editar`}>Editar</Link><button onClick={props.onDuplicate}><Copy size={17}/> Duplicar</button></>}<Link className="button-link border bg-white" href={`/comisiones/${props.mass.id}/preview`}>Preview</Link></div>}
    <details id="preview-accordion" className="card-panel p-5"><summary className="cursor-pointer list-none text-xl font-bold">Preview</summary><div className="mt-4"><WhatsAppScheduleImage {...props} liturgicalColor={liturgicalColor} /></div></details>
    <details className="card-panel p-5"><summary className="cursor-pointer list-none text-xl font-bold">Lecturas y Evangelio</summary><div className="mt-4"><DailyReadingsPanel date={props.mass.mass_date} readings={dailyReadings} status={readingsStatus} parishName={props.parish.name} /></div></details>
  </div>;
}
function WhatsAppScheduleImage({ previewRef, parish, mass, massTimes, categories, services, assignments, personName, settings, onDownload, onShare, liturgicalColor }: { previewRef: React.RefObject<HTMLDivElement | null>; parish: Parish; mass: Mass; massTimes: MassTime[]; categories: Category[]; services: Service[]; assignments: AssignmentMap; personName: (id: string) => string; settings: SettingsRow; onDownload: () => void; onShare: () => void; liturgicalColor: string | null }) {
  const visibleServices = services.filter((service) => service.active && isServiceVisible(mass.preview_visibility, service.id) && isCategoryVisible(mass.preview_visibility, service.category_id));
  const repeatedIds = repeatedPersonIds(assignments, visibleServices);
  const dateColors = previewDateColors(liturgicalColor, mass.mass_date);
  return <section id="vista-previa" className="min-w-0"><div ref={previewRef} className="export-surface schedule-preview mx-auto bg-white text-slate-900 shadow-sm"><div className="flex items-center justify-center gap-3"><BrandImage key={parish.patron_image_url || "patron"} src={parish.patron_image_url || "/images/santo-patrono.png"} alt="Santo Patrono"/><div className="min-w-0 flex-1"><p className="text-center text-xs font-black uppercase text-[#b18b4a] sm:text-sm">Comisiones para la Santa Misa</p><h1 className="mt-1 text-center text-xl font-black text-[#13263d] sm:text-2xl">{parish.name}</h1></div><BrandImage key={parish.logo_url || "logo"} src={parish.logo_url || "/images/parish-logo.png"} alt="Logo de la parroquia"/></div><p className="mt-3 text-center text-lg font-bold sm:mt-5 sm:text-xl">{mass.title}</p><p className="text-center text-sm text-slate-500 sm:text-base">{mass.subtitle}</p><div className="my-3 flex flex-wrap justify-center gap-2 border-y-2 px-3 py-2 text-base font-bold sm:my-4 sm:py-3 sm:text-lg" style={{ borderColor: dateColors.line, backgroundColor: dateColors.background }}><span>{formatDate(mass.mass_date)}</span><span>{timeName(massTimes, mass.mass_time_id)}</span></div><div className="grid gap-2 sm:grid-cols-2 sm:gap-4">{categories.filter((cat) => isCategoryVisible(mass.preview_visibility, cat.id) && visibleServices.some((service) => service.category_id === cat.id)).map((cat) => <div key={cat.id} className="rounded-lg bg-slate-50 p-3 sm:p-4"><h2 className="mb-2 text-sm font-black uppercase text-[#b18b4a] sm:mb-3">{cat.name}</h2>{visibleServices.filter((s) => s.category_id === cat.id).map((s) => <p key={s.id} className="mb-1 text-sm sm:mb-2"><b>{s.name}:</b> {fixedServiceText(s) || (getRequiredAssignmentCount(s, assignments[s.id]?.length) > 1 ? <span className="block">{Array.from({ length: getRequiredAssignmentCount(s, assignments[s.id]?.length) }, (_, i) => <span className="block" key={i}>- {previewAssignmentNames([assignments[s.id]?.[i] ?? ""], personName, isMassService(s) ? repeatedIds : new Set())}</span>)}</span> : previewAssignmentNames(assignments[s.id] ?? [], personName, isMassService(s) ? repeatedIds : new Set()))}</p>)}</div>)}</div>{repeatedIds.size > 0 && <p className="mt-3 text-xs text-slate-600 sm:text-sm">* Servidor asignado a más de un servicio.</p>}<div className="mt-3 border-t pt-3 text-sm leading-5 sm:mt-5 sm:pt-4 sm:leading-6"><b>Vestimenta</b><p>Mujeres: {settings.women_clothing || "No configurado"} · Hombres: {settings.men_clothing || "No configurado"} · General: {settings.general_clothing || "No configurado"}</p><p className="mt-1 sm:mt-2"><b>Notas:</b> {mass.notes || settings.default_notes || "Sin notas"}</p></div></div><div className="mt-4 flex flex-wrap gap-2"><button onClick={onDownload} className="inline-flex min-h-11 items-center gap-2 rounded-lg primary bg-[#13263d] px-4 text-sm font-bold text-white"><ImageIcon size={17}/> Generar PNG</button><button onClick={onShare} className="inline-flex min-h-11 items-center gap-2 rounded-lg border bg-white px-4 text-sm font-bold"><Send size={17}/> Compartir</button><button onClick={onDownload} className="inline-flex min-h-11 items-center gap-2 rounded-lg border bg-white px-4 text-sm font-bold"><Download size={17}/> Descargar</button></div></section>;
}

function DailyReadingsPanel({ date, readings, status, parishName }: { date: string; readings: DailyReadings | null; status: "idle" | "loading" | "ready" | "error"; parishName: string }) {
  if (!date) return null;
  return <section className="space-y-4">
    <div><h2 className="text-lg font-bold text-[#13263d]">Lecturas del día · {formatDate(date)}</h2><p className="text-sm text-slate-600">Cada lectura se puede compartir como imagen independiente. No se incluye en el preview de la comisión.</p></div>
    {status === "loading" && <p role="status" className="text-sm text-slate-600">Cargando lecturas…</p>}
    {status === "error" && <p role="status" className="text-sm text-amber-800">No se pudieron cargar las lecturas para esta fecha. Puedes consultar la fuente litúrgica.</p>}
    {readings && <div className="space-y-4">
      <DailyReadingBlock title="Primera lectura" reading={readings.firstReading} date={date} parishName={parishName} />
      <DailyReadingBlock title="Salmo responsorial" reading={readings.psalm} date={date} parishName="Parroquia Santo Toribio Romo" />
      {readings.secondReading ? <DailyReadingBlock title="Segunda lectura" reading={readings.secondReading} date={date} parishName="Parroquia Santo Toribio Romo" /> : <p className="rounded-lg bg-slate-50 p-3 text-sm text-slate-600">No corresponde una segunda lectura para esta celebración.</p>}
      <DailyReadingBlock title="Evangelio" reading={readings.gospel} date={date} parishName="Parroquia Santo Toribio Romo" />
      <div className="flex flex-wrap gap-x-4 gap-y-2 border-t pt-3 text-sm">
        <a className="font-semibold text-[#1d4f7a] underline" href={readings.diocesanSourceUrl} target="_blank" rel="noreferrer">Evangelio del Día — Arquidiócesis de Tijuana</a>
        <a className="font-semibold text-[#1d4f7a] underline" href={readings.sourceUrl} target="_blank" rel="noreferrer">Textos de las lecturas — {readings.source}</a>
      </div>
      <p className="text-xs text-slate-500">Fuente principal: Misal diario de la CEM; EWTN se usa como respaldo cuando la fecha no está disponible.</p>
    </div>}
  </section>;
}

function DailyReadingBlock({ title, reading, date, parishName }: { title: string; reading: DailyReading | null; date: string; parishName: string }) {
  const imageRef = useRef<HTMLDivElement>(null);
  const [sharing, setSharing] = useState(false);
  if (!reading) return null;
  const currentReading = reading;
  let responsorial = title === "Salmo responsorial" ? currentReading.refrain?.trim() ?? "" : "";
  let readingText = currentReading.text;
  if (title === "Salmo responsorial") {
    const refrainLine = readingText.match(/(?:^|\n)\s*R\.\s*([^\n]+)/i);
    if (refrainLine) {
      if (!responsorial) responsorial = refrainLine[1].trim();
      readingText = readingText.replace(refrainLine[0], "").trim();
    }
  }
  async function shareReading() {
    if (!imageRef.current || sharing) return;
    setSharing(true);
    try {
      await document.fonts?.ready;
      const target = imageRef.current;
      await Promise.all(Array.from(target.querySelectorAll("img")).map((img) => img.decode().catch(() => undefined)));
      const dataUrl = await toPng(target, { pixelRatio: 2, backgroundColor: "#ffffff", width: target.scrollWidth, height: target.scrollHeight });
      const blob = await (await fetch(dataUrl)).blob();
      const file = new File([blob], `${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${date}.png`, { type: "image/png" });
      const message = `${title} · ${formatDate(date)}\n${parishName}${currentReading.reference ? `\n${currentReading.reference}` : ""}`;
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ title: `${title} · ${formatDate(date)}`, text: message, files: [file] });
      } else {
        const link = document.createElement("a");
        link.href = dataUrl;
        link.download = file.name;
        link.click();
        window.open(`https://wa.me/?text=${encodeURIComponent(message + "\nAdjunta la imagen descargada.")}`, "_blank");
      }
    } catch (error) {
      console.error("No se pudo preparar la imagen de la lectura", error);
      alert("No se pudo generar la imagen. Intenta de nuevo.");
    } finally {
      setSharing(false);
    }
  }
  return <article className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
    <div ref={imageRef} className="export-surface bg-white px-6 py-7 text-slate-900 sm:px-10 sm:py-10">
      <p className="text-center text-sm font-bold uppercase tracking-wide text-[#b18b4a]">{parishName}</p>
      <h3 className="mt-3 text-center text-2xl font-black text-[#13263d] sm:text-3xl">{title}</h3>
      <p className="mt-2 text-center text-base font-semibold text-slate-600 sm:text-lg">{formatDate(date)}</p>
      {currentReading.reference && <p className="mt-6 border-y border-slate-200 py-3 text-center text-lg font-bold text-[#13263d] sm:text-xl">{currentReading.reference}</p>}
      {responsorial && <p className="mt-6 rounded-lg bg-slate-50 p-4 text-center text-xl font-black leading-8 text-[#13263d] sm:text-2xl sm:leading-9"><span className="font-black">R. {responsorial}</span></p>}<p className="mt-6 whitespace-pre-line text-xl leading-9 text-slate-800 sm:text-2xl sm:leading-10">{readingText}</p>{currentReading.ending && <p className="mt-6 border-t-2 border-slate-300 pt-4 text-center text-xl font-black leading-8 text-[#13263d] sm:text-2xl sm:leading-9">{currentReading.ending}</p>}
      <p className="mt-8 border-t border-slate-200 pt-4 text-center text-sm font-semibold text-slate-500">RCCES · Lecturas del día</p>
    </div>
    <div className="flex flex-wrap items-center justify-between gap-3 border-t bg-slate-50 p-3">
      <span className="text-sm font-semibold">{title}</span>
      <button type="button" disabled={sharing} onClick={() => void shareReading()} className="inline-flex min-h-11 items-center gap-2 rounded-lg primary bg-[#13263d] px-4 text-sm font-bold text-white disabled:opacity-60"><Send size={17}/>{sharing ? "Preparando imagen…" : "Compartir por WhatsApp"}</button>
    </div>
  </article>;
}

function previewDateColors(color: string | null, date?: string) {
  const palette: Record<string, { line: string; background: string }> = {
    RED: { line: "#b42318", background: "#fef2f2" },
    PURPLE: { line: "#7e22ce", background: "#faf5ff" },
    GREEN: { line: "#15803d", background: "#f0fdf4" },
    ROSE: { line: "#be185d", background: "#fdf2f8" },
    GOLD: { line: "#a16207", background: "#fefce8" },
    WHITE: { line: "#64748b", background: "#e2e8f0" },
    BLACK: { line: "#374151", background: "#f3f4f6" },
  };
  const resolvedColor = date?.slice(5) === "11-30" ? "RED" : color?.toUpperCase();
  return palette[resolvedColor ?? ""] ?? { line: "#64748b", background: "#f8fafc" };
}

function StatusBadge({ status }: { status: string }) {
  const colors: Record<string, string> = { draft: "bg-slate-100 text-slate-700", published: "bg-blue-100 text-blue-800", finished: "bg-emerald-100 text-emerald-800", cancelled: "bg-red-100 text-red-800" };
  return <span className={`inline-block rounded-full px-3 py-1 text-xs font-bold ${colors[status] ?? colors.draft}`}>{statusLabel(status)}</span>;
}
function BrandImage({ src, alt }: { src: string; alt: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return null;
  // Native img is intentional: html-to-image embeds this same preview node.
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt={alt} onError={() => setFailed(true)} className="h-12 w-12 shrink-0 object-contain sm:h-16 sm:w-16"/>;
}

function PeopleView({ parishId, canEdit, personId, people, services, categories, reload }: { parishId: string; canEdit: boolean; personId?: string; people: Person[]; services: Service[]; categories: Category[]; reload: () => Promise<void> }) {
  const supabase = createClient();
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [stateFilter, setStateFilter] = useState<PeopleStatusFilter>("active");
  const [classFilter, setClassFilter] = useState<ServerClassFilter>("all");
  const [birthMonthFilter, setBirthMonthFilter] = useState("all");
  const editing = personId && personId !== "nuevo" ? people.find((person) => person.id === personId) : null;
  const [form, setForm] = useState<Person>(editing ?? { id: "", parish_id: parishId, first_name: "", last_name: "", display_name: "", phone: "", whatsapp: "", email: "", gender: "female", birth_day: null, birth_month: null, active: true, notes: "", class_id: null, services: [] });
  useEffect(() => { if (editing) window.setTimeout(() => setForm(editing), 0); }, [editing]);

  async function save() {
    if (!supabase || !canEdit) return;
    if ((form.birth_day === null) !== (form.birth_month === null)) { alert("Captura el día y el mes de nacimiento, o deja ambos vacíos."); return; }
    if (form.birth_day !== null && form.birth_month !== null && form.birth_day > new Date(2024, form.birth_month, 0).getDate()) { alert("El día no es válido para el mes seleccionado."); return; }
    const row = { parish_id: parishId, first_name: form.first_name, last_name: form.last_name, display_name: form.display_name, phone: form.phone, whatsapp: form.whatsapp, email: form.email, gender: form.gender, birth_day: form.birth_day, birth_month: form.birth_month, active: form.active, notes: form.notes, class_id: form.class_id };
    const { data, error } = form.id
      ? await supabase.from("people").update(row).eq("id", form.id).eq("parish_id", parishId).select("id").single()
      : await supabase.from("people").insert(row).select("id").single();
    if (error || !data) { alert(error?.message || "No se pudo guardar el servidor."); return; }
    await supabase.from("person_services").delete().eq("person_id", data.id);
    if (form.services.length) await supabase.from("person_services").insert(form.services.map((service_id) => ({ person_id: data.id, service_id })));
    await reload();
    router.push(`/servidores/${data.id}`);
  }

  if (!personId) {
    const summary = countPeopleSummary(people, parishId, classFilter, stateFilter);
    const filtered = people.filter((person) => person.parish_id === parishId && matchesPeopleFilter(person, search, stateFilter, classFilter)
      && (birthMonthFilter === "all" || (birthMonthFilter === "none" ? person.birth_month === null : person.birth_month === Number(birthMonthFilter))));
    return <>
      <div className="mb-5 flex flex-wrap justify-between gap-3"><h1 className="text-2xl font-bold">Servidores</h1>{canEdit && <Link className="button-link primary bg-[#13263d] text-sm text-white hover:bg-[#1d3a5b]" href="/servidores/nuevo"><Plus size={17}/> Nuevo servidor</Link>}</div>
      <div className="mb-4 grid gap-3 rounded-lg border bg-white p-4 sm:grid-cols-2 lg:grid-cols-4">
        <label className="text-sm font-bold">Buscar servidor<input className="mt-1 w-full" placeholder="Nombre, teléfono o email" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
        <label className="text-sm font-bold">Estado<select aria-label="Estado de servidores" className="mt-1 w-full" value={stateFilter} onChange={(event) => setStateFilter(event.target.value as PeopleStatusFilter)}><option value="active">Activos</option><option value="inactive">Inactivos</option><option value="all">Todos</option></select></label>
        <label className="text-sm font-bold">Clase<select aria-label="Filtrar por clase" className="mt-1 w-full" value={classFilter} onChange={(event) => setClassFilter(event.target.value as ServerClassFilter)}><option value="all">Todas las clases</option>{SERVER_CLASSES.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}<option value="unassigned">Sin asignar</option></select></label>
        <label className="text-sm font-bold">Mes de cumpleaños<select aria-label="Filtrar por mes de cumpleaños" className="mt-1 w-full" value={birthMonthFilter} onChange={(event) => setBirthMonthFilter(event.target.value)}><option value="all">Todos los meses</option><option value="none">Sin registrar</option>{["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"].map((month, index) => <option key={month} value={index + 1}>{month}</option>)}</select></label>
      </div>
      <div role="status" aria-live="polite" aria-label="Resumen de servidores" className="mb-4 flex flex-wrap items-center gap-x-5 gap-y-2 rounded-lg border bg-white px-4 py-3 text-sm">
        <span><b>Activos: {summary.active}</b></span>
        <span><b>Inactivos: {summary.inactive}</b></span>
        <span className="text-slate-600">{classFilter === "all" ? `${summary.total} servidores${stateFilter === "active" ? " activos" : stateFilter === "inactive" ? " inactivos" : ""} en total` : `${summary.matchingClass}/${summary.total} servidores${stateFilter === "active" ? " activos" : stateFilter === "inactive" ? " inactivos" : ""} en esta clase`}</span>
        <span className="text-slate-600">Mostrados: {filtered.length}</span>
      </div>
      {filtered.length ? <>
        <div className="divide-y rounded-lg border bg-white">
          {filtered.map((person) => <Link key={person.id} href={`/servidores/${person.id}`} className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] lg:grid-cols-[2fr_1fr_1.5fr_auto] items-center gap-x-3 gap-y-1 px-3 py-2 text-sm transition hover:bg-slate-50" aria-label={`Abrir servidor ${person.display_name || `${person.first_name} ${person.last_name}`}`}>
            <div className="min-w-0 break-words"><b title={person.display_name || `${person.first_name} ${person.last_name}`}>{person.display_name || `${person.first_name} ${person.last_name}`}</b>{person.birth_day && person.birth_month && <span className="ml-1 text-slate-600">({formatBirthday(person.birth_day, person.birth_month)})</span>}</div>
            <span className="order-3 lg:order-2 min-w-0 break-all text-slate-600" title={person.phone || "Sin teléfono"}>{person.phone || "Sin teléfono"}</span>
            <span className="order-2 lg:order-4 justify-self-end rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">{person.active ? "Activo" : "Inactivo"}</span>
            <span className="order-4 lg:order-3 min-w-0 break-words text-right text-slate-600" title={serverClassLabel(person.class_id)}>{serverClassLabel(person.class_id)}</span>
          </Link>)}
        </div>
      </> : <p role="status" className="card-panel p-4 text-sm text-slate-600">No hay servidores que coincidan con los filtros.</p>}
    </>;
  }
  return <section className="card-panel p-5">
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><h1 className="text-2xl font-bold">{personId === "nuevo" ? "Crear servidor" : "Servidor"}</h1>{editing && canEdit && <Link className="button-link border border-slate-300 bg-white text-sm text-slate-700 hover:border-[#13263d] hover:text-[#13263d]" href={`/servidores/${editing.id}/editar`}>Editar</Link>}</div>
    {editing && personId !== "nuevo" && <div className="mb-5 flex flex-wrap gap-2"><Link className="button-link border bg-white" href="/asistencias">Asistencias</Link><Link className="button-link border bg-white" href="/admin/tesoreria">Aportaciones</Link></div>}
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Nombre"><input disabled={!canEdit} value={form.first_name} onChange={(event) => setForm({ ...form, first_name: event.target.value })}/></Field>
      <Field label="Apellidos"><input disabled={!canEdit} value={form.last_name} onChange={(event) => setForm({ ...form, last_name: event.target.value })}/></Field>
      <Field label="Nombre para mostrar"><input disabled={!canEdit} value={form.display_name ?? ""} onChange={(event) => setForm({ ...form, display_name: event.target.value })}/></Field>
      <Field label="Teléfono"><input disabled={!canEdit} value={form.phone ?? ""} onChange={(event) => setForm({ ...form, phone: event.target.value })}/></Field>
      <Field label="WhatsApp"><input disabled={!canEdit} value={form.whatsapp ?? ""} onChange={(event) => setForm({ ...form, whatsapp: event.target.value })}/></Field>
      <Field label="Email"><input disabled={!canEdit} value={form.email ?? ""} onChange={(event) => setForm({ ...form, email: event.target.value })}/></Field>
      <Field label="Sexo"><select disabled={!canEdit} value={form.gender ?? ""} onChange={(event) => setForm({ ...form, gender: event.target.value })}><option value="female">Mujer</option><option value="male">Hombre</option><option value="other">Otro</option></select></Field>
      <Field label="Día de nacimiento"><input disabled={!canEdit} type="number" min={1} max={31} step={1} value={form.birth_day ?? ""} onChange={(event) => setForm({ ...form, birth_day: event.target.value ? event.target.valueAsNumber : null })}/></Field>
      <Field label="Mes de nacimiento"><select disabled={!canEdit} value={form.birth_month ?? ""} onChange={(event) => setForm({ ...form, birth_month: event.target.value ? Number(event.target.value) : null })}><option value="">Sin especificar</option>{["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"].map((month, index) => <option key={month} value={index + 1}>{month}</option>)}</select></Field>
      <Field label="Clase"><select aria-label="Clase del servidor" disabled={!canEdit} value={form.class_id ?? ""} onChange={(event) => setForm({ ...form, class_id: (event.target.value || null) as ServerClassId | null })}><option value="">Sin asignar</option>{SERVER_CLASSES.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></Field>
    </div>
    <label className="checkbox-field mt-4 text-sm"><input disabled={!canEdit} type="checkbox" checked={form.active} onChange={(event) => setForm({ ...form, active: event.target.checked })}/><span>Activo</span></label>
    <Field label="Notas"><textarea disabled={!canEdit} rows={3} value={form.notes ?? ""} onChange={(event) => setForm({ ...form, notes: event.target.value })}/></Field>
    <h2 className="mt-5 font-bold">Servicios autorizados</h2>
    {categories.map((category) => <div key={category.id} className="mt-3"><p className="text-xs font-black uppercase text-[#b18b4a]">{category.name}</p><div className="service-options">{services.filter((service) => service.category_id === category.id).map((service) => <label key={service.id} className="checkbox-field text-sm"><input disabled={!canEdit} type="checkbox" checked={form.services.includes(service.id)} onChange={(event) => setForm({ ...form, services: event.target.checked ? [...form.services, service.id] : form.services.filter((id) => id !== service.id) })}/><span>{service.name}</span></label>)}</div></div>)}
    {canEdit && <button onClick={save} className="mt-5 min-h-11 rounded-lg primary bg-[#13263d] px-4 py-2 text-sm font-bold text-white">Guardar</button>}
  </section>;
}
function ServicesAdmin({ canAdmin, categories, services, reload }: { canAdmin: boolean; categories: Category[]; services: Service[]; reload: () => Promise<void> }) {
  const supabase = createClient();
  const [categoryDrafts, setCategoryDrafts] = useState<Record<string, Category>>({});
  const [serviceDrafts, setServiceDrafts] = useState<Record<string, Service>>({});
  const [creating, setCreating] = useState(false);
  const [categoryName, setCategoryName] = useState("");
  const [categoryOrder, setCategoryOrder] = useState(categories.length + 1);
  async function saveCategory(category: Category, patch: Partial<Category>) { if (supabase && canAdmin) { await supabase.from("service_categories").update(patch).eq("id", category.id); await reload(); } }
  async function addCategory() { const name = categoryName.trim(); if (name && supabase && canAdmin) { await supabase.from("service_categories").insert({ name, display_order: categoryOrder }); setCreating(false); setCategoryName(""); await reload(); } }
  async function addService(category_id: string) { const name = prompt("Nombre del servicio"); if (name && supabase) { await supabase.from("services").insert({ category_id, name, slug: slug(name), stable_key: slug(name), display_order: services.filter((s) => s.category_id === category_id).length + 1 }); await reload(); } }
  async function saveService(service: Service, patch: Partial<Service>) {
    if (!canAdmin) return;
    if (patch.required_servers !== undefined && !isValidRequiredServers(patch.required_servers)) { alert("Servidores requeridos debe ser un entero mayor o igual a 1."); return; }
    const response = await fetch("/api/admin/servicios", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: service.id, ...patch }) });
    const result = await response.json();
    if (!response.ok) { alert(result.error || "No se pudo guardar el servicio."); return; }
    await reload();
  }
  return <section>
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><h1 className="text-2xl font-bold">Servicios</h1>{canAdmin && <button onClick={() => setCreating(true)} className="primary"><Plus size={17}/> Crear categoría</button>}</div>
    {creating && <form className="mb-6 border-y border-slate-200 bg-white py-5" onSubmit={(e) => { e.preventDefault(); void addCategory(); }}><h2 className="mb-4 text-lg font-bold">Nueva categoría</h2><div className="grid gap-4 sm:grid-cols-2"><Field label="Nombre"><input required value={categoryName} onChange={(e) => setCategoryName(e.target.value)}/></Field><Field label="Orden"><input type="number" required value={categoryOrder} onChange={(e) => setCategoryOrder(Number(e.target.value))}/></Field></div><div className="mt-4 flex flex-wrap gap-2"><button type="submit" className="primary">Crear categoría</button><button type="button" onClick={() => setCreating(false)} className="border bg-white">Cancelar</button></div></form>}
    {categories.map((category) => { const c = categoryDrafts[category.id] ?? category; return <section key={c.id} className="category-section">
      <h2 className="mb-4 text-lg font-bold">Categoría: {c.name}</h2>
      <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_120px]"><Field label="Nombre de categoría"><input disabled={!canAdmin} value={c.name} onChange={(e) => setCategoryDrafts({ ...categoryDrafts, [c.id]: { ...c, name: e.target.value } })}/></Field><Field label="Orden"><input disabled={!canAdmin} type="number" value={c.display_order} onChange={(e) => setCategoryDrafts({ ...categoryDrafts, [c.id]: { ...c, display_order: Number(e.target.value) } })}/></Field></div>
      {canAdmin && <button className="primary mt-4" onClick={() => void saveCategory(c, { name: c.name, display_order: c.display_order })}><Save size={17}/> Guardar categoría</button>}<div className="my-5 flex flex-wrap items-center justify-between gap-3"><h3 className="font-bold">Servicios de esta categoría</h3>{canAdmin && <button onClick={() => addService(c.id)} className="border bg-white"><Plus size={17}/> Crear servicio</button>}</div>
      <div className="grid gap-4 lg:grid-cols-2">{services.filter((s) => s.category_id === c.id).map((service) => { const s = { ...service, ...serviceDrafts[service.id], active: service.active }; return <article key={s.id} className="service-card"><h4 className="mb-3 font-bold">{s.name}</h4><div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_100px]"><div className="sm:col-span-2"><Field label="Nombre"><input disabled={!canAdmin} value={s.name} onChange={(e) => setServiceDrafts({ ...serviceDrafts, [s.id]: { ...s, name: e.target.value, slug: slug(e.target.value) } })}/></Field></div><Field label="Identificador"><input disabled={!canAdmin} value={s.slug ?? ""} onChange={(e) => setServiceDrafts({ ...serviceDrafts, [s.id]: { ...s, slug: e.target.value } })}/></Field><Field label="Orden"><input disabled={!canAdmin} type="number" value={s.display_order} onChange={(e) => setServiceDrafts({ ...serviceDrafts, [s.id]: { ...s, display_order: Number(e.target.value) } })}/></Field><Field label="Servidores requeridos"><input disabled={!canAdmin} type="number" min={1} step={1} required value={Number.isNaN(s.required_servers) ? "" : s.required_servers ?? 1} onChange={(e) => setServiceDrafts({ ...serviceDrafts, [s.id]: { ...s, required_servers: e.target.valueAsNumber } })}/></Field></div><label className="checkbox-field mt-2 text-sm"><input disabled={!canAdmin} type="checkbox" checked={s.allow_multiple_people} onChange={(e) => setServiceDrafts({ ...serviceDrafts, [s.id]: { ...s, allow_multiple_people: e.target.checked } })}/><span>Permite múltiples</span></label>{canAdmin && <div className="flex flex-wrap gap-2"><button className="primary mt-2" onClick={() => void saveService(s, { name: s.name, slug: s.slug, display_order: s.display_order, allow_multiple_people: s.allow_multiple_people, required_servers: s.required_servers })}><Save size={17}/> Guardar</button><button onClick={() => void saveService(s, { active: !s.active })} className="mt-2 border bg-white">{s.active ? "Desactivar" : "Activar"}</button></div>}</article>; })}</div>
    </section>; })}
    <p role="note" className="mt-5 rounded-lg border bg-white p-3 text-sm text-slate-600">Nota: Bienvenida usa Todos; Limpieza conserva sus plazas independientes.</p>
  </section>;
}
function TimesAdmin({ canAdmin, massTimes, reload }: { canAdmin: boolean; massTimes: MassTime[]; reload: () => Promise<void> }) {
  const supabase = createClient();
  async function addTime() { const name = prompt("Etiqueta, ej. 12:00 PM"); const time = prompt("Hora 24h, ej. 12:00"); if (name && time && supabase) { await supabase.from("mass_times").insert({ parish_id: parishId, name, time, display_order: massTimes.length + 1 }); await reload(); } }
  async function saveTime(t: MassTime, patch: Partial<MassTime>) { if (supabase && canAdmin) { await supabase.from("mass_times").update(patch).eq("id", t.id); await reload(); } }
  return <section className="card-panel p-5"><div className="mb-4 flex justify-between"><h1 className="text-2xl font-bold">Horarios</h1>{canAdmin && <button onClick={addTime} className="min-h-11 rounded-lg primary bg-[#13263d] px-4 py-2 text-sm font-bold text-white">Crear horario</button>}</div>{massTimes.map((t) => <div key={t.id} className="mb-2 grid gap-2 rounded-lg bg-slate-50 p-3 md:grid-cols-[1fr_120px_110px_120px]"><input disabled={!canAdmin} value={t.name} onChange={(e) => void saveTime(t, { name: e.target.value })}/><input disabled={!canAdmin} type="time" value={t.time.slice(0,5)} onChange={(e) => void saveTime(t, { time: e.target.value } as Partial<MassTime>)}/><input disabled={!canAdmin} type="number" value={t.display_order} onChange={(e) => void saveTime(t, { display_order: Number(e.target.value) })}/>{canAdmin && <button onClick={() => void saveTime(t, { active: !t.active })} className="rounded border px-3 py-1 text-sm">{t.active ? "Desactivar" : "Activar"}</button>}</div>)}</section>;
}
function ParishAdmin({ canAdmin, parish, reload }: { canAdmin: boolean; parish: Parish; reload: () => Promise<void> }) {
  const supabase = createClient();
  const [form, setForm] = useState(parish);
  async function upload(kind: "logo_url" | "patron_image_url", file: File | null) {
    if (!file || !supabase || !canAdmin) return;
    const path = `${parish.id}/${kind}-${Date.now()}-${file.name}`;
    const { error } = await supabase.storage.from("parish-assets").upload(path, file, { upsert: true });
    if (error) { alert(error.message); return; }
    const { data } = supabase.storage.from("parish-assets").getPublicUrl(path);
    setForm({ ...form, [kind]: data.publicUrl });
  }
  async function save() { if (supabase && canAdmin) { await supabase.from("parishes").update(form).eq("id", parish.id); await reload(); } }
  return <section className="card-panel p-5"><h1 className="mb-4 text-2xl font-bold">Parroquia</h1><div className="grid gap-4 sm:grid-cols-2"><Field label="Nombre"><input disabled={!canAdmin} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })}/></Field><Field label="Teléfono"><input disabled={!canAdmin} value={form.phone ?? ""} onChange={(e) => setForm({ ...form, phone: e.target.value })}/></Field><Field label="Logo"><input disabled={!canAdmin} type="file" accept="image/*" onChange={(e) => void upload("logo_url", e.target.files?.[0] ?? null)}/><input disabled={!canAdmin} value={form.logo_url ?? ""} onChange={(e) => setForm({ ...form, logo_url: e.target.value })}/></Field><Field label="Imagen del santo patrono"><input disabled={!canAdmin} type="file" accept="image/*" onChange={(e) => void upload("patron_image_url", e.target.files?.[0] ?? null)}/><input disabled={!canAdmin} value={form.patron_image_url ?? ""} onChange={(e) => setForm({ ...form, patron_image_url: e.target.value })}/></Field></div><Field label="Dirección"><input disabled={!canAdmin} value={form.address ?? ""} onChange={(e) => setForm({ ...form, address: e.target.value })}/></Field>{canAdmin && <button onClick={save} className="mt-5 min-h-11 rounded-lg primary bg-[#13263d] px-4 py-2 text-sm font-bold text-white">Guardar</button>}</section>;
}
function SettingsAdmin({ canAdmin, settings, reload }: { canAdmin: boolean; settings: SettingsRow; reload: () => Promise<void> }) { const supabase = createClient(); const [form, setForm] = useState(settings); async function save() { if (supabase && canAdmin) { await supabase.from("parish_settings").upsert({ parish_id: parishId, ...form }, { onConflict: "parish_id" }); await reload(); } } return <section className="card-panel p-5"><h1 className="mb-4 text-2xl font-bold">Configuración</h1>{(["women_clothing", "men_clothing", "general_clothing", "default_notes"] as const).map((key) => <Field key={key} label={key}><textarea disabled={!canAdmin} rows={2} value={form[key] ?? ""} onChange={(e) => setForm({ ...form, [key]: e.target.value })}/></Field>)}<label className="checkbox-field mt-4 text-sm"><input disabled={!canAdmin} type="checkbox" checked={form.allow_multiple_services} onChange={(e) => setForm({ ...form, allow_multiple_services: e.target.checked })}/><span>Permitir múltiples servicios</span></label>{canAdmin && <button onClick={save} className="mt-5 rounded-lg primary bg-[#13263d] px-4 py-2 text-sm font-bold text-white">Guardar</button>}</section>; }
function slug(value: string) { return value.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""); }
