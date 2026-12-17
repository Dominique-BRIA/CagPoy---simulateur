// Onglet « Câblage » : relier les broches une par une, et les mesurer au multimètre.
import { Gauge, Plus, Unplug } from "lucide-react";
import { useState } from "react";
import { brochesDe, REMARQUES_GPIO, TYPES } from "../simulation/catalogue";
import type { Equipement } from "../simulation/types";
import { useSim } from "./contexte";

export function Cablage({ eq }: { eq: Equipement }) {
  const sim = useSim();
  const [mesures, setMesures] = useState<Record<string, string>>({});
  const broches = brochesDe(eq);
  const cables = sim.montage.cables.filter(c => c.a.eq === eq.id || c.b.eq === eq.id);
  const autres = sim.montage.equipements.filter(e => e.id !== eq.id && brochesDe(e).length);
  const vers = (br: string) => cables.filter(c => (c.a.eq === eq.id && c.a.br === br) || (c.b.eq === eq.id && c.b.br === br))
    .map(c => ({ c, bout: c.a.eq === eq.id && c.a.br === br ? c.b : c.a }));
  const relier = (br: string, cible: string) => {
    if (!cible) return;
    const [e2, b2] = cible.split("::");
    sim.montage.cables.push({ id: "c" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), a: { eq: eq.id, br }, b: { eq: e2, br: b2 } });
    sim.modifie();
  };
  const debrancher = (id: string) => { sim.montage.cables = sim.montage.cables.filter(c => c.id !== id); sim.modifie(); };
  const mesurer = (br: string) => setMesures(m => ({ ...m, [br]: sim.mesurer(eq.id, br) }));
  const compact = broches.length > 8;
  const visibles = compact ? broches.filter(b => vers(b.id).length) : broches;

  const Ligne = ({ br }: { br: string }) => {
    const liens = vers(br);
    const num = Number(br.replace("GPIO", ""));
    return (
      <div className="broche">
        <div className="broche-tete">
          <span className="mono broche-nom">{br}</span>
          {eq.type === "heltec" && REMARQUES_GPIO[num] && <span className="faible broche-remarque">{REMARQUES_GPIO[num]}</span>}
          <button className="btn discret btn-icone petit" title="Mesurer au multimètre" aria-label={`Mesurer ${br} au multimètre`} onClick={() => mesurer(br)}><Gauge size={15} /></button>
        </div>
        {liens.map(({ c, bout }) => (
          <div key={c.id} className="lien">
            <span>→ {sim.eq(bout.eq)?.nom} · <span className="mono">{bout.br}</span></span>
            <button className="btn discret btn-icone petit" title="Débrancher ce fil" aria-label="Débrancher ce fil" onClick={() => debrancher(c.id)}><Unplug size={14} /></button>
          </div>
        ))}
        {!compact && <Cible onChoix={v => relier(br, v)} autres={autres} />}
        {mesures[br] && <div className="mesure"><Gauge size={13} aria-hidden="true" /> {mesures[br]}</div>}
      </div>
    );
  };

  return (
    <div className="pile">
      <p className="doux">{TYPES[eq.type].description}</p>
      {visibles.length === 0 && <p className="vide">Aucun fil branché sur cet équipement.</p>}
      {visibles.map(b => <Ligne key={b.id} br={b.id} />)}
      {compact && <AjoutCompact broches={broches.map(b => b.id)} autres={autres} onRelier={relier} />}
    </div>
  );
}

function Cible({ autres, onChoix }: { autres: Equipement[]; onChoix: (v: string) => void }) {
  return (
    <select className="relier" value="" onChange={e => onChoix(e.target.value)} aria-label="Relier à une autre broche">
      <option value="">Relier à…</option>
      {autres.map(e => (
        <optgroup key={e.id} label={e.nom}>
          {brochesDe(e).map(b => <option key={b.id} value={`${e.id}::${b.id}`}>{e.nom} · {b.id}</option>)}
        </optgroup>
      ))}
    </select>
  );
}

function AjoutCompact({ broches, autres, onRelier }: { broches: string[]; autres: Equipement[]; onRelier: (br: string, cible: string) => void }) {
  const [br, setBr] = useState(broches[0]);
  const [cible, setCible] = useState("");
  return (
    <div className="bloc pile">
      <strong>Ajouter un fil</strong>
      <div className="grille-2">
        <label className="champ"><span>Broche de cette carte</span>
          <select value={br} onChange={e => setBr(e.target.value)}>{broches.map(b => <option key={b} value={b}>{b}{REMARQUES_GPIO[Number(b.replace("GPIO", ""))] ? ` — ${REMARQUES_GPIO[Number(b.replace("GPIO", ""))]}` : ""}</option>)}</select>
        </label>
        <label className="champ"><span>Vers</span>
          <select value={cible} onChange={e => setCible(e.target.value)}>
            <option value="">Choisir…</option>
            {autres.map(e => <optgroup key={e.id} label={e.nom}>{brochesDe(e).map(b => <option key={b.id} value={`${e.id}::${b.id}`}>{e.nom} · {b.id}</option>)}</optgroup>)}
          </select>
        </label>
      </div>
      <button className="btn principal" disabled={!cible} onClick={() => { onRelier(br, cible); setCible(""); }}><Plus size={15} />Relier</button>
    </div>
  );
}
