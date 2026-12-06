export type CharacterClass = 'Vanguard' | 'Marksman' | 'Technomancer' | 'Bio-Alchemist';

export type UnlockTier = 'Starter' | 'Secret' | 'Hard Secret' | 'Apex Secret';

export type WeightTier = 'Light' | 'Medium' | 'Heavy' | 'Ultra-Heavy';

export type ElementType =
  | 'physical'
  | 'fire'
  | 'electric'
  | 'bleed'
  | 'corrosive'
  | 'frost';

export interface ElementStatusSnapshot {
  element: Exclude<ElementType, 'physical'>;
  stacks: number;
  remaining: number;
}

export interface TriggerTelemetry {
  connected: boolean;
  padName: string;
  l2Value: number;
  r2Value: number;
  l2Active: boolean;
  r2Active: boolean;
  pauseActive?: boolean;
  mapping: string;
}

export interface WeightRollSpec {
  tier: WeightTier;
  label: string;
  color: string;
  rollDuration: number;
  iFrameWindow: number;
  burstSpeed: number;
  endSpeed: number;
  staminaCost: number;
  cooldown: number;
  recoveryTime: number;
  backstepDuration: number;
  backstepIFrames: number;
  backstepBurstSpeed: number;
  isFlop: boolean;
}

export type WeaponKind =
  | 'assault_rifle'
  | 'shotgun'
  | 'railgun'
  | 'flamethrower'
  | 'smg_twin'
  | 'plasma_cannon'
  | 'crossbow'
  | 'arc_caster'
  | 'minigun'
  | 'greatsword'
  | 'sawblade'
  | 'toxin_sprayer'
  | 'sniper'
  | 'cryo_lance'
  | 'rocket_launcher'
  | 'laser_beam'
  | 'revolver_heavy'
  | 'shard_staff'
  | 'scatter_carbine'
  | 'void_glaive';

export type PowerId =
  | 'seismic_slam'
  | 'cryo_nova'
  | 'orbital_strike'
  | 'turret_deploy'
  | 'shadow_blink'
  | 'napalm_barrage'
  | 'gravity_well'
  | 'healing_totem'
  | 'blade_vortex'
  | 'tesla_storm'
  | 'aegis_dome'
  | 'rail_overcharge'
  | 'plague_cloud'
  | 'chrono_field'
  | 'cluster_mine'
  | 'blood_siphon'
  | 'drone_swarm'
  | 'shock_barricade'
  | 'sonic_boom'
  | 'void_eruption';

export type HairOrHatStyle =
  | 'short_fade'
  | 'ballcap'
  | 'beanie'
  | 'headlamp_scrubs'
  | 'fire_helmet'
  | 'witch_hat'
  | 'boonie_hat'
  | 'undercut'
  | 'welding_mask'
  | 'wet_tousled'
  | 'respirator_hood'
  | 'scarred_hair'
  | 'cowboy_hat'
  | 'tactical_shades'
  | 'braided_ponytail'
  | 'wild_silver'
  | 'sheriff_hat'
  | 'ghillie_hood'
  | 'trucker_cap'
  | 'bob_cut'
  | 'nvg_helmet';

export type OutfitStyle =
  | 'swat_vest'
  | 'winter_parka'
  | 'lab_coat'
  | 'turnout_coat'
  | 'leather_trench'
  | 'marine_fatigues'
  | 'biker_jacket'
  | 'welder_apron'
  | 'rescue_drysuit'
  | 'hazmat_suit'
  | 'yakuza_suit'
  | 'swamp_poncho'
  | 'eod_rig'
  | 'camo_flannel'
  | 'tweed_vest'
  | 'denim_sheriff'
  | 'ghillie_cloak'
  | 'mechanic_coveralls'
  | 'velvet_tailcoat'
  | 'blackops_rig';

export type GunVisualStyle =
  | 'm4a1'
  | 'm24_bolt'
  | 'mp5sd'
  | 'm870_pump'
  | 'winchester_lever'
  | 'm60_lmg'
  | 'dual_glock'
  | 'ak47'
  | 'benelli_m4'
  | 'p90_bullpup'
  | 'katana'
  | 'coach_gun'
  | 'm32_grenade'
  | 'compound_bow'
  | 'as_val'
  | 'colt_python'
  | 'svd_dragunov'
  | 'aa12_drum'
  | 'mp7_smg'
  | 'barrett_m82';

export type FacialHairStyle = 'none' | 'stubble' | 'beard' | 'mustache';

export interface WeaponSpec {
  id: WeaponKind;
  name: string;
  caliber: string;
  gunVisual: GunVisualStyle;
  damage: number;
  fireRate: number;
  projectileSpeed: number;
  projectilesPerShot: number;
  spreadRad: number;
  range: number;
  pierce: number;
  knockback: number;
  explosionRadius?: number;
  chainCount?: number;
  burnDps?: number;
  slowFactor?: number;
  poisonDps?: number;
  boomerang?: boolean;
  meleeArc?: boolean;
  element?: ElementType;
  projectileColor: string;
  projectileSize: number;
}

