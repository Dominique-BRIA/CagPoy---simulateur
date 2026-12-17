// Plan de travail : équipements, câbles, liaisons radio et Wi-Fi, paquets en mouvement.
import { Circle, CircleCheck, CircleX, CloudRain, Maximize2, Minimize2, Scan, ZoomIn, ZoomOut } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type PointerEvent as PE } from "react";
import { creerEquipement, TYPES } from "../simulation/catalogue";
import type { EvenementReseau } from "../simulation/moteur";
import type { Equipement, TypeEquipement } from "../simulation/types";
import { useApp, useSim } from "./contexte";
import { IconeEquipement } from "./icones";

const L = 128, H = 78;                       // taille d'une tuile d'équipement
const NOMS_SERVEUR = ["ChirpStack", "Mosquitto", "Node-RED", "PostgreSQL"];

interface Anim { id: number; x1: number; y1: number; x2: number; y2: number; debut: number; proto: string; echec: boolean }

export function Plan() {
  const sim = useSim();
  const { selection, choisir, plein, setPlein } = useApp();
  const svg = useRef<SVGSVGElement>(null);
  const [glisse, setGlisse] = useState<{ id: string; dx: number; dy: number } | null>(null);
  const [anims, setAnims] = useState<Anim[]>([]);
  const vu = useRef(0);
  const m = sim.montage;
  // Cadre ajusté aux équipements : le plan reste lisible quelle que soit la taille de l'écran.
  const [recadrage, setRecadrage] = useState(0);
  const cadre = useMemo(() => {
    if (!m.equipements.length) return [0, 0, 1400, 760];
    const xs = m.equipements.map(e => e.x), ys = m.equipements.map(e => e.y);
    const x0 = Math.min(...xs) - 110, y0 = Math.min(...ys) - 80;
    return [x0, y0, Math.max(Math.max(...xs) - x0 + 110, 700), Math.max(Math.max(...ys) - y0 + 80, 420)];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [m, m.equipements.length, recadrage]);

  // Zoom et déplacement de la vue (molette, glisser le fond, boutons).
  const [vue, setVue] = useState({ z: 1, px: 0, py: 0 });
  const largeur = cadre[2] / vue.z, hauteur = cadre[3] / vue.z;
  const boite = [cadre[0] + cadre[2] / 2 - largeur / 2 + vue.px, cadre[1] + cadre[3] / 2 - hauteur / 2 + vue.py, largeur, hauteur];
  const zoomer = (facteur: number, cx?: number, cy?: number) => setVue(v => {
    const z = Math.max(0.4, Math.min(5, v.z * facteur));
    const w0 = cadre[2] / v.z, h0 = cadre[3] / v.z, w1 = cadre[2] / z, h1 = cadre[3] / z;
    const ox = cadre[0] + cadre[2] / 2 - w0 / 2 + v.px, oy = cadre[1] + cadre[3] / 2 - h0 / 2 + v.py;
    const fx = cx ?? ox + w0 / 2, fy = cy ?? oy + h0 / 2;
    const nx = fx - (fx - ox) * (w1 / w0), ny = fy - (fy - oy) * (h1 / h0);
    return { z, px: nx - (cadre[0] + cadre[2] / 2 - w1 / 2), py: ny - (cadre[1] + cadre[3] / 2 - h1 / 2) };
  });
  useEffect(() => {
    const s = svg.current;
    if (!s) return;
    const roue = (e: WheelEvent) => { e.preventDefault(); const p = point(e.clientX, e.clientY); zoomer(e.deltaY < 0 ? 1.15 : 1 / 1.15, p.x, p.y); };
    s.addEventListener("wheel", roue, { passive: false });
    return () => s.removeEventListener("wheel", roue);
  });
  const [pan, setPan] = useState<{ x: number; y: number; px: number; py: number; bouge: boolean } | null>(null);

  const point = (cx: number, cy: number) => {
    const s = svg.current!, p = s.createSVGPoint();
    p.x = cx; p.y = cy;
    return p.matrixTransform(s.getScreenCTM()!.inverse());
  };

  // Nouveaux événements réseau -> paquets animés entre deux équipements.
  useEffect(() => {
    const nouveaux = sim.journal.filter(e => e.id > vu.current);
    if (!nouveaux.length) return;
    vu.current = sim.journal[sim.journal.length - 1].id;
    const placer = (nom: string): Equipement | undefined =>
      m.equipements.find(e => e.nom === nom) ?? (NOMS_SERVEUR.includes(nom) ? m.equipements.find(e => e.type === "serveur") : undefined);
    const a: Anim[] = [];
    for (const e of nouveaux.slice(-6) as EvenementReseau[]) {
      const de = placer(e.de), vers = placer(e.vers);
      if (!de || !vers || de.id === vers.id) continue;
      a.push({ id: e.id, x1: de.x, y1: de.y, x2: vers.x, y2: vers.y, debut: performance.now(), proto: e.protocole, echec: e.statut === "echec" });
    }
    if (a.length) setAnims(x => [...x, ...a]);
  });
  useEffect(() => {
    if (!anims.length) return;
    let f = 0;
    const boucle = () => { setAnims(x => x.filter(a => performance.now() - a.debut < 1100)); f = requestAnimationFrame(boucle); };
    f = requestAnimationFrame(boucle);
    return () => cancelAnimationFrame(f);
  }, [anims.length > 0]);

  const bas = (e: PE, eq: Equipement) => {
    e.stopPropagation();
    try { (e.target as Element).setPointerCapture(e.pointerId); } catch { /* pointeur sans capture possible */ }
    const p = point(e.clientX, e.clientY);
    setGlisse({ id: eq.id, dx: p.x - eq.x, dy: p.y - eq.y });
    choisir(eq.id);
  };
  const deplacer = (e: PE) => {
    if (pan) {
      const r = svg.current!.getBoundingClientRect();
      const k = Math.max(boite[2] / r.width, boite[3] / r.height);
      const dx = e.clientX - pan.x, dy = e.clientY - pan.y;
      if (Math.abs(dx) + Math.abs(dy) > 3) { setPan({ ...pan, bouge: true }); setVue(v => ({ ...v, px: pan.px - dx * k, py: pan.py - dy * k })); }
      return;
    }
    if (!glisse) return;
    const p = point(e.clientX, e.clientY);
    const eq = sim.eq(glisse.id);
    if (eq) { eq.x = Math.round(p.x - glisse.dx); eq.y = Math.round(p.y - glisse.dy); sim.notifier(); }
  };
  const lacher = () => {
    if (pan) { if (!pan.bouge) choisir(null); setPan(null); return; }
    if (glisse) { setGlisse(null); sim.modifie(); }
  };
  const fond = (e: PE) => { try { svg.current!.setPointerCapture(e.pointerId); } catch { /* sans capture */ } setPan({ x: e.clientX, y: e.clientY, px: vue.px, py: vue.py, bouge: false }); };

  const deposer = (e: React.DragEvent) => {
    const type = e.dataTransfer.getData("text/cagpoy-type") as TypeEquipement;
    if (!type || !TYPES[type]) return;
    e.preventDefault();
    const p = point(e.clientX, e.clientY);
    const eq = creerEquipement(type, Math.round(p.x), Math.round(p.y));
    m.equipements.push(eq);
    sim.modifie();
    choisir(eq.id);
  };

  // Câbles regroupés par paire d'équipements.
  const paires = new Map<string, { a: Equipement; b: Equipement; n: number }>();
  for (const c of m.cables) {
    const a = sim.eq(c.a.eq), b = sim.eq(c.b.eq);
    if (!a || !b || a.id === b.id) continue;
    const k = [a.id, b.id].sort().join("|");
    const p = paires.get(k) ?? paires.set(k, { a, b, n: 0 }).get(k)!;
    p.n++;
  }
  const routeur = m.equipements.find(e => e.type === "routeur");
  const sansFil = routeur ? m.equipements.filter(e => ["passerelle", "serveur", "poste"].includes(e.type) && sim.ipDe(e.id).connecte) : [];
  const radios = m.equipements.filter(e => e.type === "heltec").flatMap(h => m.equipements.filter(e => e.type === "passerelle").map(p => ({ h, p })));

  const ciel = sim.air();

  return (
    <>
    {ciel.pluie && <Averse vent={ciel.vent} />}
    <div className="outils-plan" role="toolbar" aria-label="Vue du plan">
      <button className="btn btn-icone" onClick={() => zoomer(1.25)} title="Zoomer" aria-label="Zoomer"><ZoomIn size={16} /></button>
      <button className="btn btn-icone" onClick={() => zoomer(1 / 1.25)} title="Dézoomer" aria-label="Dézoomer"><ZoomOut size={16} /></button>
      <button className="btn btn-icone" onClick={() => { setVue({ z: 1, px: 0, py: 0 }); setRecadrage(r => r + 1); }} title="Ajuster aux équipements" aria-label="Ajuster aux équipements"><Scan size={16} /></button>
      <button className={"btn btn-icone" + (plein ? " actif" : "")} onClick={() => setPlein(!plein)} title={plein ? "Réafficher les panneaux" : "Agrandir le plan"} aria-label={plein ? "Réafficher les panneaux" : "Agrandir le plan"} aria-pressed={plein}>
        {plein ? <Minimize2 size={16} /> : <Maximize2 size={16} />}</button>
    </div>
    <svg ref={svg} className={"plan" + (pan?.bouge ? " deplacement" : "")} viewBox={boite.join(" ")} role="application" aria-label="Plan de travail"
      onPointerMove={deplacer} onPointerUp={lacher} onPointerDown={fond}
      onDragOver={e => e.preventDefault()} onDrop={deposer}>
      <defs>
        <pattern id="quadrillage" width="40" height="40" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="1" className="plan-point" /></pattern>
      </defs>
      <rect x={cadre[0] - 2000} y={cadre[1] - 2000} width={cadre[2] + 4000} height={cadre[3] + 4000} fill="url(#quadrillage)" />

      {radios.map(({ h, p }) => (
        <g key={h.id + p.id} className="liaison-radio">
          <line x1={h.x} y1={h.y} x2={p.x} y2={p.y} />
          <text x={(h.x + p.x) / 2} y={(h.y + p.y) / 2 - 8} textAnchor="middle">radio LoRa · {Math.round(Math.hypot(h.x - p.x, h.y - p.y) * m.echelle)} m</text>
        </g>
      ))}
      {routeur && sansFil.map(e => <line key={"w" + e.id} className="liaison-wifi" x1={e.x} y1={e.y} x2={routeur.x} y2={routeur.y} />)}
      {[...paires.values()].map(({ a, b, n }) => {
        const actif = selection === a.id || selection === b.id;
        return (
          <g key={a.id + b.id} className={"cable" + (actif ? " actif" : "")}>
            <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} />
            {n > 1 && <text x={(a.x + b.x) / 2} y={(a.y + b.y) / 2 - 5} textAnchor="middle">{n} fils</text>}
          </g>
        );
      })}

      {m.equipements.map(eq => <Tuile key={eq.id} eq={eq} choisi={selection === eq.id} onBas={e => bas(e, eq)} />)}

      {anims.map(a => {
        const t = Math.min(1, (performance.now() - a.debut) / 900);
        const x = a.x1 + (a.x2 - a.x1) * t, y = a.y1 + (a.y2 - a.y1) * t;
        return (
          <g key={a.id} transform={`translate(${x},${y})`} className={"paquet" + (a.echec ? " echec" : "")} aria-hidden="true">
            <rect x={-26} y={-10} width={52} height={20} rx={5} />
            <text y={4} textAnchor="middle">{a.proto}</text>
          </g>
        );
      })}
    </svg>
    </>
  );
}

