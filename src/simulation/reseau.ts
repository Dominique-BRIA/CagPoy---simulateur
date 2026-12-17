// Réseau local du laboratoire : Wi-Fi, adresses IP (DHCP ou fixes), pare-feu, services du serveur.
import type { Equipement, Montage } from "./types";

export const SOUS_RESEAU = "192.168.1.";

export interface ServicePile { nom: string; port: number; proto: "tcp" | "udp"; localSeulement?: boolean }
/** Services publiés par la pile Docker et Node-RED (comme demarrer.bat). */
export const SERVICES: Record<string, ServicePile> = {
  chirpstack: { nom: "ChirpStack", port: 8080, proto: "tcp" },
  pont: { nom: "Pont de passerelle (Semtech UDP)", port: 1700, proto: "udp" },
  basicstation: { nom: "Pont Basic Station", port: 3001, proto: "tcp" },
  mosquitto: { nom: "Mosquitto (MQTT)", port: 1883, proto: "tcp" },
  postgres: { nom: "Base CagPoY (PostgreSQL)", port: 5440, proto: "tcp", localSeulement: true },
  grafana: { nom: "Grafana", port: 3000, proto: "tcp" },
  nodered: { nom: "Node-RED", port: 1880, proto: "tcp" },
};

export interface EtatWifi { connecte: boolean; ip?: string; raison?: string }

/** Baux DHCP de la session : une adresse au hasard dans 100-199, sauf réservation. */
export class Dhcp {
  private baux = new Map<string, string>();
  adresse(mac: string, reservations: { mac: string; ip: string }[]): string {
    const r = reservations.find(x => x.mac.toUpperCase() === mac.toUpperCase());
    if (r) return r.ip;
    if (!this.baux.has(mac)) {
      const prises = new Set(this.baux.values());
      let ip: string;
      do ip = SOUS_RESEAU + (100 + Math.floor(Math.random() * 100)); while (prises.has(ip));
      this.baux.set(mac, ip);
    }
    return this.baux.get(mac)!;
  }
  /** Le bail est perdu (redémarrage de l'appareil après expiration) : nouvelle adresse au prochain accès. */
  oublier(mac: string) { this.baux.delete(mac); }
}

export function wifi(m: Montage, eq: Equipement, dhcp: Dhcp): EtatWifi {
  const routeur = m.equipements.find(e => e.type === "routeur");
  if (!routeur) return { connecte: false, raison: "aucun point d'accès Wi-Fi dans le montage" };
  if (eq.type === "passerelle" && !eq.config.alimentee) return { connecte: false, raison: "passerelle non alimentée" };
  if (!eq.config.ssid) return { connecte: false, raison: "aucun réseau Wi-Fi choisi" };
  if (eq.config.ssid !== routeur.config.ssid) return { connecte: false, raison: `réseau « ${eq.config.ssid} » introuvable` };
  if (eq.config.motDePasse !== routeur.config.motDePasse) return { connecte: false, raison: "mot de passe Wi-Fi refusé" };
  if (eq.type === "serveur" && eq.config.ipMode === "Fixe") {
    const ip = String(eq.config.ipFixe || "");
    if (!ip.startsWith(SOUS_RESEAU)) return { connecte: true, ip, raison: `adresse ${ip} hors du réseau ${SOUS_RESEAU}0/24 : injoignable` };
    return { connecte: true, ip };
  }
  return { connecte: true, ip: dhcp.adresse(eq.cache.mac, routeur.config.reservations || []) };
}

/** Trouve l'équipement qui porte une adresse IP. */
export function parIp(m: Montage, ip: string, dhcp: Dhcp): Equipement | undefined {
  return m.equipements.find(e => ["passerelle", "serveur", "poste"].includes(e.type) && wifi(m, e, dhcp).ip === ip);
}
