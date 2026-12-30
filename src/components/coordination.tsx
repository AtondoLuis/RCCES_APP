"use client";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { parishDay, shift } from "@/lib/parish-time";
import { loadAutoAssignData } from "@/lib/auto-assign-data";
import { generateCommissionAssignments } from "@/lib/assignment-generation";
import {
  isAuxiliaryAssignment,
  getRequiredAssignmentCount,
} from "@/lib/service-rules";
import type {
  AssignmentService,
  AssignmentAvailability,
} from "@/lib/auto-assign";
import type { Reply } from "@/components/community";
import {
  previewVisibility,
  isCategoryVisible,
  isServiceVisible,
  type PreviewVisibility,
} from "@/lib/preview-visibility";
import { readAll } from "@/lib/read-all";
type Person = {
  id: string;
  active: boolean;
  display_name: string | null;
  first_name: string;
  last_name: string;
  phone: string | null;
  whatsapp: string | null;
  services: string[];
  birth_day: number | null;
  birth_month: number | null;
};
type Mass = {
  id?: string;
  title: string;
  mass_date: string;
  mass_time_id: string;
  status: string;
  preview_visibility?: PreviewVisibility;
};
type Props = {
  people: Person[];
  masses: Mass[];
  services: AssignmentService[];
  times: { id: string; time: string; name: string; active: boolean }[];
  parish: string;
  multiple: boolean;
};
type Log = {
  actor: string;
  detail: string;
  changed_at: string;
  mass_id: string;
};
const name = (p: Person) => p.display_name || p.first_name + " " + p.last_name;
function chat(p: Person, message: string) {
  const digits = (p.whatsapp || p.phone || "").replace(/\D/g, "");
  if (!digits) return null;
  return (
    <a
      className="underline"
      href={
        "https://wa.me/" +
        (digits.length === 10 ? "52" : "") +
        digits +
        "?text=" +
        encodeURIComponent(message)
      }
      rel="noreferrer"
      target="_blank"
    >
      WhatsApp
    </a>
  );
}
export function Coordination(props: Props) {
  const { masses, people, services, times } = props;
  const today = parishDay(),
    active = people.filter((p) => p.active);
  const [data, set] = useState<{
    monthly: number | null;
    unread: number | null;
    answers: Reply[];
    days: AssignmentAvailability[];
    logs: Log[];
    recent: Set<string>;
    guests: { mass_id: string; service_id: string }[];
  } | null>(null);
  const [error, fail] = useState(""),
    [query, search] = useState(""),
    [revision, refresh] = useState(0);
  useEffect(() => {
    const db = createClient();
    if (!db) return;
    let current = true;
    async function load() {
      if (!db) return;
      const [a, d, l, r, c, g, stats] = await Promise.all([
        readAll<Reply>(
          async (f, t) =>
            await db
              .rpc("service_responses")
              .order("mass_id")
              .order("person_id")
              .range(f, t),
        ),
        readAll<AssignmentAvailability>(
          async (f, t) =>
            await db
              .from("person_availability")
              .select("person_id,mass_date,mass_time_id,status")
              .gte("mass_date", today)
              .eq("status", "unavailable")
              .order("id")
              .range(f, t),
        ),
        db
          .from("mass_log")
          .select("actor,detail,changed_at,mass_id")
          .order("id", { ascending: false })
          .limit(30),
        readAll<{ person_id: string }>(
          async (f, t) =>
            await db
              .from("mass_assignments")
              .select("person_id,masses!inner(mass_date,status)")
              .eq("masses.status", "finished")
              .gte("masses.mass_date", shift(today, -30))
              .lt("masses.mass_date", today)
              .order("id")
              .range(f, t),
        ),
        readAll<{ person_id: string }>(
          async (f, t) =>
            await db
              .from("cleaning_assignments")
              .select("person_id,masses!inner(mass_date,status)")
              .eq("masses.status", "finished")
              .gte("masses.mass_date", shift(today, -30))
              .lt("masses.mass_date", today)
              .order("id")
              .range(f, t),
        ),
        readAll<{ mass_id: string; service_id: string }>(
          async (f, t) =>
            await db
              .from("mass_external_assignments")
              .select("mass_id,service_id")
              .order("id")
              .range(f, t),
        ),
        db
          .rpc("coordination_totals")
          .maybeSingle<{ attendance: number | null; unread: number | null }>(),
      ] as const);
      if (!current) return;
      if (a.error || d.error || l.error || r.error || c.error || g.error) {
        fail("No se pudo actualizar el resumen de coordinación.");
        return;
      }
      fail("");
      set({
        monthly: stats.data?.attendance ?? null,
        unread: stats.data?.unread ?? null,
        answers: a.data ?? [],
        days: d.data ?? [],
        logs: l.data ?? [],
        recent: new Set(
          [...(r.data ?? []), ...(c.data ?? [])].map((x) => x.person_id),
        ),
        guests: g.data as { mass_id: string; service_id: string }[],
      });
    }
    void load();
    return () => {
      current = false;
    };
  }, [today, revision]);
  const upcoming = masses
    .filter((m) => m.status === "published" && m.mass_date >= today)
    .sort((a, b) => a.mass_date.localeCompare(b.mass_date));
  const idle = active.filter((p) => !data?.recent.has(p.id));
  const birthdays = active.filter((p) =>
    Array.from({ length: 7 }, (_, i) => shift(today, i)).some(
      (d) =>
        Number(d.slice(5, 7)) === p.birth_month &&
        Number(d.slice(8)) === p.birth_day,
    ),
  );
  return (
    <section className="card-panel my-4 space-y-3 p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold">Coordinación semanal</h2>
        <button onClick={() => refresh((n) => n + 1)}>Actualizar</button>
      </div>
      {error ? (
        <p role="alert">{error}</p>
      ) : !data ? (
        <p>Cargando respuestas…</p>
      ) : (
        <>
          <div className="flex flex-wrap gap-4 font-semibold">
            <span>{active.length} activos</span>
            {data.monthly !== null && (
              <span>Asistencia del mes · {data.monthly}%</span>
            )}
            {data.unread !== null && (
              <span>{data.unread} lecturas pendientes de avisos</span>
            )}
            <span>
              {masses.filter((m) => m.status === "draft").length} borradores
            </span>
            <span>{upcoming.length} confirmadas</span>
          </div>
          <details>
            <summary>
              Sin servicio en misas realizadas en los últimos 30 días (
              {idle.length})
            </summary>
            {idle.map(name).join(", ") || "Ninguno"}
          </details>
          <details>
            <summary>
              Cumpleaños en los próximos 7 días ({birthdays.length})
            </summary>
            {birthdays.map((p) => (
              <p key={p.id}>
                {p.birth_day}/{p.birth_month} · {name(p)}
              </p>
            ))}
          </details>
          {upcoming.map((m) => {
            const rows = data.answers.filter((a) => a.mass_id === m.id);
            const rejected = rows.filter(
              (a) => a.blocked || a.attending === false,
            );
            const yes = rows.filter(
              (a) => !a.blocked && a.attending === true,
            ).length;
            const eligible = services.filter(
              (s) =>
                s.active &&
                isServiceVisible(
                  previewVisibility(m.preview_visibility),
                  s.id,
                ) &&
                isCategoryVisible(m.preview_visibility, s.category_id ?? ""),
            );
            const missing = eligible.flatMap((s) => {
              const gap =
                getRequiredAssignmentCount(s) -
                rows.filter((a) => a.services.includes(s.id)).length -
                data.guests.filter(
                  (g) => g.mass_id === m.id && g.service_id === s.id,
                ).length;
              return gap > 0 ? [s.name + " × " + gap] : [];
            });
            return (
              <details key={m.id} className="rounded-lg border p-3">
                <summary>
                  <b>
                    {m.mass_date} ·{" "}
                    {times.find((t) => t.id === m.mass_time_id)?.name} ·{" "}
                    {m.title}
                  </b>
                  <p className="mt-1">
                    {yes} sí · {rows.length - yes - rejected.length} pendientes
                    · {rejected.length} no disponibles · {missing.length}{" "}
                    servicios incompletos
                  </p>
                </summary>
                {missing.length > 0 && (
                  <p className="my-2">Faltan {missing.join(", ")}</p>
                )}
                {rows.map((a) => {
                  const p = active.find((x) => x.id === a.person_id);
                  if (!p) return null;
                  const no = rejected.includes(a);
                  return (
                    <article key={p.id} className="border-t py-2">
                      <b>{name(p)}</b> ·{" "}
                      {no
                        ? "No disponible"
                        : a.attending
                          ? "Confirmado"
                          : "Pendiente"}{" "}
                      {!no &&
                        !a.attending &&
                        chat(
                          p,
                          "Hola, ¿puedes confirmar tus servicios del " +
                            m.mass_date +
                            " en https://rcces.notfinity.com/portal?",
                        )}
                      {services
                        .filter((s) => a.services.includes(s.id))
                        .map((s) => (
                          <p key={s.id}>
                            {s.name}
                            {no &&
                              " · Reemplazos posibles: " +
                                (active
                                  .filter(
                                    (x) =>
                                      x.services.includes(s.id) &&
                                      !rows.some((v) => v.person_id === x.id) &&
                                      !data.days.some(
                                        (d) =>
                                          d.person_id === x.id &&
                                          d.mass_date === m.mass_date &&
                                          (!d.mass_time_id ||
                                            m.mass_time_id === d.mass_time_id),
                                      ),
                                  )
                                  .slice(0, 3)
                                  .map(name)
                                  .join(", ") || "sin candidatos libres")}
                          </p>
                        ))}
                    </article>
                  );
                })}
                <a
                  href={"/comisiones/" + m.id + "/editar"}
                  className="underline"
                >
                  Revisar asignaciones
                </a>
              </details>
            );
          })}
          <details>
            <summary>Directorio de servidores</summary>
            <input
              placeholder="Buscar por nombre"
              aria-label="Buscar por nombre"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
            {active
              .filter((p) =>
                name(p).toLowerCase().includes(query.toLowerCase()),
              )
              .map((p) => (
                <p className="py-2" key={p.id}>
                  {name(p)} · {p.phone} {chat(p, "Hola, te contacto de RCCES.")}
                </p>
              ))}
          </details>
          <details>
            <summary>Últimos 30 movimientos de comisiones</summary>
            {data.logs.map((l, i) => (
              <p className="border-t py-2" key={i}>
                {new Date(l.changed_at).toLocaleString("es-MX", {
                  timeZone: "America/Tijuana",
                })}{" "}
                · {l.actor || "Sistema"} ·{" "}
                {masses.find((m) => m.id === l.mass_id)?.title} ·{" "}
                {l.detail
                  .replace(/^INSERT/, "Alta")
                  .replace(/^DELETE/, "Retiro")
                  .replace(/^UPDATE/, "Cambio")}
              </p>
            ))}
          </details>
        </>
      )}
      <Projection {...props} />
    </section>
  );
}

