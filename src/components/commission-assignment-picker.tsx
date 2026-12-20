"use client";

import { useState } from "react";

export const isExternalAssignment = (id: string) => id.startsWith("external:");

export function CommissionAssignmentPicker({ label, value, options, externalName, currentLabel, disabled, onChange, onExternalName }: {
  label: string; value: string; options: { id: string; label: string }[]; externalName?: string;
  currentLabel?: string; disabled: boolean; onChange: (id: string) => void; onExternalName: (name: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState("");
  const external = isExternalAssignment(value);
  const missing = !!value && !external && !options.some((option) => option.id === value);
  function start() { setName(externalName ?? ""); setEditing(true); }
  function save() {
    const trimmed = name.trim();
    if (!trimmed || trimmed.length > 120) return;
    onExternalName(trimmed);
    setEditing(false);
  }
  return <div className="mb-2 space-y-2">
    <select aria-label={label} disabled={disabled} value={value} className="w-full min-w-0 rounded-lg border bg-white p-2"
      onChange={(event) => {
        if (event.target.value === "__external__") start();
        else { setEditing(false); onChange(event.target.value); }
      }}>
      <option value="">No disponible / sin asignar</option>
      {missing && <option value={value}>{currentLabel || "Servidor asignado"}</option>}
      {external && <option value={value}>Externo: {externalName || "Nombre externo"}</option>}
      {options.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
      {!disabled && <option value="__external__">+ Capturar nombre externo</option>}
    </select>
    {external && !disabled && !editing && <button type="button" className="text-sm underline" onClick={start}>Editar nombre externo</button>}
    {editing && !disabled && <div className="rounded-lg border p-2">
      <label className="block text-sm font-semibold">Nombre del servidor externo
        <input autoFocus maxLength={120} value={name} onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); save(); } }}/>
      </label>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" className="primary" disabled={!name.trim()} onClick={save}>Asignar nombre</button>
        <button type="button" onClick={() => setEditing(false)}>Cancelar</button>
      </div>
    </div>}
  </div>;
}
