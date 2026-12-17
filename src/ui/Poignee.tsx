// Poignée de redimensionnement : glisser pour changer la taille d'une zone, double-clic pour la rétablir.
import { useRef, type CSSProperties } from "react";

export function Poignee({ sens, position, valeur, defaut, min, max, changer, inverse, libelle }: {
  sens: "colonne" | "ligne"; position: CSSProperties; valeur: number; defaut: number; min: number; max: number;
  changer: (v: number) => void; inverse?: boolean; libelle: string;
}) {
  const depart = useRef<{ p: number; v: number } | null>(null);
  const borne = (v: number) => Math.round(Math.max(min, Math.min(max, v)));
  return (
    <div className={"poignee " + sens} style={position} role="separator" aria-orientation={sens === "colonne" ? "vertical" : "horizontal"}
      aria-label={libelle} aria-valuenow={valeur} aria-valuemin={min} aria-valuemax={max} tabIndex={0} title={`${libelle} : glisser, ou double-cliquer pour rétablir`}
      onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); depart.current = { p: sens === "colonne" ? e.clientX : e.clientY, v: valeur }; }}
      onPointerMove={e => {
        if (!depart.current) return;
        const d = (sens === "colonne" ? e.clientX : e.clientY) - depart.current.p;
        changer(borne(depart.current.v + (inverse ? -d : d)));
      }}
      onPointerUp={() => { depart.current = null; }}
      onDoubleClick={() => changer(defaut)}
      onKeyDown={e => {
        const pas = e.shiftKey ? 40 : 10;
        if (["ArrowLeft", "ArrowUp"].includes(e.key)) changer(borne(valeur + (inverse ? pas : -pas)));
        if (["ArrowRight", "ArrowDown"].includes(e.key)) changer(borne(valeur + (inverse ? -pas : pas)));
      }} />
  );
}
