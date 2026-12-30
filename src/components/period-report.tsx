"use client";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { parishDay } from "@/lib/parish-time";
import { readAll } from "@/lib/read-all";

type Row = {
  day: string;
  person: string;
  subject: string;
  result: string;
  amount: number | null;
};
export function PeriodReport({
  kind,
}: {
  kind: "Servicios" | "Aportaciones" | "Asistencias";
}) {
  const [first, start] = useState(parishDay().slice(0, 7) + "-01"),
    [last, end] = useState(parishDay()),
    [rows, set] = useState<Row[]>([]);
  const [message, say] = useState(""),
    [busy, wait] = useState(false);
  const headers = [
    "Fecha",
    "Servidor",
    "Actividad",
    kind === "Servicios" ? "Servicio" : "Estado",
    ...(kind === "Aportaciones" ? ["MXN"] : []),
  ];
  const table = [
    headers,
    ...rows.map((r) => [
      r.day,
      r.person,
      r.subject,
      r.result,
      ...(r.amount === null ? [] : [Number(r.amount)]),
    ]),
  ];
  async function run() {
    const db = createClient();
    if (!db) return;
    wait(true);
    set([]);
    say("");
    try {
      const result = await readAll<Row>(
        async (f, t) =>
          await db
            .rpc("period_report", {
              p_kind: kind,
              p_first: first,
              p_last: last,
            })
            .range(f, t),
      );
      if (result.error) throw Error();
      set(result.data ?? []);
      say((result.data?.length ?? 0) + " registros visibles");
    } catch {
      say("No se pudo consultar el periodo.");
    } finally {
      wait(false);
    }
  }
  function print() {
    const w = window.open("", "_blank");
    if (!w) {
      say("Habilita ventanas para imprimir.");
      return;
    }
    w.document.title = kind + " " + first + " al " + last;
    const h = w.document.createElement("h2");
    h.textContent = w.document.title;
    w.document.body.append(h);
    const grid = w.document.createElement("table");
    grid.style.width = "100%";
    w.document.body.append(grid);
    for (const row of table) {
      const tr = grid.insertRow();
      for (const x of row) {
        const cell = tr.insertCell();
        cell.style.borderBottom = "1px solid #ccc";
        cell.textContent = String(x);
      }
    }
    w.print();
  }
  return (
    <details className="card-panel my-4 p-4">
      <summary className="font-bold">{kind} por periodo</summary>
      <fieldset disabled={busy} className="flex flex-wrap gap-2 py-3">
        <label>
          Desde
          <input
            type="date"
            value={first}
            onChange={(e) => {
              start(e.target.value);
              set([]);
              say("");
            }}
          />
        </label>
        <label>
          Hasta
          <input
            type="date"
            value={last}
            onChange={(e) => {
              end(e.target.value);
              set([]);
              say("");
            }}
          />
        </label>
        <button disabled={!first || !last || last < first} onClick={run}>
          {busy ? "Consultando…" : "Consultar"}
        </button>
      </fieldset>
      <p role="status">{message}</p>
      {!!rows.length && (
        <>
          <button onClick={print}>Imprimir / PDF</button>
          <button
            onClick={async () => {
              try {
                const write = (await import("write-excel-file/browser"))
                  .default;
                await write(table).toFile(
                  kind + "-" + first + "-" + last + ".xlsx",
                );
              } catch {
                say("No se pudo generar Excel.");
              }
            }}
          >
            Excel
          </button>
          <div className="max-h-64 overflow-auto">
            <table>
              {table.slice(0, 101).map((row, i) => (
                <tbody key={i}>
                  <tr>
                    {row.map((cell, j) => (
                      <td className="border p-2" key={j}>
                        {cell}
                      </td>
                    ))}
                  </tr>
                </tbody>
              ))}
            </table>
          </div>
          {rows.length > 100 && (
            <p>Vista previa de 100 registros. La descarga incluye todos.</p>
          )}
        </>
      )}
    </details>
  );
}
