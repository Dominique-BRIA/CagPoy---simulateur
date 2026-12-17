// Champs de formulaire communs : chaque modification est appliquée au simulateur aussitôt.
import type { ReactNode } from "react";
import { useSim } from "./contexte";

type Obj = Record<string, any>;

export function Texte({ obj, cle, libelle, aide, mono, placeholder }: { obj: Obj; cle: string; libelle: string; aide?: ReactNode; mono?: boolean; placeholder?: string }) {
  const sim = useSim();
  return (
    <label className="champ">
      <span>{libelle}</span>
      <input type="text" className={mono ? "mono" : undefined} value={String(obj[cle] ?? "")} placeholder={placeholder}
        onChange={e => { obj[cle] = e.target.value; sim.modifie(); }} spellCheck={false} />
      {aide && <small>{aide}</small>}
    </label>
  );
}

export function Nombre({ obj, cle, libelle, aide, pas = 1, min, max }: { obj: Obj; cle: string; libelle: string; aide?: ReactNode; pas?: number; min?: number; max?: number }) {
  const sim = useSim();
  return (
    <label className="champ">
      <span>{libelle}</span>
      <input type="number" className="num" value={obj[cle] ?? ""} step={pas} min={min} max={max}
        onChange={e => { obj[cle] = e.target.value === "" ? "" : Number(e.target.value); sim.modifie(); }} />
      {aide && <small>{aide}</small>}
    </label>
  );
}

export function Choix({ obj, cle, libelle, options, aide }: { obj: Obj; cle: string; libelle: string; options: (string | [string, string])[]; aide?: ReactNode }) {
  const sim = useSim();
  return (
    <label className="champ">
      <span>{libelle}</span>
      <select value={String(obj[cle] ?? "")} onChange={e => { obj[cle] = e.target.value; sim.modifie(); }}>
        {options.map(o => { const [v, t] = Array.isArray(o) ? o : [o, o || "(aucun)"]; return <option key={v} value={v}>{t}</option>; })}
      </select>
      {aide && <small>{aide}</small>}
    </label>
  );
}

export function Case({ obj, cle, libelle, aide }: { obj: Obj; cle: string; libelle: ReactNode; aide?: ReactNode }) {
  const sim = useSim();
  return (
    <label className="case">
      <input type="checkbox" checked={Boolean(obj[cle])} onChange={e => { obj[cle] = e.target.checked; sim.modifie(); }} />
      <span>{libelle}{aide && <small className="faible"> — {aide}</small>}</span>
    </label>
  );
}

/** Pastille d'état : toujours une icône et un mot, jamais la couleur seule. */
import { CircleCheck, CircleX, TriangleAlert, Circle } from "lucide-react";
export function Etat({ genre, children }: { genre: "ok" | "attention" | "erreur" | "neutre"; children: ReactNode }) {
  const I = genre === "ok" ? CircleCheck : genre === "erreur" ? CircleX : genre === "attention" ? TriangleAlert : Circle;
  return <span className={"etat " + genre}><I size={13} aria-hidden="true" />{children}</span>;
}
