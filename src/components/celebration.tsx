"use client";
import { useEffect, useState } from "react";
type Day = { date: string; color: string; rank: string };
const palette: Record<string, string> = {
  Blanco: "#9ca3af",
  Rojo: "#b91c1c",
  Verde: "#15803d",
  Morado: "#7e22ce",
  Rosa: "#ec4899",
  Negro: "#18181b",
};
export function useMonth(month: string) {
  const [days, set] = useState<Day[]>([]);
  useEffect(() => {
    if (!month) return;
    const ctrl = new AbortController();
    fetch("/api/liturgia/mes?month=" + month, { signal: ctrl.signal })
      .then((r) => r.json())
      .then((d) => {
        if (Array.isArray(d) && !ctrl.signal.aborted) set(d);
      })
      .catch(() => {});
    return () => ctrl.abort();
  }, [month]);
  return (date: string) => {
    const day = days.find((d) => d.date === date);
    return {
      label: day ? [day.rank, day.color].filter(Boolean).join(" · ") : "",
      color: day ? palette[day.color] : undefined,
    };
  };
}
export function Celebration({ date, label }: { date: string; label: string }) {
  const [title, set] = useState("Consultando celebración…");
  useEffect(() => {
    const ctrl = new AbortController();
    fetch("/api/liturgia?date=" + date, { signal: ctrl.signal })
      .then((r) => r.json())
      .then((r) => {
        if (!ctrl.signal.aborted)
          set(r.celebration || "Celebración no disponible");
      })
      .catch(() => {
        if (!ctrl.signal.aborted) set("Celebración no disponible");
      });
    return () => ctrl.abort();
  }, [date]);
  return (
    <p className="mt-3 text-sm">
      <b>{label}</b> · {title}
    </p>
  );
}
