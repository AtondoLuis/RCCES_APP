"use client";

import Link from "next/link";
import { Ellipsis } from "lucide-react";
import { NavigationIcon } from "@/components/navigation-icon";
import { useEffect, useState } from "react";

type NavItem = [string, string];
const primary = [
  { href: "/portal", label: "Mi portal" },
  { href: "/agenda", label: "Agenda" },
  { href: "/comisiones", label: "Comisiones" },
];

export function MobileNavigation({ nav, path, role }: {
  nav: NavItem[]; path: string; role: string;
}) {
  const [open, setOpen] = useState(false);
  const active = (href: string) => path === href || path.startsWith(href + "/");
  const more = nav.filter(([href]) => !primary.some((item) => item.href === href));
  const moreActive = more.some(([href]) => active(href));

  useEffect(() => {
    if (!open) return;
    const close = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [open]);

  return <div className="mobile-navigation fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white shadow-lg md:hidden print:hidden"
    style={{ paddingBottom: "env(safe-area-inset-bottom, 0px)" }}>
    {open && <nav id="mobile-more-menu" aria-label="Más opciones" className="absolute bottom-full right-2 mb-2 max-h-[60vh] w-[min(20rem,calc(100vw-1rem))] overflow-y-auto rounded-xl border border-slate-200 bg-white p-3 shadow-xl">
      <div className="mb-2 flex items-center justify-between"><span className="text-sm font-bold text-slate-600">Más opciones</span><span className="status-pill">{role}</span></div>
      <div className="grid grid-cols-1 gap-1">
        {more.map(([href, label]) => <Link key={href} href={href} onClick={() => setOpen(false)}
          aria-current={active(href) ? "page" : undefined}
          className={"nav-link gap-2 " + (active(href) ? "nav-link-active" : "")}><NavigationIcon href={href}/>{label}</Link>)}
      </div>
    </nav>}
    <nav aria-label="Navegación móvil" className="flex items-stretch gap-1 px-2 py-1">
      {primary.filter((item) => nav.some(([href]) => href === item.href)).map(({ href, label }) =>
        <Link key={href} href={href} onClick={() => setOpen(false)} aria-current={active(href) ? "page" : undefined}
          className={"mobile-nav-link flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-lg text-xs font-semibold " +
            (active(href) ? "bg-[#edf3f7] text-[#13263d]" : "text-slate-600")}>
          <NavigationIcon href={href}/><span>{label}</span>
        </Link>)}
      <button type="button" aria-label="Más opciones" aria-expanded={open} data-active={open || moreActive} aria-controls="mobile-more-menu" onClick={() => setOpen(!open)}
        className={"mobile-more-button !flex !min-h-14 min-w-0 flex-1 !flex-col !gap-1 !rounded-lg !border-0 !p-1 text-xs font-semibold " +
          (open || moreActive ? "!bg-[#edf3f7] !text-[#13263d]" : "!bg-white !text-slate-600")}>
        <Ellipsis size={20}/><span>Más</span>
      </button>
    </nav>
  </div>;
}
