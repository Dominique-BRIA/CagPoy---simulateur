// Panneau de droite : l'équipement choisi, ses onglets de configuration.
import { RotateCcw, Trash2, TriangleAlert, X } from "lucide-react";
import { TYPES } from "../simulation/catalogue";
import type { Equipement, TypeEquipement } from "../simulation/types";
import { Cablage } from "./Cablage";
import { useApp, useSim } from "./contexte";
import { Antenne, Batterie, Interrupteur, Mt3608, Navigateur, Passerelle, PosteProgrammation, Routeur } from "./Equipements";
import { IconeEquipement } from "./icones";
import { Programme } from "./Programme";
import { MoniteurSerie } from "./Serie";
import { BaseDonnees, ChirpStack, Reseau, Systeme } from "./Serveur";

const ONGLETS: Partial<Record<TypeEquipement, [string, string][]>> = {
  heltec: [["programme", "Programme"], ["cablage", "Câblage"], ["serie", "Moniteur série"]],
  serveur: [["systeme", "Système"], ["reseau", "Réseau"], ["chirpstack", "ChirpStack"], ["base", "Base de données"], ["navigateur", "Navigateur"]],
  passerelle: [["config", "Configuration"], ["cablage", "Câblage"]],
  routeur: [["config", "Configuration"]],
  pcprog: [["config", "Configuration"], ["cablage", "Câblage"]],
  poste: [["navigateur", "Navigateur"]],
  batterie: [["config", "Configuration"], ["cablage", "Câblage"]],
  mt3608: [["config", "Configuration"], ["cablage", "Câblage"]],
  inter: [["config", "Configuration"], ["cablage", "Câblage"]],
  antenne: [["config", "Configuration"], ["cablage", "Câblage"]],
};
const ongletsDe = (t: TypeEquipement) => ONGLETS[t] ?? [["cablage", "Câblage"]];

export function Panneau() {
  const sim = useSim();
  const { selection, onglet, setOnglet, choisir } = useApp();
  const eq = selection ? sim.eq(selection) : undefined;
  if (!eq) return (
    <aside className="panneau vide-panneau">
      <p>Choisir un équipement sur le plan pour le configurer.</p>
      <p className="faible">Ou ouvrir un scénario depuis la barre du haut.</p>
    </aside>);
  const onglets = ongletsDe(eq.type);
  const actif = onglets.some(o => o[0] === onglet) ? onglet! : onglets[0][0];
  const supprimer = () => {
    sim.montage.equipements = sim.montage.equipements.filter(e => e.id !== eq.id);
    sim.montage.cables = sim.montage.cables.filter(c => c.a.eq !== eq.id && c.b.eq !== eq.id);
    sim.modifie(); choisir(null);
  };
  return (
    <aside className="panneau" aria-label={`Configuration de ${eq.nom}`}>
      <header className="panneau-tete">
        <div className="panneau-icone"><IconeEquipement type={eq.type} taille={22} /></div>
        <div className="panneau-titre">
          <input type="text" value={eq.nom} aria-label="Nom de l'équipement" onChange={e => { eq.nom = e.target.value; sim.notifier(); }} />
          <span className="faible">{TYPES[eq.type].nom}</span>
        </div>
        <button className="btn discret btn-icone" title="Retirer du plan" aria-label="Retirer du plan" onClick={supprimer}><Trash2 size={16} /></button>
        <button className="btn discret btn-icone" title="Fermer" aria-label="Fermer" onClick={() => choisir(null)}><X size={16} /></button>
      </header>
      {eq.endommage && (
        <div className="bandeau erreur" role="alert">
          <TriangleAlert size={16} aria-hidden="true" />
          <div><strong>Composant détruit.</strong> {eq.endommage}
            <div><button className="btn petit" style={{ marginTop: 6 }} onClick={() => sim.remplacer(eq.id)}><RotateCcw size={14} />Remplacer par un neuf</button></div></div>
        </div>)}
      <div className="onglets" role="tablist">
        {onglets.map(([id, nom]) => <button key={id} role="tab" className="onglet" aria-selected={actif === id} onClick={() => setOnglet(id)}>{nom}</button>)}
      </div>
      <div className="panneau-corps">
        <Contenu eq={eq} onglet={actif} />
      </div>
    </aside>
  );
}

function Contenu({ eq, onglet }: { eq: Equipement; onglet: string }) {
  if (onglet === "cablage") return <Cablage eq={eq} />;
  if (onglet === "programme") return <Programme eq={eq} />;
  if (onglet === "serie") return <MoniteurSerie heltecId={eq.id} hauteur={360} />;
  if (onglet === "systeme") return <Systeme eq={eq} />;
  if (onglet === "reseau") return <Reseau eq={eq} />;
  if (onglet === "chirpstack") return <ChirpStack eq={eq} />;
  if (onglet === "base") return <BaseDonnees />;
  if (onglet === "navigateur") return <Navigateur eq={eq} />;
  switch (eq.type) {
    case "passerelle": return <Passerelle eq={eq} />;
    case "routeur": return <Routeur eq={eq} />;
    case "pcprog": return <PosteProgrammation eq={eq} />;
    case "batterie": return <Batterie eq={eq} />;
    case "mt3608": return <Mt3608 eq={eq} />;
    case "inter": return <Interrupteur eq={eq} />;
    case "antenne": return <Antenne eq={eq} />;
    default: return <Cablage eq={eq} />;
  }
}
