import { CharacterDef, ElementType, PowerId, WeaponSpec } from './types';

export interface ElementMeta {
  id: ElementType;
  label: string;
  shortLabel: string;
  color: string;
  glow: string;
  effectTitle: string;
  effectSummary: string;
}

export const ELEMENT_META: Record<ElementType, ElementMeta> = {
  physical: {
    id: 'physical',
    label: 'Kinetic',
    shortLabel: 'KIN',
    color: '#D6CEC0',
    glow: 'rgba(214, 206, 192, 0.35)',
    effectTitle: 'Ballistic Impact',
    effectSummary: 'Pure high-velocity trauma and stagger.',
  },
  fire: {
    id: 'fire',
    label: 'Fire',
    shortLabel: 'FIRE',
    color: '#FB923C',
    glow: 'rgba(249, 115, 22, 0.45)',
    effectTitle: 'Ignite Burn',
    effectSummary: 'Scorches flesh with relentless fire damage over time.',
  },
  electric: {
    id: 'electric',
    label: 'Electric',
    shortLabel: 'ELEC',
    color: '#38BDF8',
    glow: 'rgba(56, 189, 248, 0.48)',
    effectTitle: 'Overload Arc',
    effectSummary: 'Chains crackling voltage to nearby abominations and micro-staggers.',
  },
  bleed: {
    id: 'bleed',
    label: 'Bleed',
    shortLabel: 'BLD',
    color: '#FB7185',
    glow: 'rgba(225, 29, 72, 0.5)',
    effectTitle: 'Hemorrhage',
    effectSummary: 'Stacks arterial bleeding; at 5 stacks ruptures for massive bonus damage.',
  },
  corrosive: {
    id: 'corrosive',
    label: 'Corrosive',
    shortLabel: 'CORR',
    color: '#A3E635',
    glow: 'rgba(132, 204, 22, 0.45)',
    effectTitle: 'Acid Melt',
    effectSummary: 'Dissolves hide for toxic DoT and +35% amplified damage from all sources.',
  },
  frost: {
    id: 'frost',
    label: 'Frost',
    shortLabel: 'FRST',
    color: '#67E8F9',
    glow: 'rgba(103, 232, 249, 0.45)',
    effectTitle: 'Cryo Shatter',
    effectSummary: 'Chills movement by up to 45%; heavy or crit strikes shatter for burst damage.',
  },
};

export function resolveWeaponElement(weapon: WeaponSpec, charId?: string): ElementType {
  if (weapon.element) return weapon.element;
  if (weapon.burnDps || weapon.id === 'flamethrower' || weapon.id === 'rocket_launcher') return 'fire';
  if (weapon.chainCount || weapon.id === 'arc_caster' || weapon.id === 'laser_beam' || weapon.id === 'plasma_cannon') {
    return 'electric';
  }
  if (weapon.poisonDps || weapon.id === 'toxin_sprayer') return 'corrosive';
  if (weapon.slowFactor || weapon.id === 'cryo_lance') return 'frost';
  if (
    weapon.meleeArc ||
    weapon.id === 'greatsword' ||
    weapon.id === 'sawblade' ||
    weapon.id === 'crossbow' ||
    weapon.id === 'void_glaive' ||
    weapon.id === 'shotgun'
  ) {
    return 'bleed';
  }

  // Assign distinct elemental identities across all survivors so every starter and unlock feels elemental
  switch (charId) {
    case 'vance_warden':
      return 'electric';
    case 'kael_deadeye':
      return 'frost';
    case 'lyra_spark':
      return 'electric';
    case 'mira_frost':
      return 'fire';
    case 'soren_pyro':
      return 'fire';
    case 'nyx_reaper':
      return 'bleed';
    case 'orion_bastion':
      return 'fire';
    case 'vesper_venom':
      return 'corrosive';
    case 'jax_striker':
      return 'electric';
    case 'freya_valkyrie':
      return 'frost';
    case 'zane_phantom':
      return 'bleed';
    case 'corvus_plague':
      return 'corrosive';
    case 'talia_nova':
      return 'fire';
    case 'rex_titan':
      return 'bleed';
    case 'aria_chrono':
      return 'frost';
    case 'dante_ember':
      return 'fire';
    case 'kestrel_volt':
      return 'electric';
    case 'moros_wraith':
      return 'bleed';
    case 'selene_aegis':
      return 'corrosive';
    case 'valkor_prime':
      return 'electric';
    default:
      return weapon.id === 'railgun' || weapon.id === 'sniper'
        ? 'frost'
        : weapon.id === 'revolver_heavy' || weapon.id === 'minigun'
          ? 'bleed'
          : weapon.id === 'smg_twin' || weapon.id === 'scatter_carbine'
            ? 'fire'
            : 'electric';
  }
}

export function resolveSidearmElement(char: CharacterDef): ElementType {
  switch (char.archetype) {
    case 'Vanguard':
      return 'bleed';
    case 'Marksman':
      return 'fire';
    case 'Technomancer':
      return 'electric';
    case 'Bio-Alchemist':
      return 'corrosive';
  }
}

export function resolvePowerElement(powerId: PowerId): ElementType {
  switch (powerId) {
    case 'napalm_barrage':
    case 'orbital_strike':
    case 'cluster_mine':
      return 'fire';
    case 'tesla_storm':
    case 'rail_overcharge':
    case 'shock_barricade':
    case 'turret_deploy':
    case 'drone_swarm':
    case 'seismic_slam':
      return 'electric';
    case 'blade_vortex':
    case 'blood_siphon':
    case 'shadow_blink':
    case 'void_eruption':
      return 'bleed';
    case 'plague_cloud':
    case 'healing_totem':
    case 'aegis_dome':
      return 'corrosive';
    case 'cryo_nova':
    case 'chrono_field':
    case 'gravity_well':
    case 'sonic_boom':
      return 'frost';
  }
}

export function resolveModElement(modId: string): ElementType {
  switch (modId) {
    case 'hot_shot':
      return 'fire';
    case 'corrosive_rounds':
      return 'corrosive';
    case 'shock_rounds':
      return 'electric';
    case 'frost_burst':
      return 'frost';
    case 'bleed_spikes':
      return 'bleed';
    default:
      return 'fire';
  }
}
