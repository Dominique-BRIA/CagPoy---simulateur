// Onglets du serveur : Système, Réseau, ChirpStack, Base de données.
import { ClipboardPaste, KeyRound, Play, Plus, Power, RotateCcw, Trash2 } from "lucide-react";
import { useState } from "react";
import { PROJET } from "../projet/projet";
import { aleatoireHex, OPTIONS } from "../simulation/catalogue";
import { codecConforme } from "../simulation/regles";
import type { AppareilChirpStack, Equipement, ProfilChirpStack } from "../simulation/types";
import { Case, Choix, Etat, Nombre, Texte } from "./champs";
import { heureYaounde } from "./heure";
import { useSim } from "./contexte";

export function Systeme({ eq }: { eq: Equipement }) {
  const sim = useSim();
  const c = eq.config;
  const pile = sim.etatPile(eq.id);
  return (
    <div className="pile">
      <h4 className="section-titre">Préparation de l'ordinateur (Ubuntu)</h4>
      <Case obj={c} cle="docker" libelle="Docker et Docker Compose installés" aide="sudo apt install docker.io docker-compose-v2" />
      <Case obj={c} cle="serviceDocker" libelle="Service Docker démarré" aide="sudo systemctl enable --now docker" />
      <Case obj={c} cle="python" libelle="Python 3 installé" aide="sudo apt install python3-venv" />
      <Case obj={c} cle="node" libelle="Node.js et npm installés" aide="sudo apt install nodejs npm" />
      <Case obj={c} cle="projetCopie" libelle="Dossier du projet iot-cagpoy copié" />
      <h4 className="section-titre">Lanceur</h4>
      <div className="ligne">
        <Etat genre={pile === "lancee" ? "ok" : "neutre"}>{pile === "lancee" ? "Pile démarrée" : pile === "demarrage" ? "Démarrage en cours" : "Pile arrêtée"}</Etat>
      </div>
      <div className="ligne">
        <button className="btn principal" onClick={() => sim.lancerPile(eq.id)} disabled={pile !== "arretee"}><Play size={15} />./demarrer.sh</button>
        <button className="btn" onClick={() => sim.arreterPile(eq.id)} disabled={pile === "arretee"}><Power size={15} />Arrêter</button>
        <button className="btn" onClick={() => sim.redemarrerServeur(eq.id)} title="Redémarre l'ordinateur : en DHCP, son adresse peut changer"><RotateCcw size={15} />Redémarrer le PC</button>
      </div>
      <div className="console" style={{ maxHeight: 220 }}>{(sim.serveurConsole.get(eq.id) ?? ["(console vide)"]).join("\n")}</div>
    </div>
  );
}