function Tuile({ eq, choisi, onBas }: { eq: Equipement; choisi: boolean; onBas: (e: PE) => void }) {
  const sim = useSim();
  const etat = etatCourt(sim, eq);
  return (
    <g transform={`translate(${eq.x - L / 2},${eq.y - H / 2})`} className={"tuile" + (choisi ? " choisie" : "") + (eq.endommage ? " detruite" : "")}
      onPointerDown={onBas} role="button" aria-label={`${eq.nom} (${TYPES[eq.type].nom})`}>
      <title>{TYPES[eq.type].nom}{eq.endommage ? ` — détruit : ${eq.endommage}` : ""}</title>
      <rect width={L} height={H} rx={10} />
      <foreignObject x={0} y={8} width={L} height={26}><div className="tuile-icone"><IconeEquipement type={eq.type} taille={24} /></div></foreignObject>
      <text x={L / 2} y={50} textAnchor="middle" className="tuile-nom">{eq.nom.length > 17 ? eq.nom.slice(0, 16) + "…" : eq.nom}</text>
      {etat && (
        <foreignObject x={0} y={55} width={L} height={20}>
          <div className={"tuile-etat " + etat.genre}>
            {etat.genre === "ok" ? <CircleCheck size={11} /> : etat.genre === "erreur" ? <CircleX size={11} /> : <Circle size={11} />}
            <span>{etat.texte}</span>
          </div>
        </foreignObject>
      )}
    </g>
  );
}

