import {
  Activity, Biohazard, CloudRain, Flame, Mountain, ShieldAlert, Wind,
} from "lucide-react";

export const HAZARD_ICONS = {
  flood: CloudRain,
  cyclone: Wind,
  earthquake: Activity,
  landslide: Mountain,
  wildfire: Flame,
  industrial: Biohazard,
};

export function HazardIcon({ hazard, ...props }) {
  const Icon = HAZARD_ICONS[hazard] || ShieldAlert;
  return <Icon {...props} />;
}
