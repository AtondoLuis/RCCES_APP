"use client";

import { Moon, Sun } from "lucide-react";
import { useEffect, useState } from "react";

type Theme = "light" | "dark";

export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>("light");
  useEffect(() => {
    const sync = () => setTheme(document.documentElement.dataset.theme === "dark" ? "dark" : "light");
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const followSystem = () => {
      try { if (localStorage.getItem("rcces-theme")) return; } catch { /* Storage may be unavailable. */ }
      document.documentElement.dataset.theme = media.matches ? "dark" : "light";
      sync();
    };
    const syncStorage = (event: StorageEvent) => {
      if (event.key !== "rcces-theme") return;
      document.documentElement.dataset.theme = event.newValue === "dark" || event.newValue === "light"
        ? event.newValue : media.matches ? "dark" : "light";
      sync();
    };
    sync();
    window.addEventListener("rcces-theme-change", sync);
    window.addEventListener("storage", syncStorage);
    media.addEventListener("change", followSystem);
    return () => {
      window.removeEventListener("rcces-theme-change", sync);
      window.removeEventListener("storage", syncStorage);
      media.removeEventListener("change", followSystem);
    };
  }, []);
  const toggle = () => {
    const next: Theme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem("rcces-theme", next); } catch { /* Storage may be unavailable. */ }
    window.dispatchEvent(new Event("rcces-theme-change"));
    setTheme(next);
  };
  const label = theme === "dark" ? "Cambiar a modo claro" : "Cambiar a modo oscuro";
  return <button type="button" onClick={toggle} aria-label={label} title={label}
    className="theme-toggle border border-slate-300 bg-white text-slate-700">
    {theme === "dark" ? <Sun size={19}/> : <Moon size={19}/>}
  </button>;
}
