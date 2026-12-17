// Palette des équipements : glisser sur le plan, ou cliquer pour poser au centre.
import { Plus } from "lucide-react";
import { creerEquipement, PALETTE, TYPES } from "../simulation/catalogue";
import { useApp, useSim } from "./contexte";
import { IconeEquipement } from "./icones";

export function Palette() {
  const sim = useSim();
  const { choisir } = useApp();
  const categories = [...new Set(PALETTE.map(t => TYPES[t].categorie))];
  const poser = (type: typeof PALETTE[number]) => {
    const n = sim.montage.equipements.length;
    const eq = creerEquipement(type, 640 + (n % 5) * 24, 340 + (n % 5) * 24);
    sim.montage.equipements.push(eq);
    sim.modifie();
    choisir(eq.id);
  };
  return (
    <nav className="palette" aria-label="Équipements">
      {categories.map(c => (
        <section key={c}>
          <h3>{c}</h3>
          {PALETTE.filter(t => TYPES[t].categorie === c).map(t => (
            <div key={t} className="palette-item" draggable title={TYPES[t].description}
              onDragStart={e => { e.dataTransfer.setData("text/cagpoy-type", t); e.dataTransfer.effectAllowed = "copy"; }}>
              <IconeEquipement type={t} taille={18} />
              <span>{TYPES[t].court}</span>
              <button className="btn discret btn-icone petit" onClick={() => poser(t)} aria-label={`Poser ${TYPES[t].court}`} title={`Poser ${TYPES[t].court} sur le plan`}><Plus size={15} /></button>
            </div>
          ))}
        </section>
      ))}
      <p className="faible palette-aide">Glisser un équipement sur le plan, ou cliquer sur +.</p>
    </nav>
  );
}
