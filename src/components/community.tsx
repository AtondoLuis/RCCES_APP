"use client";
import { useEffect, useState, useRef } from "react";
import { createClient } from "@/lib/supabase/client";
import { shift } from "@/lib/parish-time";
import { History } from "lucide-react";

export type Reply = {
  mass_id: string;
  person_id: string;
  services: string[];
  attending: boolean | null;
  blocked: boolean;
};
export function ResponseButtons({
  reply,
  day,
  time,
  refresh,
}: {
  reply?: Reply;
  day: string;
  time: string;
  refresh: () => void;
}) {
  const [busy, set] = useState(false),
    [error, fail] = useState("");
  if (!reply) return <p>Respuesta no disponible. Actualiza el portal.</p>;
  async function answer(yes: boolean) {
    if (!reply) return;
    set(true);
    try {
      const result = await createClient()?.rpc("answer_mass", {
        p_mass: reply.mass_id,
        p_services: reply.services,
        p_day: day,
        p_time: time,
        p_yes: yes,
      });
      if (!result || result.error) throw Error();
      fail("");
      refresh();
    } catch {
      fail("No se guardó. Actualiza y revisa el horario y tu disponibilidad.");
    } finally {
      set(false);
    }
  }
  return (
    <div className="mt-3 space-y-2 text-sm">
      <b role="status">
        {reply.blocked
          ? "Día no disponible"
          : reply.attending === null
            ? "Pendiente de confirmar"
            : reply.attending
              ? "Asistencia confirmada"
              : "No asistirás"}
      </b>
      <div className="flex flex-wrap gap-2">
        <button
          disabled={busy || reply.blocked || reply.attending === true}
          className="primary"
          onClick={() => answer(true)}
        >
          Confirmar servicios
        </button>
        <button
          disabled={busy || reply.attending === false}
          onClick={() => answer(false)}
        >
          No podré asistir
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}

export function Community({
  today,
  uid,
  person,
  refresh,
}: {
  today: string;
  uid: string;
  person?: string;
  refresh: () => void;
}) {
  const db = createClient();
  const [days, setDays] = useState<string[]>([]),
    [when, date] = useState(today),
    [busy, set] = useState(false),
    [error, fail] = useState("");
  const [body, write] = useState(""),
    [shared, share] = useState(false);
  const [prayers, list] = useState<
    { id: string; author: string; body: string; shared: boolean }[]
  >([]);
  const [revision, reload] = useState(0);
  useEffect(() => {
    if (!db) return;
    let active = true;
    async function load() {
      if (!db) return;
      const [p, d] = await Promise.all([
        db
          .from("prayers")
          .select("id,body,author,shared")
          .order("created_at", { ascending: false })
          .limit(50),
        person
          ? db
              .from("person_availability")
              .select("mass_date")
              .eq("person_id", person)
              .eq("portal_day", true)
              .gte("mass_date", today)
              .order("mass_date")
          : Promise.resolve({ data: [], error: null }),
      ]);
      if (!active) return;
      if (p.error || d.error)
        fail("No se pudo consultar toda la información de comunidad.");
      list(p.data ?? []);
      setDays((d.data ?? []).map((i) => i.mass_date));
    }
    void load();
    return () => {
      active = false;
    };
  }, [db, person, today, revision]);
  async function save(
    action: PromiseLike<{ error: unknown }>,
    availability = false,
  ) {
    set(true);
    fail("");
    try {
      if ((await action).error) throw Error();
      if (availability) refresh();
      else {
        write("");
        share(false);
      }
      reload((n) => n + 1);
    } catch {
      fail("No se guardó el cambio. Inténtalo de nuevo.");
    } finally {
      set(false);
    }
  }
  const block = (day: string, value: boolean) =>
    db && save(db.rpc("portal_day", { p_date: day, p_block: value }), true);
  return (
    <div className="space-y-3">
      {person && (
        <section id="disponibilidad" className="card-panel scroll-mt-24 p-4">
          <h2 className="font-bold">
            Mi disponibilidad · {days.length} días bloqueados
          </h2>
          <p className="my-2 text-sm">
            Bloquea el día completo para misa y limpieza. Si ya tienes servicio,
            coordinación verá el conflicto. Al desbloquearlo se conserva tu
            última respuesta.
          </p>
          <div className="flex flex-wrap gap-2">
            <input
              type="date"
              aria-label="Día no disponible"
              min={today}
              max={shift(today, 366)}
              value={when}
              onChange={(e) => date(e.target.value)}
            />
            <button
              disabled={busy || !when || days.includes(when)}
              onClick={() => block(when, true)}
            >
              No estoy disponible
            </button>
          </div>
          {days.map((d) => (
            <button
              className="m-1"
              key={d}
              disabled={busy}
              onClick={() => block(d, false)}
            >
              {d} · Desbloquear
            </button>
          ))}
        </section>
      )}
      <details className="card-panel p-4">
        <summary className="font-bold">Intenciones de oración</summary>
        <form
          className="my-4 space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (db)
              void save(
                db.from("prayers").insert({ body: body.trim(), shared }),
              );
          }}
        >
          <textarea
            required
            aria-label="Intención"
            placeholder="Escribe tu intención sin datos sensibles de terceros"
            maxLength={300}
            value={body}
            onChange={(e) => write(e.target.value)}
          />
          <label>
            <input
              type="checkbox"
              checked={shared}
              onChange={(e) => share(e.target.checked)}
            />{" "}
            Compartir con mi comunidad
          </label>
          <button className="primary" disabled={busy || !body.trim()}>
            {shared ? "Publicar intención" : "Guardar en privado"}
          </button>
        </form>
        {prayers.map((p) => (
          <article className="border-t py-3 break-words" key={p.id}>
            <small>{p.shared ? "Comunidad" : "Privada"}</small>
            <p>{p.body}</p>
            {uid === p.author && (
              <button
                disabled={busy}
                onClick={() => {
                  if (db && confirm("¿Eliminar esta intención?"))
                    void save(db.from("prayers").delete().eq("id", p.id));
                }}
              >
                Eliminar
              </button>
            )}
          </article>
        ))}
      </details>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}

