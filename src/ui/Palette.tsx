// Palette des équipements : glisser sur le plan, ou cliquer pour poser au centre.
// Repliable en colonne d'icônes ; sur téléphone, elle s'ouvre comme un tiroir.
import { PanelLeftClose, PanelLeftOpen, Plus, X } from "lucide-react";
import { creerEquipement, PALETTE, TYPES } from "../simulation/catalogue";
import { useApp, useSim } from "./contexte";
import { IconeEquipement } from "./icones";

export function Palette() {
  const sim = useSim();
  const { choisir, replie, setReplie, tiroir, setTiroir } = useApp();
  const compacte = replie && !tiroir;
  const categories = [...new Set(PALETTE.map(t => TYPES[t].categorie))];
  const poser = (type: typeof PALETTE[number]) => {
    const n = sim.montage.equipements.length;
    const xs = sim.montage.equipements.map(e => e.x), ys = sim.montage.equipements.map(e => e.y);
    const cx = xs.length ? (Math.min(...xs) + Math.max(...xs)) / 2 : 640, cy = ys.length ? (Math.min(...ys) + Math.max(...ys)) / 2 : 340;
    const eq = creerEquipement(type, Math.round(cx + (n % 5) * 24), Math.round(cy + (n % 5) * 24));
    sim.montage.equipements.push(eq);
    sim.modifie();
    choisir(eq.id);
    setTiroir(false);
  };
  return (
    <nav className={"palette" + (compacte ? " compacte" : "")} aria-label="Équipements">
      <div className="palette-tete">
        {!compacte && <strong>Équipements</strong>}
        {tiroir
          ? <button className="btn discret btn-icone petit" onClick={() => setTiroir(false)} aria-label="Fermer" title="Fermer"><X size={16} /></button>
          : <button className="btn discret btn-icone petit" onClick={() => setReplie(!replie)} aria-label={replie ? "Déplier la palette" : "Replier la palette"} title={replie ? "Déplier la palette" : "Replier la palette"} aria-expanded={!replie}>
              {replie ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}</button>}
      </div>
      {categories.map(c => (
        <section key={c}>
          {compacte ? <hr /> : <h3>{c}</h3>}
          {PALETTE.filter(t => TYPES[t].categorie === c).map(t => (
            <div key={t} className="palette-item" draggable title={`${TYPES[t].court} — ${TYPES[t].description}`}
              onDragStart={e => { e.dataTransfer.setData("text/cagpoy-type", t); e.dataTransfer.effectAllowed = "copy"; }}
              onClick={compacte ? () => poser(t) : undefined} role={compacte ? "button" : undefined} aria-label={compacte ? `Poser ${TYPES[t].court}` : undefined}>
              <IconeEquipement type={t} taille={18} />
              {!compacte && <span>{TYPES[t].court}</span>}
              {!compacte && <button className="btn discret btn-icone petit" onClick={() => poser(t)} aria-label={`Poser ${TYPES[t].court}`} title={`Poser ${TYPES[t].court} sur le plan`}><Plus size={15} /></button>}
            </div>
          ))}
        </section>
      ))}
      {!compacte && <p className="faible palette-aide">Glisser un équipement sur le plan, ou toucher +.</p>}
    </nav>
  );
}
