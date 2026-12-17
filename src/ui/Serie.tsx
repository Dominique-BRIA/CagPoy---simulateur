// Moniteur série d'une carte (115 200 bauds), avec les touches du mode diagnostic.
import { Send } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useSim } from "./contexte";

const TOUCHES: [string, string][] = [["l", "LED"], ["i", "I2C"], ["b", "BME280"], ["v", "Batterie"], ["p", "Pluie"], ["a", "Anémomètre"],
  ["5", "5 V OPC"], ["o", "OPC-R2"], ["r", "Radio"], ["m", "Cycle complet"], ["h", "Menu"]];

export function MoniteurSerie({ heltecId, hauteur = 260 }: { heltecId: string; hauteur?: number }) {
  const sim = useSim();
  const [saisie, setSaisie] = useState("");
  const zone = useRef<HTMLDivElement>(null);
  const lignes = sim.serie.get(heltecId) ?? [];
  const h = sim.eq(heltecId);
  const diag = Boolean(h?.config.flash?.config.MODE_DIAGNOSTIC);
  useEffect(() => { zone.current?.scrollTo({ top: zone.current.scrollHeight }); }, [lignes.length]);
  const envoyer = (t: string) => { if (t) sim.toucheDiagnostic(heltecId, t.trim().slice(0, 1)); setSaisie(""); };
  return (
    <div className="pile">
      <div ref={zone} className="console" style={{ height: hauteur }} aria-live="polite">{lignes.length ? lignes.join("\n") : "(rien reçu : la carte est-elle alimentée et programmée ?)"}</div>
      {diag && <div className="ligne" style={{ flexWrap: "wrap" }}>{TOUCHES.map(([t, n]) =>
        <button key={t} className="btn petit" onClick={() => envoyer(t)} title={`Envoyer « ${t} »`}><span className="mono">{t}</span> {n}</button>)}</div>}
      <div className="ligne">
        <input type="text" className="mono" style={{ flex: 1 }} value={saisie} onChange={e => setSaisie(e.target.value)} placeholder={diag ? "Taper une lettre du menu" : "Le programme n'attend rien en mode normal"}
          onKeyDown={e => e.key === "Enter" && envoyer(saisie)} aria-label="Envoyer au moniteur série" />
        <button className="btn" onClick={() => envoyer(saisie)}><Send size={15} />Envoyer</button>
      </div>
    </div>
  );
}
