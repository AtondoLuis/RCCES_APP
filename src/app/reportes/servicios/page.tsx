"use client";
import {PeriodReport} from "@/components/period-report";

import { ModuleShell } from "@/components/module-shell";
import { ServerServiceHistory } from "@/components/server-service-history";

export default function ServicesReportPage() {
  return <ModuleShell><PeriodReport kind="Servicios"/><ServerServiceHistory all /></ModuleShell>;
}