function etatCourt(sim: ReturnType<typeof useSim>, eq: Equipement): { genre: "ok" | "erreur" | "neutre"; texte: string } | null {
  if (eq.endommage) return { genre: "erreur", texte: "Détruit" };
  switch (eq.type) {
    case "heltec":
      if (!sim.elec.heltecAlimentee(eq.id)) return { genre: "neutre", texte: "Hors tension" };
      return eq.config.flash ? { genre: "ok", texte: eq.config.flash.config.MODE_DIAGNOSTIC ? "Diagnostic" : "En service" } : { genre: "neutre", texte: "Sans programme" };
    case "passerelle": {
      if (!eq.config.alimentee) return { genre: "neutre", texte: "Éteinte" };
      const vu = sim.derniereVuePasserelle(eq.cache.eui);
      return vu && sim.temps - vu < 90e3 ? { genre: "ok", texte: "En ligne" } : { genre: "erreur", texte: "Hors ligne" };
    }
    case "serveur": {
      const p = sim.etatPile(eq.id);
      return p === "lancee" ? { genre: "ok", texte: sim.ipDe(eq.id).ip ?? "Démarrée" } : p === "demarrage" ? { genre: "neutre", texte: "Démarrage…" } : { genre: "neutre", texte: "Pile arrêtée" };
    }
    case "poste": { const w = sim.ipDe(eq.id); return w.connecte ? { genre: "ok", texte: w.ip! } : { genre: "neutre", texte: "Hors réseau" }; }
    case "routeur": return { genre: "ok", texte: eq.config.ssid };
    default: return null;
  }
}

/** Pluie qui tombe sur le plan : inclinée par le vent, sans gêner les clics. */
function Averse({ vent }: { vent: number }) {
  const pente = Math.min(22, vent * 4);
  return (
    <>
      <div className="averse" aria-hidden="true" style={{ "--pente": pente + "deg" } as React.CSSProperties}>
        <div className="gouttes loin" />
        <div className="gouttes pres" />
      </div>
      <div className="meteo-plan" role="status"><CloudRain size={15} />Il pleut</div>
    </>
  );
}