export function Reseau({ eq }: { eq: Equipement }) {
  const sim = useSim();
  const c = eq.config;
  const w = sim.ipDe(eq.id);
  return (
    <div className="pile">
      <div className="ligne">{w.connecte ? <Etat genre={w.raison ? "attention" : "ok"}>Connecté · {w.ip}</Etat> : <Etat genre="erreur">Non connecté : {w.raison}</Etat>}</div>
      {w.raison && w.connecte && <div className="bandeau attention">{w.raison}</div>}
      <div className="grille-2">
        <Texte obj={c} cle="ssid" libelle="Réseau Wi-Fi (SSID)" />
        <Texte obj={c} cle="motDePasse" libelle="Mot de passe Wi-Fi" />
        <Choix obj={c} cle="ipMode" libelle="Adresse IP" options={[["DHCP", "Automatique (DHCP)"], ["Fixe", "Fixe"]]} />
        {c.ipMode === "Fixe" && <Texte obj={c} cle="ipFixe" libelle="Adresse fixe" mono />}
      </div>
      <p className="faible">Adresse MAC : <span className="mono">{eq.cache.mac}</span> (pour une réservation dans le point d'accès).</p>
      <h4 className="section-titre">Pare-feu (ufw) : ports entrants ouverts</h4>
      {Object.keys(c.pareFeu).map(p => <Case key={p} obj={c.pareFeu} cle={p} libelle={<span className="mono">{p}</span>} aide={{
        "1700/udp": "passerelle (Semtech UDP)", "3001/tcp": "passerelle (Basic Station)", "3000/tcp": "Grafana", "1880/tcp": "Node-RED et page CagPoY", "8080/tcp": "interface de ChirpStack" }[p]} />)}
    </div>
  );
}

export function ChirpStack({ eq }: { eq: Equipement }) {
  const sim = useSim();
  const cs = eq.config.chirpstack;
  const [nomGw, setNomGw] = useState("passerelle-labo");
  const [euiGw, setEuiGw] = useState("");
  const mod = () => sim.modifie();
  return (
    <div className="pile">
      <h4 className="section-titre">Sécurité</h4>
      <Case obj={cs} cle="motDePasseChange" libelle="Mot de passe admin changé" />
      <Case obj={cs} cle="secretChange" libelle="Secret de chirpstack.toml remplacé" />
      <Case obj={eq.config} cle="mosquittoAnonyme" libelle="Mosquitto accepte les connexions anonymes" />

      <h4 className="section-titre">Passerelles (Gateways)</h4>
      {cs.passerelles.map((g: any, i: number) => {
        const vu = sim.derniereVuePasserelle(g.eui);
        return (
          <div key={i} className="ligne entre bloc">
            <span>{g.nom} · <span className="mono">{g.eui}</span></span>
            <span className="ligne">{vu ? <Etat genre={sim.temps - vu < 90e3 ? "ok" : "attention"}>vue il y a {Math.round((sim.temps - vu) / 1000)} s</Etat> : <Etat genre="neutre">jamais vue</Etat>}
              <button className="btn discret btn-icone petit" aria-label="Supprimer" title="Supprimer" onClick={() => { cs.passerelles.splice(i, 1); mod(); }}><Trash2 size={14} /></button></span>
          </div>
        );
      })}
      <div className="grille-2">
        <label className="champ"><span>Nom</span><input type="text" value={nomGw} onChange={e => setNomGw(e.target.value)} /></label>
        <label className="champ"><span>Gateway ID (EUI64)</span><input type="text" className="mono" value={euiGw} onChange={e => setEuiGw(e.target.value)} placeholder="16 caractères" /></label>
      </div>
      <button className="btn" disabled={euiGw.replace(/[^0-9a-fA-F]/g, "").length !== 16} onClick={() => { cs.passerelles.push({ nom: nomGw, eui: euiGw.trim().toUpperCase() }); setEuiGw(""); mod(); }}><Plus size={15} />Ajouter la passerelle</button>

      <h4 className="section-titre">Profils d'appareil (Device profiles)</h4>
      {cs.profils.map((p: ProfilChirpStack, i: number) => <Profil key={i} p={p} supprimer={() => { cs.profils.splice(i, 1); mod(); }} />)}
      <button className="btn" onClick={() => { cs.profils.push({ nom: "CagPoY nœud", region: "EU868", mac: "LoRaWAN 1.0.4", rp: "RP002-1.0.3", otaa: false, intervalle: 900, codec: "" }); mod(); }}><Plus size={15} />Ajouter un profil</button>

      <h4 className="section-titre">Applications et appareils</h4>
      {cs.applications.map((a: any, i: number) => (
        <div key={a.id} className="bloc pile">
          <div className="ligne entre"><strong>{a.nom}</strong>
            <button className="btn discret btn-icone petit" aria-label="Supprimer l'application" title="Supprimer l'application" onClick={() => { cs.applications.splice(i, 1); mod(); }}><Trash2 size={14} /></button></div>
          {a.appareils.map((ap: AppareilChirpStack, j: number) => <Appareil key={j} ap={ap} profils={cs.profils} serveur={eq.id} supprimer={() => { a.appareils.splice(j, 1); mod(); }} />)}
          <button className="btn" onClick={() => { a.appareils.push({ nom: "cagpoy-noeud", devEui: aleatoireHex(16), joinEui: "0000000000000000", profil: cs.profils[0]?.nom ?? "", appKey: "", file: [] }); mod(); }}><Plus size={15} />Ajouter un appareil</button>
        </div>
      ))}
      <button className="btn" onClick={() => { cs.applications.push({ nom: "CagPoY", id: crypto.randomUUID(), appareils: [] }); mod(); }}><Plus size={15} />Ajouter une application</button>
    </div>
  );
}

function Profil({ p, supprimer }: { p: ProfilChirpStack; supprimer: () => void }) {
  const sim = useSim();
  const verdict = codecConforme(p.codec);
  return (
    <div className="bloc pile">
      <div className="ligne entre"><strong>{p.nom}</strong>
        <button className="btn discret btn-icone petit" aria-label="Supprimer le profil" title="Supprimer le profil" onClick={supprimer}><Trash2 size={14} /></button></div>
      <div className="grille-2">
        <Texte obj={p} cle="nom" libelle="Nom" />
        <Choix obj={p} cle="region" libelle="Region" options={OPTIONS.regions} />
        <Choix obj={p} cle="mac" libelle="MAC version" options={OPTIONS.mac} />
        <Choix obj={p} cle="rp" libelle="Regional parameters revision" options={OPTIONS.rp} />
        <Nombre obj={p} cle="intervalle" libelle="Expected uplink interval (s)" />
      </div>
      <Case obj={p} cle="otaa" libelle="Device supports OTAA" />
      <label className="champ"><span>Codec : JavaScript functions</span>
        <textarea rows={5} value={p.codec} onChange={e => { p.codec = e.target.value; sim.modifie(); }} placeholder="Coller ici le contenu de code/codec-cagpoy.js" />
      </label>
      <div className="ligne entre">
        {verdict.ok ? <Etat genre="ok">Décode la trame comme le projet</Etat> : <Etat genre="erreur">{verdict.raison}</Etat>}
        <button className="btn petit" onClick={() => { p.codec = PROJET.codecSource; sim.modifie(); }}><ClipboardPaste size={14} />Coller codec-cagpoy.js</button>
      </div>
    </div>
  );
}

function Appareil({ ap, profils, serveur, supprimer }: { ap: AppareilChirpStack; profils: ProfilChirpStack[]; serveur: string; supprimer: () => void }) {
  const sim = useSim();
  const evs = sim.csEvenements.get(ap.devEui.replace(/[^0-9a-fA-F]/g, "").toUpperCase()) ?? [];
  const [ouvert, setOuvert] = useState<number | null>(null);
  return (
    <div className="bloc pile sous-bloc">
      <div className="ligne entre"><strong>{ap.nom}</strong>
        <button className="btn discret btn-icone petit" aria-label="Supprimer l'appareil" title="Supprimer l'appareil" onClick={supprimer}><Trash2 size={14} /></button></div>
      <div className="grille-2">
        <Texte obj={ap} cle="nom" libelle="Name" />
        <Choix obj={ap} cle="profil" libelle="Device profile" options={profils.map(p => p.nom)} />
        <Texte obj={ap} cle="devEui" libelle="Device EUI" mono />
        <Texte obj={ap} cle="joinEui" libelle="Join EUI" mono />
      </div>
      <div className="ligne">
        <div style={{ flex: 1 }}><Texte obj={ap} cle="appKey" libelle="Application key (OTAA keys)" mono /></div>
        <button className="btn petit" style={{ alignSelf: "flex-end", marginBottom: 2 }} onClick={() => { ap.appKey = aleatoireHex(32); sim.modifie(); }}><KeyRound size={14} />Générer</button>
      </div>
      <div className="ligne">
        <span className="doux">File d'attente (port 10) :</span>
        <button className="btn petit" onClick={() => sim.mettreEnFile(serveur, ap.devEui, { commande: "periode", minutes: 30 })}>Période 30 min</button>
        <button className="btn petit" onClick={() => sim.mettreEnFile(serveur, ap.devEui, { commande: "redemarrer" })}>Redémarrer</button>
        {ap.file?.length ? <span className="faible">{ap.file.length} en attente</span> : null}
      </div>
      <details>
        <summary>Événements ({evs.length})</summary>
        {evs.length === 0 ? <p className="vide">Aucun événement.</p> : (
          <table className="tableau">
            <thead><tr><th>Heure</th><th>Type</th><th>Détail</th></tr></thead>
            <tbody>{evs.slice(0, 15).map((e, i) => (
              <tr key={i} className={e.json ? "cliquable" : undefined} onClick={() => setOuvert(ouvert === i ? null : i)}>
                <td className="num">{heureYaounde(e.t)}</td><td className="mono">{e.type}</td>
                <td>{e.detail}{ouvert === i && e.json ? <pre className="console">{JSON.stringify(e.json, null, 1)}</pre> : null}</td></tr>))}
            </tbody>
          </table>)}
      </details>
    </div>
  );
}

export function BaseDonnees() {
  const sim = useSim();
  const b = sim.base;
  return (
    <div className="pile">
      <h4 className="section-titre">Nœuds (table noeuds) : saisir la position pour la carte</h4>
      {b.noeuds.length === 0 ? <p className="vide">Aucun nœud n'a encore émis.</p> : b.noeuds.map(n => (
        <div key={n.dev_eui} className="bloc grille-2">
          <strong>{n.nom}</strong><span className="mono faible">{n.dev_eui}</span>
          <Texte obj={n} cle="lieu" libelle="Lieu" />
          <span />
          <Nombre obj={n} cle="latitude" libelle="Latitude" pas={0.0001} />
          <Nombre obj={n} cle="longitude" libelle="Longitude" pas={0.0001} />
        </div>
      ))}
      <h4 className="section-titre">Dernières mesures ({b.mesures.length})</h4>
      {b.mesures.length === 0 ? <p className="vide">Aucune mesure.</p> : (
        <table className="tableau"><thead><tr><th>Heure</th><th>Nœud</th><th>T (°C)</th><th>HR (%)</th><th>Batt. (V)</th><th>RSSI</th><th>Drapeaux</th></tr></thead>
          <tbody>{b.mesures.slice(-8).reverse().map(m => (
            <tr key={m.id}><td className="num">{heureYaounde(m.horodatage)}</td><td>{b.noeuds.find(n => n.dev_eui === m.dev_eui)?.nom}</td>
              <td className="num">{m.temperature?.toFixed(1) ?? "–"}</td><td className="num">{m.humidite?.toFixed(0) ?? "–"}</td>
              <td className="num">{m.batterie_v?.toFixed(2)}</td><td className="num">{m.rssi}</td><td className="mono">0x{(m.drapeaux ?? 0).toString(16).padStart(2, "0")}</td></tr>))}
          </tbody></table>)}
      <h4 className="section-titre">Anomalies ({b.anomalies.length})</h4>
      {b.anomalies.length === 0 ? <p className="vide">Aucune anomalie.</p> : (
        <table className="tableau"><thead><tr><th>Heure</th><th>Type</th><th>Détail</th></tr></thead>
          <tbody>{b.anomalies.slice(-8).reverse().map(a => <tr key={a.id}><td className="num">{heureYaounde(a.horodatage)}</td><td>{a.type}</td><td>{a.detail}</td></tr>)}</tbody></table>)}
    </div>
  );
}