function Projection({ people, times, parish, multiple, masses }: Props) {
  const [date, day] = useState(parishDay()),
    [time, slot] = useState(times.find((t) => t.active)?.id ?? ""),
    [result, set] = useState<string[]>([]),
    [busy, wait] = useState(false);
  async function project() {
    const db = createClient(),
      hour = times.find((t) => t.id === time)?.time;
    if (!db || !hour) return;
    wait(true);
    set([]);
    try {
      const end = shift(date, 21);
      const data = await loadAutoAssignData(
        db,
        parish,
        end,
        new AbortController().signal,
      );
      const blocked = await readAll<AssignmentAvailability>(
        async (f, t) =>
          await db
            .from("person_availability")
            .select("person_id,mass_date,mass_time_id,status")
            .gte("mass_date", date)
            .lte("mass_date", end)
            .order("id")
            .range(f, t),
      );
      if (blocked.error) throw Error();
      const lines: string[] = [];
      for (let week = 0; week < 4; week++) {
        const target = shift(date, week * 7),
          id = "week-" + week;
        if (
          masses.some(
            (m) =>
              m.mass_date === target &&
              m.mass_time_id === time &&
              m.status !== "cancelled",
          )
        ) {
          lines.push(target + " · Ya existe una comisión");
          continue;
        }
        const plan = generateCommissionAssignments({
          ...data,
          availability: blocked.data ?? [],
          date: target,
          time: hour,
          massTimeId: time,
          parishId: parish,
          allowMultipleServices: multiple,
          existingAssignments: {},
        });
        data.masses.push({
          id,
          parish_id: parish,
          mass_date: target,
          mass_time_id: time,
          time: hour,
          status: "published",
        });
        lines.push(target + " · " + hour.slice(0, 5));
        for (const s of data.services.filter(
          (s) => s.active && getRequiredAssignmentCount(s) > 0,
        )) {
          const ids = plan.assignments[s.id] ?? [];
          lines.push(
            s.name +
              " · " +
              Array.from(
                { length: Math.max(ids.length, getRequiredAssignmentCount(s)) },
                (_, i) => {
                  const p = people.find((x) => x.id === ids[i]);
                  if (!p) return "Sin cubrir";
                  const row = {
                    mass_id: id,
                    person_id: p.id,
                    service_id: s.id,
                  };
                  if (isAuxiliaryAssignment(s)) data.cleaningHistory.push(row);
                  else data.history.push(row);
                  return name(p);
                },
              ).join(", "),
          );
        }
      }
      set(lines);
    } catch {
      set(["No se pudo generar la propuesta. Revisa el horario."]);
    } finally {
      wait(false);
    }
  }
  return (
    <details>
      <summary>Proyectar cuatro semanas</summary>
      <p>
        Simulación sin guardar. Se respeta la rotación y se omiten horarios
        ocupados.
      </p>
      <fieldset disabled={busy} className="my-3 flex flex-wrap gap-2">
        <input
          aria-label="Primera fecha"
          type="date"
          min={parishDay()}
          value={date}
          onChange={(e) => {
            day(e.target.value);
            set([]);
          }}
        />
        <select
          aria-label="Horario"
          value={time}
          onChange={(e) => {
            slot(e.target.value);
            set([]);
          }}
        >
          {times
            .filter((t) => t.active)
            .map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
        </select>
        <button
          className="primary"
          disabled={!time || date < parishDay()}
          onClick={project}
        >
          {busy ? "Calculando…" : "Ver propuesta"}
        </button>
      </fieldset>
      {result.map((line, i) => (
        <p key={i} className={/^\d{4}-/.test(line) ? "mt-3 font-bold" : ""}>
          {line}
        </p>
      ))}
    </details>
  );
}
