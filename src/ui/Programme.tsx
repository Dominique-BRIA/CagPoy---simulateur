// Onglet « Programme » de la carte : config.h, téléversement, journal de compilation.
import { Upload } from "lucide-react";
import { useState } from "react";
import type { Equipement } from "../simulation/types";
import { Choix, Etat, Nombre, Texte } from "./champs";
import { useSim } from "./contexte";

const hex = (o: number[]) => o.map(x => x.toString(16).padStart(2, "0")).join("").toUpperCase();

export function Programme({ eq }: { eq: Equipement }) {
  const sim = useSim();
  const c = eq.config.source;
  const [journal, setJournal] = useState<{ ok: boolean; lignes: string[] } | null>(null);
  const fl = eq.config.flash;
  const aJour = fl && JSON.stringify(fl.config) === JSON.stringify(c);
  const binaire = [["0", "0 (non)"], ["1", "1 (oui)"]] as [string, string][];
  const televerser = () => { const r = sim.televerser(eq.id); setJournal({ ok: r.ok, lignes: r.journal }); };

  return (
    <div className="pile">
      <div className="ligne entre">
        {!fl ? <Etat genre="neutre">Aucun programme dans la carte</Etat>
          : aJour ? <Etat genre="ok">La carte exécute ce config.h</Etat>
          : <Etat genre="attention">Modifié depuis le téléversement</Etat>}
        <button className="btn principal" onClick={televerser}><Upload size={15} />Téléverser</button>
      </div>
      {journal && <div className={"console " + (journal.ok ? "" : "console-erreur")} role="status">{journal.lignes.join("\n")}</div>}

      <h4 className="section-titre">Clés LoRaWAN (recopiées depuis ChirpStack)</h4>
      <Texte obj={c} cle="CLE_DEV_EUI" libelle="DevEUI (16 caractères hexadécimaux)" mono />
      <CleAppKey obj={c} />
      <Texte obj={c} cle="CLE_JOIN_EUI" libelle="JoinEUI" mono aide="Laisser à zéro (comme dans ChirpStack)." />

      <h4 className="section-titre">Fonctionnement</h4>
      <div className="grille-2">
        <Nombre obj={c} cle="PERIODE_MIN_DEFAUT" libelle="Période (minutes)" min={5} max={240} />
        <ChoixNombre obj={c} cle="OPC_SIMULE" libelle="Comptages simulés (OPC_SIMULE)" options={binaire} />
        <ChoixNombre obj={c} cle="MODE_DIAGNOSTIC" libelle="Mode diagnostic" options={binaire} />
      </div>

      <h4 className="section-titre">Brochage (doit correspondre aux fils)</h4>
      <div className="grille-2">
        {["OPC_SCK", "OPC_MISO", "OPC_MOSI", "OPC_SS", "OPC_ALIM", "I2C_SDA", "I2C_SCL", "ANEMO_PIN", "PLUIE_PIN"].map(k =>
          <Nombre key={k} obj={c} cle={k} libelle={k} />)}
      </div>
      <p className="faible">Radio SX1262 : broches 8 à 14, fixées par la carte.</p>

      <h4 className="section-titre">Étalonnage</h4>
      <div className="grille-2">
        <Choix obj={c} cle="VBAT_CTRL_ACTIF" libelle="VBAT_CTRL_ACTIF" options={["HIGH", "LOW"]} />
        <Nombre obj={c} cle="VBAT_FACTEUR" libelle="VBAT_FACTEUR" pas={0.01} />
        <Nombre obj={c} cle="PLUIE_BRUT_SEC" libelle="Pluie : valeur brute à sec" />
        <Nombre obj={c} cle="PLUIE_BRUT_MOUILLE" libelle="Pluie : valeur brute mouillé" />
        <Nombre obj={c} cle="ANEMO_MS_PAR_HZ" libelle="Anémomètre (m/s par Hz)" pas={0.001} />
        <Nombre obj={c} cle="BATTERIE_FAIBLE_MV" libelle="Seuil batterie faible (mV)" />
      </div>
      <h4 className="section-titre">Délais de l'OPC (ms)</h4>
      <div className="grille-2">
        <Nombre obj={c} cle="OPC_DEMARRAGE_MS" libelle="Démarrage" />
        <Nombre obj={c} cle="OPC_VENTILATEUR_MS" libelle="Ventilateur" />
        <Nombre obj={c} cle="OPC_FENETRE_MS" libelle="Fenêtre de comptage" />
      </div>
    </div>
  );
}

function ChoixNombre({ obj, cle, libelle, options }: { obj: Record<string, any>; cle: string; libelle: string; options: [string, string][] }) {
  const sim = useSim();
  return (
    <label className="champ"><span>{libelle}</span>
      <select value={String(obj[cle])} onChange={e => { obj[cle] = Number(e.target.value); sim.modifie(); }}>
        {options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
      </select>
    </label>
  );
}

function CleAppKey({ obj }: { obj: Record<string, any> }) {
  const sim = useSim();
  const [texte, setTexte] = useState(hex(obj.CLE_APP_KEY));
  const propre = texte.replace(/[^0-9a-fA-F]/g, "");
  const valide = propre.length === 32;
  return (
    <label className="champ">
      <span>AppKey (32 caractères hexadécimaux)</span>
      <input type="text" className="mono" value={texte} spellCheck={false} aria-invalid={!valide}
        onChange={e => {
          setTexte(e.target.value);
          const p = e.target.value.replace(/[^0-9a-fA-F]/g, "");
          if (p.length === 32) { obj.CLE_APP_KEY = p.match(/../g)!.map(x => parseInt(x, 16)); sim.modifie(); }
        }} />
      <small>{valide ? "Clé complète." : `${propre.length} caractères sur 32.`}</small>
    </label>
  );
}
