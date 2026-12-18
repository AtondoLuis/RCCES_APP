"use client";

import { CalendarDays, CalendarCheck, ClipboardList, Coins, FileBarChart, Megaphone, Settings, ShieldCheck, Users, UserRound, Clock, Church, Wrench, UserCog, type LucideIcon } from "lucide-react";

const icons: Record<string, LucideIcon> = {
  "/portal": UserRound,
  "/agenda": CalendarDays,
  "/comisiones": ClipboardList,
  "/servidores": Users,
  "/admin/tesoreria": Coins,
  "/asistencias": CalendarCheck,
  "/admin/avisos": Megaphone,
  "/admin/usuarios/permisos": ShieldCheck,
  "/admin/servicios": Wrench,
  "/admin/horarios": Clock,
  "/admin/parroquia": Church,
  "/admin/configuracion": Settings,
  "/admin/usuarios": UserCog,
  "/reportes/servicios": FileBarChart,
};

export function NavigationIcon({ href }: { href: string }) {
  const Icon = icons[href] ?? ClipboardList;
  return <Icon size={19} aria-hidden="true" className="shrink-0"/>;
}