export interface PowerSpec {
  id: PowerId;
  name: string;
  description: string;
  cooldown: number;
  color: string;
}

export interface CharacterDef {
  id: string;
  index: number;
  name: string;
  title: string;
  archetype: CharacterClass;
  unlockTier: UnlockTier;
  unlockHint: string;
  unlockRequirementLabel: string;
  bio: string;
  backstory: string;
  maxHp: number;
  moveSpeed: number;
  critChance: number;
  passiveName: string;
  passiveDesc: string;
  weapon: WeaponSpec;
  power: PowerSpec;
  visuals: {
    armorColor: string;
    secondaryColor: string;
    accentColor: string;
    visorColor: string;
    skinTone: string;
    hairColor: string;
    hairStyle: HairOrHatStyle;
    outfitStyle: OutfitStyle;
    facialHair: FacialHairStyle;
    hasCape?: boolean;
    scale: number;
  };
}

export type InputScheme =
  | 'p1_kb_mouse'
  | 'p2_kb_arrows'
  | 'gamepad_0'
  | 'gamepad_1'
  | 'gamepad_2'
  | 'gamepad_3';

export interface SquadMemberConfig {
  slotIndex: number;
  active: boolean;
  characterId: string;
  inputScheme: InputScheme;
  autoAim: boolean;
  label: string;
}

export type BiomeId = 'outpost' | 'cryo' | 'foundry' | 'overgrowth';

export interface BiomeDef {
  id: BiomeId;
  name: string;
  subtitle: string;
  groundBase: string;
  groundAccent: string;
  fogColor: string;
  skyTop: string;
  keyLightColor: string;
  hemiSkyColor: string;
  hemiGroundColor: string;
  propColor: string;
  accentGlow: string;
}

export interface RelicDef {
  id: string;
  name: string;
  category: 'Offense' | 'Survival' | 'Tech' | 'Alchemical';
  description: string;
  accentColor: string;
  apply: {
    damageMult?: number;
    fireRateMult?: number;
    moveSpeedMult?: number;
    maxHpBonus?: number;
    critBonus?: number;
    pierceBonus?: number;
    extraProjectile?: number;
    cooldownMult?: number;
    lifesteal?: number;
    dashCooldownMult?: number;
    explosionBonus?: number;
    pickupRadiusMult?: number;
    grantElement?: Exclude<ElementType, 'physical'>;
  };
  element?: Exclude<ElementType, 'physical'>;
}

export interface WeaponDossierSnapshot {
  name: string;
  caliber: string;
  damage: number;
  fireRate: number;
  magSize: number;
  reloadTime: number;
  pierce: number;
  knockback: number;
  range: number;
  firingMode: 'Full-Auto' | 'Semi-Auto' | 'Melee';
  ammo: number;
  element: ElementType;
}

export interface PlayerHudSnapshot {
  slotIndex: number;
  characterId: string;
  name: string;
  title: string;
  archetype: CharacterClass;
  accentColor: string;
  passiveName: string;
  passiveDesc: string;
  passiveActiveLabel: string | null;
  hp: number;
  maxHp: number;
  stamina: number;
  maxStamina: number;
  flasks: number;
  maxFlasks: number;
  isGuarding: boolean;
  isAiming: boolean;
  isSprinting: boolean;
  isCrouching?: boolean;
  flashlightOn?: boolean;
  remoteDisplayName?: string;
  isLocalControlled?: boolean;
  activeSlot: 'primary' | 'sidearm';
  activeWeaponName: string;
  primaryName: string;
  sidearmName: string;
  primarySpec: WeaponDossierSnapshot;
  sidearmSpec: WeaponDossierSnapshot;
  ammo: number;
  maxAmmo: number;
  isReloading: boolean;
  reloadProgress: number;
  modCharge: number;
  modName: string;
  modDesc: string;
  modColor: string;
  modElement: ElementType;
  activeElement: ElementType;
  powerName: string;
  powerDesc: string;
  powerElement: ElementType;
  downed: boolean;
  reviveProgress: number;
  powerCooldownRemaining: number;
  powerCooldownTotal: number;
  dashCooldownRemaining: number;
  dashCooldownTotal: number;
  kills: number;
  damageDealt: number;
  inputScheme: InputScheme;
  weightTier: WeightTier;
  weightSummary: {
    label: string;
    iFrameMs: number;
    staminaCost: number;
    dodgeType: string;
  };
}

export interface DamagePopup {
  id: number;
  screenX: number;
  screenY: number;
  amount: number;
  kind: 'normal' | 'crit' | 'weakspot' | 'evade' | 'proc';
  element?: ElementType;
  label?: string;
  age: number;
}

export interface UnlockToast {
  characterId: string;
  name: string;
  title: string;
  tier: UnlockTier;
  accentColor: string;
}

export interface BossHudState {
  name: string;
  hp: number;
  maxHp: number;
  statuses?: ElementStatusSnapshot[];
}

export interface LockOnHudState {
  screenX: number;
  screenY: number;
  name: string;
  hp: number;
  maxHp: number;
  statuses?: ElementStatusSnapshot[];
}

