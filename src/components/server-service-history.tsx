"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { readAll } from "@/lib/read-all";

type ServiceHistoryRow = {
  person_id: string;
  person_name: string;
  service_id: string;
  service_name: string;
  times_served: number;
};

export function ServerServiceHistory({ all = false }: { all?: boolean }) {
  const supabase = useMemo(() => createClient(), []);
  const [rows, setRows] = useState<ServiceHistoryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [serviceFilter, setServiceFilter] = useState("");

  useEffect(() => {
    let active = true;
    async function load() {
      if (!supabase) {
        if (active) { setError("Supabase no está configurado."); setLoading(false); }
        return;
      }
      const result = await readAll<ServiceHistoryRow>(async (from, to) => {
        const response = await supabase.rpc("server_service_history", { p_all: all })
          .order("person_id").order("service_id").range(from, to);
        return { data: response.data as ServiceHistoryRow[] | null, error: response.error };
      });
      if (!active) return;
      if (result.error) setError(result.error.message);
      else setRows(result.data ?? []);
      setLoading(false);
    }
    void load();
    return () => { active = false; };
  }, [supabase, all]);

  const normalized = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const query = normalized(search.trim());
  const serviceOptions = [...new Map(rows.map((row) => [row.service_id, row.service_name])).entries()]
    .sort((a, b) => a[1].localeCompare(b[1], "es"));
  const groups = new Map<string, { name: string; services: ServiceHistoryRow[] }>();
  for (const row of rows) {
    if (serviceFilter && row.service_id !== serviceFilter) continue;
    if (query && !normalized(row.person_name).includes(query)) continue;
    const group = groups.get(row.person_id) ?? { name: row.person_name, services: [] };
    group.services.push(row);
    groups.set(row.person_id, group);
  }
  const visible = [...groups.entries()].sort((a, b) => a[1].name.localeCompare(b[1].name, "es"));

  return <section id="historial-servicios" className="card-panel scroll-mt-24 p-4 sm:p-6">
    <h2 className="text-xl font-bold">{all ? "Reporte de servicios por servidor" : "Mis servicios realizados"}</h2>
    <p className="mt-1 text-sm text-slate-600">Conteo de servicios asignados en comisiones marcadas como realizadas.</p>
    {all && <div className="mt-4 grid gap-3 sm:grid-cols-2">
      <label className="block text-sm font-semibold">Buscar servidor
        <input className="mt-1 w-full rounded-lg border p-2" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Nombre del servidor"/>
      </label>
      <label className="block text-sm font-semibold">Servicio
        <select className="mt-1 w-full rounded-lg border p-2" value={serviceFilter} onChange={(event) => setServiceFilter(event.target.value)}>
          <option value="">Todos los servicios</option>
          {serviceOptions.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
      </label>
    </div>}
    {loading ? <p role="status" className="mt-4">Cargando servicios...</p>
      : error ? <p role="alert" className="mt-4 text-red-700">{error}</p>
      : !visible.length ? <p className="mt-4 text-slate-600">{query || serviceFilter ? "No hay coincidencias." : "Aún no hay servicios realizados registrados."}</p>
      : <div className="mt-4 space-y-3">{visible.map(([id, group]) => <article key={id} className="rounded-lg border p-3">
        {all && <h3 className="font-bold">{group.name}</h3>}
        <ul className="divide-y">{group.services.slice().sort((a, b) => a.service_name.localeCompare(b.service_name, "es")).map((service) =>
          <li key={service.service_id} className="flex justify-between gap-3 py-2 text-sm">
            <span>{service.service_name}</span><b>{service.times_served} {Number(service.times_served) === 1 ? "vez" : "veces"}</b>
          </li>)}</ul>
      </article>)}</div>}
  </section>;
}
