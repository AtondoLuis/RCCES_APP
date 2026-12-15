"use client";

import { ModuleShell } from "@/components/module-shell";
import { ServerServiceHistory } from "@/components/server-service-history";

export default function ServicesReportPage() {
  return <ModuleShell><ServerServiceHistory all /></ModuleShell>;
}