export type ComicPopVariant = 'burst' | 'jagged' | 'slash' | 'scream';

export interface ComicPopItem {
  id: number;
  screenX: number;
  screenY: number;
  text: string;
  color: string;
  bgColor: string;
  tiltDeg: number;
  scale: number;
  variant: ComicPopVariant;
  age: number;
  maxAge: number;
}

export interface GameHudState {
  phase: 'menu' | 'playing' | 'paused' | 'draft' | 'gameover';
  floor: number;
  wave: number;
  totalWavesInFloor: number;
  biome: BiomeDef;
  enemiesRemaining: number;
  extractionOpen: boolean;
  runBioCores: number;
  totalKills: number;
  elapsedSeconds: number;
  isOverShoulder: boolean;
  shoulderSide: 'right' | 'left';
  pointerLocked: boolean;
  hitMarker: 'none' | 'hit' | 'weakspot' | 'kill';
  crosshairSpread: number;
  damagePopups: DamagePopup[];
  comicPops: ComicPopItem[];
  boss: BossHudState | null;
  lockOnTarget: LockOnHudState | null;
  players: PlayerHudSnapshot[];
  draftOptions: RelicDef[];
  activeRelics: { id: string; name: string; count: number }[];
  squadModSummary: {
    damagePct: number;
    fireRatePct: number;
    moveSpeedPct: number;
    critPct: number;
    cooldownPct: number;
    lifestealPct: number;
  };
  bannerText: string | null;
  eggPrompt: string | null;
  coopCode?: string | null;
  coopRole?: 'offline' | 'host' | 'peer';
  horrorBloodFlash?: number;
  horrorBlackout?: number;
  triggerTelemetry?: TriggerTelemetry;
}

export type MonsterHorrorState =
  | 'stalk'
  | 'windup_shriek'
  | 'lunge_pounce'
  | 'multi_slam'
  | 'spit_retch'
  | 'recover';

export type BioProjectileKind = 'bile_sac' | 'bone_shard' | 'charnel_orb';

export interface CoopMemberInfo {
  clientId: string;
  slotIndex: number;
  displayName: string;
  characterId: string;
  isHost: boolean;
}

export interface CoopRoomState {
  code: string;
  phase: 'lobby' | 'playing';
  floor: number;
  wave: number;
  hostId: string;
  members: CoopMemberInfo[];
}

export type CoopConnectionStatus = 'offline' | 'connecting' | 'connected' | 'reconnecting';

export interface CoopPlayerNetState {
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  aimAngle: number;
  isAiming: boolean;
  isSprinting: boolean;
  isCrouching: boolean;
  flashlightOn: boolean;
  activeSlot: 'primary' | 'sidearm';
  rollTimer: number;
  meleeSwingTimer: number;
  specialMoveTimer: number;
  specialMoveStyle: string;
  hp: number;
  maxHp: number;
  downed: boolean;
  reviveProgress: number;
  kills: number;
  damageDealt: number;
}

export interface CoopZombieNetState {
  id: number;
  kind: 'shambler' | 'runner' | 'spitter' | 'brute' | 'boss';
  x: number;
  y: number;
  z: number;
  aimAngle: number;
  hp: number;
  maxHp: number;
  fusedCount: number;
  horrorState: MonsterHorrorState;
  horrorTimer: number;
}

export interface CoopProjectileNetState {
  id: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  fromEnemy: boolean;
  bioKind?: BioProjectileKind;
  radius: number;
  color: string;
}

export interface CoopWorldSnapshot {
  floor: number;
  wave: number;
  totalWavesInFloor: number;
  enemiesRemaining: number;
  extractionOpen: boolean;
  totalKills: number;
  elapsedSeconds: number;
  bannerText: string | null;
  boss: BossHudState | null;
  players: Record<
    number,
    {
      hp: number;
      maxHp: number;
      downed: boolean;
      reviveProgress: number;
      kills: number;
      damageDealt: number;
      flasks: number;
    }
  >;
  zombies: CoopZombieNetState[];
  projectiles: CoopProjectileNetState[];
}

export interface CoopCombatEvent {
  kind:
    | 'fire'
    | 'melee'
    | 'special'
    | 'mod'
    | 'relic'
    | 'horror_shriek'
    | 'horror_hit'
    | 'bio_impact'
    | 'damage_enemy';
  x?: number;
  y?: number;
  z?: number;
  dirX?: number;
  dirY?: number;
  dirZ?: number;
  targetSlot?: number;
  zombieId?: number;
  damage?: number;
  wasWeakspot?: boolean;
  color?: string;
  bioKind?: BioProjectileKind;
  style?: string;
  severity?: number;
}

export interface PersistentSave {
  bioCores: number;
  unlockedCharacterIds: string[];
  sandboxUnlockAll: boolean;
  bestFloor: number;
  totalRuns: number;
  totalKills: number;
  totalCratesSmashed: number;
  totalBarrelsDetonated: number;
  totalBossesSlain: number;
}