export function Audience({ id }: { id: string }) {
  const [rows, set] = useState<
      { person: string; seen: string | null }[] | null
    >(null),
    [error, fail] = useState(false);
  return (
    <details
      className="mt-3 text-sm"
      onToggle={async (e) => {
        if (e.currentTarget.open) {
          const r = await createClient()?.rpc("notice_audience", {
            p_notice: id,
          });
          fail(!r || !!r.error);
          set(r?.data ?? []);
        }
      }}
    >
      <summary>Lecturas del aviso</summary>
      {error
        ? "Error al consultar"
        : rows && (
            <>
              <b>
                {rows.filter((r) => r.seen).length} de {rows.length} cuentas
                vinculadas
              </b>
              {rows.map((r, i) => (
                <p key={i}>
                  {r.person} · {r.seen ? "Leído" : "Pendiente"}
                </p>
              ))}
            </>
          )}
    </details>
  );
}

export function Releases() {
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button
        aria-label="Novedades"
        title="Novedades"
        onClick={() => dialog.current?.showModal()}
      >
        <History size={18} />
      </button>
      <dialog
        className="m-auto max-w-sm rounded-xl p-6 shadow-lg backdrop:bg-black/50"
        ref={dialog}
      >
        <h2 className="text-xl font-bold">Novedades de RCCES</h2>
        <h3 className="mt-4 font-bold">1.0.0 · Comunidad</h3>
        <p>
          Confirma tus servicios y marca los días que no estarás disponible.
          Consulta tu asistencia por actividad y guarda intenciones de oración.
        </p>
        <h3 className="mt-4 font-bold">0.1.0 · Versión inicial</h3>
        <p>Comisiones, lecturas, agenda, avisos y aportaciones.</p>
        <button
          className="primary mt-4"
          onClick={() => dialog.current?.close()}
        >
          Cerrar
        </button>
      </dialog>
    </>
  );
}

export function PushControl() {
  const key = process.env.NEXT_PUBLIC_VAPID_KEY;
  const [message, set] = useState(""),
    [busy, wait] = useState(false);
  if (!key) return null;
  async function toggle(enable: boolean) {
    const db = createClient();
    if (!db || !key) return;
    wait(true);
    try {
      if (!("serviceWorker" in navigator) || !("PushManager" in window))
        throw Error();
      await navigator.serviceWorker.register("/rcces-push.js");
      const reg = await navigator.serviceWorker.ready;
      const existing = await reg.pushManager.getSubscription();
      if (existing) {
        const removed = await db
          .from("portal_devices")
          .delete()
          .eq("endpoint", existing.endpoint);
        if (removed.error) throw Error();
        if (!enable) await existing.unsubscribe();
      }
      if (enable) {
        const sub =
          existing ??
          (await reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: key,
          }));
        const saved = await db
          .from("portal_devices")
          .insert({ endpoint: sub.endpoint, keys: sub.toJSON().keys });
        if (saved.error) throw Error();
      }
      set(
        enable
          ? "Resumen diario activado en este dispositivo."
          : "Resumen desactivado.",
      );
    } catch {
      set(
        "No se pudo modificar el resumen. Revisa los permisos de notificaciones y tu conexión.",
      );
    } finally {
      wait(false);
    }
  }
  return (
    <details className="card-panel p-4">
      <summary>Notificaciones del dispositivo</summary>
      <p>
        Un aviso diario si hay novedades, cumpleaños o actividades. Desactívalo
        antes de compartir tu dispositivo.
      </p>
      <button disabled={busy} onClick={() => toggle(true)}>
        Activar
      </button>
      <button disabled={busy} onClick={() => toggle(false)}>
        Desactivar
      </button>
      <p role="status">{message}</p>
    </details>
  );
}
