// Une icône par type d'équipement (icônes au trait, jamais d'émoji).
import { BatteryFull, Cpu, CloudRain, Laptop, Microscope, Monitor, Radio, RadioTower, Server, Thermometer, ToggleRight, Wifi, Wind, Zap, type LucideIcon } from "lucide-react";
import type { TypeEquipement } from "../simulation/types";

export const ICONES: Record<TypeEquipement, LucideIcon> = {
  heltec: Cpu, opc: Microscope, bme: Thermometer, anemo: Wind, pluie: CloudRain, batterie: BatteryFull, mt3608: Zap,
  inter: ToggleRight, antenne: Radio, passerelle: RadioTower, routeur: Wifi, serveur: Server, pcprog: Laptop, poste: Monitor,
};

export function IconeEquipement({ type, taille = 20 }: { type: TypeEquipement; taille?: number }) {
  const I = ICONES[type];
  return <I size={taille} strokeWidth={1.75} aria-hidden="true" />;
}
