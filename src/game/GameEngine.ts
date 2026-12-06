import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';
import { soundFX } from './audio';
import {
  CHARACTER_MAP,
  getCharacterWeightSpec,
  getRemnantLoadout,
  RemnantLoadout,
} from './characters';
import {
  DestructibleProp,
  EasterEggProp,
  GeneratedArena,
  generateProceduralLevel,
  groundHeightAt,
  InteractableProp,
} from './levelGen';
import {
  animateHorrorProjectile,
  buildAtmosphericSkyDome,
  buildCharacterRig,
  buildHorrorProjectileMesh,
  buildZombieRig,
  CharacterRig,
  DetailMapSet,
  graftFusedMonsterLimb,
  poseCharacterArmsForWeapon,
  poseCharacterSpecialMove,
  poseZombieHorrorAttack,
  SpecialMoveStyle,
  ZombieKind,
  ZombieRig,
} from './models';
import { coopClient } from './coopClient';
import {
  ELEMENT_META,
  resolveModElement,
  resolvePowerElement,
  resolveSidearmElement,
  resolveWeaponElement,
} from './elements';
import { BIOMES, RELICS } from './relics';
import {
  createArmorDetailMaps,
  createBloodDecalTexture,
  createContactShadowTexture,
  createFabricWeatheringMaps,
  createFleshDetailMaps,
  createSkinDetailMaps,
  createSlimeDecalTexture,
} from './textures';
import {
  BioProjectileKind,
  BiomeDef,
  CharacterDef,
  ComicPopItem,
  ComicPopVariant,
  CoopCombatEvent,
  CoopMemberInfo,
  CoopPlayerNetState,
  CoopRoomState,
  CoopWorldSnapshot,
  DamagePopup,
  ElementStatusSnapshot,
  ElementType,
  GameHudState,
  InputScheme,
  LockOnHudState,
  MonsterHorrorState,
  PersistentSave,
  PowerId,
  RelicDef,
  SquadMemberConfig,
  TriggerTelemetry,
  WeaponDossierSnapshot,
  WeightRollSpec,
  WeightTier,
} from './types';

// Reusable math objects (Zero GC inside tick)
const _v3A = new THREE.Vector3();
const _v3B = new THREE.Vector3();
const _v3C = new THREE.Vector3();
const _v3Aim = new THREE.Vector3();
const _projVec = new THREE.Vector3();
const _raycaster = new THREE.Raycaster();
const _centerNdc = new THREE.Vector2(0, 0);
const MIN_CAM_PITCH = -1.12; // ~-64 deg looking down
const MAX_CAM_PITCH = 1.05; // ~+60 deg looking up

const step12 = (t: number) => Math.floor(t * 12) / 12;
const stepSteps = (frac: number, steps: number) =>
  steps <= 1 ? frac : Math.min(1, Math.floor(frac * steps) / steps);

const SpiderVerseGradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uResolution: { value: new THREE.Vector2(1280, 720) },
    uAberration: { value: 0.002 },
    uTime: { value: 0 },
    uMotionBlur: { value: 0 },
    uDamageStress: { value: 0 },
    uHitStopFlash: { value: 0 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform vec2 uResolution;
    uniform float uAberration;
    uniform float uTime;
    uniform float uMotionBlur;
    uniform float uDamageStress;
    uniform float uHitStopFlash;
    varying vec2 vUv;

    float lumaOf(vec3 c) {
      return dot(c, vec3(0.2126, 0.7152, 0.0722));
    }

    float hashPaper(vec2 p, float steppedT) {
      return fract(sin(dot(p, vec2(127.1, 311.7)) + steppedT * 19.3) * 43758.5453);
    }

    void main() {
      vec2 px = 1.0 / max(uResolution, vec2(1.0));
      vec2 dir = vUv - 0.5;
      float dist = length(dir);
      float steppedTime = floor(uTime * 12.0);

      // 1. Subtle Spider-Verse RGB Chromatic Print Shift (punches outward on hits & hit-stop)
      float caPower = uAberration * 0.72 + uDamageStress * 0.003 + uHitStopFlash * 0.009;
      vec2 caRadial = dir * caPower * smoothstep(0.18, 0.88, dist);
      vec2 caPrintShift = vec2(px.x * (0.6 + uHitStopFlash * 3.5), -px.y * (0.35 + uHitStopFlash * 1.8));
      float rCh = texture2D(tDiffuse, vUv + caRadial + caPrintShift).r;
      vec3 centerSample = texture2D(tDiffuse, vUv).rgb;
      float bCh = texture2D(tDiffuse, vUv - caRadial - caPrintShift).b;
      vec3 rawCol = vec3(rCh, centerSample.g, bCh);

      // Lift deep shadow floor into luminous Spider-Verse cobalt-violet so nothing turns muddy black
      rawCol = rawCol * 1.08 + vec3(0.028, 0.026, 0.044);

      // 2. Clean Vibrant Comic Color Boost + High-Readability 4-Band Cel Shading
      float lum = lumaOf(rawCol);
      vec3 saturated = mix(vec3(lum), rawCol, 1.24);
      float hdrTail = max(0.0, lum - 0.96);
      float clampedLum = clamp(lum, 0.0, 0.96);

      // Bright, clean 4-band comic tonal steps (lifted shadow floor + crisp midtone clarity)
      float b1 = smoothstep(0.07, 0.15, clampedLum) * 0.19;
      float b2 = smoothstep(0.24, 0.34, clampedLum) * 0.24;
      float b3 = smoothstep(0.46, 0.56, clampedLum) * 0.25;
      float b4 = smoothstep(0.72, 0.82, clampedLum) * 0.23;
      float celLum = 0.12 + b1 + b2 + b3 + b4 + hdrTail * 1.1;

      vec3 celCol = saturated * (celLum / max(lum, 0.01));
      vec3 col = mix(saturated, celCol, 0.56);

      // Stylized cool-indigo shadow / warm-sunlit highlight comic grading
      vec3 comicTint = mix(vec3(0.94, 0.96, 1.09), vec3(1.06, 1.02, 0.95), smoothstep(0.18, 0.72, celLum));
      col *= comicTint;

      // 3. Clean Rotated Ben-Day Halftone Dots (visible comic craft without darkening the scene)
      vec2 fragPx = vUv * uResolution;
      float cellScale = max(4.8, uResolution.y / 160.0);

      // Subtle 30-degree shadow Ben-Day dots
      mat2 rot30 = mat2(0.866025, -0.5, 0.5, 0.866025);
      vec2 shadowGrid = (rot30 * fragPx) / cellScale;
      vec2 shadowCell = fract(shadowGrid) - 0.5;
      float shadowDotDist = length(shadowCell);
      float shadowBand = smoothstep(0.36, 0.12, lum) * smoothstep(0.04, 0.11, lum);
      float shadowDotRadius = mix(0.08, 0.28, clamp(1.0 - lum * 2.5, 0.0, 1.0));
      float shadowDot = 1.0 - smoothstep(shadowDotRadius - 0.06, shadowDotRadius + 0.06, shadowDotDist);
      col = mix(col, col * vec3(0.74, 0.70, 0.86), shadowDot * shadowBand * 0.36);

      // Crisp 45-degree bright specular Ben-Day highlight dots
      mat2 rot45 = mat2(0.707107, -0.707107, 0.707107, 0.707107);
      vec2 hiGrid = (rot45 * fragPx) / (cellScale * 0.95);
      vec2 hiCell = fract(hiGrid) - 0.5;
      float hiDotDist = length(hiCell);
      float hiBand = smoothstep(0.60, 0.90, lum) * (1.0 - smoothstep(1.3, 1.85, lum));
      float hiDot = 1.0 - smoothstep(0.19, 0.27, hiDotDist);
      col += vec3(0.18, 0.17, 0.14) * hiDot * hiBand * 0.42;

      // 4. Light Hand-Inked Shadow Hatching (kept subtle so geometry stays crystal clear)
      vec2 hatchUv = rot45 * fragPx;
      float hatchA = 1.0 - smoothstep(0.0, 0.85, abs(mod(hatchUv.x, 8.0) - 4.0));
      float deepShadow = smoothstep(0.19, 0.06, lum);
      col = mix(col, col * vec3(0.62, 0.58, 0.78), hatchA * deepShadow * 0.22);

      // 5. Thin, Razor-Sharp Sobel Ink Outlines (high threshold so ground textures stay clean)
      vec3 cTL = texture2D(tDiffuse, vUv + vec2(-px.x,  px.y) * 0.85).rgb;
      vec3 cT  = texture2D(tDiffuse, vUv + vec2( 0.0,   px.y) * 0.85).rgb;
      vec3 cTR = texture2D(tDiffuse, vUv + vec2( px.x,  px.y) * 0.85).rgb;
      vec3 cL  = texture2D(tDiffuse, vUv + vec2(-px.x,  0.0)  * 0.85).rgb;
      vec3 cR  = texture2D(tDiffuse, vUv + vec2( px.x,  0.0)  * 0.85).rgb;
      vec3 cBL = texture2D(tDiffuse, vUv + vec2(-px.x, -px.y) * 0.85).rgb;
      vec3 cB  = texture2D(tDiffuse, vUv + vec2( 0.0,  -px.y) * 0.85).rgb;
      vec3 cBR = texture2D(tDiffuse, vUv + vec2( px.x, -px.y) * 0.85).rgb;

      vec3 gx = -cTL - 2.0 * cL - cBL + cTR + 2.0 * cR + cBR;
      vec3 gy = -cTL - 2.0 * cT - cTR + cBL + 2.0 * cB + cBR;
      float edgeMag = length(gx) + length(gy);
      float inkEdge = smoothstep(0.42, 0.78, edgeMag);
      float inkWeight = inkEdge * (0.35 + 0.65 * smoothstep(0.08, 0.38, lum));
      col = mix(col, vec3(0.04, 0.03, 0.07), clamp(inkWeight * 0.58, 0.0, 0.62));

      // 6. Spider-Verse Radial Comic Action Speed-Lines during Dodges, Sprints, and Hit-Stop
      float actionEnergy = max(uMotionBlur, uHitStopFlash * 0.9);
      if (actionEnergy > 0.05) {
        float ang = atan(dir.y, dir.x);
        float rayA = sin(ang * 54.0 + steppedTime * 2.1);
        float rayB = sin(ang * 88.0 - steppedTime * 3.7);
        float raySpike = smoothstep(0.78, 0.97, rayA * 0.58 + rayB * 0.42);
        float rimZone = smoothstep(0.36, 0.82, dist);
        vec3 lineTint = uHitStopFlash > 0.15
          ? vec3(1.0, 0.86, 0.42)
          : uDamageStress > 0.35
            ? vec3(0.98, 0.28, 0.44)
            : vec3(0.90, 0.96, 1.0);
        col = mix(col, lineTint, raySpike * rimZone * min(0.55, actionEnergy * 0.48));
      }

      // 7. Hit-Stop Graphic Impact Contrast Punch
      if (uHitStopFlash > 0.02) {
        col = mix(col, col * 1.18 + vec3(0.04, 0.02, 0.05), uHitStopFlash * 0.45);
      }

      // Low-HP crimson peripheral stress
      if (uDamageStress > 0.01) {
        float grey = lumaOf(col);
        float pMask = smoothstep(0.32, 0.90, dist) * uDamageStress;
        col = mix(col, vec3(grey * 1.24, grey * 0.58, grey * 0.64), pMask * 0.55);
      }

      // Stepped 12fps subtle comic print paper tooth
      float paperGrain = (hashPaper(fragPx, steppedTime) - 0.5) * 0.016;
      col = max(vec3(0.0), col + paperGrain);

      // Airy comic edge framing (keeps periphery bright and readable)
      float vig = smoothstep(1.05, 0.25, dist);
      col *= mix(0.84, 1.0, vig);

      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

const ZOMBIE_TITLES: Record<ZombieKind, string> = {
  shambler: 'Hollow Husk',
  runner: 'Flayed Stalker',
  spitter: 'Bile Bloater',
  brute: 'Butcher Colossus',
  boss: 'Valkor, Charnel Arch-Fiend',
};

interface ActivePlayer {
  slotIndex: number;
  char: CharacterDef;
  loadout: RemnantLoadout;
  inputScheme: InputScheme;
  autoAim: boolean;
  rig: CharacterRig;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  grounded: boolean;
  aimAngle: number;
  hp: number;
  maxHp: number;
  stamina: number;
  maxStamina: number;
  staminaDelay: number;
  flasks: number;
  maxFlasks: number;
  isGuarding: boolean;
  isAiming: boolean;
  isSprinting: boolean;
  sprintLatched: boolean;
  activeSlot: 'primary' | 'sidearm';
  primaryAmmo: number;
  sidearmAmmo: number;
  reloadTimer: number;
  reloadTotal: number;
  modCharge: number;
  downed: boolean;
  reviveProgress: number;
  fireCooldown: number;
  meleeCooldown: number;
  powerCooldown: number;
  dashCooldown: number;
  rollTimer: number;
  rollTotal: number;
  backstepTimer: number;
  backstepTotal: number;
  rollRecoveryTimer: number;
  iFrameTimer: number;
  evadePopupCooldown: number;
  rollDirX: number;
  rollDirZ: number;
  weightTier: WeightTier;
  weightSpec: WeightRollSpec;
  meleeSwingTimer: number;
  comboStep: number;
  invulnTimer: number;
  walkPhase: number;
  kills: number;
  damageDealt: number;
  muzzleFlashTimer: number;
  prevSwapPressed: boolean;
  prevReloadPressed: boolean;
  prevRelicPressed: boolean;
  prevModPressed: boolean;
  prevDodgePressed: boolean;
  prevJumpPressed: boolean;
  prevSprintClick: boolean;
  prevFirePressed: boolean;
  bufferedSemiFire: number;
  weaponRecoil: number;
  landingDip: number;
  leanAngle: number;
  bodyPitch: number;
  wasGrounded: boolean;
  bufferedDodge: number;
  bufferedJump: number;
  bufferedMelee: number;
  // Snappy upper-body Special Move animation state
  specialMoveTimer: number;
  specialMoveTotal: number;
  specialMoveStyle: SpecialMoveStyle;
  specialMoveColor: string;
  // Unique Character Passive tracking state
  passiveShotCount: number;
  passiveKillCount: number;
  passiveHasteTimer: number;
  passiveFireBuffTimer: number;
  passiveReloadBuffTimer: number;
  passiveSustainedFire: number;
  passiveMeleeStacks: number;
  passiveMeleeStackTimer: number;
  passiveOutOfCombatTimer: number;
  passiveOverkillReady: boolean;
  // Remnant 2 Steam Default crouch/slide, flashlight & L1 tap-vs-chord state
  isCrouching: boolean;
  flashlightOn: boolean;
  prevCrouchPressed: boolean;
  prevFlashlightPressed: boolean;
  prevL1Pressed: boolean;
  l1HeldTime: number;
  l1ChordUsed: boolean;
  // Online Co-op peer state
  isRemote: boolean;
  remoteDisplayName?: string;
  remoteTargetX: number;
  remoteTargetY: number;
  remoteTargetZ: number;
  remoteTargetAim: number;
}

interface ActiveZombie {
  id: number;
  kind: ZombieKind;
  rig: ZombieRig;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  hp: number;
  maxHp: number;
  speed: number;
  damage: number;
  radius: number;
  baseScale: number;
  fusionCount: number;
  linkPartnerId: number | null;
  linkProgress: number;
  linkCooldown: number;
  attackCooldown: number;
  aiState: 'chase' | 'windup' | 'recover' | 'linking';
  aiTimer: number;
  staggerTimer: number;
  hitFlashTimer: number;
  weakspotFlashTimer: number;
  slowTimer: number;
  burnTimer: number;
  burnDps: number;
  poisonTimer: number;
  poisonDps: number;
  walkPhase: number;
  flankSign: number;
  steerAngle: number;
  slamCooldown: number;
  pendingAttack: 'melee' | 'slam';
  scoreValue: number;
  coreDrop: number;
  slimeDropTimer: number;
  headTwitchTimer: number;
  headTwitchTargetZ: number;
  doorBangCooldown: number;
  // Survival-horror attack state machine
  horrorState: MonsterHorrorState;
  horrorTimer: number;
  horrorTotal: number;
  pounceCooldown: number;
  bioVolleyCooldown: number;
  hasDealtStrikeHit: boolean;
  // 5-Element status state (Fire, Electric, Bleed, Corrosive, Frost)
  bleedStacks: number;
  bleedTimer: number;
  corrosiveTimer: number;
  frostStacks: number;
  frostTimer: number;
  shockTimer: number;
  elemDotTick: number;
  // Peer interpolation targets
  netTargetX?: number;
  netTargetZ?: number;
  netTargetYaw?: number;
}

interface FleshLinkBridge {
  hostId: number;
  donorId: number;
  strands: THREE.Mesh[];
  age: number;
}

interface ActiveCorpse {
  rig: ZombieRig;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rotX: number;
  rotZ: number;
  angVelX: number;
  angVelZ: number;
  age: number;
  maxAge: number;
}

interface ActiveRigidDebris {
  mesh: THREE.Mesh;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  life: number;
  maxLife: number;
  bounce: number;
}

interface ActiveDecal {
  mesh: THREE.Mesh;
  age: number;
  maxAge: number;
}

interface ActiveProjectile {
  id?: number;
  mesh: THREE.Object3D;
  ownerSlot: number;
  x: number;
  y: number;
  z: number;
  dx: number;
  dy: number;
  dz: number;
  speed: number;
  gravity: number;
  damage: number;
  rangeLeft: number;
  maxRange: number;
  pierceLeft: number;
  knockback: number;
  radius: number;
  explosionRadius: number;
  chainCount: number;
  burnDps: number;
  slowFactor: number;
  poisonDps: number;
  boomerang: boolean;
  returning: boolean;
  homing: boolean;
  hitIds: Set<number>;
  isEnemy: boolean;
  element?: ElementType;
  bioKind?: BioProjectileKind;
  trailTimer?: number;
  colorHex?: string;
}

interface ActiveVfxRing {
  mesh: THREE.Mesh;
  age: number;
  maxAge: number;
  startScale: number;
  endScale: number;
  yRise: number;
}

interface ActiveTurret {
  group: THREE.Group;
  head: THREE.Mesh;
  ownerSlot: number;
  x: number;
  z: number;
  life: number;
  fireCd: number;
}

interface ActiveHazardZone {
  mesh: THREE.Mesh;
  kind: 'napalm' | 'plague' | 'chrono' | 'gravity' | 'enemy_acid';
  ownerSlot: number;
  x: number;
  z: number;
  radius: number;
  life: number;
  tickCd: number;
  dps: number;
}

interface ActivePickup {
  mesh: THREE.Mesh;
  kind: 'core' | 'medkit';
  x: number;
  z: number;
  value: number;
  age: number;
}

interface Particle {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
}

interface WorldDamagePopup {
  id: number;
  wx: number;
  wy: number;
  wz: number;
  amount: number;
  kind: 'normal' | 'crit' | 'weakspot' | 'evade' | 'proc';
  element?: ElementType;
  label?: string;
  age: number;
}

interface WorldComicPop {
  id: number;
  wx: number;
  wy: number;
  wz: number;
  text: string;
  color: string;
  bgColor: string;
  tiltDeg: number;
  scale: number;
  variant: ComicPopVariant;
  age: number;
  maxAge: number;
}

interface SquadModifiers {
  damageMult: number;
  fireRateMult: number;
  moveSpeedMult: number;
  maxHpBonus: number;
  critBonus: number;
  pierceBonus: number;
  extraProjectile: number;
  cooldownMult: number;
  lifesteal: number;
  dashCooldownMult: number;
  explosionBonus: number;
  pickupRadiusMult: number;
  grantedElements: Exclude<ElementType, 'physical'>[];
}

export interface EngineCallbacks {
  onHudUpdate: (state: GameHudState) => void;
  onRunEnd: (coresEarned: number, floorReached: number, kills: number) => void;
  onUnlockSecret: (characterId: string) => void;
  onIncrementLifetimeStat: (
    stat: 'crates' | 'barrels' | 'bosses' | 'kills',
    delta: number
  ) => void;
}

export class DeadsectorEngine {
  private container: HTMLElement;
  private renderer!: THREE.WebGLRenderer;
  private composer: EffectComposer | null = null;
  private composerTarget: THREE.WebGLRenderTarget | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private gradePass: ShaderPass | null = null;
  private fxaaPass: ShaderPass | null = null;
  private envTex: THREE.Texture | null = null;
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private isSoftwareGl = false;

  private skyDome!: {
    mesh: THREE.Mesh;
    uniforms: {
      uTime: { value: number };
      uTop: { value: THREE.Color };
      uHorizon: { value: THREE.Color };
    };
  };
  private ashPoints!: THREE.Points;
  private flashlightCone!: THREE.Mesh;

  private keyLight!: THREE.DirectionalLight;
  private hemiLight!: THREE.HemisphereLight;
  private rimLight!: THREE.DirectionalLight;
  private muzzleLight!: THREE.PointLight;
  private flashlight!: THREE.SpotLight;
  private flashlightTarget = new THREE.Object3D();
  private lanternLight!: THREE.PointLight;
  private shadowTex!: THREE.CanvasTexture;
  private bloodDecalTex!: THREE.CanvasTexture;
  private slimeDecalTex!: THREE.CanvasTexture;
  private armorMaps!: DetailMapSet & { dispose: () => void };
  private fleshMaps!: DetailMapSet & { dispose: () => void };
  private skinMaps!: DetailMapSet & { dispose: () => void };
  private fabricMaps!: DetailMapSet & { dispose: () => void };

  private arena: GeneratedArena | null = null;
  private currentBiome: BiomeDef = BIOMES[0];

  private phase: 'menu' | 'playing' | 'paused' | 'draft' | 'gameover' = 'menu';
  private floor = 1;
  private wave = 1;
  private totalWavesInFloor = 3;
  private waveSpawnRemaining = 0;
  private spawnTimer = 0;
  private extractionOpen = false;
  private runBioCores = 0;
  private totalKills = 0;
  private elapsedSeconds = 0;
  private bannerText: string | null = null;
  private bannerTimer = 0;
  private eggPrompt: string | null = null;
  private hasNearInteractableForP1 = false;
  private prevInteractPressed = false;
  private cameraShake = 0;
  private worldStoneCooldown = 0;

  // Remnant 2 OTS Camera + Reticle State
  private camYaw = Math.PI;
  private camPitch = -0.075;
  private recoilPitch = 0;
  private specialFovPunch = 0;
  private currentFov = 58;
  private pointerLocked = false;
  private lockedTargetId: number | null = null;
  private forceCoopWideCam = false;
  private shoulderSide: 'right' | 'left' = 'right';
  private currentShoulderOffset = 0.78;
  private crosshairSpread = 12;
  private hitMarker: 'none' | 'hit' | 'weakspot' | 'kill' = 'none';
  private hitMarkerTimer = 0;
  private prevLockKey = false;
  private prevShoulderPad = false;
  private prevCameraViewPad = false;
  private prevPausePad = false;
  private pauseToggleCooldown = 0;
  private hitStopTimer = 0;
  private hitStopCooldown = 0;
  private comicChromaticPulse = 0;
  private comicPopCooldown = 0;
  private gunComicPopCounter = 0;
  private aimFrictionFactor = 1.0;
  private manualLookTimer = 0;
  private currentCamBoomDist = 2.85;
  private nextPopupId = 1;
  private nextProjectileId = 1;
  private horrorBloodFlash = 0;
  private horrorBlackout = 0;
  private coopRole: 'offline' | 'host' | 'peer' = 'offline';
  private coopCode: string | null = null;
  private localSlotIndex = 0;
  private coopSyncTimer = 0;
  private coopMemberNames = new Map<number, string>();
  private lastActiveGamepadIdx = 0;
  private padTriggerCal = new Map<
    number,
    {
      axisRestNeg: Record<number, boolean>;
      ltHeld: boolean;
      rtHeld: boolean;
    }
  >();
  private lastTriggerTelemetry: TriggerTelemetry = {
    connected: false,
    padName: 'No controller detected',
    l2Value: 0,
    r2Value: 0,
    l2Active: false,
    r2Active: false,
    pauseActive: false,
    mapping: 'none',
  };
  private pausedTelemetryTick = 0;
  private padRightStickCal = new Map<
    number,
    { xAxis: number; yAxis: number; locked: boolean }
  >();

  // Easter egg & challenge tracking
  private runBarrelsDetonated = 0;
  private runFireExplodeKills = 0;
  private waveTookDamage = false;
  private saveSnapshot: PersistentSave;
  private unlockedSet = new Set<string>();

  private players: ActivePlayer[] = [];
  private zombies: ActiveZombie[] = [];
  private fleshLinks: FleshLinkBridge[] = [];
  private monsterLinkCooldown = 2.4;
  private corpses: ActiveCorpse[] = [];
  private debris: ActiveRigidDebris[] = [];
  private decals: ActiveDecal[] = [];
  private projectiles: ActiveProjectile[] = [];
  private vfxRings: ActiveVfxRing[] = [];
  private turrets: ActiveTurret[] = [];
  private hazardZones: ActiveHazardZone[] = [];
  private pickups: ActivePickup[] = [];
  private particles: Particle[] = [];
  private worldPopups: WorldDamagePopup[] = [];
  private worldComicPops: WorldComicPop[] = [];

  private nextZombieId = 1;
  private squadConfigs: SquadMemberConfig[] = [];
  private showcaseCharId: string | null = null;
  private showcaseRig: CharacterRig | null = null;

  private activeRelics: { id: string; name: string; count: number }[] = [];
  private draftOptions: RelicDef[] = [];
  private mods: SquadModifiers = this.defaultMods();

  private sphereGeo = new THREE.SphereGeometry(1, 12, 10);
  private tracerGeo = (() => {
    const g = new THREE.CylinderGeometry(0.015, 0.008, 1.0, 6);
    g.rotateX(Math.PI / 2);
    return g;
  })();
  private ringGeo = new THREE.RingGeometry(0.75, 1.0, 32);
  private discGeo = new THREE.CircleGeometry(1, 28);
  private decalGeo = new THREE.PlaneGeometry(1.65, 1.65);
  private shellGeo = new THREE.CylinderGeometry(0.018, 0.018, 0.075, 6);
  private shardGeo = new THREE.DodecahedronGeometry(0.14, 0);
  private particleGeo = new THREE.IcosahedronGeometry(0.11, 0);
  private coreGeo = new THREE.OctahedronGeometry(0.28, 0);
  private medkitGeo = new THREE.CylinderGeometry(0.26, 0.28, 0.24, 12);
  private fleshStrandGeo = new THREE.CylinderGeometry(0.052, 0.036, 1, 7);
  private sharedGeos = new Set<THREE.BufferGeometry>([
    this.sphereGeo,
    this.tracerGeo,
    this.ringGeo,
    this.discGeo,
    this.decalGeo,
    this.shellGeo,
    this.shardGeo,
    this.particleGeo,
    this.coreGeo,
    this.medkitGeo,
    this.fleshStrandGeo,
  ]);
  private sharedBasicMats = new Map<string, THREE.MeshBasicMaterial>();
  private sharedStdMats = new Map<string, THREE.MeshStandardMaterial>();

  private keys = new Set<string>();
  private mouseClientX = 0;
  private mouseClientY = 0;
  private prevMouseClientX: number | null = null;
  private prevMouseClientY: number | null = null;
  private mouseInsideCanvas = false;
  private mouseDownLeft = false;
  private mouseDownRight = false;
  private suppressClickUntilRelease = false;
  private wheelSwapTrigger = false;
  private prevGamepadButtons: boolean[][] = [[], [], [], []];

  private frameId = 0;
  private lastTime = performance.now();
  private hudSyncTimer = 0;
  private callbacks: EngineCallbacks;
  private disposed = false;

  private camPos = new THREE.Vector3(0, 4.5, 9.5);
  private camTarget = new THREE.Vector3(0, 1.2, 0);

  constructor(
    container: HTMLElement,
    initialSquad: SquadMemberConfig[],
    initialSave: PersistentSave,
    callbacks: EngineCallbacks
  ) {
    this.container = container;
    this.squadConfigs = initialSquad;
    this.saveSnapshot = initialSave;
    this.unlockedSet = new Set(initialSave.unlockedCharacterIds);
    this.callbacks = callbacks;

    this.initRendererAndScene();
    this.bindEvents();
    this.loadArenaForFloor(1);
    this.rebuildMenuShowcase();
    this.emitHud();
    this.startLoop();
  }

  public syncSaveSnapshot(save: PersistentSave) {
    this.saveSnapshot = save;
    this.unlockedSet = new Set(save.unlockedCharacterIds);
  }

  private tryUnlock(charId: string) {
    if (this.unlockedSet.has(charId)) return;
    this.unlockedSet.add(charId);
    soundFX.playSecretUnlock();
    this.callbacks.onUnlockSecret(charId);
  }

  private rumbleController(padIndex: number, weak = 0.35, strong = 0.25, ms = 110) {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const gp = pads[padIndex] as
      | (Gamepad & {
          vibrationActuator?: {
            playEffect: (
              type: string,
              params: {
                startDelay: number;
                duration: number;
                weakMagnitude: number;
                strongMagnitude: number;
              }
            ) => Promise<void>;
          };
        })
      | null;
    if (gp?.vibrationActuator?.playEffect) {
      gp.vibrationActuator
        .playEffect('dual-rumble', {
          startDelay: 0,
          duration: ms,
          weakMagnitude: weak,
          strongMagnitude: strong,
        })
        .catch(() => {});
    }
  }

  private defaultMods(): SquadModifiers {
    return {
      damageMult: 1,
      fireRateMult: 1,
      moveSpeedMult: 1,
      maxHpBonus: 0,
      critBonus: 0,
      pierceBonus: 0,
      extraProjectile: 0,
      cooldownMult: 1,
      lifesteal: 0,
      dashCooldownMult: 1,
      explosionBonus: 0,
      pickupRadiusMult: 1,
      grantedElements: [],
    };
  }

  private getLocalPlayer(): ActivePlayer | undefined {
    return (
      this.players.find((pl) => pl.slotIndex === this.localSlotIndex) ??
      this.players[0]
    );
  }

  private isOverShoulderActive(): boolean {
    if (this.coopRole !== 'offline') return !this.forceCoopWideCam;
    if (this.players.length <= 1) return !this.forceCoopWideCam;
    return false;
  }

  private readGamepadTriggers(gp: Gamepad): {
    lt: boolean;
    rt: boolean;
    ltAnalog: number;
    rtAnalog: number;
  } {
    let cal = this.padTriggerCal.get(gp.index);
    if (!cal) {
      cal = {
        axisRestNeg: {},
        ltHeld: false,
        rtHeld: false,
      };
      this.padTriggerCal.set(gp.index, cal);
    }

    const b6 = gp.buttons[6];
    const b7 = gp.buttons[7];
    // Handle standard [0..1] button values AND pressed flag cleanly
    let ltAnalog = b6 ? Math.max(Math.min(1, Math.max(0, b6.value ?? 0)), b6.pressed ? 1 : 0) : 0;
    let rtAnalog = b7 ? Math.max(Math.min(1, Math.max(0, b7.value ?? 0)), b7.pressed ? 1 : 0) : 0;

    // Continuously self-calibrate non-standard Bluetooth/DirectInput trigger axes (DualSense, DS4, Xbox, Steam).
    // Solves Chrome's cold-start 0.0 -> -1.0 jump by recording any non-stick axis resting <= -0.82 at any time!
    if (gp.axes.length >= 4) {
      const rsCal = this.padRightStickCal.get(gp.index);
      const stickAxes = new Set<number>([
        0,
        1,
        rsCal ? rsCal.xAxis : 2,
        rsCal ? rsCal.yAxis : 3,
      ]);

      for (let ai = 2; ai < Math.min(6, gp.axes.length); ai++) {
        if (stickAxes.has(ai)) continue;
        const v = gp.axes[ai] ?? 0;
        if (v <= -0.82) {
          cal.axisRestNeg[ai] = true;
        }
      }

      // Determine best L2/R2 non-stick axis candidates when standard buttons[6]/[7] read 0
      const ltAxisCandidates =
        rsCal?.yAxis === 5 ? [3, 4] : rsCal?.xAxis === 3 ? [2, 4] : [4, 3, 2];
      const rtAxisCandidates =
        rsCal?.yAxis === 5 ? [4, 3] : rsCal?.xAxis === 3 ? [5, 2] : [5, 4];

      if (ltAnalog <= 0.02) {
        for (const ai of ltAxisCandidates) {
          if (!stickAxes.has(ai) && cal.axisRestNeg[ai] && ai < gp.axes.length) {
            const norm = THREE.MathUtils.clamp(((gp.axes[ai] ?? -1) + 1) * 0.5, 0, 1);
            if (norm > ltAnalog) ltAnalog = norm;
            break;
          }
        }
      }
      if (rtAnalog <= 0.02) {
        for (const ai of rtAxisCandidates) {
          if (!stickAxes.has(ai) && cal.axisRestNeg[ai] && ai < gp.axes.length) {
            const norm = THREE.MathUtils.clamp(((gp.axes[ai] ?? -1) + 1) * 0.5, 0, 1);
            if (norm > rtAnalog) rtAnalog = norm;
            break;
          }
        }
      }
    }

    // Crisp, responsive Schmitt-trigger hysteresis: 12% engage wall, clean 5% release reset.
    // Fires instantly on light R2 pulls and NEVER sticks or fires upon letting go.
    cal.ltHeld = cal.ltHeld ? ltAnalog >= 0.05 : ltAnalog >= 0.12;
    cal.rtHeld = cal.rtHeld ? rtAnalog >= 0.05 : rtAnalog >= 0.12;

    this.lastTriggerTelemetry = {
      connected: true,
      padName: gp.id ? gp.id.slice(0, 42) : `Controller ${gp.index + 1}`,
      l2Value: Number(ltAnalog.toFixed(2)),
      r2Value: Number(rtAnalog.toFixed(2)),
      l2Active: cal.ltHeld,
      r2Active: cal.rtHeld,
      mapping: gp.mapping || 'non-standard',
    };

    return { lt: cal.ltHeld, rt: cal.rtHeld, ltAnalog, rtAnalog };
  }

  private readGamepadRightStick(gp: Gamepad): { rx: number; ry: number } {
    if (gp.mapping === 'standard' || gp.axes.length < 6) {
      return { rx: gp.axes[2] || 0, ry: gp.axes[3] || 0 };
    }
    let cal = this.padRightStickCal.get(gp.index);
    if (!cal) {
      cal = { xAxis: 2, yAxis: 3, locked: false };
      this.padRightStickCal.set(gp.index, cal);
    }
    if (!cal.locked) {
      const a2 = gp.axes[2] ?? 0;
      const a3 = gp.axes[3] ?? 0;
      const a4 = gp.axes[4] ?? 0;
      const a5 = gp.axes[5] ?? 0;
      // Some DirectInput/Bluetooth controllers expose L2/R2 on axes[3]/axes[4] resting at -1
      // while mapping Right Stick Y to axes[5] (centered near 0)
      if (a3 <= -0.82 && Math.abs(a5) < 0.25) {
        cal.yAxis = 5;
        cal.locked = true;
      } else if (a2 <= -0.82 && Math.abs(a3) < 0.25 && Math.abs(a4) < 0.25) {
        cal.xAxis = 3;
        cal.yAxis = 4;
        cal.locked = true;
      }
    }
    return {
      rx: gp.axes[cal.xAxis] || 0,
      ry: gp.axes[cal.yAxis] || 0,
    };
  }

  private getPrimaryGamepad(gamepads: (Gamepad | null)[]): Gamepad | null {
    let fallback: Gamepad | null = null;
    for (let i = 0; i < gamepads.length; i++) {
      const g = gamepads[i];
      if (!g || !g.connected) continue;
      if (!fallback || (fallback.buttons.length < 8 && g.buttons.length >= 8)) {
        fallback = g;
      }
      if (g.buttons.length < 8) continue;
      const rs = this.readGamepadRightStick(g);
      const stickMoved =
        Math.hypot(g.axes[0] || 0, g.axes[1] || 0) > 0.16 ||
        Math.hypot(rs.rx, rs.ry) > 0.16;
      const btnPressed = g.buttons.some((b) => b.pressed || b.value > 0.06);
      const trigs = this.readGamepadTriggers(g);
      if (stickMoved || btnPressed || trigs.lt || trigs.rt) {
        this.lastActiveGamepadIdx = i;
        return g;
      }
    }
    const remembered = gamepads[this.lastActiveGamepadIdx];
    if (remembered && remembered.connected && remembered.buttons.length >= 8) {
      return remembered;
    }
    const std = gamepads.find((g) => g && g.connected && g.mapping === 'standard');
    return std ?? fallback ?? null;
  }

  /**
   * Detects the normal Pause button (Start / Options / Menu / +) across all connected controllers:
   * - Standard Web Gamepad API (PlayStation DualSense/DS4, Xbox, Switch Pro, Steam Input): buttons[9]
   * - Non-standard PlayStation Bluetooth/USB raw HID: buttons[9] or buttons[11]
   * - Non-standard DirectInput PC/Xbox pads (where triggers live on axes): buttons[7] when digital
   */
  private isStandardPauseButtonPressed(gamepads: (Gamepad | null)[]): boolean {
    for (const gp of gamepads) {
      if (!gp || !gp.connected || gp.buttons.length < 8) continue;
      if (gp.buttons[9]?.pressed) return true;
      if (gp.mapping !== 'standard') {
        const idLow = gp.id.toLowerCase();
        const isPlayStation =
          idLow.includes('sony') ||
          idLow.includes('dualshock') ||
          idLow.includes('dualsense') ||
          idLow.includes('054c') ||
          idLow.includes('wireless controller');
        if (isPlayStation && gp.buttons[11]?.pressed) return true;
        // Classic DirectInput Xbox/generic controllers put Start on buttons[7] when triggers are axes 2/5
        const b7 = gp.buttons[7];
        if (!isPlayStation && gp.axes.length >= 6 && b7?.pressed && b7.value === 1) {
          const trig = this.readGamepadTriggers(gp);
          if (!trig.rt) return true;
        }
      }
    }
    return false;
  }

  private cycleCameraView() {
    if (this.players.length > 1) return;
    if (!this.forceCoopWideCam && this.shoulderSide === 'right') {
      this.shoulderSide = 'left';
      this.showBanner('Camera: Over-Shoulder (Left)', 1.2);
    } else if (!this.forceCoopWideCam && this.shoulderSide === 'left') {
      this.forceCoopWideCam = true;
      this.showBanner('Camera: Tactical Wide View', 1.2);
    } else {
      this.forceCoopWideCam = false;
      this.shoulderSide = 'right';
      this.showBanner('Camera: Over-Shoulder (Right)', 1.2);
    }
  }

  private buildAtmosphericIblTexture(biome: BiomeDef): THREE.Texture {
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    pmrem.compileEquirectangularShader();
    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color(biome.fogColor);

    const skyDome = new THREE.Mesh(
      new THREE.SphereGeometry(20, 16, 12),
      new THREE.MeshBasicMaterial({ color: biome.skyTop, side: THREE.BackSide })
    );
    envScene.add(skyDome);

    // Eclipse key bounce + horizon rim bounce + wet ground bounce for realistic UE5 Lumen-style reflections
    const keyBounce = new THREE.Mesh(
      new THREE.SphereGeometry(3.2, 10, 8),
      new THREE.MeshBasicMaterial({ color: biome.keyLightColor })
    );
    keyBounce.position.set(-8, 10, -14);
    const accentBounce = new THREE.Mesh(
      new THREE.SphereGeometry(2.6, 10, 8),
      new THREE.MeshBasicMaterial({ color: biome.accentGlow })
    );
    accentBounce.position.set(11, 5, 9);
    const coolRim = new THREE.Mesh(
      new THREE.SphereGeometry(2.8, 10, 8),
      new THREE.MeshBasicMaterial({ color: biome.hemiSkyColor })
    );
    coolRim.position.set(-10, 4, 12);
    const groundBounce = new THREE.Mesh(
      new THREE.PlaneGeometry(36, 36),
      new THREE.MeshBasicMaterial({ color: biome.hemiGroundColor, side: THREE.DoubleSide })
    );
    groundBounce.rotation.x = -Math.PI / 2;
    groundBounce.position.y = -4;

    envScene.add(keyBounce, accentBounce, coolRim, groundBounce);
    const rt = pmrem.fromScene(envScene, 0.04);

    envScene.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      if (m.material) (m.material as THREE.Material).dispose();
    });
    pmrem.dispose();
    return rt.texture;
  }

  private initRendererAndScene() {
    this.isSoftwareGl = (() => {
      const gl = document.createElement('canvas').getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.32;
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2)
    );
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h);

    this.container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    const aspect = w / h;
    this.camera = new THREE.PerspectiveCamera(55, aspect, 0.22, 195);
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camTarget);

    this.envTex = this.buildAtmosphericIblTexture(BIOMES[0]);
    this.scene.environment = this.envTex;
    this.scene.environmentIntensity = 0.88;

    // Procedural GLSL Atmospheric Storm/Eclipse Sky Dome
    this.skyDome = buildAtmosphericSkyDome(BIOMES[0].skyTop, BIOMES[0].fogColor);
    this.scene.add(this.skyDome.mesh);

    // Drifting ambient ash/ember spores catching the horror atmosphere
    const ashCount = 460;
    const ashPositions = new Float32Array(ashCount * 3);
    for (let i = 0; i < ashCount; i++) {
      ashPositions[i * 3] = (Math.random() - 0.5) * 62;
      ashPositions[i * 3 + 1] = 0.25 + Math.random() * 8.5;
      ashPositions[i * 3 + 2] = (Math.random() - 0.5) * 62;
    }
    const ashGeo = new THREE.BufferGeometry();
    ashGeo.setAttribute('position', new THREE.BufferAttribute(ashPositions, 3));
    const ashMat = new THREE.PointsMaterial({
      color: '#fb923c',
      size: 0.085,
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
    });
    this.ashPoints = new THREE.Points(ashGeo, ashMat);
    this.scene.add(this.ashPoints);

    // Spider-Verse Bright High-Readability 3-Point + Graphic Rim Lighting
    this.hemiLight = new THREE.HemisphereLight('#a8ccff', '#31284a', 1.22);
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight('#fff4de', 2.35);
    this.keyLight.position.set(18, 28, 14);
    this.keyLight.castShadow = !this.isSoftwareGl;
    const shadowSize = this.isSoftwareGl ? 1024 : 2048;
    this.keyLight.shadow.mapSize.set(shadowSize, shadowSize);
    const d = 22;
    this.keyLight.shadow.camera.left = -d;
    this.keyLight.shadow.camera.right = d;
    this.keyLight.shadow.camera.top = d;
    this.keyLight.shadow.camera.bottom = -d;
    this.keyLight.shadow.camera.near = 2;
    this.keyLight.shadow.camera.far = 78;
    this.keyLight.shadow.bias = -0.00035;
    this.keyLight.shadow.normalBias = 0.022;
    this.scene.add(this.keyLight);
    this.scene.add(this.keyLight.target);

    // Electric Spider-Verse Cyan-Blue Silhouette Rim + Coral-Magenta Graphic Counter-Rim
    this.rimLight = new THREE.DirectionalLight('#38bdf8', 1.75);
    this.rimLight.position.set(-16, 14, -18);
    this.scene.add(this.rimLight);

    const counterRim = new THREE.DirectionalLight('#fb7185', 1.15);
    counterRim.position.set(14, 9, -15);
    this.scene.add(counterRim);

    this.muzzleLight = new THREE.PointLight('#fbbf24', 0, 15, 1.8);
    this.muzzleLight.position.set(0, 2, 0);
    this.scene.add(this.muzzleLight);

    // Real-time Shadow-Casting Shoulder Flashlight + volumetric dust cone
    this.flashlight = new THREE.SpotLight('#fff0d6', 38, 38, Math.PI / 4.2, 0.65, 1.45);
    this.flashlight.castShadow = !this.isSoftwareGl;
    if (!this.isSoftwareGl) {
      this.flashlight.shadow.mapSize.set(512, 512);
      this.flashlight.shadow.camera.near = 0.5;
      this.flashlight.shadow.camera.far = 34;
      this.flashlight.shadow.bias = -0.0005;
    }
    this.scene.add(this.flashlight);
    this.scene.add(this.flashlightTarget);
    this.flashlight.target = this.flashlightTarget;

    const coneGeo = new THREE.ConeGeometry(2.6, 12, 16, 1, true);
    coneGeo.translate(0, -6, 0);
    coneGeo.rotateX(Math.PI / 2);
    this.flashlightCone = new THREE.Mesh(
      coneGeo,
      new THREE.MeshBasicMaterial({
        color: '#ffedd5',
        transparent: true,
        opacity: 0.032,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      })
    );
    this.scene.add(this.flashlightCone);

    this.lanternLight = new THREE.PointLight('#ffcf96', 2.8, 11, 1.8);
    this.scene.add(this.lanternLight);

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.shadowTex = createContactShadowTexture();
    this.bloodDecalTex = createBloodDecalTexture();
    this.slimeDecalTex = createSlimeDecalTexture();
    this.armorMaps = createArmorDetailMaps(maxAniso);
    this.fleshMaps = createFleshDetailMaps(maxAniso);
    this.skinMaps = createSkinDetailMaps(maxAniso);
    this.fabricMaps = createFabricWeatheringMaps(maxAniso);

    if (!this.isSoftwareGl) {
      const pr = Math.min(window.devicePixelRatio, 2);
      this.composerTarget = new THREE.WebGLRenderTarget(w * pr, h * pr, {
        type: THREE.HalfFloatType,
        samples: 4,
      });
      this.composer = new EffectComposer(this.renderer, this.composerTarget);
      this.composer.setPixelRatio(pr);
      this.composer.setSize(w, h);
      this.composer.addPass(new RenderPass(this.scene, this.camera));

      this.bloomPass = new UnrealBloomPass(
        new THREE.Vector2(w, h),
        0.48,
        0.52,
        0.86
      );
      this.composer.addPass(this.bloomPass);

      this.gradePass = new ShaderPass(SpiderVerseGradeShader);
      this.gradePass.uniforms['uResolution'].value.set(w * pr, h * pr);
      this.composer.addPass(this.gradePass);

      this.composer.addPass(new OutputPass());

      this.fxaaPass = new ShaderPass(FXAAShader);
      this.fxaaPass.uniforms['resolution'].value.set(1 / (w * pr), 1 / (h * pr));
      this.composer.addPass(this.fxaaPass);

      this.renderer.compile(this.scene, this.camera);
    }
  }

  private handleContextLost = (e: Event) => {
    e.preventDefault();
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
  };

  private handleContextRestored = () => {
    if (!this.disposed) {
      this.lastTime = performance.now();
      this.startLoop();
    }
  };

  private handleResize = () => {
    if (!this.container || this.disposed) return;
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    if (this.composer) {
      this.composer.setSize(w, h);
    }
    if (this.bloomPass) {
      this.bloomPass.resolution.set(w, h);
    }
    if (this.gradePass) {
      const pr = this.renderer.getPixelRatio();
      this.gradePass.uniforms['uResolution'].value.set(w * pr, h * pr);
    }
    if (this.fxaaPass) {
      const pr = this.renderer.getPixelRatio();
      this.fxaaPass.uniforms['resolution'].value.set(1 / (w * pr), 1 / (h * pr));
    }
  };

  private flushAllInputs() {
    this.mouseDownLeft = false;
    this.mouseDownRight = false;
    this.suppressClickUntilRelease = false;
    this.wheelSwapTrigger = false;
    this.keys.clear();
    this.padTriggerCal.forEach((cal) => {
      cal.ltHeld = false;
      cal.rtHeld = false;
    });
    for (const p of this.players) {
      p.bufferedSemiFire = 0;
      p.prevFirePressed = false;
      p.bufferedDodge = 0;
      p.bufferedJump = 0;
      p.bufferedMelee = 0;
      p.prevModPressed = false;
      p.prevSwapPressed = false;
      p.prevReloadPressed = false;
      p.prevRelicPressed = false;
      p.prevDodgePressed = false;
      p.prevJumpPressed = false;
      p.prevSprintClick = false;
    }
  }

  public setPaused(paused: boolean) {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const pauseHeld = this.isStandardPauseButtonPressed(pads);
    if (paused) {
      if (this.phase !== 'playing') return;
      this.phase = 'paused';
      this.prevPausePad = pauseHeld;
      this.pauseToggleCooldown = 0.22;
      this.flushAllInputs();
      if (document.pointerLockElement === this.renderer.domElement) {
        document.exitPointerLock?.();
      }
      this.emitHud();
    } else {
      if (this.phase !== 'paused') return;
      this.flushAllInputs();
      this.prevPausePad = pauseHeld;
      this.pauseToggleCooldown = 0.22;
      this.phase = 'playing';
      this.lastTime = performance.now();
      this.emitHud();
    }
  }

  public togglePause() {
    if (this.phase === 'playing') this.setPaused(true);
    else if (this.phase === 'paused') this.setPaused(false);
  }

  public swapActiveWeapon(slotIndex = 0) {
    const p = this.players.find((pl) => pl.slotIndex === slotIndex) ?? this.players[0];
    if (!p || p.downed) return;
    p.activeSlot = p.activeSlot === 'primary' ? 'sidearm' : 'primary';
    p.reloadTimer = 0;
    p.rig.primaryMesh.visible = p.activeSlot === 'primary';
    p.rig.sidearmMesh.visible = p.activeSlot === 'sidearm';
    soundFX.playSwap();
    this.emitHud();
  }

  private handleWindowBlur = () => {
    this.flushAllInputs();
  };

  private handleVisibilityChange = () => {
    if (document.hidden) {
      this.flushAllInputs();
    }
  };

  private handlePointerLockChange = () => {
    this.pointerLocked =
      document.pointerLockElement === this.renderer.domElement;
    this.prevMouseClientX = null;
    this.prevMouseClientY = null;
    if (!this.pointerLocked) {
      this.mouseDownLeft = false;
      this.mouseDownRight = false;
      this.suppressClickUntilRelease = false;
      for (const p of this.players) {
        p.bufferedSemiFire = 0;
      }
    }
    this.emitHud();
  };

  private handleKeyDown = (e: KeyboardEvent) => {
    if ((e.code === 'Escape' || e.code === 'KeyP') && !e.repeat) {
      if (this.phase === 'playing' || this.phase === 'paused') {
        e.preventDefault();
        this.togglePause();
        return;
      }
    }
    this.keys.add(e.code);
    if (
      this.phase === 'playing' &&
      ['Space', 'Tab', 'AltLeft', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(
        e.code
      )
    ) {
      e.preventDefault();
    }
    if ((e.code === 'KeyV' || e.code === 'KeyB') && this.phase === 'playing') {
      if (this.players.length <= 1) {
        if (e.code === 'KeyB') {
          this.forceCoopWideCam = false;
          this.shoulderSide = this.shoulderSide === 'right' ? 'left' : 'right';
          this.showBanner(
            this.shoulderSide === 'right'
              ? 'Camera: Over-Shoulder (Right)'
              : 'Camera: Over-Shoulder (Left)',
            1.0
          );
        } else {
          this.cycleCameraView();
        }
      }
    }
    soundFX.unlock();
  };

  private handleKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };

  private handleMouseMove = (e: MouseEvent) => {
    const dxFallback =
      this.prevMouseClientX !== null ? e.clientX - this.prevMouseClientX : 0;
    const dyFallback =
      this.prevMouseClientY !== null ? e.clientY - this.prevMouseClientY : 0;
    this.prevMouseClientX = e.clientX;
    this.prevMouseClientY = e.clientY;
    this.mouseClientX = e.clientX;
    this.mouseClientY = e.clientY;
    this.mouseInsideCanvas = true;

    if (this.phase === 'playing' && this.isOverShoulderActive()) {
      const baseSens = this.getLocalPlayer()?.isAiming ? 0.0022 : 0.0033;
      const sens = baseSens * this.aimFrictionFactor;
      if (this.pointerLocked) {
        const mx = THREE.MathUtils.clamp(e.movementX, -140, 140);
        const my = THREE.MathUtils.clamp(e.movementY, -140, 140);
        this.camYaw -= mx * sens;
        this.camPitch = THREE.MathUtils.clamp(
          this.camPitch - my * (sens * 0.84),
          MIN_CAM_PITCH,
          MAX_CAM_PITCH
        );
        if (Math.abs(mx) + Math.abs(my) > 0.6) {
          this.manualLookTimer = 0.24;
        }
      } else {
        const mx =
          e.movementX !== 0 || e.movementY !== 0 ? e.movementX : dxFallback;
        const my =
          e.movementX !== 0 || e.movementY !== 0 ? e.movementY : dyFallback;
        if (Math.abs(mx) < 140 && Math.abs(my) < 140) {
          this.camYaw -= mx * (sens * 1.15);
          this.camPitch = THREE.MathUtils.clamp(
            this.camPitch - my * (sens * 0.78),
            MIN_CAM_PITCH,
            MAX_CAM_PITCH
          );
          if (Math.abs(mx) + Math.abs(my) > 0.6) {
            this.manualLookTimer = 0.24;
          }
        }
      }
    }
  };

  private handleWheel = (e: WheelEvent) => {
    if (this.phase === 'playing' && Math.abs(e.deltaY) > 4) {
      this.wheelSwapTrigger = true;
    }
  };

  private handleMouseDown = (e: MouseEvent) => {
    soundFX.unlock();
    if (e.button === 0) {
      if (
        this.phase === 'playing' &&
        this.isOverShoulderActive() &&
        !this.pointerLocked
      ) {
        this.suppressClickUntilRelease = true;
        try {
          this.renderer.domElement.requestPointerLock?.();
        } catch {
          // Pointer lock optional in sandboxed iframes
        }
      }
      this.mouseDownLeft = true;
    }
    if (e.button === 1 && this.phase === 'playing') {
      e.preventDefault();
      this.toggleLockOn();
    }
    if (e.button === 2) this.mouseDownRight = true;
  };

  private handleMouseUp = (e: MouseEvent) => {
    if (e.button === 0) {
      this.mouseDownLeft = false;
      this.suppressClickUntilRelease = false;
      for (const p of this.players) {
        p.bufferedSemiFire = 0;
      }
    }
    if (e.button === 2) this.mouseDownRight = false;
  };

  private handleMouseLeave = () => {
    this.mouseInsideCanvas = false;
    this.prevMouseClientX = null;
    this.prevMouseClientY = null;
    this.mouseDownLeft = false;
    this.mouseDownRight = false;
    this.suppressClickUntilRelease = false;
    for (const p of this.players) {
      p.bufferedSemiFire = 0;
    }
  };

  private handleContextMenu = (e: MouseEvent) => {
    if (this.phase === 'playing') {
      e.preventDefault();
    }
  };

  private bindEvents() {
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('blur', this.handleWindowBlur);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('mousemove', this.handleMouseMove);
    window.addEventListener('mouseup', this.handleMouseUp);
    window.addEventListener('wheel', this.handleWheel, { passive: true });
    document.addEventListener('pointerlockchange', this.handlePointerLockChange);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
    const dom = this.renderer.domElement;
    dom.addEventListener('mousedown', this.handleMouseDown);
    dom.addEventListener('mouseleave', this.handleMouseLeave);
    dom.addEventListener('contextmenu', this.handleContextMenu);
    dom.addEventListener('webglcontextlost', this.handleContextLost);
    dom.addEventListener('webglcontextrestored', this.handleContextRestored);
  }

  public updateSquadConfig(configs: SquadMemberConfig[]) {
    this.squadConfigs = configs;
    if (this.phase === 'menu') {
      this.rebuildMenuShowcase();
      this.emitHud();
    }
  }

  public setShowcaseCharacter(charId: string | null) {
    this.showcaseCharId = charId;
    if (this.phase === 'menu') {
      this.rebuildMenuShowcase();
    }
  }

  private dampAngle(current: number, target: number, lambda: number, dt: number): number {
    let diff = target - current;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    return current + diff * (1 - Math.exp(-lambda * dt));
  }

  private getSharedBasicMat(color: string): THREE.MeshBasicMaterial {
    let mat = this.sharedBasicMats.get(color);
    if (!mat) {
      mat = new THREE.MeshBasicMaterial({ color });
      mat.userData.shared = true;
      this.sharedBasicMats.set(color, mat);
    }
    return mat;
  }

  private getSharedStdMat(
    key: string,
    params: THREE.MeshStandardMaterialParameters
  ): THREE.MeshStandardMaterial {
    let mat = this.sharedStdMats.get(key);
    if (!mat) {
      mat = new THREE.MeshStandardMaterial(params);
      mat.userData.shared = true;
      this.sharedStdMats.set(key, mat);
    }
    return mat;
  }

  private disposeMeshMaterial(mesh: THREE.Mesh) {
    const mat = mesh.material;
    if (Array.isArray(mat)) {
      mat.forEach((m) => {
        if (!m.userData?.shared) m.dispose();
      });
    } else if (mat && !mat.userData?.shared) {
      mat.dispose();
    }
  }

  private disposeObject3D(root: THREE.Object3D) {
    root.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (m.userData?.isComicOutline) return;
      if (m.geometry && !this.sharedGeos.has(m.geometry)) {
        m.geometry.dispose();
      }
      if (m.material) {
        this.disposeMeshMaterial(m);
      }
    });
  }

  private disposeProjectileMesh(obj: THREE.Object3D) {
    if ((obj as THREE.Mesh).isMesh) {
      this.disposeMeshMaterial(obj as THREE.Mesh);
    } else {
      // Composite bio-horror projectile groups use pooled geometries, so dispose only non-shared materials
      obj.traverse((child) => {
        const m = child as THREE.Mesh;
        if (m.material) {
          this.disposeMeshMaterial(m);
        }
      });
    }
  }

  private clearEntities() {
    this.players.forEach((p) => {
      this.scene.remove(p.rig.root);
      this.disposeObject3D(p.rig.root);
    });
    this.players = [];
    this.zombies.forEach((z) => {
      this.scene.remove(z.rig.root);
      this.disposeObject3D(z.rig.root);
    });
    this.zombies = [];
    this.fleshLinks.forEach((fl) => {
      fl.strands.forEach((s) => {
        this.scene.remove(s);
        this.disposeMeshMaterial(s);
      });
    });
    this.fleshLinks = [];
    this.monsterLinkCooldown = 2.4;
    this.corpses.forEach((c) => {
      this.scene.remove(c.rig.root);
      this.disposeObject3D(c.rig.root);
    });
    this.corpses = [];
    this.debris.forEach((d) => {
      this.scene.remove(d.mesh);
      this.disposeMeshMaterial(d.mesh);
    });
    this.debris = [];
    this.decals.forEach((dc) => {
      this.scene.remove(dc.mesh);
      this.disposeMeshMaterial(dc.mesh);
    });
    this.decals = [];
    this.projectiles.forEach((pr) => {
      this.scene.remove(pr.mesh);
      this.disposeProjectileMesh(pr.mesh);
    });
    this.projectiles = [];
    this.vfxRings.forEach((v) => {
      this.scene.remove(v.mesh);
      this.disposeMeshMaterial(v.mesh);
    });
    this.vfxRings = [];
    this.turrets.forEach((t) => {
      this.scene.remove(t.group);
      this.disposeObject3D(t.group);
    });
    this.turrets = [];
    this.hazardZones.forEach((hz) => {
      this.scene.remove(hz.mesh);
      this.disposeMeshMaterial(hz.mesh);
    });
    this.hazardZones = [];
    this.pickups.forEach((pk) => {
      this.scene.remove(pk.mesh);
      this.disposeMeshMaterial(pk.mesh);
    });
    this.pickups = [];
    this.particles.forEach((pt) => {
      this.scene.remove(pt.mesh);
      this.disposeMeshMaterial(pt.mesh);
    });
    this.particles = [];
    this.worldPopups = [];
    this.worldComicPops = [];
    this.hitStopTimer = 0;
    this.comicChromaticPulse = 0;
    this.lockedTargetId = null;
    if (this.showcaseRig) {
      this.scene.remove(this.showcaseRig.root);
      this.disposeObject3D(this.showcaseRig.root);
      this.showcaseRig = null;
    }
  }

  private rebuildMenuShowcase() {
    this.clearEntities();
    const activeMembers = this.squadConfigs.filter((s) => s.active);

    if (this.showcaseCharId) {
      const charDef = CHARACTER_MAP.get(this.showcaseCharId);
      if (charDef) {
        const rig = buildCharacterRig(
          charDef,
          0,
          this.shadowTex,
          this.armorMaps,
          this.skinMaps,
          this.fabricMaps
        );
        rig.root.position.set(0, groundHeightAt(0, 1.5), 1.5);
        this.scene.add(rig.root);
        this.showcaseRig = rig;
      }
    } else {
      const count = activeMembers.length;
      activeMembers.forEach((member, idx) => {
        const charDef = CHARACTER_MAP.get(member.characterId);
        if (!charDef) return;
        const loadout = getRemnantLoadout(charDef);
        const weightSpec = getCharacterWeightSpec(charDef);
        const rig = buildCharacterRig(
          charDef,
          member.slotIndex,
          this.shadowTex,
          this.armorMaps,
          this.skinMaps,
          this.fabricMaps
        );
        const offsetX = (idx - (count - 1) / 2) * 2.5;
        const gy = groundHeightAt(offsetX, 1.2);
        rig.root.position.set(offsetX, gy, 1.2);
        this.scene.add(rig.root);
        this.players.push({
          slotIndex: member.slotIndex,
          char: charDef,
          loadout,
          inputScheme: member.inputScheme,
          autoAim: member.autoAim,
          rig,
          x: offsetX,
          y: gy,
          z: 1.2,
          vx: 0,
          vy: 0,
          vz: 0,
          grounded: true,
          aimAngle: 0,
          hp: charDef.maxHp,
          maxHp: charDef.maxHp,
          stamina: 100,
          maxStamina: 100,
          staminaDelay: 0,
          flasks: 3,
          maxFlasks: 3,
          isGuarding: false,
          isAiming: false,
          isSprinting: false,
          sprintLatched: false,
          activeSlot: 'primary',
          primaryAmmo: loadout.primaryMagSize,
          sidearmAmmo: loadout.sidearm.magSize,
          reloadTimer: 0,
          reloadTotal: 1,
          modCharge: 50,
          downed: false,
          reviveProgress: 0,
          fireCooldown: 0,
          meleeCooldown: 0,
          powerCooldown: 0,
          dashCooldown: 0,
          rollTimer: 0,
          rollTotal: weightSpec.rollDuration,
          backstepTimer: 0,
          backstepTotal: weightSpec.backstepDuration,
          rollRecoveryTimer: 0,
          iFrameTimer: 0,
          evadePopupCooldown: 0,
          rollDirX: 0,
          rollDirZ: 1,
          weightTier: weightSpec.tier,
          weightSpec,
          meleeSwingTimer: 0,
          comboStep: 0,
          invulnTimer: 0,
          walkPhase: 0,
          kills: 0,
          damageDealt: 0,
          muzzleFlashTimer: 0,
          prevSwapPressed: false,
          prevReloadPressed: false,
          prevRelicPressed: false,
          prevModPressed: false,
          prevDodgePressed: false,
          prevJumpPressed: false,
          prevSprintClick: false,
          landingDip: 0,
          leanAngle: 0,
          bodyPitch: 0,
          wasGrounded: true,
          bufferedDodge: 0,
          bufferedJump: 0,
          bufferedMelee: 0,
          prevFirePressed: false,
          bufferedSemiFire: 0,
          weaponRecoil: 0,
          specialMoveTimer: 0,
          specialMoveTotal: 0.48,
          specialMoveStyle: 'slam_charge',
          specialMoveColor: charDef.power.color,
          passiveShotCount: 0,
          passiveKillCount: 0,
          passiveHasteTimer: 0,
          passiveFireBuffTimer: 0,
          passiveReloadBuffTimer: 0,
          passiveSustainedFire: 0,
          passiveMeleeStacks: 0,
          passiveMeleeStackTimer: 0,
          passiveOutOfCombatTimer: 0,
          passiveOverkillReady: true,
          isCrouching: false,
          flashlightOn: true,
          prevCrouchPressed: false,
          prevFlashlightPressed: false,
          prevL1Pressed: false,
          l1HeldTime: 0,
          l1ChordUsed: false,
          isRemote: false,
          remoteDisplayName: undefined,
          remoteTargetX: offsetX,
          remoteTargetY: gy,
          remoteTargetZ: 1.2,
          remoteTargetAim: 0,
        });
      });
    }
  }

  private loadArenaForFloor(floorNum: number) {
    if (this.arena) {
      this.scene.remove(this.arena.group);
      this.arena.dispose();
      this.arena = null;
    }
    const biome = BIOMES[(floorNum - 1) % BIOMES.length];
    this.currentBiome = biome;

    this.scene.background = new THREE.Color(biome.fogColor);
    this.scene.fog = new THREE.FogExp2(biome.fogColor, 0.0115);
    this.skyDome.uniforms.uTop.value.set(biome.skyTop);
    this.skyDome.uniforms.uHorizon.value.set(biome.fogColor);
    this.keyLight.color.set(biome.keyLightColor);
    this.hemiLight.color.set(biome.hemiSkyColor);
    this.hemiLight.groundColor.set(biome.hemiGroundColor);

    if (this.envTex) {
      this.envTex.dispose();
    }
    this.envTex = this.buildAtmosphericIblTexture(biome);
    this.scene.environment = this.envTex;

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.arena = generateProceduralLevel(floorNum, biome, maxAniso);
    this.scene.add(this.arena.group);
  }

  public startNewRun() {
    soundFX.unlock();
    this.clearEntities();
    this.floor = 1;
    this.wave = 1;
    this.runBioCores = 0;
    this.totalKills = 0;
    this.elapsedSeconds = 0;
    this.runBarrelsDetonated = 0;
    this.runFireExplodeKills = 0;
    this.waveTookDamage = false;
    this.eggPrompt = null;
    this.activeRelics = [];
    this.mods = this.defaultMods();
    this.extractionOpen = false;
    this.camYaw = Math.PI;
    this.camPitch = -0.075;
    this.recoilPitch = 0;
    this.lockedTargetId = null;
    this.hitMarker = 'none';
    this.hitMarkerTimer = 0;
    this.phase = 'playing';

    this.loadArenaForFloor(1);
    this.spawnSquadPlayers();
    const p1 = this.players[0];
    if (p1) {
      this.camPos.set(p1.x - 0.78, p1.y + 1.9, p1.z + 2.95);
    }
    this.beginWave(1);
    this.showBanner(`Sector 01 · ${this.currentBiome.name}`, 2.8);
    this.emitHud();
  }

  public returnToMenu() {
    if (document.pointerLockElement === this.renderer.domElement) {
      document.exitPointerLock?.();
    }
    this.flushAllInputs();
    this.phase = 'menu';
    this.eggPrompt = null;
    this.clearEntities();
    this.loadArenaForFloor(1);
    this.rebuildMenuShowcase();
    this.emitHud();
  }

  public selectRelic(relicId: string) {
    if (this.phase !== 'draft') return;
    const relic = RELICS.find((r) => r.id === relicId);
    if (!relic) return;

    const existing = this.activeRelics.find((r) => r.id === relic.id);
    if (existing) existing.count += 1;
    else this.activeRelics.push({ id: relic.id, name: relic.name, count: 1 });

    const a = relic.apply;
    if (a.damageMult) this.mods.damageMult *= a.damageMult;
    if (a.fireRateMult) this.mods.fireRateMult *= a.fireRateMult;
    if (a.moveSpeedMult) this.mods.moveSpeedMult *= a.moveSpeedMult;
    if (a.maxHpBonus) {
      this.mods.maxHpBonus += a.maxHpBonus;
      this.players.forEach((p) => {
        p.maxHp += a.maxHpBonus!;
        p.hp = Math.min(p.maxHp, p.hp + a.maxHpBonus!);
      });
    }
    if (a.critBonus) this.mods.critBonus += a.critBonus;
    if (a.pierceBonus) this.mods.pierceBonus += a.pierceBonus;
    if (a.extraProjectile) this.mods.extraProjectile += a.extraProjectile;
    if (a.cooldownMult) this.mods.cooldownMult *= a.cooldownMult;
    if (a.lifesteal) this.mods.lifesteal += a.lifesteal;
    if (a.dashCooldownMult) this.mods.dashCooldownMult *= a.dashCooldownMult;
    if (a.explosionBonus) this.mods.explosionBonus += a.explosionBonus;
    if (a.pickupRadiusMult) this.mods.pickupRadiusMult *= a.pickupRadiusMult;
    if (a.grantElement && !this.mods.grantedElements.includes(a.grantElement)) {
      this.mods.grantedElements.push(a.grantElement);
    }

    this.advanceToNextFloor();
  }

  private advanceToNextFloor() {
    if (
      this.floor === 1 &&
      this.players.length > 0 &&
      this.players.every((p) => !p.downed && p.hp >= p.maxHp * 0.8)
    ) {
      this.tryUnlock('aria_medic');
    }

    this.floor += 1;
    this.wave = 1;
    this.extractionOpen = false;
    this.lockedTargetId = null;
    this.phase = 'playing';

    if (this.floor >= 2 && this.players.some((p) => !p.downed && p.hp >= 100)) {
      this.tryUnlock('titus_gunner');
    }
    if (this.floor >= 3 && this.elapsedSeconds <= 210) {
      this.tryUnlock('echo_chrono');
    }

    this.zombies.forEach((z) => {
      this.scene.remove(z.rig.root);
      this.disposeObject3D(z.rig.root);
    });
    this.zombies = [];
    this.corpses.forEach((c) => {
      this.scene.remove(c.rig.root);
      this.disposeObject3D(c.rig.root);
    });
    this.corpses = [];
    this.debris.forEach((d) => {
      this.scene.remove(d.mesh);
      this.disposeMeshMaterial(d.mesh);
    });
    this.debris = [];
    this.decals.forEach((dc) => {
      this.scene.remove(dc.mesh);
      this.disposeMeshMaterial(dc.mesh);
    });
    this.decals = [];
    this.projectiles.forEach((pr) => {
      this.scene.remove(pr.mesh);
      this.disposeProjectileMesh(pr.mesh);
    });
    this.projectiles = [];
    this.turrets.forEach((t) => {
      this.scene.remove(t.group);
      this.disposeObject3D(t.group);
    });
    this.turrets = [];
    this.hazardZones.forEach((hz) => {
      this.scene.remove(hz.mesh);
      this.disposeMeshMaterial(hz.mesh);
    });
    this.hazardZones = [];
    this.pickups.forEach((pk) => {
      this.scene.remove(pk.mesh);
      this.disposeMeshMaterial(pk.mesh);
    });
    this.pickups = [];

    this.loadArenaForFloor(this.floor);

    const count = this.players.length;
    this.players.forEach((p, idx) => {
      p.x = (idx - (count - 1) / 2) * 2.2;
      p.z = 2.0;
      p.y = groundHeightAt(p.x, p.z);
      p.vx = 0;
      p.vy = 0;
      p.vz = 0;
      p.grounded = true;
      p.downed = false;
      p.reviveProgress = 0;
      p.stamina = p.maxStamina;
      p.flasks = p.maxFlasks;
      p.primaryAmmo = p.loadout.primaryMagSize;
      p.sidearmAmmo = p.loadout.sidearm.magSize;
      p.reloadTimer = 0;
      p.hp = Math.min(p.maxHp, Math.max(p.hp, p.maxHp * 0.45) + p.maxHp * 0.3);
      p.rig.root.position.set(p.x, p.y, p.z);
      p.rig.bodyGroup.rotation.set(0, this.camYaw, 0);
      p.rig.bodyGroup.position.y = 0;
    });

    this.beginWave(1);
    this.showBanner(`Floor ${this.floor} · ${this.currentBiome.name}`, 2.8);
    soundFX.playWaveClear();
    this.emitHud();
  }

  private spawnSquadPlayers() {
    const active = this.squadConfigs.filter((s) => s.active);
    const count = active.length;
    active.forEach((cfg, idx) => {
      const char = CHARACTER_MAP.get(cfg.characterId);
      if (!char) return;
      const loadout = getRemnantLoadout(char);
      const weightSpec = getCharacterWeightSpec(char);
      const rig = buildCharacterRig(
        char,
        cfg.slotIndex,
        this.shadowTex,
        this.armorMaps,
        this.skinMaps,
        this.fabricMaps
      );
      const x = (idx - (count - 1) / 2) * 2.2;
      const z = 2.0;
      const y = groundHeightAt(x, z);
      rig.root.position.set(x, y, z);
      rig.bodyGroup.rotation.y = this.camYaw;
      this.scene.add(rig.root);

      this.players.push({
        slotIndex: cfg.slotIndex,
        char,
        loadout,
        inputScheme: cfg.inputScheme,
        autoAim: cfg.autoAim,
        rig,
        x,
        y,
        z,
        vx: 0,
        vy: 0,
        vz: 0,
        grounded: true,
        aimAngle: this.camYaw,
        hp: char.maxHp,
        maxHp: char.maxHp,
        stamina: 100,
        maxStamina: 100,
        staminaDelay: 0,
        flasks: 3,
        maxFlasks: 3,
        isGuarding: false,
        isAiming: false,
        isSprinting: false,
        sprintLatched: false,
        activeSlot: 'primary',
        primaryAmmo: loadout.primaryMagSize,
        sidearmAmmo: loadout.sidearm.magSize,
        reloadTimer: 0,
        reloadTotal: 1,
        modCharge: 40,
        downed: false,
        reviveProgress: 0,
        fireCooldown: 0,
        meleeCooldown: 0,
        powerCooldown: 0,
        dashCooldown: 0,
        rollTimer: 0,
        rollTotal: weightSpec.rollDuration,
        backstepTimer: 0,
        backstepTotal: weightSpec.backstepDuration,
        rollRecoveryTimer: 0,
        iFrameTimer: 0,
        evadePopupCooldown: 0,
        rollDirX: 0,
        rollDirZ: -1,
        weightTier: weightSpec.tier,
        weightSpec,
        meleeSwingTimer: 0,
        comboStep: 0,
        invulnTimer: 0,
        walkPhase: 0,
        kills: 0,
        damageDealt: 0,
        muzzleFlashTimer: 0,
        prevSwapPressed: false,
        prevReloadPressed: false,
        prevRelicPressed: false,
        prevModPressed: false,
        prevDodgePressed: false,
        prevJumpPressed: false,
        prevSprintClick: false,
        prevFirePressed: false,
        bufferedSemiFire: 0,
        weaponRecoil: 0,
        landingDip: 0,
        leanAngle: 0,
        bodyPitch: 0,
        wasGrounded: true,
        bufferedDodge: 0,
        bufferedJump: 0,
        bufferedMelee: 0,
        specialMoveTimer: 0,
        specialMoveTotal: 0.48,
        specialMoveStyle: 'nova_burst',
        specialMoveColor: char.visuals.accentColor,
        passiveShotCount: 0,
        passiveKillCount: 0,
        passiveHasteTimer: 0,
        passiveFireBuffTimer: 0,
        passiveReloadBuffTimer: 0,
        passiveSustainedFire: 0,
        passiveMeleeStacks: 0,
        passiveMeleeStackTimer: 0,
        passiveOutOfCombatTimer: 0,
        passiveOverkillReady: char.id === 'omega_sniper',
        isCrouching: false,
        flashlightOn: true,
        prevCrouchPressed: false,
        prevFlashlightPressed: false,
        prevL1Pressed: false,
        l1HeldTime: 0,
        l1ChordUsed: false,
        isRemote: this.coopRole !== 'offline' && cfg.slotIndex !== this.localSlotIndex,
        remoteDisplayName: this.coopMemberNames.get(cfg.slotIndex),
        remoteTargetX: x,
        remoteTargetY: y,
        remoteTargetZ: z,
        remoteTargetAim: this.camYaw,
      });
    });
  }

  private beginWave(waveNum: number) {
    this.wave = waveNum;
    this.waveTookDamage = false;
    const playerFactor = Math.max(1, 0.75 + this.players.length * 0.4);
    this.waveSpawnRemaining = Math.round(
      (7 + this.floor * 4 + waveNum * 4) * playerFactor
    );
    this.spawnTimer = 0.4;

    if (waveNum === this.totalWavesInFloor) {
      this.spawnZombie('boss');
      soundFX.playZombieGrowl(true);
      this.showBanner(`Valkor, Charnel Arch-Fiend Awakens`, 2.6);
    } else {
      soundFX.playZombieGrowl(false);
      this.showBanner(`Wave ${waveNum} / ${this.totalWavesInFloor}`, 1.8);
    }
  }

  private spawnZombie(forcedKind?: ZombieKind) {
    if (!this.arena) return;

    // Spawn slimy monsters inside outer facility wings & service corridors (never inside solid walls!)
    const wingSpawnAnchors: [number, number][] = [
      [0, -24.0], // North Armory
      [-6.5, -24.5],
      [6.5, -24.5],
      [0, 24.0], // South Comms Room
      [-6.5, 24.5],
      [6.5, 24.5],
      [-23.5, 0], // West Med Ward
      [-24.0, -6.5],
      [-24.0, 6.5],
      [23.5, 0], // East Specimen Lab
      [24.0, -6.5],
      [24.0, 6.5],
      [-22.5, -22.5], // Corner service hallways
      [22.5, -22.5],
      [-22.5, 22.5],
      [22.5, 22.5],
    ];

    let sx = 0;
    let sz = -24.0;
    const p1 = this.players[0];
    for (let attempt = 0; attempt < 8; attempt++) {
      const anchor = wingSpawnAnchors[Math.floor(Math.random() * wingSpawnAnchors.length)];
      const candX = anchor[0] + (Math.random() - 0.5) * 3.0;
      const candZ = anchor[1] + (Math.random() - 0.5) * 3.0;
      const farEnough = !p1 || Math.hypot(candX - p1.x, candZ - p1.z) > 10.5;
      if (farEnough && !this.hitsBlockingObstacle(candX, candZ, 1.0)) {
        sx = candX;
        sz = candZ;
        break;
      }
    }

    let kind: ZombieKind = forcedKind ?? 'shambler';
    if (!forcedKind) {
      const r = Math.random();
      if (r < 0.25 + this.floor * 0.03) kind = 'runner';
      else if (r < 0.42 + this.floor * 0.03) kind = 'spitter';
      else if (r < 0.52 + this.floor * 0.03) kind = 'brute';
    }

    const scaleMult = 1 + (this.floor - 1) * 0.34;
    let baseHp = 52;
    let speed = 3.2;
    let damage = 18;
    let radius = 0.55;
    let coreDrop = 2;

    if (kind === 'runner') {
      baseHp = 36;
      speed = 6.0;
      damage = 15;
      radius = 0.5;
      coreDrop = 2;
    } else if (kind === 'brute') {
      baseHp = 190;
      speed = 2.65;
      damage = 30;
      radius = 0.9;
      coreDrop = 5;
    } else if (kind === 'spitter') {
      baseHp = 58;
      speed = 3.4;
      damage = 18;
      radius = 0.58;
      coreDrop = 3;
    } else if (kind === 'boss') {
      baseHp = 580;
      speed = 3.15;
      damage = 38;
      radius = 1.28;
      coreDrop = 16;
    }

    const sy = groundHeightAt(sx, sz);
    const rig = buildZombieRig(kind, this.shadowTex, this.fleshMaps);
    rig.root.position.set(sx, sy, sz);
    this.scene.add(rig.root);

    const maxHp = Math.round(baseHp * scaleMult);
    const baseScale = rig.torso.scale.x;
    this.zombies.push({
      id: this.nextZombieId++,
      kind,
      rig,
      x: sx,
      y: sy,
      z: sz,
      vx: 0,
      vy: 0,
      vz: 0,
      hp: maxHp,
      maxHp,
      speed: speed + Math.min(1.6, (this.floor - 1) * 0.18),
      damage: Math.round(damage * (1 + (this.floor - 1) * 0.15)),
      radius,
      baseScale,
      fusionCount: 1,
      linkPartnerId: null,
      linkProgress: 0,
      linkCooldown: kind === 'boss' ? 999 : 2.2 + Math.random() * 3.2,
      attackCooldown: 0,
      aiState: 'chase',
      aiTimer: 0,
      staggerTimer: 0,
      hitFlashTimer: 0,
      weakspotFlashTimer: 0,
      slowTimer: 0,
      burnTimer: 0,
      burnDps: 0,
      poisonTimer: 0,
      poisonDps: 0,
      walkPhase: Math.random() * Math.PI * 2,
      flankSign: Math.random() < 0.5 ? -1 : 1,
      steerAngle: 0,
      slamCooldown: 3.0 + Math.random() * 2.5,
      pendingAttack: 'melee',
      scoreValue: coreDrop * 25,
      coreDrop,
      slimeDropTimer: 0.6 + Math.random() * 1.4,
      headTwitchTimer: 0.4 + Math.random() * 1.6,
      headTwitchTargetZ: (Math.random() - 0.5) * 0.45,
      doorBangCooldown: 0,
      horrorState: 'stalk',
      horrorTimer: 0,
      horrorTotal: 0.45,
      pounceCooldown: 1.6 + Math.random() * 2.2,
      bioVolleyCooldown: 2.2 + Math.random() * 2.0,
      hasDealtStrikeHit: false,
      bleedStacks: 0,
      bleedTimer: 0,
      corrosiveTimer: 0,
      frostStacks: 0,
      frostTimer: 0,
      shockTimer: 0,
      elemDotTick: 0,
    });
  }

  private showBanner(text: string, duration = 2.2) {
    this.bannerText = text;
    this.bannerTimer = duration;
  }

  private toggleLockOn() {
    const p1 = this.getLocalPlayer();
    if (!p1 || this.zombies.length === 0) {
      this.lockedTargetId = null;
      return;
    }
    if (this.lockedTargetId !== null) {
      this.lockedTargetId = null;
      return;
    }

    const fwdX = Math.sin(this.camYaw);
    const fwdZ = Math.cos(this.camYaw);
    let bestId: number | null = null;
    let bestScore = Infinity;

    for (const z of this.zombies) {
      const dx = z.x - p1.x;
      const dz = z.z - p1.z;
      const d = Math.hypot(dx, dz);
      if (d > 30) continue;
      const dot = (dx * fwdX + dz * fwdZ) / Math.max(0.01, d);
      const score = d - dot * 10;
      if (score < bestScore) {
        bestScore = score;
        bestId = z.id;
      }
    }
    this.lockedTargetId = bestId;
  }

  private startLoop() {
    const tick = () => {
      if (this.disposed) return;
      const now = performance.now();
      const dt = Math.min((now - this.lastTime) / 1000, 0.05);
      this.lastTime = now;

      this.update(dt, now / 1000);
      if (this.composer && !this.isSoftwareGl) {
        this.composer.render();
      } else {
        this.renderer.render(this.scene, this.camera);
      }

      if (this.isSoftwareGl) {
        this.afterDraw(tick);
      } else {
        this.frameId = requestAnimationFrame(tick);
      }
    };
    this.frameId = requestAnimationFrame(tick);
  }

  private afterDraw(cb: () => void) {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || !gl.fenceSync) {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) return;
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private pollGamepadMenuActions(gamepads: (Gamepad | null)[]) {
    const pausePadNow = this.isStandardPauseButtonPressed(gamepads);
    const gp = this.getPrimaryGamepad(gamepads);
    if (!gp) {
      if (this.lastTriggerTelemetry.connected) {
        this.lastTriggerTelemetry = {
          connected: false,
          padName: 'No controller detected',
          l2Value: 0,
          r2Value: 0,
          l2Active: false,
          r2Active: false,
          pauseActive: false,
          mapping: 'none',
        };
        if (this.phase === 'paused') this.emitHud();
      }
      this.prevPausePad = pausePadNow;
      return;
    }

    // Keep live L2/R2 + Pause button telemetry responsive inside Pause -> Controls
    this.readGamepadTriggers(gp);
    this.lastTriggerTelemetry.pauseActive = pausePadNow;
    if (this.phase === 'paused') {
      this.pausedTelemetryTick += 1;
      if (this.pausedTelemetryTick % 3 === 0) {
        this.emitHud();
      }
    }

    if (this.phase === 'paused') {
      if (pausePadNow && !this.prevPausePad && this.pauseToggleCooldown <= 0) {
        this.prevPausePad = true;
        this.setPaused(false);
        return;
      }
    }

    this.prevPausePad = pausePadNow;
    this.prevGamepadButtons[0] = gp.buttons.map((b) => b.pressed);
  }

  private triggerHitStop(duration: number, chromaticBoost = 0.011) {
    if (this.hitStopCooldown > 0) return;
    this.hitStopTimer = Math.max(this.hitStopTimer, duration);
    this.hitStopCooldown = Math.max(duration + 0.16, 0.22);
    this.comicChromaticPulse = Math.max(this.comicChromaticPulse, chromaticBoost);
  }

  private update(dt: number, elapsed: number) {
    this.skyDome.uniforms.uTime.value = elapsed;
    this.skyDome.mesh.position.copy(this.camera.position);
    if (this.pauseToggleCooldown > 0) {
      this.pauseToggleCooldown = Math.max(0, this.pauseToggleCooldown - dt);
    }
    if (this.hitStopCooldown > 0) {
      this.hitStopCooldown = Math.max(0, this.hitStopCooldown - dt);
    }
    if (this.comicPopCooldown > 0) {
      this.comicPopCooldown = Math.max(0, this.comicPopCooldown - dt);
    }
    if (this.comicChromaticPulse > 0) {
      this.comicChromaticPulse = Math.max(0, this.comicChromaticPulse - dt * 0.045);
    }

    if (this.gradePass) {
      this.gradePass.uniforms['uTime'].value = elapsed;
      const p1 = this.getLocalPlayer();
      const isDodging = Boolean(p1 && (p1.rollTimer > 0 || p1.backstepTimer > 0));
      const isSpecialing = Boolean(p1 && p1.specialMoveTimer > 0);
      const targetBlur = isDodging ? 0.98 : isSpecialing ? 0.68 : p1?.isSprinting ? 0.38 : 0.0;
      this.gradePass.uniforms['uMotionBlur'].value = THREE.MathUtils.damp(
        this.gradePass.uniforms['uMotionBlur'].value,
        targetBlur,
        14,
        dt
      );
      const hpRatio = p1 ? p1.hp / Math.max(1, p1.maxHp) : 1;
      const targetStress =
        p1?.downed ? 0.95 : hpRatio < 0.45 ? Math.min(0.85, (0.45 - hpRatio) * 1.9) : 0;
      this.gradePass.uniforms['uDamageStress'].value = THREE.MathUtils.damp(
        this.gradePass.uniforms['uDamageStress'].value,
        targetStress,
        8,
        dt
      );
      const targetHitFlash = this.hitStopTimer > 0 ? 1.0 : 0.0;
      this.gradePass.uniforms['uHitStopFlash'].value = THREE.MathUtils.damp(
        this.gradePass.uniforms['uHitStopFlash'].value,
        targetHitFlash,
        28,
        dt
      );
    }

    // Drift ambient ash/spores
    const ashAttr = this.ashPoints.geometry.attributes.position as THREE.BufferAttribute;
    const ashArr = ashAttr.array as Float32Array;
    for (let i = 0; i < ashArr.length; i += 3) {
      ashArr[i] += Math.sin(elapsed * 0.7 + i) * 0.45 * dt;
      ashArr[i + 1] -= 0.42 * dt;
      if (ashArr[i + 1] < 0.1) ashArr[i + 1] = 8.5;
    }
    ashAttr.needsUpdate = true;

    if (this.arena) {
      this.arena.worldStoneCrystal.rotation.y += dt * 1.1;
      this.arena.worldStoneCrystal.position.y = 1.85 + Math.sin(elapsed * 2.4) * 0.14;
      this.arena.worldStoneLight.intensity = 7.0 + Math.sin(elapsed * 4.5) * 1.4;
      this.arena.portalRing.rotation.z += dt * (this.extractionOpen ? 2.6 : 0.35);
    }

    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0) this.bannerText = null;
    }
    if (this.worldStoneCooldown > 0) {
      this.worldStoneCooldown -= dt;
    }
    if (this.hitMarkerTimer > 0) {
      this.hitMarkerTimer -= dt;
      if (this.hitMarkerTimer <= 0) this.hitMarker = 'none';
    }

    if (this.muzzleLight.intensity > 0) {
      this.muzzleLight.intensity = Math.max(0, this.muzzleLight.intensity - dt * 30);
    }

    const gamepads = navigator.getGamepads ? navigator.getGamepads() : [];

    if (this.phase === 'menu') {
      this.flashlight.intensity = 0;
      this.flashlight.castShadow = false;
      this.flashlightCone.visible = false;
      this.lanternLight.intensity = 0;
      this.keyLight.position.set(18, 28, 14);
      this.keyLight.target.position.set(0, 0, 1.2);
      this.keyLight.target.updateMatrixWorld();
      const angle = elapsed * 0.35;
      const targetCamX = this.showcaseRig
        ? Math.sin(angle) * 4.8
        : Math.sin(angle * 0.5) * 3.5;
      const targetCamZ = this.showcaseRig ? 4.4 + Math.cos(angle) * 1.1 : 11.2;
      const targetCamY = this.showcaseRig ? 1.95 : 4.8;
      const lookZ = this.showcaseRig ? 1.5 : 1.2;
      const lookY = this.showcaseRig ? 1.18 : 1.0;

      this.camPos.x = THREE.MathUtils.damp(this.camPos.x, targetCamX, 4, dt);
      this.camPos.y = THREE.MathUtils.damp(this.camPos.y, targetCamY, 4, dt);
      this.camPos.z = THREE.MathUtils.damp(this.camPos.z, targetCamZ, 4, dt);
      this.camTarget.set(0, lookY, lookZ);
      this.camera.position.copy(this.camPos);
      this.camera.lookAt(this.camTarget);

      if (this.showcaseRig) {
        this.showcaseRig.bodyGroup.rotation.y = Math.sin(elapsed * 0.65) * 0.28;
        this.showcaseRig.torsoGroup.position.y = 0.08 + Math.sin(elapsed * 2.2) * 0.012;
        this.showcaseRig.headGroup.rotation.y = Math.sin(elapsed * 0.9) * 0.12;
      }
      this.players.forEach((p, i) => {
        p.rig.torsoGroup.position.y = 0.08 + Math.sin(elapsed * 2.1 + i) * 0.012;
      });
      return;
    }

    if (this.phase === 'paused') {
      this.pollGamepadMenuActions(gamepads);
      return;
    }

    if (this.phase !== 'playing') {
      this.pollGamepadMenuActions(gamepads);
      this.updateVfxAndParticles(dt);
      this.updateRigidPhysics(dt);
      return;
    }

    // Standard Controller Pause Button (Start / Options / Menu / +) toggles Pause cleanly across all pads
    const gpCam = this.getPrimaryGamepad(gamepads);
    const pausePadNow = this.isStandardPauseButtonPressed(gamepads);
    if (pausePadNow && !this.prevPausePad && this.pauseToggleCooldown <= 0) {
      this.prevPausePad = true;
      this.prevGamepadButtons[0] = gpCam ? gpCam.buttons.map((b) => b.pressed) : [];
      this.setPaused(true);
      return;
    }
    this.prevPausePad = pausePadNow;

    // Spider-Verse Hit-Stop Freeze Frame: punch camera shake & comic chromatic shift while combat momentarily freezes!
    if (this.hitStopTimer > 0) {
      this.hitStopTimer = Math.max(0, this.hitStopTimer - dt);
      if (this.isOverShoulderActive()) {
        this.updateOtsCameraLook(dt, gamepads);
        this.updateOverShoulderCamera(dt);
      } else {
        this.updateCoopCamera(dt);
      }
      this.updateWorldPopups(dt);
      this.emitHud();
      return;
    }

    this.elapsedSeconds += dt;
    if (this.horrorBloodFlash > 0) {
      this.horrorBloodFlash = Math.max(0, this.horrorBloodFlash - dt * 1.45);
    }
    if (this.horrorBlackout > 0) {
      this.horrorBlackout = Math.max(0, this.horrorBlackout - dt);
    }

    const isPeerClient = this.coopRole === 'peer';

    // 1. Wave Spawning (Host or Offline Solo/Local Co-op only)
    if (!isPeerClient) {
      if (this.waveSpawnRemaining > 0) {
        this.spawnTimer -= dt;
        if (this.spawnTimer <= 0 && this.zombies.length < 44) {
          this.spawnZombie();
          this.waveSpawnRemaining -= 1;
          this.spawnTimer = Math.max(0.32, 0.98 - this.floor * 0.08);
        }
      } else if (this.zombies.length === 0 && !this.extractionOpen) {
        if (!this.waveTookDamage) {
          this.tryUnlock('nyx_reaper');
        }
        if (this.wave < this.totalWavesInFloor) {
          this.beginWave(this.wave + 1);
        } else {
          this.extractionOpen = true;
          this.showBanner('Sector Cleared · Enter Extraction Gate', 4.0);
          soundFX.playWaveClear();
          if (this.arena) {
            this.arena.portalBeacon.intensity = 6;
            const ringMat = this.arena.portalRing.material as THREE.MeshStandardMaterial;
            ringMat.color.set('#10b981');
            ringMat.emissive.set('#10b981');
            ringMat.emissiveIntensity = 2.4;
          }
        }
      }
    }

    // 2. Controller Camera View Button (D-Pad Down or Touchpad — kept separate from center Pause/Select buttons) + Shoulder Swap (D-Right)
    const camViewBtnNow = Boolean(
      gpCam?.buttons[13]?.pressed || gpCam?.buttons[17]?.pressed
    );
    if (camViewBtnNow && !this.prevCameraViewPad) {
      this.cycleCameraView();
    }
    this.prevCameraViewPad = camViewBtnNow;

    const shoulderPadNow = Boolean(gpCam?.buttons[15]?.pressed);
    if (shoulderPadNow && !this.prevShoulderPad && this.isOverShoulderActive()) {
      this.forceCoopWideCam = false;
      this.shoulderSide = this.shoulderSide === 'right' ? 'left' : 'right';
      this.showBanner(
        this.shoulderSide === 'right'
          ? 'Camera: Over-Shoulder (Right)'
          : 'Camera: Over-Shoulder (Left)',
        1.0
      );
    }
    this.prevShoulderPad = shoulderPadNow;

    // 3. OTS Camera Steering (Lock-on / Controller R-Stick)
    if (this.isOverShoulderActive()) {
      this.updateOtsCameraLook(dt, gamepads);
    }

    // 3. Update Players (remote co-op peers smoothly interpolate; local players run full input)
    let livingCount = 0;
    for (const p of this.players) {
      if (!p.downed) livingCount++;
      if (p.isRemote) {
        this.updateRemotePlayerVisual(p, dt, elapsed);
      } else {
        this.updatePlayer(p, dt, elapsed, gamepads);
      }
    }

    // 4. Update Easter Egg Props & World Stone
    this.updateEasterEggsAndWorldStone(dt, elapsed);

    if (!isPeerClient && this.players.length > 0 && livingCount === 0) {
      if (document.pointerLockElement === this.renderer.domElement) {
        document.exitPointerLock?.();
      }
      this.flushAllInputs();
      this.phase = 'gameover';
      this.callbacks.onRunEnd(this.runBioCores, this.floor, this.totalKills);
      this.emitHud();
      return;
    }

    if (!isPeerClient && this.extractionOpen && this.arena) {
      const portal = this.arena.portalPos;
      const anyAtPortal = this.players.some(
        (p) => !p.downed && Math.hypot(p.x - portal.x, p.z - portal.z) < 2.6
      );
      if (anyAtPortal) {
        if (document.pointerLockElement === this.renderer.domElement) {
          document.exitPointerLock?.();
        }
        this.openRelicDraft();
        return;
      }
    }

    if (!isPeerClient) {
      this.updateTurrets(dt);
      this.updateHazardZones(dt);
      this.updateZombies(dt, elapsed);
      this.updateProjectiles(dt);
      this.updatePickups(dt, elapsed);
    } else {
      this.updatePeerInterpolatedZombies(dt, elapsed);
      this.updateProjectiles(dt);
    }
    this.updateVfxAndParticles(dt);
    this.updateRigidPhysics(dt);
    this.updateWorldPopups(dt);

    // 20 Hz Real-Time Online Co-op State Synchronization
    if (this.coopRole !== 'offline') {
      this.coopSyncTimer += dt;
      if (this.coopSyncTimer >= 0.05) {
        this.coopSyncTimer = 0;
        this.broadcastCoopFrame();
      }
    }

    // Crosshair bloom recovery (tightens further while crouched or aiming)
    const pLead = this.getLocalPlayer();
    const targetSpread = pLead?.isAiming
      ? pLead.isCrouching
        ? 4.5
        : 6
      : pLead?.isSprinting
        ? 22
        : pLead?.isCrouching
          ? 8.5
          : 12;
    this.crosshairSpread = THREE.MathUtils.damp(this.crosshairSpread, targetSpread, 14, dt);

    if (this.isOverShoulderActive()) {
      this.updateOverShoulderCamera(dt);
    } else {
      this.updateCoopCamera(dt);
    }

    this.hudSyncTimer += dt;
    if (this.hudSyncTimer >= 0.045) {
      this.hudSyncTimer = 0;
      this.emitHud();
    }
  }

  private findAimAssistTarget(
    p: ActivePlayer,
    maxConeRad: number,
    maxRange: number
  ): {
    zombie: ActiveZombie;
    desiredYaw: number;
    desiredPitch: number;
    angularDist: number;
    dist: number;
  } | null {
    if (this.zombies.length === 0) return null;
    const refX = this.camPos.x;
    const refY = this.camPos.y;
    const refZ = this.camPos.z;
    const cosP = Math.cos(this.camPitch);
    const lookX = Math.sin(this.camYaw) * cosP;
    const lookY = Math.sin(this.camPitch);
    const lookZ = Math.cos(this.camYaw) * cosP;

    let best: {
      zombie: ActiveZombie;
      desiredYaw: number;
      desiredPitch: number;
      angularDist: number;
      dist: number;
    } | null = null;
    let bestScore = Infinity;

    for (const z of this.zombies) {
      const zCenterH = z.kind === 'boss' ? 1.85 : z.kind === 'brute' ? 1.32 : 0.96;
      const playerDist = Math.hypot(z.x - p.x, z.z - p.z);
      if (playerDist > maxRange || playerDist < 0.4) continue;

      const tx = z.x - refX;
      const ty = z.y + zCenterH - refY;
      const tz = z.z - refZ;
      const tLen = Math.hypot(tx, ty, tz);
      if (tLen < 0.01) continue;

      const dot = THREE.MathUtils.clamp(
        (tx * lookX + ty * lookY + tz * lookZ) / tLen,
        -1,
        1
      );
      const ang = Math.acos(dot);
      if (ang > maxConeRad) continue;

      const score = ang + playerDist * 0.0025;
      if (score < bestScore) {
        bestScore = score;
        const horizLen = Math.hypot(tx, tz) || 0.01;
        best = {
          zombie: z,
          desiredYaw: Math.atan2(tx, tz),
          desiredPitch: THREE.MathUtils.clamp(
            Math.atan2(ty, horizLen),
            MIN_CAM_PITCH + 0.04,
            MAX_CAM_PITCH - 0.04
          ),
          angularDist: ang,
          dist: playerDist,
        };
      }
    }
    return best;
  }

  private updateOtsCameraLook(dt: number, gamepads: (Gamepad | null)[]) {
    if (this.manualLookTimer > 0) {
      this.manualLookTimer = Math.max(0, this.manualLookTimer - dt);
    }

    const gp0 = this.getPrimaryGamepad(gamepads);
    const lockKeyNow =
      this.keys.has('Tab') || Boolean(gp0?.buttons[11]?.pressed);
    if (lockKeyNow && !this.prevLockKey) {
      this.toggleLockOn();
    }
    this.prevLockKey = lockKeyNow;

    const p1 = this.getLocalPlayer();
    const assist =
      this.lockedTargetId === null && p1 && !p1.downed
        ? this.findAimAssistTarget(p1, p1.isAiming ? 0.28 : 0.22, 28)
        : null;

    // Gentle reticle friction slowdown when crosshair is near an enemy
    if (assist && assist.angularDist < 0.16) {
      const t = assist.angularDist / 0.16;
      const minScale = p1?.isAiming ? 0.58 : 0.76;
      this.aimFrictionFactor = minScale + (1 - minScale) * t;
    } else {
      this.aimFrictionFactor = 1.0;
    }

    // Keyboard look (Horizontal + Vertical)
    if (this.keys.has('ArrowLeft') || this.keys.has('KeyJ')) {
      this.camYaw += 2.35 * this.aimFrictionFactor * dt;
      this.manualLookTimer = 0.2;
    }
    if (this.keys.has('ArrowRight') || this.keys.has('KeyL')) {
      this.camYaw -= 2.35 * this.aimFrictionFactor * dt;
      this.manualLookTimer = 0.2;
    }
    if (this.keys.has('ArrowUp') || this.keys.has('KeyI')) {
      this.camPitch = THREE.MathUtils.clamp(
        this.camPitch + 1.95 * this.aimFrictionFactor * dt,
        MIN_CAM_PITCH,
        MAX_CAM_PITCH
      );
      this.manualLookTimer = 0.2;
    }
    if (this.keys.has('ArrowDown') || this.keys.has('KeyK')) {
      this.camPitch = THREE.MathUtils.clamp(
        this.camPitch - 1.95 * this.aimFrictionFactor * dt,
        MIN_CAM_PITCH,
        MAX_CAM_PITCH
      );
      this.manualLookTimer = 0.2;
    }

    let padLookMag = 0;
    let padVertActive = false;
    if (gp0) {
      // Always allow free 360-degree + full vertical Right-Stick look without holding L2
      const { rx, ry } = this.readGamepadRightStick(gp0);
      const deadzone = 0.11;
      const rawMag = Math.hypot(rx, ry);
      padLookMag = rawMag;
      if (rawMag > deadzone) {
        const clamped = Math.min(1, (rawMag - deadzone) / (1 - deadzone));
        const responseScale = (clamped * (0.42 + 0.58 * clamped)) / rawMag;
        const sens = (p1?.isAiming ? 2.25 : 3.8) * this.aimFrictionFactor;
        this.camYaw -= rx * responseScale * sens * dt;
        this.camPitch = THREE.MathUtils.clamp(
          this.camPitch - ry * responseScale * (sens * 0.76) * dt,
          MIN_CAM_PITCH,
          MAX_CAM_PITCH
        );
        this.manualLookTimer = 0.24;
        if (Math.abs(ry) > 0.16) padVertActive = true;
        // Strong manual stick turn breaks lock-on so camera always obeys the player
        if (rawMag > 0.8 && this.lockedTargetId !== null) {
          this.lockedTargetId = null;
        }
      }
    }

    // Unlocked cursor viewport edge-panning (Horizontal AND Vertical so up/down never freezes at window edge)
    if (!this.pointerLocked && this.mouseInsideCanvas) {
      const w = this.container.clientWidth || window.innerWidth;
      const h = this.container.clientHeight || window.innerHeight;
      const normX = this.mouseClientX / Math.max(1, w);
      const normY = this.mouseClientY / Math.max(1, h);
      if (normX < 0.07) {
        this.camYaw += (0.07 - normX) * 4.8 * this.aimFrictionFactor * dt;
        this.manualLookTimer = 0.2;
      } else if (normX > 0.93) {
        this.camYaw -= (normX - 0.93) * 4.8 * this.aimFrictionFactor * dt;
        this.manualLookTimer = 0.2;
      }
      if (normY < 0.08) {
        this.camPitch = THREE.MathUtils.clamp(
          this.camPitch + (0.08 - normY) * 4.2 * this.aimFrictionFactor * dt,
          MIN_CAM_PITCH,
          MAX_CAM_PITCH
        );
        this.manualLookTimer = 0.2;
      } else if (normY > 0.92) {
        this.camPitch = THREE.MathUtils.clamp(
          this.camPitch - (normY - 0.92) * 4.2 * this.aimFrictionFactor * dt,
          MIN_CAM_PITCH,
          MAX_CAM_PITCH
        );
        this.manualLookTimer = 0.2;
      }
    }

    if (this.lockedTargetId !== null && p1 && !p1.downed) {
      const target = this.zombies.find((z) => z.id === this.lockedTargetId);
      if (!target || Math.hypot(target.x - p1.x, target.z - p1.z) > 32) {
        this.lockedTargetId = null;
      } else {
        const zCenterH = target.kind === 'boss' ? 1.85 : target.kind === 'brute' ? 1.32 : 0.96;
        const tx = target.x - this.camPos.x;
        const ty = target.y + zCenterH - this.camPos.y;
        const tz = target.z - this.camPos.z;
        const horizLen = Math.hypot(tx, tz) || 0.01;
        const desiredYaw = Math.atan2(tx, tz);
        const desiredPitch = THREE.MathUtils.clamp(
          Math.atan2(ty, horizLen),
          MIN_CAM_PITCH,
          MAX_CAM_PITCH
        );
        this.camYaw = this.dampAngle(this.camYaw, desiredYaw, 11, dt);
        this.camPitch = THREE.MathUtils.damp(this.camPitch, desiredPitch, 8, dt);
      }
    } else if (assist && p1 && !p1.downed) {
      // Subtle Remnant-style Aim Assist that yields smoothly whenever the player manually pitches/steers
      const isActivelyEngaging =
        p1.isAiming ||
        Math.hypot(p1.vx, p1.vz) > 0.8 ||
        padLookMag > 0.14 ||
        this.mouseDownLeft;
      if (isActivelyEngaging) {
        const coneMax = p1.isAiming ? 0.28 : 0.22;
        const proximity = Math.max(0, 1 - assist.angularDist / coneMax);
        const manualYawYield = this.manualLookTimer > 0 ? 0.28 : 1.0;
        const manualPitchYield =
          padVertActive || this.manualLookTimer > 0 ? 0.06 : 0.45;
        const magnetStrength =
          (p1.isAiming ? 3.8 : 1.9) * proximity * manualYawYield;
        if (magnetStrength > 0.04) {
          this.camYaw = this.dampAngle(this.camYaw, assist.desiredYaw, magnetStrength, dt);
          const pitchPull =
            (p1.isAiming ? 3.2 : 1.6) * proximity * manualPitchYield;
          if (pitchPull > 0.04) {
            this.camPitch = THREE.MathUtils.clamp(
              THREE.MathUtils.damp(
                this.camPitch,
                assist.desiredPitch,
                pitchPull,
                dt
              ),
              MIN_CAM_PITCH,
              MAX_CAM_PITCH
            );
          }
        }
      }
    }
  }

  private updateOverShoulderCamera(dt: number) {
    const p = this.getLocalPlayer();
    if (!p) return;

    const isPrecisionSniper =
      p.activeSlot === 'primary' &&
      (p.char.weapon.gunVisual === 'm24_bolt' ||
        p.char.weapon.gunVisual === 'svd_dragunov' ||
        p.char.weapon.gunVisual === 'barrett_m82');
    this.specialFovPunch = THREE.MathUtils.damp(this.specialFovPunch, 0, 10, dt);
    const aimFov = isPrecisionSniper ? 24 : 32;
    const horizSpeed = Math.hypot(p.vx, p.vz);
    const speedFovBoost = p.isSprinting ? 7.5 : Math.min(2.8, horizSpeed * 0.28);
    const targetFov = (p.isAiming ? aimFov : 54.5 + speedFovBoost) + this.specialFovPunch;
    if (Math.abs(this.currentFov - targetFov) > 0.05) {
      this.currentFov = THREE.MathUtils.damp(this.currentFov, targetFov, 14, dt);
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }

    // Spring-recover gun recoil so camera stays lined up with enemies instead of drifting up
    this.recoilPitch = THREE.MathUtils.damp(this.recoilPitch, 0, 12, dt);
    const effectivePitch = THREE.MathUtils.clamp(
      this.camPitch + this.recoilPitch,
      MIN_CAM_PITCH - 0.04,
      MAX_CAM_PITCH + 0.06
    );

    const cosPitch = Math.cos(effectivePitch);
    const fwdX = Math.sin(this.camYaw) * cosPitch;
    const fwdY = Math.sin(effectivePitch);
    const fwdZ = Math.cos(this.camYaw) * cosPitch;

    const rgtX = -Math.cos(this.camYaw);
    const rgtZ = Math.sin(this.camYaw);

    const shoulderSign = this.shoulderSide === 'right' ? 1 : -1;
    const targetShoulderOffset = shoulderSign * (p.isAiming ? 0.54 : 0.74);
    this.currentShoulderOffset = THREE.MathUtils.damp(
      this.currentShoulderOffset,
      targetShoulderOffset,
      12,
      dt
    );

    const crouchDrop = p.isCrouching && p.rollTimer <= 0 ? 0.34 : 0;
    const pivotX = p.x + rgtX * this.currentShoulderOffset;
    const pivotY = p.y + (p.isAiming ? 1.48 : 1.54) - crouchDrop - p.landingDip * 0.35;
    const pivotZ = p.z + rgtZ * this.currentShoulderOffset;

    const desiredDist = p.isAiming ? 1.55 : p.isSprinting ? 3.15 : 2.85;
    let safeDist = desiredDist;

    const steps = 8;
    for (let s = 1; s <= steps; s++) {
      const d = (s / steps) * desiredDist;
      const sx = pivotX - fwdX * d;
      const sz = pivotZ - fwdZ * d;
      if (this.arena) {
        const limit = this.arena.arenaHalfSize + 0.6;
        if (Math.abs(sx) > limit || Math.abs(sz) > limit || this.hitsTallObstacle(sx, sz)) {
          safeDist = Math.max(0.95, ((s - 1) / steps) * desiredDist);
          break;
        }
      }
    }

    // Terrain-aware boom shortening when pitching steeply upward so the true look angle never flattens or locks
    if (fwdY > 0.06) {
      const probeX = pivotX - fwdX * safeDist;
      const probeZ = pivotZ - fwdZ * safeDist;
      const minClearY = groundHeightAt(probeX, probeZ) + 0.42;
      const maxVertDist = (pivotY - minClearY) / fwdY;
      if (maxVertDist < safeDist) {
        safeDist = Math.max(0.78, maxVertDist);
      }
    }

    this.currentCamBoomDist = THREE.MathUtils.damp(
      this.currentCamBoomDist,
      safeDist,
      16,
      dt
    );

    const desiredCamX = pivotX - fwdX * this.currentCamBoomDist;
    const desiredCamZ = pivotZ - fwdZ * this.currentCamBoomDist;
    const minTerrainY = groundHeightAt(desiredCamX, desiredCamZ) + 0.36;
    const desiredCamY = Math.max(minTerrainY, pivotY - fwdY * this.currentCamBoomDist);

    this.camPos.x = THREE.MathUtils.damp(this.camPos.x, desiredCamX, 20, dt);
    this.camPos.y = THREE.MathUtils.damp(this.camPos.y, desiredCamY, 20, dt);
    this.camPos.z = THREE.MathUtils.damp(this.camPos.z, desiredCamZ, 20, dt);

    if (this.gradePass) {
      const hitAberration = Math.min(
        0.016,
        0.0018 +
          this.comicChromaticPulse +
          this.cameraShake * 0.018 +
          this.horrorBloodFlash * 0.0055
      );
      this.gradePass.uniforms['uAberration'].value = hitAberration;
    }

    if (this.cameraShake > 0) {
      this.cameraShake = Math.max(0, this.cameraShake - dt * 1.4);
      _v3C.set(
        (Math.random() - 0.5) * this.cameraShake,
        (Math.random() - 0.5) * this.cameraShake,
        (Math.random() - 0.5) * this.cameraShake
      );
      this.camera.position.copy(this.camPos).add(_v3C);
    } else {
      this.camera.position.copy(this.camPos);
    }

    this.camTarget.set(
      pivotX + fwdX * 26,
      pivotY + fwdY * 26,
      pivotZ + fwdZ * 26
    );
    this.camera.lookAt(this.camTarget);

    // Keep keyLight shadow frustum centered around player for crisp UE5-caliber shadows
    this.keyLight.position.set(p.x + 18, p.y + 28, p.z + 14);
    this.keyLight.target.position.set(p.x, p.y, p.z);
    this.keyLight.target.updateMatrixWorld();

    // Shoulder tactical flashlight (D-Pad Up toggle + terrifying horror hit blackout flicker)
    const blackoutFlicker =
      this.horrorBlackout > 0
        ? Math.sin(this.elapsedSeconds * 68) > 0.25
          ? 0.08
          : 0.35
        : 1.0;
    const beamActive = p.flashlightOn && blackoutFlicker > 0.12;
    this.flashlight.castShadow = !this.isSoftwareGl && p.flashlightOn;
    this.flashlight.intensity = p.flashlightOn
      ? (p.isAiming ? 46 : 36) * blackoutFlicker
      : 0;
    this.flashlight.position.set(pivotX, pivotY, pivotZ);
    this.flashlightTarget.position.set(
      pivotX + fwdX * 14,
      pivotY + fwdY * 14,
      pivotZ + fwdZ * 14
    );
    this.flashlightTarget.updateMatrixWorld();

    this.flashlightCone.visible = !this.isSoftwareGl && beamActive;
    this.flashlightCone.position.copy(this.flashlight.position);
    this.flashlightCone.lookAt(this.flashlightTarget.position);

    if (p.specialMoveTimer > 0) {
      this.lanternLight.color.set(p.specialMoveColor);
      this.lanternLight.intensity = 6.2;
    } else {
      this.lanternLight.color.set('#fcd34d');
      this.lanternLight.intensity = (p.flashlightOn ? 2.8 : 1.15) * blackoutFlicker;
    }
    this.lanternLight.position.set(p.x, p.y + 1.9, p.z);
  }

  private activateInteractableHazard(item: InteractableProp, ownerSlot: number) {
    if (item.cooldown > 0 || item.activeTimer > 0) return;
    if (item.kind === 'steam_valve') {
      item.activeTimer = 3.2;
      item.cooldown = 11.5;
      soundFX.playSteamHiss();
      this.cameraShake = Math.max(this.cameraShake, 0.12);
      if (item.ledMat) {
        item.ledMat.color.set('#fef08a');
        item.ledMat.emissive.set('#f59e0b');
        item.ledMat.emissiveIntensity = 4.2;
      }
      this.spawnParticles(
        item.x + item.dirX * 0.8,
        1.15,
        item.z + item.dirZ * 0.8,
        '#e2e8f0',
        12
      );
      this.showBanner('Pressurized Steam Vent Released!', 1.5);
    } else if (item.kind === 'electric_panel') {
      item.activeTimer = 3.0;
      item.cooldown = 12.5;
      soundFX.playElectricArc();
      this.cameraShake = Math.max(this.cameraShake, 0.16);
      if (item.ledMat) {
        item.ledMat.color.set('#e0f2fe');
        item.ledMat.emissive.set('#38bdf8');
        item.ledMat.emissiveIntensity = 5.5;
      }
      const px = item.x + item.dirX * 2.0;
      const pz = item.z + item.dirZ * 2.0;
      this.spawnRingVfx(px, pz, '#38bdf8', 0.45, 3.2, 0.45);
      this.spawnParticles(px, 0.7, pz, '#7dd3fc', 16);
      this.damageZombiesInRadius(px, pz, 3.3, 95 * this.mods.damageMult, ownerSlot, 3.0);
      this.showBanner('High-Voltage Puddle Electrified!', 1.5);
    }
  }

  private updateEasterEggsAndWorldStone(dt: number, elapsed: number) {
    if (!this.arena) return;
    let promptText: string | null = null;
    let nearAnyInteractable = false;

    // 1. Flickering quarantine corridor emergency lights
    for (const fl of this.arena.flickerLights) {
      const pulse = Math.sin(elapsed * 4.2 + fl.phase) * 0.18;
      const glitch = Math.sin(elapsed * 29.0 + fl.phase * 3.7) > 0.92 ? 0.25 : 1.0;
      fl.light.intensity = Math.max(0.25, fl.baseIntensity * (0.9 + pulse) * glitch);
    }

    const p1 = this.getLocalPlayer();
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const primaryPad = this.getPrimaryGamepad(pads);
    const interactHeld =
      this.keys.has('KeyE') || Boolean(primaryPad?.buttons[2]?.pressed);
    const interactPressed = interactHeld && !this.prevInteractPressed;
    this.prevInteractPressed = interactHeld;

    // 2. World Stone in Central Courtyard
    if (p1 && !p1.downed) {
      const ws = this.arena.worldStonePos;
      if (Math.hypot(p1.x - ws.x, p1.z - ws.z) < 3.4) {
        nearAnyInteractable = true;
        promptText =
          this.worldStoneCooldown <= 0
            ? 'World Stone · Press [E] or [□/X] to Rest & Refill Relics + Ammo'
            : 'World Stone Attuned';
        if (interactPressed && this.worldStoneCooldown <= 0) {
          this.worldStoneCooldown = 12;
          this.players.forEach((pl) => {
            if (!pl.downed) {
              pl.hp = pl.maxHp;
              pl.flasks = pl.maxFlasks;
              pl.primaryAmmo = pl.loadout.primaryMagSize;
              pl.sidearmAmmo = pl.loadout.sidearm.magSize;
              pl.reloadTimer = 0;
            }
          });
          soundFX.playRelicHeal();
          this.spawnRingVfx(ws.x, ws.z, '#e11d48', 0.6, 5.2, 0.55);
          this.showBanner('World Stone Restored Relics & Ammo', 2.0);
        }
      }
    }

    // 3. Interactable Scenery: Security Bulkhead Doors, Steam Valves, Electric Panels, Lockers, Med Cabinets & Ammo Crates
    let closestInteractable: InteractableProp | null = null;
    let closestDist = Infinity;

    for (const item of this.arena.interactables) {
      if (item.cooldown > 0) {
        item.cooldown = Math.max(0, item.cooldown - dt);
        if (item.cooldown === 0 && item.ledMat && (item.kind === 'steam_valve' || item.kind === 'electric_panel')) {
          item.ledMat.emissiveIntensity = item.kind === 'electric_panel' ? 2.8 : 2.2;
        }
      }

      // Animate Security Bulkhead Sliding Doors
      if (item.kind === 'security_door') {
        const targetSlide = item.open ? 1 : 0;
        item.slideProgress = THREE.MathUtils.damp(item.slideProgress, targetSlide, 7.5, dt);
        const curOff = 1.02 + (2.75 - 1.02) * item.slideProgress;
        item.movingNode.position.x = -curOff;
        if (item.secondaryMovingNode) {
          item.secondaryMovingNode.position.x = curOff;
        }
        if (item.collider) {
          item.collider.active = !item.open && item.slideProgress < 0.45;
        }
        if (item.ledMat) {
          if (item.breached) {
            item.ledMat.color.set('#f59e0b');
            item.ledMat.emissive.set('#f59e0b');
            item.ledMat.emissiveIntensity = 1.2 + Math.sin(elapsed * 14) * 1.1;
          } else if (item.open) {
            item.ledMat.color.set('#22c55e');
            item.ledMat.emissive.set('#22c55e');
            item.ledMat.emissiveIntensity = 2.4;
          } else {
            item.ledMat.color.set('#ef4444');
            item.ledMat.emissive.set('#ef4444');
            item.ledMat.emissiveIntensity = 2.6;
          }
        }
      } else if (item.kind === 'steam_valve') {
        if (item.activeTimer > 0) {
          item.activeTimer = Math.max(0, item.activeTimer - dt);
          item.movingNode.rotation.z += dt * 9.5;
          if (Math.random() < dt * 22) {
            const dOff = 0.7 + Math.random() * 4.0;
            this.spawnParticles(
              item.x + item.dirX * dOff + (Math.random() - 0.5) * 0.6,
              0.7 + Math.random() * 0.85,
              item.z + item.dirZ * dOff + (Math.random() - 0.5) * 0.6,
              '#e2e8f0',
              2
            );
          }
          // Scald & slow monsters passing through the pressurized steam corridor cone
          for (const z of this.zombies) {
            const relX = z.x - item.x;
            const relZ = z.z - item.z;
            const along = relX * item.dirX + relZ * item.dirZ;
            const perp = Math.abs(relX * -item.dirZ + relZ * item.dirX);
            if (along > 0.2 && along < 5.6 && perp < 1.9 + z.radius) {
              z.slowTimer = Math.max(z.slowTimer, 1.4);
              z.burnDps = Math.max(z.burnDps, 26 * this.mods.damageMult);
              z.burnTimer = Math.max(z.burnTimer, 1.2);
              this.damageZombie(z, 68 * this.mods.damageMult * dt, 0, 2.2, item.x, item.z, false, false, false);
            }
          }
          if (item.activeTimer === 0 && item.ledMat) {
            item.ledMat.color.set('#64748b');
            item.ledMat.emissive.set('#475569');
            item.ledMat.emissiveIntensity = 0.5;
          }
        }
      } else if (item.kind === 'electric_panel') {
        const targetLever = item.activeTimer > 0 ? 0.52 : -0.35;
        item.movingNode.rotation.x = THREE.MathUtils.damp(item.movingNode.rotation.x, targetLever, 12, dt);
        if (item.activeTimer > 0) {
          item.activeTimer = Math.max(0, item.activeTimer - dt);
          const px = item.x + item.dirX * 2.0;
          const pz = item.z + item.dirZ * 2.0;
          if (Math.random() < dt * 16) {
            this.spawnParticles(
              px + (Math.random() - 0.5) * 2.8,
              0.15 + Math.random() * 0.9,
              pz + (Math.random() - 0.5) * 2.8,
              '#38bdf8',
              2
            );
          }
          for (const z of this.zombies) {
            if (Math.hypot(z.x - px, z.z - pz) <= 2.95 + z.radius) {
              z.slowTimer = Math.max(z.slowTimer, 1.6);
              if (Math.random() < dt * 4.5) {
                z.staggerTimer = Math.max(z.staggerTimer, 0.35);
              }
              this.damageZombie(z, 84 * this.mods.damageMult * dt, 0, 1.0, px, pz, false, false, false);
            }
          }
          if (item.activeTimer === 0 && item.ledMat) {
            item.ledMat.color.set('#38bdf8');
            item.ledMat.emissive.set('#0284c7');
            item.ledMat.emissiveIntensity = 0.6;
          }
        }
      } else if (item.kind === 'loot_locker' || item.kind === 'med_cabinet') {
        const targetRotY = item.opened ? -1.85 : 0;
        item.movingNode.rotation.y = THREE.MathUtils.damp(item.movingNode.rotation.y, targetRotY, 10, dt);
      } else if (item.kind === 'ammo_crate') {
        const targetRotX = item.opened ? -1.72 : 0;
        item.movingNode.rotation.x = THREE.MathUtils.damp(item.movingNode.rotation.x, targetRotX, 10, dt);
      }

      if (p1 && !p1.downed) {
        const d = Math.hypot(p1.x - item.x, p1.z - item.z);
        const canUse =
          (item.kind === 'security_door' && !item.breached) ||
          ((item.kind === 'steam_valve' || item.kind === 'electric_panel') && item.cooldown <= 0) ||
          ((item.kind === 'loot_locker' || item.kind === 'med_cabinet' || item.kind === 'ammo_crate') &&
            !item.opened);
        if (d <= item.radius && canUse && d < closestDist) {
          closestDist = d;
          closestInteractable = item;
        }
      }
    }

    if (closestInteractable && p1 && !p1.downed) {
      nearAnyInteractable = true;
      if (closestInteractable.kind === 'security_door') {
        promptText = `${closestInteractable.label} · Press [E] or [□/X] to ${
          closestInteractable.open ? 'Seal' : 'Open'
        }`;
      } else if (closestInteractable.kind === 'steam_valve') {
        promptText = 'Pressurized Steam Valve · Press [E]/[□/X] or Shoot to Vent';
      } else if (closestInteractable.kind === 'electric_panel') {
        promptText = 'High-Voltage Panel · Press [E]/[□/X] or Shoot to Electrify Puddle';
      } else if (closestInteractable.kind === 'loot_locker') {
        promptText = 'Armory Supply Locker · Press [E] or [□/X] to Loot (+Bio-Cores & Mod)';
      } else if (closestInteractable.kind === 'med_cabinet') {
        promptText = 'Emergency Med Cabinet · Press [E] or [□/X] to Refill HP & Relic';
      } else if (closestInteractable.kind === 'ammo_crate') {
        promptText = 'Military Ammo Crate · Press [E] or [□/X] to Resupply All Weapons';
      }

      if (interactPressed) {
        if (closestInteractable.kind === 'security_door') {
          closestInteractable.open = !closestInteractable.open;
          soundFX.playDoorSlide(closestInteractable.open);
          this.showBanner(
            `${closestInteractable.label} ${closestInteractable.open ? 'Opened' : 'Sealed'}`,
            1.3
          );
        } else if (
          closestInteractable.kind === 'steam_valve' ||
          closestInteractable.kind === 'electric_panel'
        ) {
          this.activateInteractableHazard(closestInteractable, 0);
        } else if (closestInteractable.kind === 'loot_locker') {
          closestInteractable.opened = true;
          soundFX.playLockerOpen();
          if (closestInteractable.ledMat) closestInteractable.ledMat.emissiveIntensity = 0.15;
          this.runBioCores += 35;
          this.players.forEach((pl) => {
            if (!pl.downed) pl.modCharge = Math.min(100, pl.modCharge + 40);
          });
          this.spawnParticles(closestInteractable.x, 1.2, closestInteractable.z, '#facc15', 12);
          this.showBanner('Armory Locker Looted: +35 Bio-Cores & +40% Mod Charge', 1.9);
        } else if (closestInteractable.kind === 'med_cabinet') {
          closestInteractable.opened = true;
          soundFX.playRelicHeal();
          if (closestInteractable.ledMat) closestInteractable.ledMat.emissiveIntensity = 0.15;
          this.players.forEach((pl) => {
            if (!pl.downed) {
              pl.hp = Math.min(pl.maxHp, pl.hp + pl.maxHp * 0.55);
              pl.flasks = Math.min(pl.maxFlasks, pl.flasks + 1);
            }
          });
          this.spawnParticles(closestInteractable.x, 1.3, closestInteractable.z, '#4ade80', 12);
          this.showBanner('Med Cabinet Opened: +55% HP & +1 Dragon Relic', 1.9);
        } else if (closestInteractable.kind === 'ammo_crate') {
          closestInteractable.opened = true;
          soundFX.playLockerOpen();
          if (closestInteractable.ledMat) closestInteractable.ledMat.emissiveIntensity = 0.15;
          this.players.forEach((pl) => {
            if (!pl.downed) {
              pl.primaryAmmo = pl.loadout.primaryMagSize;
              pl.sidearmAmmo = pl.loadout.sidearm.magSize;
              pl.reloadTimer = 0;
              pl.stamina = pl.maxStamina;
            }
          });
          this.spawnParticles(closestInteractable.x, 0.8, closestInteractable.z, '#f59e0b', 12);
          this.showBanner('Military Ammo Crate Resupplied Magazines & Stamina', 1.8);
        }
      }
    }

    // 4. Scenery-Tied Room & Hallway Easter Eggs
    for (const egg of this.arena.easterEggs) {
      if (egg.completed) continue;

      if (egg.kind === 'void_obelisk') {
        egg.animNode.rotation.y += dt * 1.8;
        egg.animNode.position.y = Math.sin(elapsed * 2.5) * 0.25;
      } else if (egg.kind === 'radio_beacon') {
        egg.animNode.rotation.y += dt * 1.4;
      } else if (egg.kind === 'blood_altar') {
        egg.animNode.position.y = Math.sin(elapsed * 3) * 0.12;
      } else if (egg.kind === 'katana_shrine') {
        egg.animNode.position.y = Math.sin(elapsed * 2) * 0.08;
      }

      if (egg.kind === 'golden_duck') {
        const near = this.players.some(
          (p) => !p.downed && Math.hypot(p.x - egg.x, p.z - egg.z) < 3.4
        );
        if (near) {
          nearAnyInteractable = true;
          promptText = `${egg.label} · Shoot or Press [E]/[□/X]`;
          if (interactPressed) {
            this.completeEasterEgg(egg);
          }
        }
        continue;
      }

      let activePlayerNear: ActivePlayer | null = null;
      for (const p of this.players) {
        if (!p.downed && Math.hypot(p.x - egg.x, p.z - egg.z) <= egg.radius + 0.65) {
          activePlayerNear = p;
          break;
        }
      }

      if (activePlayerNear) {
        nearAnyInteractable = true;
        const boost = interactHeld ? 1.85 : 1.0;
        if (egg.kind === 'blood_altar') {
          if (activePlayerNear.hp > 18) {
            activePlayerNear.hp = Math.max(10, activePlayerNear.hp - 18 * dt * boost);
            egg.progress += (dt / 1.8) * boost;
          }
          promptText = `${egg.label} · Hold [E]/[□/X] (${Math.min(100, Math.round(egg.progress * 100))}%)`;
        } else {
          egg.progress += (dt / (egg.kind === 'void_obelisk' ? 0.55 : 1.8)) * boost;
          promptText = `${egg.label} · Hold [E]/[□/X] (${Math.min(100, Math.round(egg.progress * 100))}%)`;
        }

        if (egg.progress >= 1) {
          this.completeEasterEgg(egg);
        }
      } else {
        egg.progress = Math.max(0, egg.progress - dt * 0.45);
      }
    }

    this.hasNearInteractableForP1 = nearAnyInteractable;
    this.eggPrompt = promptText;
  }

  private completeEasterEgg(egg: EasterEggProp) {
    egg.completed = true;
    soundFX.playLockerOpen();
    this.arena?.group.remove(egg.mesh);
    this.spawnRingVfx(egg.x, egg.z, '#facc15', 0.5, 5.0, 0.55);
    this.spawnParticles(egg.x, 1.0, egg.z, '#facc15', 16);
    this.tryUnlock(egg.characterId);
  }

  private openRelicDraft() {
    this.flushAllInputs();
    this.phase = 'draft';
    const shuffled = [...RELICS].sort(() => Math.random() - 0.5);
    this.draftOptions = shuffled.slice(0, 3);
    soundFX.playWaveClear();
    this.emitHud();
  }

  private readGamepadState(
    gp: Gamepad | null | undefined
  ): {
    moveX: number;
    moveZ: number;
    aimX: number;
    aimZ: number;
    hasManualAim: boolean;
    aimHold: boolean;
    rtTrigger: boolean;
    meleeBtn: boolean;
    dodge: boolean;
    crouch: boolean;
    reload: boolean;
    swap: boolean;
    l1Held: boolean;
    r1Held: boolean;
    flashlightBtn: boolean;
    sprintClick: boolean;
    anyInput: boolean;
  } {
    if (!gp) {
      return {
        moveX: 0,
        moveZ: 0,
        aimX: 0,
        aimZ: 0,
        hasManualAim: false,
        aimHold: false,
        rtTrigger: false,
        meleeBtn: false,
        dodge: false,
        crouch: false,
        reload: false,
        swap: false,
        l1Held: false,
        r1Held: false,
        flashlightBtn: false,
        sprintClick: false,
        anyInput: false,
      };
    }
    const lxRaw = gp.axes[0] || 0;
    const lzRaw = gp.axes[1] || 0;
    const lMag = Math.hypot(lxRaw, lzRaw);
    let lx = 0;
    let lz = 0;
    if (lMag > 0.14) {
      const scaled = Math.min(1, (lMag - 0.14) / 0.86) / lMag;
      lx = lxRaw * scaled;
      lz = lzRaw * scaled;
    }

    const { rx, ry: rz } = this.readGamepadRightStick(gp);
    const hasManualAim = Math.hypot(rx, rz) > 0.18;

    // Official Steam Default Remnant 2 Controller Layout:
    // L2/LT = Aim Down Sights (ADS)
    // R2/RT = Shoot (when aiming with L2) | Melee Attack (from hip when NOT aiming)
    // L1/LB = Tap: Dragon Heart Relic Heal | Hold + R1: Archetype Special Move
    // R1/RB = Weapon Mod / Alt-Fire (or L1 + R1 = Archetype Special Move)
    // Cross/A (buttons[0]) = Dodge Roll / Backstep / Vault
    // Circle/B (buttons[1]) = Crouch / Slide
    // Square/X (buttons[2]) = Reload / Interact
    // Triangle/Y (buttons[3]) = Swap Weapon
    // L3 (buttons[10]) = Sprint (or Shift Camera Shoulder while aiming)
    // D-Pad Up (buttons[12]) = Toggle Flashlight
    const trigs = this.readGamepadTriggers(gp);
    const aimHold = trigs.lt;
    const rtTrigger = trigs.rt;
    const meleeBtn = Boolean(gp.buttons[14]?.pressed); // D-Left secondary melee shortcut
    const dodge = gp.buttons[0]?.pressed ?? false; // Cross / A
    const crouch = gp.buttons[1]?.pressed ?? false; // Circle / B
    const reload = gp.buttons[2]?.pressed ?? false; // Square / X
    const swap = gp.buttons[3]?.pressed ?? false; // Triangle / Y
    const l1Held = gp.buttons[4]?.pressed ?? false; // L1 / LB
    const r1Held = gp.buttons[5]?.pressed ?? false; // R1 / RB
    const flashlightBtn = gp.buttons[12]?.pressed ?? false; // D-Pad Up
    const sprintClick = gp.buttons[10]?.pressed ?? false; // L3

    const anyInput =
      lMag > 0.14 ||
      hasManualAim ||
      aimHold ||
      rtTrigger ||
      meleeBtn ||
      dodge ||
      crouch ||
      reload ||
      swap ||
      l1Held ||
      r1Held ||
      flashlightBtn ||
      sprintClick;

    return {
      moveX: lx,
      moveZ: lz,
      aimX: hasManualAim ? rx : 0,
      aimZ: hasManualAim ? rz : 0,
      hasManualAim,
      aimHold,
      rtTrigger,
      meleeBtn,
      dodge,
      crouch,
      reload,
      swap,
      l1Held,
      r1Held,
      flashlightBtn,
      sprintClick,
      anyInput,
    };
  }

  private readPlayerInput(
    p: ActivePlayer,
    gamepads: (Gamepad | null)[]
  ): {
    moveX: number;
    moveZ: number;
    aimX: number;
    aimZ: number;
    hasManualAim: boolean;
    aimHold: boolean;
    fire: boolean;
    melee: boolean;
    dodge: boolean;
    jump: boolean;
    crouch: boolean;
    flashlight: boolean;
    reload: boolean;
    swap: boolean;
    relic: boolean;
    l1Held: boolean;
    skill: boolean;
    modFire: boolean;
    sprintHold: boolean;
    sprintClick: boolean;
  } {
    let moveX = 0;
    let moveZ = 0;
    let aimX = 0;
    let aimZ = 0;
    let hasManualAim = false;
    let aimHold = false;
    let fire = false;
    let melee = false;
    let dodge = false;
    let jump = false;
    let crouch = false;
    let flashlight = false;
    let reload = false;
    let swap = false;
    let relic = false;
    let l1Held = false;
    let skill = false;
    let modFire = false;
    let sprintHold = false;
    let sprintClick = false;

    if (p.inputScheme === 'p1_kb_mouse') {
      if (this.keys.has('KeyW')) moveZ -= 1;
      if (this.keys.has('KeyS')) moveZ += 1;
      if (this.keys.has('KeyA')) moveX -= 1;
      if (this.keys.has('KeyD')) moveX += 1;

      const primaryPad = this.getPrimaryGamepad(gamepads);
      aimHold = this.mouseDownRight;
      fire = this.mouseDownLeft && !this.suppressClickUntilRelease;
      melee = this.keys.has('KeyF');
      dodge = this.keys.has('Space');
      jump = this.keys.has('AltLeft');
      crouch = this.keys.has('ControlLeft') || this.keys.has('KeyZ');
      flashlight = this.keys.has('KeyT');
      reload = this.keys.has('KeyR');
      swap =
        this.keys.has('Digit1') ||
        this.keys.has('Digit2') ||
        this.wheelSwapTrigger;
      this.wheelSwapTrigger = false;
      relic = this.keys.has('KeyC') || this.keys.has('KeyH');
      skill = this.keys.has('KeyQ');
      modFire = this.keys.has('KeyG');
      sprintHold = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');

      const gp0 = this.readGamepadState(primaryPad);
      if (gp0.anyInput) {
        if (Math.hypot(gp0.moveX, gp0.moveZ) > 0.14) {
          moveX = gp0.moveX;
          moveZ = gp0.moveZ;
        }
        if (gp0.hasManualAim && !this.isOverShoulderActive()) {
          aimX = gp0.aimX;
          aimZ = gp0.aimZ;
          hasManualAim = true;
        }
        aimHold = aimHold || gp0.aimHold;
        // R2 ALWAYS fires firearm (both hip-fire and while aiming with L2)!
        if (gp0.rtTrigger) {
          fire = true;
        }
        if (gp0.meleeBtn) {
          melee = true;
        }
        dodge = dodge || gp0.dodge;
        crouch = crouch || gp0.crouch;
        flashlight = flashlight || gp0.flashlightBtn;
        reload = reload || gp0.reload;
        swap = swap || gp0.swap;
        l1Held = gp0.l1Held;
        // L1 + R1 = Archetype Special Move | R1 alone = Weapon Mod (at 100%) OR crisp Melee Strike while charging
        if (gp0.r1Held) {
          if (gp0.l1Held) {
            skill = true;
          } else if (p.modCharge >= 100) {
            modFire = true;
          } else {
            melee = true;
          }
        }
        sprintClick = gp0.sprintClick;
      }
    } else if (p.inputScheme === 'p2_kb_arrows') {
      if (this.keys.has('ArrowUp')) moveZ -= 1;
      if (this.keys.has('ArrowDown')) moveZ += 1;
      if (this.keys.has('ArrowLeft')) moveX -= 1;
      if (this.keys.has('ArrowRight')) moveX += 1;

      if (this.keys.has('KeyI')) {
        aimZ -= 1;
        hasManualAim = true;
      }
      if (this.keys.has('KeyK')) {
        aimZ += 1;
        hasManualAim = true;
      }
      if (this.keys.has('KeyJ')) {
        aimX -= 1;
        hasManualAim = true;
      }
      if (this.keys.has('KeyL')) {
        aimX += 1;
        hasManualAim = true;
      }

      dodge = this.keys.has('ShiftRight') || this.keys.has('KeyM');
      skill = this.keys.has('Enter') || this.keys.has('KeyN');
      fire = hasManualAim || this.keys.has('Slash') || p.autoAim;
    } else {
      const gpIdx = Number(p.inputScheme.split('_')[1] || 0);
      const gpInput = this.readGamepadState(gamepads[gpIdx]);
      moveX = gpInput.moveX;
      moveZ = gpInput.moveZ;
      aimX = gpInput.aimX;
      aimZ = gpInput.aimZ;
      hasManualAim = gpInput.hasManualAim;
      aimHold = gpInput.aimHold;
      // R2 ALWAYS shoots on co-op controllers too (both hip-fire and ADS)
      if (gpInput.rtTrigger) {
        fire = true;
      }
      if (gpInput.meleeBtn) melee = true;
      dodge = gpInput.dodge;
      crouch = gpInput.crouch;
      flashlight = gpInput.flashlightBtn;
      reload = gpInput.reload;
      swap = gpInput.swap;
      l1Held = gpInput.l1Held;
      if (gpInput.r1Held) {
        if (gpInput.l1Held) {
          skill = true;
        } else if (p.modCharge >= 100) {
          modFire = true;
        } else {
          melee = true;
        }
      }
      sprintClick = gpInput.sprintClick;
    }

    return {
      moveX,
      moveZ,
      aimX,
      aimZ,
      hasManualAim,
      aimHold,
      fire,
      melee,
      dodge,
      jump,
      crouch,
      flashlight,
      reload,
      swap,
      relic,
      l1Held,
      skill,
      modFire,
      sprintHold,
      sprintClick,
    };
  }

  private getGamepadIndexForPlayer(p: ActivePlayer): number | null {
    if (p.inputScheme.startsWith('gamepad_')) {
      return Number(p.inputScheme.split('_')[1] || 0);
    }
    if (p.inputScheme === 'p1_kb_mouse') {
      const pads = navigator.getGamepads ? navigator.getGamepads() : [];
      const primary = this.getPrimaryGamepad(pads);
      return primary ? primary.index : null;
    }
    return null;
  }

  private updatePlayer(
    p: ActivePlayer,
    dt: number,
    elapsed: number,
    gamepads: (Gamepad | null)[]
  ) {
    if (p.fireCooldown > 0) p.fireCooldown -= dt;
    if (p.meleeCooldown > 0) p.meleeCooldown -= dt;
    if (p.powerCooldown > 0) p.powerCooldown -= dt;
    if (p.dashCooldown > 0) p.dashCooldown -= dt;
    if (p.invulnTimer > 0) p.invulnTimer -= dt;
    if (p.iFrameTimer > 0) p.iFrameTimer = Math.max(0, p.iFrameTimer - dt);
    if (p.evadePopupCooldown > 0) p.evadePopupCooldown = Math.max(0, p.evadePopupCooldown - dt);
    if (p.bufferedDodge > 0) p.bufferedDodge = Math.max(0, p.bufferedDodge - dt);
    if (p.bufferedJump > 0) p.bufferedJump = Math.max(0, p.bufferedJump - dt);
    if (p.bufferedMelee > 0) p.bufferedMelee = Math.max(0, p.bufferedMelee - dt);
    if (p.specialMoveTimer > 0) p.specialMoveTimer = Math.max(0, p.specialMoveTimer - dt);
    if (p.passiveHasteTimer > 0) p.passiveHasteTimer = Math.max(0, p.passiveHasteTimer - dt);
    if (p.passiveFireBuffTimer > 0) p.passiveFireBuffTimer = Math.max(0, p.passiveFireBuffTimer - dt);
    if (p.passiveReloadBuffTimer > 0) p.passiveReloadBuffTimer = Math.max(0, p.passiveReloadBuffTimer - dt);
    if (p.passiveMeleeStackTimer > 0) {
      p.passiveMeleeStackTimer = Math.max(0, p.passiveMeleeStackTimer - dt);
      if (p.passiveMeleeStackTimer === 0) p.passiveMeleeStacks = 0;
    }
    p.passiveOutOfCombatTimer += dt;
    // Aria Medic Passive (Bayou Triage): 3 HP/s regeneration out of combat (4s without taking a hit)
    if (p.char.id === 'aria_medic' && !p.downed && p.passiveOutOfCombatTimer >= 4.0 && p.hp < p.maxHp) {
      p.hp = Math.min(p.maxHp, p.hp + 3.0 * dt);
    }

    if (p.staminaDelay > 0) p.staminaDelay -= dt;
    else if (p.rollTimer <= 0 && p.backstepTimer <= 0) {
      p.stamina = Math.min(p.maxStamina, p.stamina + 34 * dt);
    }

    // Mod glow + active Dodge I-Frame / Special Move shimmer visual indicator
    const ringMat = p.rig.ringMesh.material as THREE.MeshBasicMaterial;
    if (p.specialMoveTimer > 0) {
      p.rig.modGlowMat.emissiveIntensity = 5.4;
      ringMat.opacity = 0.95;
      p.rig.ringMesh.scale.setScalar(1.34);
    } else if (p.iFrameTimer > 0) {
      p.rig.modGlowMat.emissiveIntensity = 4.6;
      ringMat.opacity = 0.92;
      p.rig.ringMesh.scale.setScalar(1.22);
    } else {
      p.rig.modGlowMat.emissiveIntensity =
        p.modCharge >= 100 ? 3.2 + Math.sin(elapsed * 8) * 0.8 : 0.4;
      ringMat.opacity = 0.55;
      p.rig.ringMesh.scale.setScalar(1.0);
    }

    if (p.downed) {
      p.rig.bodyGroup.rotation.z = Math.PI / 2;
      p.rig.bodyGroup.position.y = 0.35;
      let reviverBonus = 0;
      for (const ally of this.players) {
        if (ally === p || ally.downed) continue;
        if (Math.hypot(ally.x - p.x, ally.z - p.z) < 2.6) {
          reviverBonus += ally.char.id === 'aria_medic' ? 0.72 : 0.45;
        }
      }
      if (reviverBonus > 0) {
        p.reviveProgress = Math.min(1, p.reviveProgress + dt * reviverBonus);
        if (p.reviveProgress >= 1) {
          p.downed = false;
          p.reviveProgress = 0;
          p.hp = p.maxHp * 0.5;
          p.invulnTimer = 1.5;
          p.rig.bodyGroup.rotation.z = 0;
          p.rig.bodyGroup.position.y = 0;
          this.spawnRingVfx(p.x, p.z, '#10B981', 0.5, 2.5, 0.4);
          soundFX.playPickup();
          this.tryUnlock('aria_medic');
        }
      } else {
        p.reviveProgress = Math.max(0, p.reviveProgress - dt * 0.18);
      }
      return;
    }

    const input = this.readPlayerInput(p, gamepads);
    const isOtsLead = this.isOverShoulderActive() && p.slotIndex === this.localSlotIndex;

    // 1. Weapon Swap (Triangle / Y / 1-2 / Scroll Wheel)
    if (input.swap && !p.prevSwapPressed) {
      p.activeSlot = p.activeSlot === 'primary' ? 'sidearm' : 'primary';
      p.reloadTimer = 0;
      p.rig.primaryMesh.visible = p.activeSlot === 'primary';
      p.rig.sidearmMesh.visible = p.activeSlot === 'sidearm';
      // Cole Gunslinger Passive (Quickdraw Cylinder): swapping weapons auto-loads +2 rounds & +35% reload speed
      if (p.char.id === 'cole_gunslinger') {
        if (p.activeSlot === 'primary' && p.loadout.primaryMagSize > 0) {
          p.primaryAmmo = Math.min(p.loadout.primaryMagSize, p.primaryAmmo + 2);
        } else {
          p.sidearmAmmo = Math.min(p.loadout.sidearm.magSize, p.sidearmAmmo + 2);
        }
        p.passiveReloadBuffTimer = 3.0;
      }
      soundFX.playSwap();
    }
    p.prevSwapPressed = input.swap;

    // 2. Active Magazine Reload (Square / X / R)
    const activeMaxMag =
      p.activeSlot === 'primary' ? p.loadout.primaryMagSize : p.loadout.sidearm.magSize;
    const activeAmmo = p.activeSlot === 'primary' ? p.primaryAmmo : p.sidearmAmmo;
    const baseReloadTime =
      p.activeSlot === 'primary' ? p.loadout.primaryReloadTime : p.loadout.sidearm.reloadTime;
    const reloadSpeedMult = p.char.id === 'cole_gunslinger' && p.passiveReloadBuffTimer > 0 ? 1.35 : 1.0;
    const activeReloadTime = baseReloadTime / reloadSpeedMult;

    const suppressGamepadReload =
      p.slotIndex === this.localSlotIndex && this.hasNearInteractableForP1 && !this.keys.has('KeyR');

    if (p.reloadTimer > 0) {
      p.reloadTimer -= dt;
      if (p.reloadTimer <= 0) {
        p.reloadTimer = 0;
        if (p.activeSlot === 'primary') {
          p.primaryAmmo = p.loadout.primaryMagSize;
          if (p.char.id === 'omega_sniper') p.passiveOverkillReady = true;
        } else {
          p.sidearmAmmo = p.loadout.sidearm.magSize;
        }
        soundFX.playReload();
      }
    } else if (
      input.reload &&
      !p.prevReloadPressed &&
      !suppressGamepadReload &&
      activeMaxMag > 0 &&
      activeAmmo < activeMaxMag
    ) {
      p.reloadTimer = activeReloadTime;
      p.reloadTotal = activeReloadTime;
      soundFX.playSwap();
    }
    p.prevReloadPressed = input.reload;

    // 3. Remnant 2 Smart L1 Tap (Relic Heal) vs L1+R1 Chord (Archetype Special) + Keyboard C/H Relic
    let triggerRelicHeal = input.relic && !p.prevRelicPressed;
    p.prevRelicPressed = input.relic;

    if (input.l1Held) {
      if (!p.prevL1Pressed) {
        p.l1HeldTime = 0;
        p.l1ChordUsed = false;
      }
      p.l1HeldTime += dt;
    } else if (p.prevL1Pressed) {
      if (!p.l1ChordUsed && p.l1HeldTime <= 0.28) {
        triggerRelicHeal = true;
      }
      p.l1HeldTime = 0;
      p.l1ChordUsed = false;
    }
    p.prevL1Pressed = input.l1Held;

    if (triggerRelicHeal && p.flasks > 0 && p.hp < p.maxHp) {
      p.flasks -= 1;
      p.hp = Math.min(p.maxHp, p.hp + p.maxHp * 0.6);
      soundFX.playRelicHeal();
      this.spawnRingVfx(p.x, p.z, '#e11d48', 0.4, 2.4, 0.45);
      this.spawnParticles(p.x, p.y + 1.1, p.z, '#fb7185', 12);
      if (this.coopRole !== 'offline' && !p.isRemote) {
        coopClient.sendCombatEvent({ kind: 'relic' });
      }
      // Aria Medic Passive (Bayou Triage): Relic use heals nearby squadmates too
      if (p.char.id === 'aria_medic') {
        this.spawnRingVfx(p.x, p.z, '#10b981', 0.5, 5.2, 0.5);
        for (const ally of this.players) {
          if (ally !== p && !ally.downed && Math.hypot(ally.x - p.x, ally.z - p.z) <= 14) {
            ally.hp = Math.min(ally.maxHp, ally.hp + ally.maxHp * 0.35);
          }
        }
      }
    }

    // 3b. Remnant 2 Tactical Flashlight Toggle (D-Pad Up / KeyT)
    if (input.flashlight && !p.prevFlashlightPressed) {
      p.flashlightOn = !p.flashlightOn;
      soundFX.playFlashlightClick(p.flashlightOn);
      if (isOtsLead) {
        this.showBanner(p.flashlightOn ? 'Tactical Flashlight · ON' : 'Tactical Flashlight · OFF', 1.1);
      }
    }
    p.prevFlashlightPressed = input.flashlight;

    // Compute camera-relative movement in OTS mode
    let worldMoveX = input.moveX;
    let worldMoveZ = input.moveZ;
    if (isOtsLead) {
      const fwdX = Math.sin(this.camYaw);
      const fwdZ = Math.cos(this.camYaw);
      const rgtX = -Math.cos(this.camYaw);
      const rgtZ = Math.sin(this.camYaw);
      const moveFwd = -input.moveZ;
      const moveRgt = input.moveX;
      worldMoveX = fwdX * moveFwd + rgtX * moveRgt;
      worldMoveZ = fwdZ * moveFwd + rgtZ * moveRgt;
    }

    const len = Math.hypot(worldMoveX, worldMoveZ);
    const nx = len > 0 ? worldMoveX / Math.max(1, len) : 0;
    const nz = len > 0 ? worldMoveZ / Math.max(1, len) : 0;
    const normLen = Math.min(1, len);

    const isMeleePrimary = p.activeSlot === 'primary' && Boolean(p.char.weapon.meleeArc);
    const isDodging = p.rollTimer > 0 || p.backstepTimer > 0;
    const isRecovering = p.rollRecoveryTimer > 0 && !isDodging;
    p.isAiming = isOtsLead && input.aimHold && !isMeleePrimary && !isDodging && !isRecovering;
    p.isGuarding = isOtsLead && input.aimHold && isMeleePrimary && !isDodging && !isRecovering && p.stamina > 8;

    // 4. Remnant 2 L3: Swap Aim Shoulder while ADS (L2 held), or Toggle Sprint otherwise
    if (input.sprintClick && !p.prevSprintClick) {
      if (p.isAiming && isOtsLead) {
        this.shoulderSide = this.shoulderSide === 'right' ? 'left' : 'right';
        this.showBanner(
          this.shoulderSide === 'right' ? 'Aim Shoulder · Right' : 'Aim Shoulder · Left',
          0.9
        );
      } else {
        p.sprintLatched = !p.sprintLatched;
        if (p.sprintLatched) p.isCrouching = false;
      }
    }
    p.prevSprintClick = input.sprintClick;

    if (normLen < 0.1 || input.aimHold) {
      p.sprintLatched = false;
    }

    // 4b. Remnant 2 Circle / B: Crouch Toggle OR Combat Slide when pressed during Sprint
    if (input.crouch && !p.prevCrouchPressed && p.rollTimer <= 0 && p.backstepTimer <= 0) {
      if (p.isSprinting && !p.isCrouching && p.stamina >= 15 && normLen > 0.2) {
        p.isCrouching = true;
        p.sprintLatched = false;
        p.stamina = Math.max(0, p.stamina - 15);
        p.staminaDelay = 0.55;
        p.iFrameTimer = Math.max(p.iFrameTimer, 0.24);
        p.vx = nx * (p.char.moveSpeed * 2.15);
        p.vz = nz * (p.char.moveSpeed * 2.15);
        soundFX.playDash();
        this.spawnParticles(p.x, p.y + 0.1, p.z, '#94a3b8', 7);
      } else {
        p.isCrouching = !p.isCrouching;
        if (p.isCrouching) p.sprintLatched = false;
      }
    }
    p.prevCrouchPressed = input.crouch;

    // Buffer Remnant 2 Cross / A (Auto-Vault near low barrier, otherwise Dodge Roll / Backstep), Jump & Melee
    if (input.dodge && !p.prevDodgePressed) {
      const checkX = p.x + (normLen > 0.15 ? nx : Math.sin(p.aimAngle)) * 1.45;
      const checkZ = p.z + (normLen > 0.15 ? nz : Math.cos(p.aimAngle)) * 1.45;
      const nearLowCover =
        this.arena &&
        p.grounded &&
        this.hitsBlockingObstacle(checkX, checkZ, 0.5) &&
        !this.hitsTallObstacle(checkX, checkZ);
      if (nearLowCover) {
        p.bufferedJump = 0.14;
        p.isCrouching = false;
      } else {
        p.bufferedDodge = 0.18;
      }
    }
    p.prevDodgePressed = input.dodge;
    if (input.jump && !p.prevJumpPressed) {
      p.bufferedJump = 0.14;
      p.isCrouching = false;
    }
    p.prevJumpPressed = input.jump;
    if (input.melee || (input.fire && isMeleePrimary)) p.bufferedMelee = 0.14;

    // 5. 4-Weight-Tier Dodge Roll (directional) OR Neutral Backstep Evade (no direction)
    const spec = p.weightSpec;
    const isDirectionalDodge = normLen > 0.12;
    const dodgeCost = isDirectionalDodge
      ? spec.staminaCost
      : Math.round(spec.staminaCost * 0.72);
    const canCancelAction =
      p.meleeSwingTimer <= 0.14 && p.rollTimer <= 0 && p.backstepTimer <= 0;

    if (
      p.bufferedDodge > 0 &&
      p.dashCooldown <= 0 &&
      p.rollRecoveryTimer <= 0 &&
      canCancelAction &&
      p.stamina >= dodgeCost
    ) {
      p.bufferedDodge = 0;
      p.isCrouching = false;
      p.reloadTimer = 0; // Dodge-cancels active reload cleanly
      p.meleeSwingTimer = 0;
      const echoBonus = p.char.id === 'echo_chrono' ? 0.75 : 1.0;
      p.dashCooldown = spec.cooldown * echoBonus * this.mods.dashCooldownMult;
      p.stamina = Math.max(0, p.stamina - dodgeCost);
      p.staminaDelay = 0.62;
      soundFX.playDash();

      // Nyx Reaper Passive (Parkour Footwork): dodging grants +30% speed & +25% fire rate for 2.5s
      if (p.char.id === 'nyx_reaper') {
        p.passiveHasteTimer = 2.5;
        p.passiveFireBuffTimer = 2.5;
      }
      // Echo Chrono Passive (Ghost Reflexes): rolling leaves a 2.6m stasis slow pulse
      if (p.char.id === 'echo_chrono') {
        this.spawnRingVfx(p.x, p.z, '#38bdf8', 0.35, 2.75, 0.38);
        for (const z of this.zombies) {
          if (Math.hypot(z.x - p.x, z.z - p.z) <= 2.6 + z.radius) {
            z.slowTimer = Math.max(z.slowTimer, 2.2);
          }
        }
      }

      if (isDirectionalDodge) {
        // Directional Motion-Curve Dodge Roll (or Ultra-Heavy Belly-Flop)
        p.rollTotal = spec.rollDuration;
        p.rollTimer = spec.rollDuration;
        p.rollRecoveryTimer = spec.recoveryTime;
        p.iFrameTimer = spec.iFrameWindow;
        p.rollDirX = nx;
        p.rollDirZ = nz;
        // Align body briefly into roll vector for crisp kinetic directionality
        p.aimAngle = Math.atan2(nx, nz);
        this.spawnRingVfx(
          p.x,
          p.z,
          spec.color,
          0.35,
          spec.isFlop ? 2.1 : 1.5,
          0.25
        );
        if (p.slotIndex === this.localSlotIndex) {
          this.spawnComicPop(
            p.x,
            p.y + 1.45,
            p.z,
            spec.isFlop ? 'THUD!' : 'WHOOSH!',
            '#F8FAFC',
            '#0F172A',
            'slash',
            0.85
          );
        }
      } else {
        // Neutral Dodge (Remnant 2 Backstep Evade away from sightline)
        const backYaw = isOtsLead ? this.camYaw : p.aimAngle;
        p.backstepTotal = spec.backstepDuration;
        p.backstepTimer = spec.backstepDuration;
        p.rollRecoveryTimer = spec.recoveryTime * 0.65;
        p.iFrameTimer = spec.backstepIFrames;
        p.rollDirX = -Math.sin(backYaw);
        p.rollDirZ = -Math.cos(backYaw);
        this.spawnRingVfx(p.x, p.z, spec.color, 0.28, 1.15, 0.2);
        if (p.slotIndex === this.localSlotIndex) {
          this.spawnComicPop(p.x, p.y + 1.4, p.z, 'ZIP!', '#7DD3FC', '#0C1929', 'slash', 0.8);
        }
      }
    }

    // 6. Jump / Vault over low barriers (Auto-Vault on Cross/A near cover OR Left Alt on KB)
    if (
      p.bufferedJump > 0 &&
      p.grounded &&
      p.rollTimer <= 0 &&
      p.backstepTimer <= 0 &&
      p.rollRecoveryTimer <= 0
    ) {
      p.bufferedJump = 0;
      p.vy = 9.4;
      p.grounded = false;
      soundFX.playDash();
    }

    if (input.sprintHold && normLen > 0.15) {
      p.isCrouching = false;
    }

    p.isSprinting =
      (input.sprintHold || p.sprintLatched) &&
      normLen > 0.15 &&
      !p.isCrouching &&
      p.rollTimer <= 0 &&
      p.backstepTimer <= 0 &&
      p.rollRecoveryTimer <= 0 &&
      !p.isAiming &&
      !p.isGuarding &&
      p.stamina > 4;

    if (p.isSprinting) {
      p.stamina = Math.max(0, p.stamina - 16 * dt);
      p.staminaDelay = 0.55;
    }

    const passiveSpeedMult =
      p.passiveHasteTimer > 0
        ? p.char.id === 'nyx_reaper'
          ? 1.3
          : p.char.id === 'crimson_vamp'
            ? 1.15
            : 1.0
        : 1.0;

    const speed =
      p.char.moveSpeed *
      this.mods.moveSpeedMult *
      passiveSpeedMult *
      (p.isSprinting ? 1.44 : p.isCrouching ? 0.62 : p.isAiming || p.isGuarding ? 0.7 : 1.0);

    // 3D Horizontal Momentum + Motion-Driven Dodge Curve + Authentic 4-Phase Martial Shoulder Roll
    if (p.rollTimer > 0) {
      const prevT = 1 - p.rollTimer / Math.max(0.01, p.rollTotal);
      p.rollTimer = Math.max(0, p.rollTimer - dt);
      const t = 1 - p.rollTimer / Math.max(0.01, p.rollTotal);

      let rollSpeed: number;
      if (t < 0.18) {
        const ramp = 1 - Math.pow(1 - t / 0.18, 2);
        rollSpeed = THREE.MathUtils.lerp(spec.burstSpeed * 0.78, spec.burstSpeed * 1.08, ramp);
      } else if (t < 0.64) {
        const carry = (t - 0.18) / 0.46;
        rollSpeed = THREE.MathUtils.lerp(spec.burstSpeed * 1.08, spec.burstSpeed * 0.84, carry);
      } else {
        const brake = (t - 0.64) / 0.36;
        const easeDecel = 1 - Math.pow(1 - brake, 2.35);
        rollSpeed = THREE.MathUtils.lerp(spec.burstSpeed * 0.84, spec.endSpeed, easeDecel);
      }

      p.vx = p.rollDirX * rollSpeed;
      p.vz = p.rollDirZ * rollSpeed;
      p.rig.bodyGroup.rotation.x = 0;
      p.rig.bodyGroup.rotation.z = 0;
      p.rig.bodyGroup.position.y = 0;

      // Spider-Verse Hybrid Timing: silky 60fps velocity with snappy 12fps stepped dodge pose keyframes
      const tPose = stepSteps(t, Math.max(5, Math.round(p.rollTotal * 12)));

      if (spec.isFlop) {
        // Ultra-Heavy Belly-Flop: braced forward dive -> heavy chest slam -> push-up rise
        if (tPose < 0.58) {
          const u = tPose / 0.58;
          const s = u * u * (3 - 2 * u);
          p.rig.rollPivot.rotation.set(THREE.MathUtils.lerp(0, 1.46, s), 0, 0);
          p.rig.rollPivot.position.y = THREE.MathUtils.lerp(0.88, 0.34, s) + Math.sin(u * Math.PI) * 0.24;
          p.rig.torsoGroup.rotation.set(THREE.MathUtils.lerp(0, -0.22, s), 0, 0);
          p.rig.headGroup.rotation.x = THREE.MathUtils.lerp(0, -0.45, s);
          p.rig.leftLeg.rotation.x = THREE.MathUtils.lerp(0, 0.42, s);
          p.rig.rightLeg.rotation.x = THREE.MathUtils.lerp(0, 0.28, s);
          p.rig.leftKnee.rotation.x = THREE.MathUtils.lerp(0, 0.55, s);
          p.rig.rightKnee.rotation.x = THREE.MathUtils.lerp(0, 0.62, s);
          p.rig.leftArm.rotation.set(-1.55, 0.15, 0.3);
          p.rig.rightArm.rotation.set(-1.55, -0.15, -0.3);
        } else {
          if (prevT < 0.58) {
            this.cameraShake = Math.max(this.cameraShake, 0.22);
            p.landingDip = 0.24;
            this.spawnParticles(p.x, p.y + 0.15, p.z, '#94a3b8', 8);
            this.spawnRingVfx(p.x, p.z, spec.color, 0.4, 2.35, 0.3);
          }
          const u = (tPose - 0.58) / 0.42;
          const s = u * u * (3 - 2 * u);
          p.rig.rollPivot.rotation.set(THREE.MathUtils.lerp(1.46, 0.24, s), 0, 0);
          p.rig.rollPivot.position.y = THREE.MathUtils.lerp(0.32, 0.72, s);
          p.rig.torsoGroup.rotation.set(THREE.MathUtils.lerp(-0.18, 0.22, s), 0, 0);
          p.rig.headGroup.rotation.x = THREE.MathUtils.lerp(-0.35, 0, s);
          p.rig.leftLeg.rotation.x = THREE.MathUtils.lerp(0.38, -0.62, s);
          p.rig.rightLeg.rotation.x = THREE.MathUtils.lerp(0.28, 0.35, s);
          p.rig.leftKnee.rotation.x = THREE.MathUtils.lerp(0.5, 0.82, s);
          p.rig.rightKnee.rotation.x = THREE.MathUtils.lerp(0.55, 0.68, s);
          p.rig.leftArm.rotation.set(THREE.MathUtils.lerp(-1.45, -0.62, s), 0.14, 0.18);
          p.rig.rightArm.rotation.set(THREE.MathUtils.lerp(-1.45, -0.36, s), -0.06, -0.1);
        }
        p.rig.leftElbow.rotation.set(-0.55, 0, 0);
        p.rig.rightElbow.rotation.set(-0.55, 0, 0);
      } else {
        // Authentic 4-Phase Combat Diagonal Shoulder Roll around center-of-mass rollPivot (12fps stepped comic pose)
        if (tPose < 0.22) {
          // Phase 1: Athletic crouch-dive entry + diagonal shoulder dip & chin tuck
          const u = tPose / 0.22;
          const s = u * u * (3 - 2 * u);
          p.rig.rollPivot.position.y = THREE.MathUtils.lerp(0.88, 0.44, s);
          p.rig.rollPivot.rotation.set(
            THREE.MathUtils.lerp(0, 0.96, s),
            THREE.MathUtils.lerp(0, -0.24, s),
            THREE.MathUtils.lerp(0, -0.36, s)
          );
          p.rig.torsoGroup.rotation.set(THREE.MathUtils.lerp(0, 0.56, s), 0, 0);
          p.rig.headGroup.rotation.x = THREE.MathUtils.lerp(0, 0.62, s);
          p.rig.leftLeg.rotation.x = THREE.MathUtils.lerp(0, -1.08, s);
          p.rig.rightLeg.rotation.x = THREE.MathUtils.lerp(0, -0.76, s);
          p.rig.leftKnee.rotation.x = THREE.MathUtils.lerp(0, 1.52, s);
          p.rig.rightKnee.rotation.x = THREE.MathUtils.lerp(0, 1.38, s);
          p.rig.leftArm.rotation.set(THREE.MathUtils.lerp(-0.62, -1.38, s), 0.38, 0.46);
          p.rig.rightArm.rotation.set(THREE.MathUtils.lerp(-0.36, -1.28, s), -0.34, -0.38);
          p.rig.leftElbow.rotation.set(-0.95 * s, 0, 0);
          p.rig.rightElbow.rotation.set(-0.95 * s, 0, 0);
          p.rig.weaponGroup.rotation.set(
            THREE.MathUtils.lerp(0, 0.36, s),
            THREE.MathUtils.lerp(0, -0.92, s),
            THREE.MathUtils.lerp(0, 0.42, s)
          );
        } else if (tPose < 0.72) {
          // Phase 2: Tight tucked diagonal shoulder tumble hugging the ground
          const u = (tPose - 0.22) / 0.5;
          const easeTumble = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
          const cantArc = Math.sin(u * Math.PI);
          p.rig.rollPivot.position.y = 0.42 + cantArc * 0.08;
          p.rig.rollPivot.rotation.set(
            THREE.MathUtils.lerp(0.96, Math.PI * 2 - 0.38, easeTumble),
            -0.24 * cantArc,
            -0.36 * cantArc
          );
          p.rig.torsoGroup.rotation.set(0.62, 0, 0);
          p.rig.headGroup.rotation.x = 0.72;
          p.rig.leftLeg.rotation.x = -1.52;
          p.rig.rightLeg.rotation.x = -1.36;
          p.rig.leftKnee.rotation.x = 2.02;
          p.rig.rightKnee.rotation.x = 1.92;
          p.rig.leftArm.rotation.set(-1.42, 0.42, 0.52);
          p.rig.rightArm.rotation.set(-1.34, -0.38, -0.44);
          p.rig.leftElbow.rotation.set(-1.15, 0, 0);
          p.rig.rightElbow.rotation.set(-1.15, 0, 0);
          p.rig.weaponGroup.rotation.set(0.36, -0.92, 0.42);
          if (prevT < 0.44 && t >= 0.44) {
            this.spawnParticles(p.x, p.y + 0.14, p.z, '#78716c', 4);
          }
        } else {
          // Phase 3: Explosive staggered knee-plant uncoil & combat lunge recovery
          const u = (tPose - 0.72) / 0.28;
          const s = 1 - Math.pow(1 - u, 2.2);
          p.rig.rollPivot.position.y = THREE.MathUtils.lerp(0.45, 0.66, s);
          p.rig.rollPivot.rotation.set(
            THREE.MathUtils.lerp(Math.PI * 2 - 0.38, Math.PI * 2, s),
            0,
            0
          );
          p.rig.torsoGroup.rotation.set(THREE.MathUtils.lerp(0.6, 0.24, s), 0, 0);
          p.rig.headGroup.rotation.x = THREE.MathUtils.lerp(0.68, 0.04, s);
          // Staggered combat lunge: front foot plants, back knee trails low
          p.rig.leftLeg.rotation.x = THREE.MathUtils.lerp(-1.42, -0.78, s);
          p.rig.leftKnee.rotation.x = THREE.MathUtils.lerp(1.98, 0.96, s);
          p.rig.rightLeg.rotation.x = THREE.MathUtils.lerp(-1.28, 0.46, s);
          p.rig.rightKnee.rotation.x = THREE.MathUtils.lerp(1.88, 0.72, s);
          p.rig.leftArm.rotation.set(THREE.MathUtils.lerp(-1.38, -0.62, s), THREE.MathUtils.lerp(0.4, 0.14, s), THREE.MathUtils.lerp(0.5, 0.18, s));
          p.rig.rightArm.rotation.set(THREE.MathUtils.lerp(-1.3, -0.36, s), THREE.MathUtils.lerp(-0.36, -0.06, s), THREE.MathUtils.lerp(-0.42, -0.1, s));
          p.rig.leftElbow.rotation.set(THREE.MathUtils.lerp(-1.15, -0.35, s), 0, 0);
          p.rig.rightElbow.rotation.set(THREE.MathUtils.lerp(-1.15, -0.35, s), 0, 0);
          p.rig.weaponGroup.rotation.set(
            THREE.MathUtils.lerp(0.36, 0.04, s),
            THREE.MathUtils.lerp(-0.92, 0.02, s),
            THREE.MathUtils.lerp(0.42, 0, s)
          );
          if (prevT < 0.78 && t >= 0.78) {
            this.spawnParticles(p.x, p.y + 0.08, p.z, '#a8a29e', 4);
          }
        }
      }
    } else if (p.backstepTimer > 0) {
      p.backstepTimer = Math.max(0, p.backstepTimer - dt);
      const t = 1 - p.backstepTimer / Math.max(0.01, p.backstepTotal);

      let backSpeed: number;
      if (t < 0.2) {
        backSpeed = spec.backstepBurstSpeed;
      } else if (t < 0.6) {
        backSpeed = THREE.MathUtils.lerp(
          spec.backstepBurstSpeed,
          spec.backstepBurstSpeed * 0.78,
          (t - 0.2) / 0.4
        );
      } else {
        const brake = (t - 0.6) / 0.4;
        backSpeed = THREE.MathUtils.lerp(
          spec.backstepBurstSpeed * 0.78,
          spec.endSpeed * 0.55,
          1 - Math.pow(1 - brake, 2.2)
        );
      }

      p.vx = p.rollDirX * backSpeed;
      p.vz = p.rollDirZ * backSpeed;
      // Athletic crouched backstep hop with stepped 12fps Spider-Verse pose snap (keeps barrel trained forward!)
      const tBackPose = stepSteps(t, Math.max(4, Math.round(p.backstepTotal * 12)));
      const hop = Math.sin(tBackPose * Math.PI);
      p.rig.bodyGroup.rotation.set(0, p.aimAngle, 0);
      p.rig.bodyGroup.position.y = 0;
      p.rig.rollPivot.position.y = 0.74 + hop * 0.24;
      p.rig.rollPivot.rotation.set(-hop * 0.14, 0, 0);
      p.rig.torsoGroup.rotation.set(0.22 - hop * 0.28, 0, 0);
      p.rig.leftLeg.rotation.x = -0.48 * hop - 0.18;
      p.rig.leftKnee.rotation.x = 0.88 * hop + 0.35;
      p.rig.rightLeg.rotation.x = 0.36 * hop + 0.12;
      p.rig.rightKnee.rotation.x = 0.74 * hop + 0.24;
    } else if (p.rollRecoveryTimer > 0) {
      p.rollRecoveryTimer = Math.max(0, p.rollRecoveryTimer - dt);
      // Phase 4: Crisp boot-plant braking & smooth stand-up from combat lunge
      p.vx = THREE.MathUtils.damp(p.vx, nx * speed * 0.38, 22, dt);
      p.vz = THREE.MathUtils.damp(p.vz, nz * speed * 0.38, 22, dt);
      p.rig.bodyGroup.rotation.x = 0;
      p.rig.bodyGroup.rotation.z = 0;
      p.rig.bodyGroup.position.y = 0;
      // Normalize rollPivot.rotation.x cleanly near 0 before damping
      if (p.rig.rollPivot.rotation.x > Math.PI) {
        p.rig.rollPivot.rotation.x -= Math.PI * 2;
      }
      p.rig.rollPivot.rotation.x = THREE.MathUtils.damp(p.rig.rollPivot.rotation.x, 0, 22, dt);
      p.rig.rollPivot.rotation.y = THREE.MathUtils.damp(p.rig.rollPivot.rotation.y, 0, 22, dt);
      p.rig.rollPivot.rotation.z = THREE.MathUtils.damp(p.rig.rollPivot.rotation.z, 0, 22, dt);
      p.rig.rollPivot.position.y = THREE.MathUtils.damp(p.rig.rollPivot.position.y, 0.88 - p.landingDip, 18, dt);
      p.rig.torsoGroup.rotation.x = THREE.MathUtils.damp(p.rig.torsoGroup.rotation.x, 0.08, 18, dt);
      p.rig.leftLeg.rotation.x = THREE.MathUtils.damp(p.rig.leftLeg.rotation.x, 0, 18, dt);
      p.rig.rightLeg.rotation.x = THREE.MathUtils.damp(p.rig.rightLeg.rotation.x, 0, 18, dt);
      p.rig.leftKnee.rotation.x = THREE.MathUtils.damp(p.rig.leftKnee.rotation.x, 0, 18, dt);
      p.rig.rightKnee.rotation.x = THREE.MathUtils.damp(p.rig.rightKnee.rotation.x, 0, 18, dt);
      p.rig.leftArm.rotation.x = THREE.MathUtils.damp(p.rig.leftArm.rotation.x, -0.62, 18, dt);
      p.rig.leftArm.rotation.y = THREE.MathUtils.damp(p.rig.leftArm.rotation.y, 0.14, 18, dt);
      p.rig.leftArm.rotation.z = THREE.MathUtils.damp(p.rig.leftArm.rotation.z, 0.18, 18, dt);
      p.rig.rightArm.rotation.x = THREE.MathUtils.damp(p.rig.rightArm.rotation.x, -0.36, 18, dt);
      p.rig.rightArm.rotation.y = THREE.MathUtils.damp(p.rig.rightArm.rotation.y, -0.06, 18, dt);
      p.rig.rightArm.rotation.z = THREE.MathUtils.damp(p.rig.rightArm.rotation.z, -0.1, 18, dt);
    } else {
      const targetVx = nx * speed;
      const targetVz = nz * speed;
      const accelRate = !p.grounded ? 6.5 : normLen > 0.1 ? 14 : 10;
      p.vx = THREE.MathUtils.damp(p.vx, targetVx, accelRate, dt);
      p.vz = THREE.MathUtils.damp(p.vz, targetVz, accelRate, dt);
    }

    p.x += p.vx * dt;
    p.z += p.vz * dt;

    // Vertical Gravity + Terrain Elevation Grounding + Landing Dip Spring
    const groundY = groundHeightAt(p.x, p.z);
    if (!p.grounded || p.y > groundY + 0.02) {
      const preImpactVy = p.vy;
      p.vy -= 26 * dt;
      p.y += p.vy * dt;
      if (p.y <= groundY) {
        if (!p.wasGrounded && preImpactVy < -2.5) {
          p.landingDip = Math.min(0.24, Math.abs(preImpactVy) * 0.02 + 0.09);
        }
        p.y = groundY;
        p.vy = 0;
        p.grounded = true;
      }
    } else {
      p.y = groundY;
      p.vy = 0;
      p.grounded = true;
    }
    p.wasGrounded = p.grounded;
    p.landingDip = THREE.MathUtils.damp(p.landingDip, 0, 14, dt);

    // Arena boundary, vaultable obstacles, AND player-vs-zombie capsule collision
    this.constrainToArenaAndObstacles(p, 0.58, p.y - groundY);
    this.resolvePlayerZombieCollision(p, p.y - groundY);
    this.constrainToArenaAndObstacles(p, 0.58, p.y - groundY);
    p.rig.root.position.set(p.x, p.y, p.z);

    // Cloth cape sway physics
    const horizSpeed = Math.hypot(p.vx, p.vz);
    if (p.rig.capeNode) {
      p.rig.capeNode.rotation.x = THREE.MathUtils.damp(
        p.rig.capeNode.rotation.x,
        0.14 + Math.min(0.68, horizSpeed * 0.055) + Math.sin(elapsed * 5 + p.slotIndex) * 0.04,
        10,
        dt
      );
    }

    // Procedural Articulated Stride (Hips + Knees + Torso Lean + Breathing + Airborne Tuck)
    if (p.rollTimer <= 0 && p.backstepTimer <= 0 && p.rollRecoveryTimer <= 0) {
      if (p.rig.rollPivot.rotation.x > Math.PI) p.rig.rollPivot.rotation.x -= Math.PI * 2;
      p.rig.rollPivot.rotation.x = THREE.MathUtils.damp(p.rig.rollPivot.rotation.x, 0, 18, dt);
      p.rig.rollPivot.rotation.y = THREE.MathUtils.damp(p.rig.rollPivot.rotation.y, 0, 18, dt);
      p.rig.rollPivot.rotation.z = THREE.MathUtils.damp(p.rig.rollPivot.rotation.z, 0, 18, dt);
      p.rig.bodyGroup.rotation.x = 0;
      p.rig.bodyGroup.rotation.z = 0;
      p.rig.bodyGroup.position.y = 0;

      const speedNorm = Math.min(1.45, horizSpeed / Math.max(0.1, p.char.moveSpeed));
      const crouchYOff = p.isCrouching ? 0.26 : 0;
      if (!p.grounded) {
        // Athletic airborne vault tuck
        p.rig.leftLeg.rotation.x = THREE.MathUtils.damp(p.rig.leftLeg.rotation.x, -0.58, 14, dt);
        p.rig.rightLeg.rotation.x = THREE.MathUtils.damp(p.rig.rightLeg.rotation.x, 0.25, 14, dt);
        p.rig.leftKnee.rotation.x = THREE.MathUtils.damp(p.rig.leftKnee.rotation.x, 0.98, 14, dt);
        p.rig.rightKnee.rotation.x = THREE.MathUtils.damp(p.rig.rightKnee.rotation.x, 0.65, 14, dt);
        p.rig.rollPivot.position.y = THREE.MathUtils.damp(p.rig.rollPivot.position.y, 0.88, 12, dt);
      } else if (speedNorm > 0.08) {
        p.walkPhase += dt * (p.isSprinting ? 14.5 : p.isCrouching ? 8.6 : 11.2) * Math.min(1.3, speedNorm);
        const sAmp = Math.min(1, speedNorm);
        const lSwing = Math.sin(p.walkPhase);
        const crouchBias = p.isCrouching ? -0.34 : 0;
        p.rig.leftLeg.rotation.x = crouchBias + lSwing * (p.isSprinting ? 0.82 : p.isCrouching ? 0.45 : 0.62) * sAmp;
        p.rig.rightLeg.rotation.x = crouchBias - lSwing * (p.isSprinting ? 0.82 : p.isCrouching ? 0.45 : 0.62) * sAmp;
        // Realistic trailing-phase knee flexion
        p.rig.leftKnee.rotation.x =
          (p.isCrouching ? 0.75 : 0) + Math.max(0, -Math.sin(p.walkPhase - 0.55)) * (p.isSprinting ? 1.15 : 0.82) * sAmp;
        p.rig.rightKnee.rotation.x =
          (p.isCrouching ? 0.75 : 0) + Math.max(0, Math.sin(p.walkPhase - 0.55)) * (p.isSprinting ? 1.15 : 0.82) * sAmp;
        p.rig.rollPivot.position.y = THREE.MathUtils.damp(
          p.rig.rollPivot.position.y,
          0.88 - crouchYOff + Math.abs(Math.sin(p.walkPhase)) * 0.048 * sAmp - p.landingDip,
          16,
          dt
        );
      } else {
        p.rig.leftLeg.rotation.x = THREE.MathUtils.damp(p.rig.leftLeg.rotation.x, p.isCrouching ? -0.45 : 0, 12, dt);
        p.rig.rightLeg.rotation.x = THREE.MathUtils.damp(p.rig.rightLeg.rotation.x, p.isCrouching ? 0.25 : 0, 12, dt);
        p.rig.leftKnee.rotation.x = THREE.MathUtils.damp(p.rig.leftKnee.rotation.x, p.isCrouching ? 0.92 : 0.05, 12, dt);
        p.rig.rightKnee.rotation.x = THREE.MathUtils.damp(p.rig.rightKnee.rotation.x, p.isCrouching ? 0.88 : 0.05, 12, dt);
        p.rig.rollPivot.position.y = THREE.MathUtils.damp(
          p.rig.rollPivot.position.y,
          0.88 - crouchYOff + Math.sin(elapsed * 2.8 + p.slotIndex) * 0.014 - p.landingDip,
          14,
          dt
        );
      }

      const targetPitch = p.isSprinting ? 0.18 : p.isCrouching ? 0.24 : p.isAiming ? 0.05 : speedNorm * 0.06;
      p.bodyPitch = THREE.MathUtils.damp(p.bodyPitch, targetPitch, 12, dt);
      p.rig.torsoGroup.rotation.x = p.bodyPitch;

      const lateralVel = Math.cos(p.aimAngle) * p.vx - Math.sin(p.aimAngle) * p.vz;
      const targetLean = THREE.MathUtils.clamp(-lateralVel * 0.02, -0.14, 0.14);
      p.leanAngle = THREE.MathUtils.damp(p.leanAngle, targetLean, 10, dt);
      p.rig.torsoGroup.rotation.z = p.leanAngle;
    } else {
      p.bodyPitch = 0;
      p.leanAngle = 0;
    }

    // Decay weapon kickback & volumetric muzzle flash timer
    p.weaponRecoil = THREE.MathUtils.damp(p.weaponRecoil, 0, 15, dt);
    if (p.meleeSwingTimer > 0) {
      p.meleeSwingTimer = Math.max(0, p.meleeSwingTimer - dt);
    }

    // Realistic Two-Handed Weapon Holding & Analytical 2-Bone Arm IK (with 12fps Spider-Verse stepped combat poses!)
    if (p.rollTimer <= 0) {
      const activeStance = p.activeSlot === 'sidearm' ? 'pistol' : p.rig.primaryStance;
      p.rig.torsoGroup.rotation.y = 0;
      const steppedRecoil = stepSteps(Math.min(1, p.weaponRecoil), 5);
      const rawMeleeFrac = p.meleeSwingTimer > 0 ? 1 - p.meleeSwingTimer / 0.24 : 0;
      const steppedMelee = rawMeleeFrac > 0 ? stepSteps(rawMeleeFrac, 4) : 0;
      poseCharacterArmsForWeapon(p.rig, {
        stance: activeStance,
        aimPitch: isOtsLead ? this.camPitch : 0,
        isAiming: p.isAiming,
        isSprinting: p.isSprinting,
        recoil: steppedRecoil,
        reloadFrac: p.reloadTimer > 0 ? 1 - p.reloadTimer / Math.max(0.01, p.reloadTotal) : 0,
        meleeSwing: steppedMelee,
        runCycle: p.walkPhase,
      });
      if (p.isGuarding) {
        p.rig.weaponGroup.rotation.set(0.15, -0.95, 0.35);
      }
      // Snappy 12fps stepped upper-body Special Move animation layered cleanly over 60fps stride
      if (p.specialMoveTimer > 0) {
        const smProgress = 1 - p.specialMoveTimer / Math.max(0.01, p.specialMoveTotal);
        const steppedSpecial = stepSteps(smProgress, Math.max(4, Math.round(p.specialMoveTotal * 12)));
        poseCharacterSpecialMove(p.rig, {
          style: p.specialMoveStyle,
          progress: steppedSpecial,
        });
      }
    }

    // Volumetric 3D Muzzle Flash Star + Compensator Flame Flicker
    if (p.muzzleFlashTimer > 0) {
      p.muzzleFlashTimer = Math.max(0, p.muzzleFlashTimer - dt);
      const gunStyle = p.activeSlot === 'primary' ? p.char.weapon.gunVisual : 'sidearm';
      const isSuppressed = gunStyle === 'mp5sd' || gunStyle === 'as_val';
      const isNoFlash = gunStyle === 'compound_bow' || gunStyle === 'katana';
      if (!isNoFlash && p.muzzleFlashTimer > 0) {
        p.rig.muzzleFlashMesh.visible = true;
        p.rig.muzzleFlashMesh.rotation.z = Math.random() * Math.PI * 2;
        const flashScale = isSuppressed
          ? 0.38
          : gunStyle === 'barrett_m82' || gunStyle === 'm870_pump' || gunStyle === 'benelli_m4' || gunStyle === 'coach_gun'
            ? 1.48
            : 0.96;
        const fade = Math.min(1, p.muzzleFlashTimer / 0.045);
        p.rig.muzzleFlashMesh.scale.set(
          flashScale * (0.75 + Math.random() * 0.35) * fade,
          flashScale * (0.75 + Math.random() * 0.35) * fade,
          flashScale * (0.85 + Math.random() * 0.45) * fade
        );
      } else {
        p.rig.muzzleFlashMesh.visible = false;
      }
    } else if (p.rig.muzzleFlashMesh.visible) {
      p.rig.muzzleFlashMesh.visible = false;
    }

    let nearestZ: ActiveZombie | null = null;
    let nearestDist = Infinity;
    for (const z of this.zombies) {
      const d = Math.hypot(z.x - p.x, z.z - p.z);
      if (d < nearestDist) {
        nearestDist = d;
        nearestZ = z;
      }
    }

    if (p.rollTimer > 0) {
      // Lock facing into roll trajectory while somersaulting for kinetic clarity
      p.aimAngle = this.dampAngle(p.aimAngle, Math.atan2(p.rollDirX, p.rollDirZ), 26, dt);
    } else if (isOtsLead) {
      if (
        input.fire ||
        input.melee ||
        p.isAiming ||
        p.isGuarding ||
        this.lockedTargetId !== null ||
        normLen <= 0.1
      ) {
        p.aimAngle = this.dampAngle(p.aimAngle, this.camYaw, 18, dt);
      } else {
        const moveYaw = Math.atan2(nx, nz);
        p.aimAngle = this.dampAngle(p.aimAngle, moveYaw, 15, dt);
      }
    } else {
      if (input.hasManualAim && Math.hypot(input.aimX, input.aimZ) > 0.05) {
        p.aimAngle = this.dampAngle(p.aimAngle, Math.atan2(input.aimX, input.aimZ), 20, dt);
      } else if (nearestZ && nearestDist <= p.char.weapon.range + 4) {
        p.aimAngle = this.dampAngle(p.aimAngle, Math.atan2(nearestZ.x - p.x, nearestZ.z - p.z), 16, dt);
      } else if (normLen > 0.1) {
        p.aimAngle = this.dampAngle(p.aimAngle, Math.atan2(nx, nz), 16, dt);
      }
    }
    p.rig.bodyGroup.rotation.y = p.aimAngle;

    // 7. Remnant 2 Melee Strike (Hip R2 without L2 on Controller OR KeyF on KB OR primary melee fire)
    if (
      p.rollTimer <= 0 &&
      p.backstepTimer <= 0 &&
      p.meleeCooldown <= 0 &&
      p.bufferedMelee > 0
    ) {
      p.bufferedMelee = 0;
      this.performMeleeCombo(p);
      if (this.coopRole !== 'offline' && !p.isRemote) {
        coopClient.sendCombatEvent({
          kind: 'melee',
          x: p.x,
          y: p.y,
          z: p.z,
          dirX: Math.sin(p.aimAngle),
          dirZ: Math.cos(p.aimAngle),
        });
      }
    }

    // 8. Responsive R2 / Left-Click Trigger Gate: Hip-Fire & ADS Fire!
    // Automatics hold-fire smoothly; Semi-Autos fire immediately on press with generous 0.22s chamber buffer;
    // Melee-primary weapons swing cleanly on R2 so R2 NEVER silently drops input!
    const isAutoWeapon = this.isActiveWeaponAutomatic(p);
    if (!input.fire) {
      p.bufferedSemiFire = 0;
      p.passiveSustainedFire = Math.max(0, p.passiveSustainedFire - dt * 1.4);
    } else {
      if (p.bufferedSemiFire > 0) {
        p.bufferedSemiFire = Math.max(0, p.bufferedSemiFire - dt);
      }
      if (!isAutoWeapon && !p.prevFirePressed) {
        p.bufferedSemiFire = 0.22;
      }
      if (isMeleePrimary && !p.prevFirePressed && p.meleeCooldown <= 0) {
        p.bufferedMelee = 0.16;
      }
      if (p.char.id === 'soren_pyro') {
        p.passiveSustainedFire = Math.min(1, p.passiveSustainedFire + dt * 0.55);
      }
    }
    p.prevFirePressed = input.fire;

    const triggerRequestsShot = isAutoWeapon ? input.fire : input.fire && p.bufferedSemiFire > 0;
    if (
      p.rollTimer <= 0 &&
      p.backstepTimer <= 0 &&
      !isMeleePrimary &&
      p.reloadTimer <= 0 &&
      triggerRequestsShot &&
      p.fireCooldown <= 0
    ) {
      p.bufferedSemiFire = 0;
      if (activeMaxMag > 0 && activeAmmo <= 0) {
        p.reloadTimer = activeReloadTime;
        p.reloadTotal = activeReloadTime;
        soundFX.playSwap();
      } else {
        this.firePlayerWeapon(p, isOtsLead);
      }
    }

    // 9. Remnant 2 Weapon Mod Activation (R1 alone on Controller / G on KB)
    if (input.modFire && !p.prevModPressed && p.modCharge >= 100) {
      this.fireWeaponMod(p, isOtsLead);
      if (this.coopRole !== 'offline' && !p.isRemote) {
        coopClient.sendCombatEvent({
          kind: 'mod',
          x: p.x,
          y: p.y,
          z: p.z,
          dirX: Math.sin(p.aimAngle),
          dirZ: Math.cos(p.aimAngle),
          color: p.loadout.mod.color,
        });
      }
    }
    p.prevModPressed = input.modFire;

    // 10. Remnant 2 Archetype Special Move (L1+R1 Chord on Controller / Q on KB)
    if (input.skill) {
      if (input.l1Held) {
        p.l1ChordUsed = true;
      }
      if (p.powerCooldown <= 0) {
        this.activatePlayerPower(p);
        if (this.coopRole !== 'offline' && !p.isRemote) {
          coopClient.sendCombatEvent({
            kind: 'special',
            x: p.x,
            y: p.y,
            z: p.z,
            dirX: Math.sin(p.aimAngle),
            dirZ: Math.cos(p.aimAngle),
            style: p.specialMoveStyle,
            color: p.specialMoveColor,
          });
        }
      }
    }
  }

  private isActiveWeaponAutomatic(p: ActivePlayer): boolean {
    if (p.activeSlot === 'sidearm') return false;
    const style = p.char.weapon.gunVisual;
    return (
      style === 'm4a1' ||
      style === 'ak47' ||
      style === 'mp5sd' ||
      style === 'mp7_smg' ||
      style === 'p90_bullpup' ||
      style === 'm60_lmg' ||
      style === 'as_val' ||
      style === 'aa12_drum' ||
      style === 'dual_glock'
    );
  }

  private performMeleeCombo(p: ActivePlayer) {
    p.meleeCooldown = 0.36;
    p.meleeSwingTimer = 0.24;
    p.comboStep += 1;
    p.stamina = Math.max(0, p.stamina - 10);
    p.staminaDelay = 0.4;

    // Forward melee lunge physics impulse
    const fwdX = Math.sin(p.aimAngle);
    const fwdZ = Math.cos(p.aimAngle);
    p.vx += fwdX * 7.5;
    p.vz += fwdZ * 7.5;

    soundFX.playMeleeSwing();
    const kuroMult =
      p.char.id === 'kuro_ronin' ? 1 + p.passiveMeleeStacks * 0.2 : 1.0;
    const cleaveDmg =
      (p.char.weapon.meleeArc ? p.char.weapon.damage : 42) *
      this.mods.damageMult *
      kuroMult *
      (p.comboStep % 3 === 0 ? 1.35 : 1.0);

    this.spawnRingVfx(
      p.x + fwdX * 1.35,
      p.z + fwdZ * 1.35,
      p.char.visuals.accentColor,
      0.45,
      2.6,
      0.22
    );

    let hitAny = false;
    for (let i = this.zombies.length - 1; i >= 0; i--) {
      const z = this.zombies[i];
      const dx = z.x - p.x;
      const dz = z.z - p.z;
      const d = Math.hypot(dx, dz);
      if (d <= 3.5 + z.radius) {
        const dot = (dx * fwdX + dz * fwdZ) / Math.max(0.01, d);
        if (dot > 0.12 || d < 1.35) {
          hitAny = true;
          this.damageZombie(z, cleaveDmg, p.slotIndex, 5.5, p.x, p.z, false, true, false);
        }
      }
    }
    if (hitAny) {
      p.modCharge = Math.min(100, p.modCharge + 14);
      if (p.slotIndex === this.localSlotIndex) {
        const isFinisher = p.comboStep % 3 === 0;
        this.triggerHitStop(isFinisher ? 0.068 : 0.048, isFinisher ? 0.013 : 0.008);
        this.spawnComicPop(
          p.x + fwdX * 1.6,
          p.y + 1.55,
          p.z + fwdZ * 1.6,
          isFinisher ? 'CRUNCH!' : 'SLASH!',
          isFinisher ? '#FDE047' : '#F8FAFC',
          '#9F1239',
          isFinisher ? 'jagged' : 'slash',
          isFinisher ? 1.15 : 0.96
        );
      }
      // Kuro Ronin Passive (Iaido Flow): melee hits restore +16 Stamina & stack up to +60% cleave damage
      if (p.char.id === 'kuro_ronin') {
        p.stamina = Math.min(p.maxStamina, p.stamina + 16);
        p.passiveMeleeStacks = Math.min(3, p.passiveMeleeStacks + 1);
        p.passiveMeleeStackTimer = 5.0;
      }
    }
  }

  private computeCrosshairWorldTarget(p: ActivePlayer): THREE.Vector3 {
    _raycaster.setFromCamera(_centerNdc, this.camera);
    const ro = _raycaster.ray.origin;
    const rd = _raycaster.ray.direction;

    let closestT = 48;
    let hitEnemyDirectly = false;

    for (const z of this.zombies) {
      const zHeight = z.kind === 'boss' ? 2.6 : z.kind === 'brute' ? 1.9 : 1.3;
      const headH = z.kind === 'boss' ? 2.55 : z.kind === 'brute' ? 1.88 : 1.42;
      const hitR = z.radius * 1.18;

      // Test both torso/heart center and head weakspot so vertical headshots converge accurately
      const targetsY = [z.y + headH, z.y + zHeight * 0.62];
      const radii = [z.radius * 0.72, hitR];
      for (let ti = 0; ti < 2; ti++) {
        const ocX = ro.x - z.x;
        const ocY = ro.y - targetsY[ti];
        const ocZ = ro.z - z.z;
        const b = ocX * rd.x + ocY * rd.y + ocZ * rd.z;
        const c = ocX * ocX + ocY * ocY + ocZ * ocZ - radii[ti] * radii[ti];
        const disc = b * b - c;
        if (disc >= 0) {
          const t = -b - Math.sqrt(disc);
          if (t > 1.0 && t < closestT) {
            closestT = t;
            hitEnemyDirectly = true;
          }
        }
      }
    }

    // Gentle bullet magnetism: if center ray narrowly misses, bend onto nearest zombie inside soft cone
    if (!hitEnemyDirectly) {
      let bestMagnetZ: ActiveZombie | null = null;
      let bestMagnetT = 36;
      for (const z of this.zombies) {
        const zHeight = z.kind === 'boss' ? 2.6 : z.kind === 'brute' ? 1.9 : 1.3;
        const cx = z.x;
        const cy = z.y + zHeight * 0.62;
        const cz = z.z;
        const magnetR = z.radius * 1.2 + (p.isAiming ? 0.48 : 0.34);

        const ocX = ro.x - cx;
        const ocY = ro.y - cy;
        const ocZ = ro.z - cz;
        const b = ocX * rd.x + ocY * rd.y + ocZ * rd.z;
        const c = ocX * ocX + ocY * ocY + ocZ * ocZ - magnetR * magnetR;
        const disc = b * b - c;
        if (disc >= 0) {
          const t = -b - Math.sqrt(disc);
          if (t > 1.0 && t < bestMagnetT) {
            bestMagnetT = t;
            bestMagnetZ = z;
          }
        }
      }
      if (bestMagnetZ) {
        const zHeight =
          bestMagnetZ.kind === 'boss' ? 2.6 : bestMagnetZ.kind === 'brute' ? 1.9 : 1.3;
        _v3Aim.set(bestMagnetZ.x, bestMagnetZ.y + zHeight * 0.62, bestMagnetZ.z);
        return _v3Aim;
      }
    }

    // Raymarch terrain & blocking cover so aiming steeply down or at walls lands precisely on crosshair
    if (!hitEnemyDirectly) {
      for (let t = 2.0; t <= closestT; t += 1.6) {
        const rx = ro.x + rd.x * t;
        const ry = ro.y + rd.y * t;
        const rz = ro.z + rd.z * t;
        const gy = groundHeightAt(rx, rz);
        if (ry <= gy + 0.08 || (this.arena && this.hitsBlockingObstacle(rx, rz, Math.max(0, ry - gy)))) {
          closestT = t;
          break;
        }
      }
    }

    _v3Aim.set(
      ro.x + rd.x * closestT,
      ro.y + rd.y * closestT,
      ro.z + rd.z * closestT
    );
    return _v3Aim;
  }

  private firePlayerWeapon(p: ActivePlayer, isOtsLead: boolean) {
    const isPrimary = p.activeSlot === 'primary';
    const w = isPrimary ? p.char.weapon : null;
    const s = !isPrimary ? p.loadout.sidearm : null;

    p.passiveShotCount += 1;

    // Character Passive Fire Rate Modifiers (Soren Pyro, Nyx Reaper, Ripper Saw)
    let passiveFireRateMult = 1.0;
    if (p.char.id === 'soren_pyro') {
      passiveFireRateMult *= 1 + p.passiveSustainedFire * 0.25;
    }
    if ((p.char.id === 'nyx_reaper' || p.char.id === 'ripper_saw') && p.passiveFireBuffTimer > 0) {
      passiveFireRateMult *= 1.25;
    }

    const fireRate = (w ? w.fireRate : s!.fireRate) * this.mods.fireRateMult * passiveFireRateMult;
    p.fireCooldown = 1 / fireRate;
    p.muzzleFlashTimer = 0.08;

    const isFullMagFirstShot =
      isPrimary && p.loadout.primaryMagSize > 0 && p.primaryAmmo === p.loadout.primaryMagSize;

    if (isPrimary && p.loadout.primaryMagSize > 0) {
      p.primaryAmmo = Math.max(0, p.primaryAmmo - 1);
    } else if (!isPrimary) {
      p.sidearmAmmo = Math.max(0, p.sidearmAmmo - 1);
    }

    const totalShots = (w ? w.projectilesPerShot : s!.projectilesPerShot) + this.mods.extraProjectile;
    // Kael Deadeye Passive (Steady Breath): +28% crit chance while zoomed in / ADS
    const passiveCritAdd = p.char.id === 'kael_deadeye' && p.isAiming ? 0.28 : 0;
    const isCrit = Math.random() < p.char.critChance + this.mods.critBonus + passiveCritAdd;

    let passiveDmgMult = 1.0;
    // Titus Gunner Passive (Forged Rebar Armor): below 50% HP grants +25% weapon damage
    if (p.char.id === 'titus_gunner' && p.hp <= p.maxHp * 0.5) {
      passiveDmgMult *= 1.25;
    }

    // Omega Sniper Passive (.50 Cal Overkill): first round of full mag or post-weakspot-kill deals +45% dmg & 2.8m blast
    let omegaOverkillTriggered = false;
    if (p.char.id === 'omega_sniper' && (isFullMagFirstShot || p.passiveOverkillReady)) {
      omegaOverkillTriggered = true;
      p.passiveOverkillReady = false;
      passiveDmgMult *= 1.45;
    }

    const baseDmg = w ? w.damage : s!.damage;
    const dmg = baseDmg * this.mods.damageMult * passiveDmgMult * (isCrit ? 1.65 : 1);
    const projColor = omegaOverkillTriggered ? '#f59e0b' : w ? w.projectileColor : s!.projectileColor;
    const projSize = w ? w.projectileSize : s!.projectileSize;
    const spreadBase = (w ? w.spreadRad : s!.spreadRad) * (p.isAiming ? 0.32 : 1.0);
    const projSpeed = w ? w.projectileSpeed : s!.projectileSpeed;
    const range = w ? w.range : s!.range;

    // Brock Breacher Passive (Iron Resolve): every 3rd shot deals +40% stagger knockback & restores +10 Stamina
    let knockback = w ? w.knockback : s!.knockback;
    if (p.char.id === 'brock_breacher' && p.passiveShotCount % 3 === 0) {
      knockback *= 1.4;
      p.stamina = Math.min(p.maxStamina, p.stamina + 10);
      this.spawnRingVfx(p.x, p.z, '#f59e0b', 0.35, 1.9, 0.2);
    }

    // Sylvie Hunter Passive (Apex Tracker): +1 bonus overpenetration pierce
    const pierce =
      (w ? w.pierce : 0) + this.mods.pierceBonus + (p.char.id === 'sylvie_hunter' ? 1 : 0);

    // Jax Demolisher Passive (Blast Padding): +25% explosion radius
    let explosionRadius =
      (w?.explosionRadius ?? 0) + this.mods.explosionBonus + (omegaOverkillTriggered ? 2.8 : 0);
    if (p.char.id === 'jax_demolisher' && explosionRadius > 0) {
      explosionRadius *= 1.25;
    }

    const chainCount = w?.chainCount ?? s?.chainCount ?? 0;
    // Soren Pyro Passive (Suppressive Tracer Fire): rounds ignite targets for 24 fire DPS
    const burnDps = Math.max(
      w?.burnDps ?? s?.burnDps ?? 0,
      p.char.id === 'soren_pyro' ? 24 : 0
    );
    // Mira Frost Passive (Foam Extinguisher Coat): hits slow infected 40%
    const slowFactor = Math.max(
      w?.slowFactor ?? 0,
      p.char.id === 'mira_frost' ? 0.4 : 0
    );
    const poisonDps = w?.poisonDps ?? s?.poisonDps ?? 0;
    const boomerang = Boolean(w?.boomerang);

    // Weapon-class recoil kick, bloom, and tactile rumble
    const gunStyle = w?.gunVisual;
    const isHeavyKick =
      gunStyle === 'barrett_m82' ||
      gunStyle === 'm24_bolt' ||
      gunStyle === 'coach_gun' ||
      gunStyle === 'm870_pump' ||
      gunStyle === 'benelli_m4' ||
      gunStyle === 'm32_grenade';
    const isAutoLight =
      gunStyle === 'mp5sd' ||
      gunStyle === 'mp7_smg' ||
      gunStyle === 'p90_bullpup' ||
      gunStyle === 'dual_glock' ||
      gunStyle === 'as_val' ||
      gunStyle === 'm60_lmg';

    const isShotgun =
      gunStyle === 'coach_gun' ||
      gunStyle === 'm870_pump' ||
      gunStyle === 'benelli_m4' ||
      gunStyle === 'aa12_drum';
    const isSuppressed = gunStyle === 'mp5sd' || gunStyle === 'as_val';
    const isBow = gunStyle === 'compound_bow';

    // Drive physical shoulder/receiver recoil kickback
    p.weaponRecoil = Math.min(1.0, p.weaponRecoil + (isHeavyKick ? 0.92 : isAutoLight ? 0.34 : 0.56));

    if (isOtsLead) {
      const bloomAdd = isHeavyKick ? 12.5 : isAutoLight ? 4.8 : 7.2;
      const kickAdd = isHeavyKick ? 0.022 : isAutoLight ? 0.0055 : 0.0095;
      this.crosshairSpread = Math.min(36, this.crosshairSpread + bloomAdd);
      this.recoilPitch = Math.min(0.085, this.recoilPitch + kickAdd);
      if (isHeavyKick) {
        this.cameraShake = Math.max(this.cameraShake, 0.14);
      }
    }

    // Ensure world matrices reflect latest 2-bone weapon IK before reading barrel muzzle & ejection port
    p.rig.root.updateMatrixWorld(true);
    p.rig.muzzlePoint.getWorldPosition(_v3B);
    this.muzzleLight.color.set(isSuppressed ? '#fde68a' : '#fff7ed');
    this.muzzleLight.position.set(_v3B.x, _v3B.y, _v3B.z);
    this.muzzleLight.intensity = isBow ? 0 : isSuppressed ? 1.4 : isHeavyKick ? 4.8 : 3.4;

    soundFX.playShot(w ? w.id : 'revolver_heavy');

    // Subtle propellant gunsmoke puff at barrel crown & realistic brass/red-hull shell ejection
    if (!isBow) {
      this.spawnParticles(_v3B.x, _v3B.y, _v3B.z, '#94a3b8', isSuppressed ? 1 : 2);
      p.rig.ejectionPort.getWorldPosition(_v3C);
      this.spawnShellCasing(_v3C.x, _v3C.y, _v3C.z, p.aimAngle, isShotgun);
    }

    const padIdx = this.getGamepadIndexForPlayer(p);
    if (padIdx !== null) {
      this.rumbleController(
        padIdx,
        isHeavyKick ? 0.48 : 0.24,
        isHeavyKick ? 0.42 : 0.2,
        isHeavyKick ? 90 : 55
      );
    }

    let baseYaw = p.aimAngle;
    let baseDy = 0;

    if (isOtsLead) {
      const target3d = this.computeCrosshairWorldTarget(p);
      const tx = target3d.x - _v3B.x;
      const ty = target3d.y - _v3B.y;
      const tz = target3d.z - _v3B.z;
      const tLen = Math.hypot(tx, ty, tz) || 1;
      baseYaw = Math.atan2(tx, tz);
      baseDy = ty / tLen;
      p.aimAngle = baseYaw;
      p.rig.bodyGroup.rotation.y = baseYaw;
    }

    if (this.coopRole !== 'offline' && !p.isRemote) {
      coopClient.sendCombatEvent({
        kind: 'fire',
        x: _v3B.x,
        y: _v3B.y,
        z: _v3B.z,
        dirX: Math.sin(baseYaw),
        dirY: baseDy,
        dirZ: Math.cos(baseYaw),
        color: projColor,
      });
    }

    const hasGravityArc =
      w?.gunVisual === 'compound_bow' ||
      w?.gunVisual === 'm32_grenade' ||
      w?.gunVisual === 'coach_gun';

    const activeElement: ElementType = w
      ? resolveWeaponElement(w, p.char.id)
      : resolveSidearmElement(p.char);
    const elemMeta = ELEMENT_META[activeElement];

    // Elemental-tinted ballistic tracer color (warm gold kinetic vs vivid elemental signature)
    const tracerColor =
      activeElement !== 'physical'
        ? elemMeta.color
        : boomerang || gunStyle === 'm32_grenade'
          ? projColor
          : isBow
            ? '#e2e8f0'
            : isShotgun
              ? '#fed7aa'
              : '#fef3c7';

    for (let i = 0; i < totalShots; i++) {
      const spreadOffset =
        totalShots > 1
          ? (i / (totalShots - 1) - 0.5) * Math.max(0.14, spreadBase) +
            (Math.random() - 0.5) * 0.03
          : (Math.random() - 0.5) * spreadBase;
      const vertSpread = totalShots > 1 ? (Math.random() - 0.5) * Math.max(0.05, spreadBase * 0.45) : 0;
      const angle = baseYaw + spreadOffset;
      const dyClamped = THREE.MathUtils.clamp(baseDy + vertSpread, -0.94, 0.94);
      const horizScale = Math.sqrt(Math.max(0.12, 1 - dyClamped * dyClamped));
      const dx = Math.sin(angle) * horizScale;
      const dz = Math.cos(angle) * horizScale;
      const dy = dyClamped;

      const mat = this.getSharedBasicMat(tracerColor);
      const mesh = new THREE.Mesh(
        boomerang || gunStyle === 'm32_grenade' ? this.sphereGeo : this.tracerGeo,
        mat
      );
      if (boomerang) {
        mesh.scale.set(projSize * 1.3, 0.1, projSize * 1.3);
      } else if (gunStyle === 'm32_grenade') {
        mesh.scale.set(0.14, 0.14, 0.24);
      } else {
        // Needle-thin supersonic incandescent ballistic tracer streak
        const streakLen = isHeavyKick ? 1.85 : isShotgun ? 0.72 : isBow ? 0.95 : 1.35;
        const streakRad = isHeavyKick ? 0.042 : isShotgun ? 0.022 : 0.028;
        mesh.scale.set(streakRad / 0.028, streakRad / 0.028, streakLen);
      }
      mesh.position.set(_v3B.x, _v3B.y, _v3B.z);
      if (!boomerang) {
        mesh.lookAt(_v3B.x + dx, _v3B.y + dy, _v3B.z + dz);
      }
      this.scene.add(mesh);

      this.projectiles.push({
        mesh,
        ownerSlot: p.slotIndex,
        x: _v3B.x,
        y: _v3B.y,
        z: _v3B.z,
        dx,
        dy,
        dz,
        speed: isBow || gunStyle === 'm32_grenade' ? projSpeed : Math.max(projSpeed * 1.35, 58),
        gravity: hasGravityArc ? 0.16 : 0,
        damage: dmg,
        rangeLeft: range,
        maxRange: range,
        pierceLeft: pierce,
        knockback,
        radius: projSize + 0.24,
        explosionRadius,
        chainCount,
        burnDps,
        slowFactor,
        poisonDps,
        boomerang,
        returning: false,
        homing: false,
        hitIds: new Set<number>(),
        isEnemy: false,
        element: activeElement,
      });
    }
  }

  private fireWeaponMod(p: ActivePlayer, isOtsLead: boolean) {
    p.modCharge = 0;
    const mod = p.loadout.mod;
    p.specialMoveStyle = mod.id === 'void_lance' || mod.id === 'overflow_arc' ? 'siphon_burst' : 'fan_hammer';
    p.specialMoveTotal = 0.38;
    p.specialMoveTimer = 0.38;
    p.specialMoveColor = mod.color;
    this.specialFovPunch = Math.max(this.specialFovPunch, 3.6);
    soundFX.playPower();
    this.cameraShake = Math.max(this.cameraShake, 0.24);
    this.comicChromaticPulse = Math.max(this.comicChromaticPulse, 0.011);
    this.showBanner(`MOD: ${mod.name}`, 1.2);
    this.spawnParticles(p.x, p.y + 1.25, p.z, mod.color, 10);
    if (p.slotIndex === this.localSlotIndex) {
      this.spawnComicPop(
        p.x,
        p.y + 1.95,
        p.z,
        'MOD BURST!',
        '#FEF08A',
        '#1A111D',
        'burst',
        1.05
      );
    }

    const padIdx = this.getGamepadIndexForPlayer(p);
    if (padIdx !== null) this.rumbleController(padIdx, 0.45, 0.45, 130);

    p.rig.muzzlePoint.getWorldPosition(_v3B);
    let baseYaw = p.aimAngle;
    let baseDy = 0;
    if (isOtsLead) {
      const target3d = this.computeCrosshairWorldTarget(p);
      const tx = target3d.x - _v3B.x;
      const ty = target3d.y - (p.y + 1.1);
      const tz = target3d.z - _v3B.z;
      const tLen = Math.hypot(tx, ty, tz) || 1;
      baseYaw = Math.atan2(tx, tz);
      baseDy = ty / tLen;
    }

    const burstCount = mod.id === 'void_lance' || mod.id === 'scrap_shot' ? 3 : 1;
    const jaxBlastMult = p.char.id === 'jax_demolisher' ? 1.25 : 1.0;
    for (let i = 0; i < burstCount; i++) {
      const off = burstCount > 1 ? (i - 1) * 0.11 : 0;
      const ang = baseYaw + off;
      const horizScale = Math.sqrt(Math.max(0.15, 1 - baseDy * baseDy));
      const mesh = new THREE.Mesh(
        this.sphereGeo,
        this.getSharedBasicMat(mod.color)
      );
      mesh.scale.set(0.28, 0.28, 0.52);
      mesh.position.set(_v3B.x, p.y + 1.1, _v3B.z);
      mesh.rotation.y = ang;
      this.scene.add(mesh);

      this.projectiles.push({
        mesh,
        ownerSlot: p.slotIndex,
        x: _v3B.x,
        y: p.y + 1.1,
        z: _v3B.z,
        dx: Math.sin(ang) * horizScale,
        dy: baseDy,
        dz: Math.cos(ang) * horizScale,
        speed: 38,
        gravity: mod.id === 'scrap_shot' ? 0.2 : 0,
        damage: 115 * this.mods.damageMult,
        rangeLeft: 32,
        maxRange: 32,
        pierceLeft: mod.id === 'void_lance' ? 4 : 0,
        knockback: 7.5,
        radius: 0.45,
        explosionRadius:
          (mod.id === 'concussive_blast' || mod.id === 'witchfire' ? 4.2 : 1.6) * jaxBlastMult,
        chainCount: mod.id === 'overflow_arc' ? 4 : 0,
        burnDps: mod.id === 'witchfire' || mod.id === 'hot_shot' ? 32 : 0,
        slowFactor: 0,
        poisonDps: mod.id === 'scrap_shot' ? 28 : 0,
        boomerang: false,
        returning: false,
        homing: false,
        hitIds: new Set(),
        isEnemy: false,
      });
    }
  }

  private getSpecialMoveStyleForPower(powerId: PowerId): { style: SpecialMoveStyle; duration: number } {
    switch (powerId) {
      case 'seismic_slam':
      case 'shock_barricade':
      case 'sonic_boom':
        return { style: 'slam_charge', duration: 0.48 };
      case 'shadow_blink':
        return { style: 'blink_dash', duration: 0.42 };
      case 'turret_deploy':
      case 'drone_swarm':
        return { style: 'turret_drop', duration: 0.46 };
      case 'cryo_nova':
      case 'napalm_barrage':
      case 'plague_cloud':
      case 'chrono_field':
        return { style: 'nova_burst', duration: 0.52 };
      case 'blade_vortex':
      case 'rail_overcharge':
        return { style: 'whirlwind_slash', duration: 0.52 };
      case 'orbital_strike':
      case 'void_eruption':
        return { style: 'orbital_flare', duration: 0.54 };
      case 'healing_totem':
      case 'aegis_dome':
        return { style: 'totem_plant', duration: 0.48 };
      case 'tesla_storm':
        return { style: 'fan_hammer', duration: 0.48 };
      case 'gravity_well':
      case 'blood_siphon':
        return { style: 'siphon_burst', duration: 0.5 };
      case 'cluster_mine':
        return { style: 'mine_scatter', duration: 0.5 };
    }
  }

  private activatePlayerPower(p: ActivePlayer) {
    const pwr = p.char.power;
    // Lyra Spark Passive (Surgical Precision): 20% faster ability recharge
    const passiveCd = p.char.id === 'lyra_spark' ? 0.8 : 1.0;
    p.powerCooldown = pwr.cooldown * this.mods.cooldownMult * passiveCd;

    // Trigger snappy Special Move upper-body animation + armor aura + kinetic FOV punch (keeps 100% movement freedom!)
    const animSpec = this.getSpecialMoveStyleForPower(pwr.id);
    p.specialMoveStyle = animSpec.style;
    p.specialMoveTotal = animSpec.duration;
    p.specialMoveTimer = animSpec.duration;
    p.specialMoveColor = pwr.color;
    this.specialFovPunch = Math.max(this.specialFovPunch, 5.0);
    this.spawnRingVfx(p.x, p.z, pwr.color, 0.32, 2.2, 0.34);
    this.spawnParticles(p.x, p.y + 1.25, p.z, pwr.color, 14);
    this.showBanner(`${p.char.name.toUpperCase()} · ${pwr.name.toUpperCase()}`, 1.15);

    soundFX.playPower();
    this.cameraShake = Math.max(this.cameraShake, 0.28);

    const padIdx = this.getGamepadIndexForPlayer(p);
    if (padIdx !== null) this.rumbleController(padIdx, 0.55, 0.5, 170);

    const dmgScale = this.mods.damageMult;
    const jaxRad = p.char.id === 'jax_demolisher' ? 1.25 : 1.0;

    switch (pwr.id) {
      case 'seismic_slam':
      case 'shock_barricade':
      case 'sonic_boom': {
        this.spawnRingVfx(p.x, p.z, pwr.color, 0.6, 6.2, 0.42);
        this.damageZombiesInRadius(p.x, p.z, 6.2, 115 * dmgScale, p.slotIndex, 10, true);
        break;
      }
      case 'cryo_nova': {
        this.spawnRingVfx(p.x, p.z, pwr.color, 0.5, 7.0, 0.5);
        for (const z of this.zombies) {
          if (Math.hypot(z.x - p.x, z.z - p.z) <= 7.0) {
            z.slowTimer = 3.5;
            this.damageZombie(z, 95 * dmgScale, p.slotIndex, 2.5, p.x, p.z, false, true, false);
          }
        }
        break;
      }
      case 'shadow_blink': {
        this.spawnRingVfx(p.x, p.z, pwr.color, 0.4, 3.8, 0.35);
        this.damageZombiesInRadius(p.x, p.z, 3.8, 85 * dmgScale, p.slotIndex, 5);
        p.x += Math.sin(p.aimAngle) * 7.5;
        p.z += Math.cos(p.aimAngle) * 7.5;
        p.invulnTimer = 0.7;
        this.constrainToArenaAndObstacles(p, 0.58, 0);
        this.spawnRingVfx(p.x, p.z, pwr.color, 0.4, 3.2, 0.35);
        break;
      }
      case 'turret_deploy': {
        this.spawnTurret(
          p.x + Math.sin(p.aimAngle) * 1.4,
          p.z + Math.cos(p.aimAngle) * 1.4,
          p.slotIndex,
          pwr.color
        );
        break;
      }
      case 'orbital_strike':
      case 'void_eruption': {
        const tx = p.x + Math.sin(p.aimAngle) * 6.5;
        const tz = p.z + Math.cos(p.aimAngle) * 6.5;
        this.spawnRingVfx(tx, tz, pwr.color, 0.6, 6.8, 0.65);
        const beam = new THREE.Mesh(
          new THREE.CylinderGeometry(1.5, 1.5, 16, 14),
          new THREE.MeshBasicMaterial({
            color: pwr.color,
            transparent: true,
            opacity: 0.75,
          })
        );
        beam.position.set(tx, groundHeightAt(tx, tz) + 8, tz);
        this.scene.add(beam);
        this.vfxRings.push({
          mesh: beam,
          age: 0,
          maxAge: 0.45,
          startScale: 1,
          endScale: 0.15,
          yRise: 0,
        });
        this.damageZombiesInRadius(tx, tz, 6.8, 220 * dmgScale, p.slotIndex, 10, true);
        soundFX.playExplosion();
        break;
      }
      case 'napalm_barrage':
      case 'plague_cloud': {
        const kind = pwr.id === 'napalm_barrage' ? 'napalm' : 'plague';
        this.spawnHazardZone(p.x, p.z, 5.2, 5.5, kind, p.slotIndex, pwr.color, 44 * dmgScale);
        this.damageZombiesInRadius(p.x, p.z, 5.2, 85 * dmgScale, p.slotIndex, 4, kind === 'napalm');
        break;
      }
      case 'gravity_well': {
        const tx = p.x + Math.sin(p.aimAngle) * 6.0;
        const tz = p.z + Math.cos(p.aimAngle) * 6.0;
        this.spawnHazardZone(tx, tz, 6.5, 3.8, 'gravity', p.slotIndex, pwr.color, 48 * dmgScale);
        break;
      }
      case 'chrono_field': {
        this.spawnHazardZone(p.x, p.z, 7.5, 5.0, 'chrono', p.slotIndex, pwr.color, 18 * dmgScale);
        break;
      }
      case 'healing_totem':
      case 'aegis_dome': {
        const healAmt = pwr.id === 'healing_totem' ? 55 : 35;
        this.spawnRingVfx(p.x, p.z, pwr.color, 0.6, 6.5, 0.55);
        for (const ally of this.players) {
          if (!ally.downed) ally.hp = Math.min(ally.maxHp, ally.hp + healAmt);
        }
        this.damageZombiesInRadius(p.x, p.z, 5.5, 65 * dmgScale, p.slotIndex, 8);
        break;
      }
      case 'blade_vortex':
      case 'rail_overcharge': {
        const count = 12;
        for (let i = 0; i < count; i++) {
          const ang = (i / count) * Math.PI * 2;
          const dx = Math.sin(ang);
          const dz = Math.cos(ang);
          const mesh = new THREE.Mesh(
            this.sphereGeo,
            this.getSharedBasicMat(pwr.color)
          );
          mesh.scale.set(0.22, 0.14, 0.45);
          mesh.position.set(p.x, p.y + 1.05, p.z);
          mesh.rotation.y = ang;
          this.scene.add(mesh);
          this.projectiles.push({
            mesh,
            ownerSlot: p.slotIndex,
            x: p.x,
            y: p.y + 1.05,
            z: p.z,
            dx,
            dy: 0,
            dz,
            speed: 32,
            gravity: 0,
            damage: 78 * dmgScale,
            rangeLeft: 18,
            maxRange: 18,
            pierceLeft: 3,
            knockback: 4.5,
            radius: 0.42,
            explosionRadius: 0,
            chainCount: 0,
            burnDps: 0,
            slowFactor: 0,
            poisonDps: 0,
            boomerang: false,
            returning: false,
            homing: false,
            hitIds: new Set(),
            isEnemy: false,
          });
        }
        break;
      }
      case 'tesla_storm':
      case 'drone_swarm': {
        const count = 8;
        for (let i = 0; i < count; i++) {
          const ang = (i / count) * Math.PI * 2;
          const mesh = new THREE.Mesh(
            this.sphereGeo,
            this.getSharedBasicMat(pwr.color)
          );
          mesh.scale.setScalar(0.2);
          mesh.position.set(p.x, p.y + 1.4, p.z);
          this.scene.add(mesh);
          this.projectiles.push({
            mesh,
            ownerSlot: p.slotIndex,
            x: p.x,
            y: p.y + 1.4,
            z: p.z,
            dx: Math.sin(ang),
            dy: 0,
            dz: Math.cos(ang),
            speed: 22,
            gravity: 0,
            damage: 64 * dmgScale,
            rangeLeft: 26,
            maxRange: 26,
            pierceLeft: 0,
            knockback: 2.0,
            radius: 0.36,
            explosionRadius: 1.4,
            chainCount: 1,
            burnDps: 0,
            slowFactor: 0,
            poisonDps: 0,
            boomerang: false,
            returning: false,
            homing: true,
            hitIds: new Set(),
            isEnemy: false,
          });
        }
        break;
      }
      case 'cluster_mine': {
        soundFX.playExplosion();
        for (let i = 0; i < 6; i++) {
          const ang = (i / 6) * Math.PI * 2 + Math.random() * 0.3;
          const dist = 2.5 + Math.random() * 2.5;
          const mx = p.x + Math.sin(ang) * dist;
          const mz = p.z + Math.cos(ang) * dist;
          this.spawnRingVfx(mx, mz, pwr.color, 0.3, 3.2 * jaxRad, 0.35);
          this.damageZombiesInRadius(mx, mz, 3.2 * jaxRad, 95 * dmgScale, p.slotIndex, 6, true);
        }
        break;
      }
      case 'blood_siphon': {
        this.spawnRingVfx(p.x, p.z, pwr.color, 0.5, 6.2, 0.45);
        const hits = this.damageZombiesInRadius(p.x, p.z, 6.2, 115 * dmgScale, p.slotIndex, 5);
        p.hp = Math.min(p.maxHp, p.hp + 20 + hits * 4);
        break;
      }
    }
  }

  private spawnShellCasing(
    x: number,
    y: number,
    z: number,
    aimAngle: number,
    isShotgunHull = false
  ) {
    if (this.debris.length > 48) return;
    const mat = isShotgunHull
      ? this.getSharedStdMat('shotgun_hull', {
          color: '#b91c1c',
          metalness: 0.22,
          roughness: 0.35,
        })
      : this.getSharedStdMat('brass_casing', {
          color: '#eab308',
          metalness: 0.9,
          roughness: 0.2,
        });
    const mesh = new THREE.Mesh(this.shellGeo, mat);
    if (isShotgunHull) {
      mesh.scale.set(1.5, 1.5, 1.85);
    }
    mesh.position.set(x, y, z);
    this.scene.add(mesh);
    const rgtX = -Math.cos(aimAngle);
    const rgtZ = Math.sin(aimAngle);
    this.debris.push({
      mesh,
      x,
      y,
      z,
      vx: rgtX * (2.6 + Math.random() * 1.6) + (Math.random() - 0.5) * 0.8,
      vy: 3.1 + Math.random() * 1.4,
      vz: rgtZ * (2.6 + Math.random() * 1.6) + (Math.random() - 0.5) * 0.8,
      rx: 14,
      ry: 18,
      rz: 10,
      life: 0,
      maxLife: 1.8,
      bounce: 0.48,
    });
  }

  private spawnBreakableShards(x: number, y: number, z: number, color: string, count: number) {
    const mat = this.getSharedStdMat(`shard_${color}`, {
      color,
      roughness: 0.5,
      metalness: 0.4,
    });
    for (let i = 0; i < count; i++) {
      if (this.debris.length > 56) break;
      const mesh = new THREE.Mesh(this.shardGeo, mat);
      mesh.scale.set(0.8 + Math.random() * 0.9, 0.5 + Math.random() * 0.7, 0.8 + Math.random() * 0.9);
      mesh.position.set(x, y, z);
      this.scene.add(mesh);
      const ang = Math.random() * Math.PI * 2;
      const spd = 2.5 + Math.random() * 5.5;
      this.debris.push({
        mesh,
        x,
        y,
        z,
        vx: Math.cos(ang) * spd,
        vy: 3.8 + Math.random() * 4.2,
        vz: Math.sin(ang) * spd,
        rx: (Math.random() - 0.5) * 14,
        ry: (Math.random() - 0.5) * 14,
        rz: (Math.random() - 0.5) * 14,
        life: 0,
        maxLife: 2.2,
        bounce: 0.42,
      });
    }
  }

  private spawnBloodDecal(x: number, z: number, size = 1.6) {
    if (this.decals.length >= 42) {
      const oldest = this.decals.shift();
      if (oldest) {
        this.scene.remove(oldest.mesh);
        this.disposeMeshMaterial(oldest.mesh);
      }
    }
    const mat = new THREE.MeshBasicMaterial({
      map: this.bloodDecalTex,
      transparent: true,
      opacity: 0.94,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const mesh = new THREE.Mesh(this.decalGeo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.rotation.z = Math.random() * Math.PI * 2;
    mesh.scale.setScalar(size);
    mesh.position.set(x, groundHeightAt(x, z) + 0.035, z);
    this.scene.add(mesh);
    this.decals.push({ mesh, age: 0, maxAge: 20 });
  }

  private spawnSlimeDecal(x: number, z: number, size = 0.88) {
    if (this.decals.length >= 48) {
      const oldest = this.decals.shift();
      if (oldest) {
        this.scene.remove(oldest.mesh);
        this.disposeMeshMaterial(oldest.mesh);
      }
    }
    const mat = new THREE.MeshBasicMaterial({
      map: this.slimeDecalTex,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const mesh = new THREE.Mesh(this.decalGeo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.rotation.z = Math.random() * Math.PI * 2;
    mesh.scale.setScalar(size);
    mesh.position.set(x, groundHeightAt(x, z) + 0.03, z);
    this.scene.add(mesh);
    this.decals.push({ mesh, age: 0, maxAge: 14 });
  }

  private spawnBloodBurst(
    x: number,
    y: number,
    z: number,
    fromX: number,
    fromZ: number,
    count: number
  ) {
    const dx = x - fromX;
    const dz = z - fromZ;
    const d = Math.hypot(dx, dz) || 1;
    const dirX = dx / d;
    const dirZ = dz / d;
    for (let i = 0; i < count; i++) {
      if (this.particles.length > 180) break;
      const shade = i % 3 === 0 ? '#dc2626' : i % 2 === 0 ? '#991b1b' : '#450a0a';
      const mesh = new THREE.Mesh(
        this.particleGeo,
        this.getSharedBasicMat(shade)
      );
      mesh.scale.setScalar(0.8 + Math.random() * 0.9);
      mesh.position.set(x, y, z);
      this.scene.add(mesh);
      const speed = 2.5 + Math.random() * 5.8;
      this.particles.push({
        mesh,
        vx: dirX * speed + (Math.random() - 0.5) * 3.8,
        vy: 1.8 + Math.random() * 4.5,
        vz: dirZ * speed + (Math.random() - 0.5) * 3.8,
        life: 0,
        maxLife: 0.35 + Math.random() * 0.3,
      });
    }
  }

  private spawnGoreGibs(x: number, y: number, z: number, count: number) {
    const boneMat = this.getSharedStdMat('gib_bone', {
      color: '#cbd5e1',
      roughness: 0.65,
      metalness: 0.05,
    });
    const fleshMat = this.getSharedStdMat('gib_flesh', {
      color: '#580a10',
      roughness: 0.25,
      metalness: 0.05,
    });
    for (let i = 0; i < count; i++) {
      if (this.debris.length > 64) break;
      const isBone = i % 3 === 0;
      const mesh = new THREE.Mesh(this.shardGeo, isBone ? boneMat : fleshMat);
      mesh.scale.set(
        0.9 + Math.random() * 0.9,
        0.7 + Math.random() * 0.8,
        0.9 + Math.random() * 1.1
      );
      mesh.position.set(x, y, z);
      this.scene.add(mesh);
      const ang = Math.random() * Math.PI * 2;
      const spd = 2.8 + Math.random() * 5.2;
      this.debris.push({
        mesh,
        x,
        y,
        z,
        vx: Math.cos(ang) * spd,
        vy: 4.2 + Math.random() * 4.5,
        vz: Math.sin(ang) * spd,
        rx: (Math.random() - 0.5) * 16,
        ry: (Math.random() - 0.5) * 16,
        rz: (Math.random() - 0.5) * 16,
        life: 0,
        maxLife: 3.4,
        bounce: 0.35,
      });
    }
  }

  private updateRigidPhysics(dt: number) {
    // 1. Tumbling debris & ejected brass casings
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i];
      d.life += dt;
      d.vy -= 22 * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.z += d.vz * dt;
      const gy = groundHeightAt(d.x, d.z) + 0.05;
      if (d.y <= gy) {
        d.y = gy;
        if (Math.abs(d.vy) > 1.2) {
          d.vy = -d.vy * d.bounce;
        } else {
          d.vy = 0;
        }
        d.vx *= 0.82;
        d.vz *= 0.82;
        d.rx *= 0.7;
        d.ry *= 0.7;
        d.rz *= 0.7;
      }
      d.mesh.position.set(d.x, d.y, d.z);
      d.mesh.rotation.x += d.rx * dt;
      d.mesh.rotation.y += d.ry * dt;
      d.mesh.rotation.z += d.rz * dt;
      if (d.life >= d.maxLife) {
        this.scene.remove(d.mesh);
        this.disposeMeshMaterial(d.mesh);
        this.debris.splice(i, 1);
      }
    }

    // 2. Ragdoll Monster Corpses tumbling & settling on terrain
    for (let i = this.corpses.length - 1; i >= 0; i--) {
      const c = this.corpses[i];
      c.age += dt;
      c.vy -= 22 * dt;
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.z += c.vz * dt;
      const gy = groundHeightAt(c.x, c.z) + 0.14;
      if (c.y <= gy) {
        c.y = gy;
        if (Math.abs(c.vy) > 1.4) {
          c.vy = -c.vy * 0.28;
        } else {
          c.vy = 0;
        }
        c.vx *= 0.75;
        c.vz *= 0.75;
      }
      c.rotX = THREE.MathUtils.clamp(c.rotX + c.angVelX * dt, -Math.PI / 2, Math.PI / 2);
      c.rotZ = THREE.MathUtils.clamp(c.rotZ + c.angVelZ * dt, -0.5, 0.5);
      c.rig.torso.rotation.x = c.rotX;
      c.rig.torso.rotation.z = c.rotZ;

      const sinkOffset = c.age > c.maxAge - 0.6 ? (c.age - (c.maxAge - 0.6)) * 1.4 : 0;
      c.rig.root.position.set(c.x, c.y - sinkOffset, c.z);

      if (c.age >= c.maxAge) {
        this.scene.remove(c.rig.root);
        this.disposeObject3D(c.rig.root);
        this.corpses.splice(i, 1);
      }
    }

    // 3. Blood decals fade
    for (let i = this.decals.length - 1; i >= 0; i--) {
      const dc = this.decals[i];
      dc.age += dt;
      if (dc.age > dc.maxAge - 2.0) {
        const mat = dc.mesh.material as THREE.MeshBasicMaterial;
        mat.opacity = Math.max(0, ((dc.maxAge - dc.age) / 2.0) * 0.88);
      }
      if (dc.age >= dc.maxAge) {
        this.scene.remove(dc.mesh);
        this.disposeMeshMaterial(dc.mesh);
        this.decals.splice(i, 1);
      }
    }
  }

  private updateWorldPopups(dt: number) {
    for (let i = this.worldPopups.length - 1; i >= 0; i--) {
      const wp = this.worldPopups[i];
      wp.age += dt;
      wp.wy += dt * 1.35;
      if (wp.age >= 0.75) {
        this.worldPopups.splice(i, 1);
      }
    }
    for (let i = this.worldComicPops.length - 1; i >= 0; i--) {
      const cp = this.worldComicPops[i];
      cp.age += dt;
      cp.wy += dt * 0.85;
      if (cp.age >= cp.maxAge) {
        this.worldComicPops.splice(i, 1);
      }
    }
  }

  private spawnComicPop(
    wx: number,
    wy: number,
    wz: number,
    text: string,
    color: string,
    bgColor: string,
    variant: ComicPopVariant = 'burst',
    scale = 1.0,
    bypassCooldown = false
  ) {
    if (!bypassCooldown && this.comicPopCooldown > 0) return;
    if (!bypassCooldown) this.comicPopCooldown = 0.09;
    if (this.worldComicPops.length >= 7) this.worldComicPops.shift();
    this.worldComicPops.push({
      id: this.nextPopupId++,
      wx: wx + (Math.random() - 0.5) * 0.6,
      wy: wy + Math.random() * 0.28,
      wz: wz + (Math.random() - 0.5) * 0.6,
      text,
      color,
      bgColor,
      tiltDeg: (Math.random() > 0.5 ? 1 : -1) * (6 + Math.random() * 10),
      scale,
      variant,
      age: 0,
      maxAge: variant === 'scream' ? 0.68 : 0.56,
    });
  }

  private spawnDamagePopup(
    wx: number,
    wy: number,
    wz: number,
    amount: number,
    kind: 'normal' | 'crit' | 'weakspot' | 'evade' | 'proc',
    element?: ElementType,
    label?: string
  ) {
    if (this.worldPopups.length >= 12) this.worldPopups.shift();
    this.worldPopups.push({
      id: this.nextPopupId++,
      wx: wx + (Math.random() - 0.5) * 0.42,
      wy,
      wz,
      amount: kind === 'evade' ? 0 : Math.max(0, Math.round(amount)),
      kind,
      element,
      label,
      age: 0,
    });
  }

  private spawnTurret(x: number, z: number, ownerSlot: number, color: string) {
    const group = new THREE.Group();
    group.position.set(x, groundHeightAt(x, z), z);
    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(0.42, 0.56, 0.58, 10),
      new THREE.MeshStandardMaterial({
        color: '#334155',
        normalMap: this.armorMaps.normalMap,
        roughnessMap: this.armorMaps.roughnessMap,
        roughness: 0.42,
        metalness: 0.75,
      })
    );
    base.position.y = 0.29;
    const headGeo = new THREE.CylinderGeometry(0.22, 0.26, 0.74, 12);
    headGeo.rotateX(Math.PI / 2);
    const head = new THREE.Mesh(
      headGeo,
      new THREE.MeshStandardMaterial({
        color,
        emissive: color,
        emissiveIntensity: 1.4,
        roughness: 0.28,
        metalness: 0.55,
      })
    );
    head.position.y = 0.78;
    group.add(base, head);
    this.scene.add(group);
    this.turrets.push({ group, head, ownerSlot, x, z, life: 14, fireCd: 0.2 });
  }

  private spawnHazardZone(
    x: number,
    z: number,
    radius: number,
    life: number,
    kind: 'napalm' | 'plague' | 'chrono' | 'gravity' | 'enemy_acid',
    ownerSlot: number,
    color: string,
    dps: number
  ) {
    const mesh = new THREE.Mesh(
      this.discGeo,
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      })
    );
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, groundHeightAt(x, z) + 0.06, z);
    mesh.scale.setScalar(radius);
    this.scene.add(mesh);
    this.hazardZones.push({
      mesh,
      kind,
      ownerSlot,
      x,
      z,
      radius,
      life,
      tickCd: 0.1,
      dps,
    });
  }

  private updateTurrets(dt: number) {
    for (let i = this.turrets.length - 1; i >= 0; i--) {
      const t = this.turrets[i];
      t.life -= dt;
      if (t.life <= 0) {
        this.scene.remove(t.group);
        this.disposeObject3D(t.group);
        this.turrets.splice(i, 1);
        continue;
      }
      t.fireCd -= dt;
      if (t.fireCd <= 0 && this.zombies.length > 0) {
        let best: ActiveZombie | null = null;
        let bestD = 18;
        for (const z of this.zombies) {
          const d = Math.hypot(z.x - t.x, z.z - t.z);
          if (d < bestD) {
            bestD = d;
            best = z;
          }
        }
        if (best) {
          t.fireCd = 0.22;
          const ang = Math.atan2(best.x - t.x, best.z - t.z);
          t.head.rotation.y = ang;
          const ty = groundHeightAt(t.x, t.z) + 0.85;
          const mesh = new THREE.Mesh(
            this.sphereGeo,
            this.getSharedBasicMat('#22D3EE')
          );
          mesh.scale.set(0.12, 0.12, 0.3);
          mesh.position.set(t.x, ty, t.z);
          mesh.rotation.y = ang;
          this.scene.add(mesh);
          this.projectiles.push({
            mesh,
            ownerSlot: t.ownerSlot,
            x: t.x,
            y: ty,
            z: t.z,
            dx: Math.sin(ang),
            dy: 0,
            dz: Math.cos(ang),
            speed: 38,
            gravity: 0,
            damage: 20 * this.mods.damageMult,
            rangeLeft: 20,
            maxRange: 20,
            pierceLeft: 0,
            knockback: 1.4,
            radius: 0.28,
            explosionRadius: 0,
            chainCount: 0,
            burnDps: 0,
            slowFactor: 0,
            poisonDps: 0,
            boomerang: false,
            returning: false,
            homing: false,
            hitIds: new Set(),
            isEnemy: false,
          });
        }
      }
    }
  }

  private updateHazardZones(dt: number) {
    for (let i = this.hazardZones.length - 1; i >= 0; i--) {
      const hz = this.hazardZones[i];
      hz.life -= dt;
      if (hz.life <= 0) {
        this.scene.remove(hz.mesh);
        this.disposeMeshMaterial(hz.mesh);
        this.hazardZones.splice(i, 1);
        continue;
      }
      hz.tickCd -= dt;
      if (hz.kind === 'gravity') {
        for (const z of this.zombies) {
          const dx = hz.x - z.x;
          const dz = hz.z - z.z;
          const d = Math.hypot(dx, dz);
          if (d < hz.radius && d > 0.35) {
            z.vx += (dx / d) * 18 * dt;
            z.vz += (dz / d) * 18 * dt;
          }
        }
      } else if (hz.kind === 'chrono') {
        for (const z of this.zombies) {
          if (Math.hypot(z.x - hz.x, z.z - hz.z) <= hz.radius) {
            z.slowTimer = Math.max(z.slowTimer, 0.35);
          }
        }
      } else if (hz.kind === 'enemy_acid') {
        const mat = hz.mesh.material as THREE.MeshBasicMaterial;
        mat.opacity = 0.24 + Math.sin(this.elapsedSeconds * 11 + i) * 0.08;
        if (Math.random() < dt * 7) {
          const ang = Math.random() * Math.PI * 2;
          const r = Math.random() * hz.radius * 0.85;
          this.spawnParticles(
            hz.x + Math.cos(ang) * r,
            groundHeightAt(hz.x, hz.z) + 0.14,
            hz.z + Math.sin(ang) * r,
            '#84cc16',
            1
          );
        }
      }
      if (hz.tickCd <= 0) {
        hz.tickCd = 0.35;
        if (hz.kind === 'enemy_acid') {
          for (const pl of this.players) {
            if (pl.downed) continue;
            const dPl = Math.hypot(pl.x - hz.x, pl.z - hz.z);
            const hAbove = pl.y - groundHeightAt(pl.x, pl.z);
            if (dPl <= hz.radius && hAbove < 0.75) {
              this.damagePlayer(pl, Math.max(4, Math.round(hz.dps * 0.35)), false);
            }
          }
        } else {
          this.damageZombiesInRadius(
            hz.x,
            hz.z,
            hz.radius,
            hz.dps * 0.35,
            hz.ownerSlot,
            0.4,
            hz.kind === 'napalm'
          );
        }
      }
    }
  }

  private getZombieDisplayName(z: ActiveZombie): string {
    if (z.fusionCount >= 4) return `Apex Bio-Gestalt (x${z.fusionCount})`;
    if (z.fusionCount === 3) return `Flesh Gestalt (x3)`;
    if (z.fusionCount === 2) return `Fused Amalgam (x2)`;
    return ZOMBIE_TITLES[z.kind];
  }

  private removeFleshLinkBridge(hostId: number, donorId: number) {
    for (let i = this.fleshLinks.length - 1; i >= 0; i--) {
      const fl = this.fleshLinks[i];
      if (
        (fl.hostId === hostId && fl.donorId === donorId) ||
        (fl.hostId === donorId && fl.donorId === hostId) ||
        fl.hostId === hostId ||
        fl.donorId === hostId
      ) {
        fl.strands.forEach((s) => {
          this.scene.remove(s);
          this.disposeMeshMaterial(s);
        });
        this.fleshLinks.splice(i, 1);
      }
    }
  }

  private severMonsterLink(z: ActiveZombie, showNotice: boolean) {
    if (z.linkPartnerId === null && z.aiState !== 'linking') return;
    const partner =
      z.linkPartnerId !== null
        ? this.zombies.find((o) => o.id === z.linkPartnerId) ?? null
        : null;
    this.removeFleshLinkBridge(z.id, z.linkPartnerId ?? -1);

    z.linkPartnerId = null;
    z.linkProgress = 0;
    z.linkCooldown = 6.2;
    if (z.aiState === 'linking') z.aiState = 'chase';

    if (partner) {
      partner.linkPartnerId = null;
      partner.linkProgress = 0;
      partner.linkCooldown = 6.2;
      if (partner.aiState === 'linking') partner.aiState = 'chase';
      partner.staggerTimer = Math.max(partner.staggerTimer, 0.55);
      const mx = (z.x + partner.x) * 0.5;
      const mz = (z.z + partner.z) * 0.5;
      this.spawnBloodBurst(mx, groundHeightAt(mx, mz) + 1.05, mz, z.x, z.z, 14);
      if (showNotice) {
        this.spawnDamagePopup(mx, groundHeightAt(mx, mz) + 1.85, mz, 0, 'evade');
      }
    }
  }

  private tryInitiateMonsterLink() {
    if (this.monsterLinkCooldown > 0 || this.fleshLinks.length >= 2) return;
    for (let i = 0; i < this.zombies.length; i++) {
      const a = this.zombies[i];
      if (
        a.kind === 'boss' ||
        a.aiState !== 'chase' ||
        a.staggerTimer > 0 ||
        a.linkCooldown > 0 ||
        a.fusionCount >= 4 ||
        a.hp <= a.maxHp * 0.16
      ) {
        continue;
      }
      for (let j = i + 1; j < this.zombies.length; j++) {
        const b = this.zombies[j];
        if (
          b.kind === 'boss' ||
          b.aiState !== 'chase' ||
          b.staggerTimer > 0 ||
          b.linkCooldown > 0 ||
          a.fusionCount + b.fusionCount > 4 ||
          b.hp <= b.maxHp * 0.16
        ) {
          continue;
        }
        const d = Math.hypot(a.x - b.x, a.z - b.z);
        if (d <= 5.2 && d >= 0.85) {
          // Pick higher-mass monster as the host
          const host = a.maxHp >= b.maxHp ? a : b;
          const donor = host === a ? b : a;
          host.aiState = 'linking';
          donor.aiState = 'linking';
          host.linkPartnerId = donor.id;
          donor.linkPartnerId = host.id;
          host.linkProgress = 0;
          donor.linkProgress = 0;

          const strandMat = new THREE.MeshStandardMaterial({
            color: '#991b1b',
            emissive: '#e11d48',
            emissiveIntensity: 1.4,
            roughness: 0.22,
            metalness: 0.06,
          });
          const strands: THREE.Mesh[] = [];
          for (let s = 0; s < 3; s++) {
            const m = new THREE.Mesh(this.fleshStrandGeo, s === 0 ? strandMat : strandMat.clone());
            m.castShadow = false;
            this.scene.add(m);
            strands.push(m);
          }
          this.fleshLinks.push({
            hostId: host.id,
            donorId: donor.id,
            strands,
            age: 0,
          });
          this.monsterLinkCooldown = 4.2;
          soundFX.playZombieGrowl(false);
          if (!this.bannerText) {
            this.showBanner('Monsters Linking — Shoot Weakspots to Sever!', 2.2);
          }
          return;
        }
      }
    }
  }

  private fuseMonsters(host: ActiveZombie, donor: ActiveZombie) {
    this.removeFleshLinkBridge(host.id, donor.id);
    const donorIdx = this.zombies.indexOf(donor);
    if (donorIdx !== -1) {
      this.zombies.splice(donorIdx, 1);
    }
    this.scene.remove(donor.rig.root);
    this.disposeObject3D(donor.rig.root);

    if (this.lockedTargetId === donor.id) {
      this.lockedTargetId = host.id;
    }

    const prevCount = host.fusionCount;
    const newCount = Math.min(4, host.fusionCount + donor.fusionCount);
    host.fusionCount = newCount;
    host.linkPartnerId = null;
    host.linkProgress = 0;
    host.linkCooldown = 7.5;
    host.aiState = 'recover';
    host.aiTimer = 0.45;

    // Physically graft horror skulls, thrashing limbs, glowing tumors & flesh webs onto host!
    for (let stage = prevCount + 1; stage <= newCount; stage++) {
      graftFusedMonsterLimb(host.rig, stage);
    }

    const scaleBoost = 1 + (newCount - 1) * 0.22;
    host.rig.torso.scale.setScalar(host.baseScale * scaleBoost);
    host.radius = Math.min(1.42, host.radius + 0.16);
    host.maxHp += Math.round(donor.maxHp * 0.85);
    host.hp = Math.min(host.maxHp, host.hp + Math.round(donor.hp * 0.92));
    host.damage = Math.round(host.damage * 1.24);
    host.speed = Math.max(2.35, host.speed * 0.96);
    host.coreDrop += donor.coreDrop + 2;
    host.scoreValue += donor.scoreValue + 60;
    host.slamCooldown = Math.min(host.slamCooldown, 1.8);

    // Visceral Resident Evil transformation eruption
    this.spawnBloodBurst(host.x, host.y + 1.2, host.z, donor.x, donor.z, 24);
    this.spawnGoreGibs(host.x, host.y + 1.15, host.z, 6);
    this.spawnBloodDecal(host.x, host.z, 2.4);
    this.spawnRingVfx(host.x, host.z, '#e11d48', 0.45, 3.2, 0.42);
    this.cameraShake = Math.max(this.cameraShake, 0.24);
    soundFX.playZombieGrowl(true);

    const title =
      newCount >= 4
        ? 'APEX BIO-GESTALT FORMED (x4)!'
        : newCount === 3
          ? 'FLESH GESTALT FORMED (x3)!'
          : 'BIO-AMALGAMATION FORMED (x2)!';
    this.showBanner(title, 2.4);
  }

  private updateFleshLinks(dt: number, elapsed: number) {
    const up = _v3C.set(0, 1, 0);
    for (let i = this.fleshLinks.length - 1; i >= 0; i--) {
      const fl = this.fleshLinks[i];
      fl.age += dt;
      const host = this.zombies.find((z) => z.id === fl.hostId);
      const donor = this.zombies.find((z) => z.id === fl.donorId);
      if (
        !host ||
        !donor ||
        host.aiState !== 'linking' ||
        donor.aiState !== 'linking'
      ) {
        fl.strands.forEach((s) => {
          this.scene.remove(s);
          this.disposeMeshMaterial(s);
        });
        this.fleshLinks.splice(i, 1);
        continue;
      }

      const hostH = host.baseScale * (1 + (host.fusionCount - 1) * 0.22) * 1.1;
      const donorH = donor.baseScale * (1 + (donor.fusionCount - 1) * 0.22) * 1.1;

      for (let s = 0; s < fl.strands.length; s++) {
        const mesh = fl.strands[s];
        const yOff = (s - 1) * 0.24;
        const sideOff = (s - 1) * 0.16;
        const pulse = Math.sin(elapsed * 16 + s * 2.1) * 0.08;

        _v3A.set(host.x + sideOff, host.y + hostH + yOff + pulse, host.z);
        _v3B.set(donor.x - sideOff, donor.y + donorH + yOff - pulse, donor.z);

        const dist = _v3A.distanceTo(_v3B);
        mesh.position.copy(_v3A).add(_v3B).multiplyScalar(0.5);
        _v3Aim.subVectors(_v3B, _v3A).normalize();
        mesh.quaternion.setFromUnitVectors(up, _v3Aim);
        const thick = 0.85 + host.linkProgress * 0.85 + Math.sin(elapsed * 22 + s) * 0.22;
        mesh.scale.set(thick, Math.max(0.05, dist), thick);
        const mat = mesh.material as THREE.MeshStandardMaterial;
        mat.emissiveIntensity = 1.2 + host.linkProgress * 2.6 + Math.sin(elapsed * 18 + s) * 0.45;
      }
    }
  }

  private updateZombies(dt: number, elapsed: number) {
    if (this.monsterLinkCooldown > 0) this.monsterLinkCooldown -= dt;
    this.tryInitiateMonsterLink();

    for (let i = this.zombies.length - 1; i >= 0; i--) {
      const z = this.zombies[i];
      if (!z) continue;

      if (z.hitFlashTimer > 0) {
        z.hitFlashTimer -= dt;
        if (z.hitFlashTimer <= 0) {
          z.rig.bodyMat.emissive.set('#000000');
        }
      }
      if (z.weakspotFlashTimer > 0) {
        z.weakspotFlashTimer -= dt;
        z.rig.weakspotMat.emissiveIntensity = z.weakspotFlashTimer > 0 ? 7.5 : 2.1;
      }
      if (z.slowTimer > 0) z.slowTimer -= dt;
      if (z.attackCooldown > 0) z.attackCooldown -= dt;
      if (z.slamCooldown > 0) z.slamCooldown -= dt;
      if (z.staggerTimer > 0) z.staggerTimer -= dt;
      if (z.linkCooldown > 0) z.linkCooldown -= dt;
      if (z.pounceCooldown > 0) z.pounceCooldown -= dt;
      if (z.bioVolleyCooldown > 0) z.bioVolleyCooldown -= dt;

      let diedFromFire = false;
      z.elemDotTick += dt;
      const emitDotVfx = z.elemDotTick >= 0.48;
      if (emitDotVfx) z.elemDotTick = 0;

      if (z.burnTimer > 0) {
        z.burnTimer -= dt;
        const tickDmg = z.burnDps * dt;
        z.hp -= tickDmg;
        if (emitDotVfx) {
          this.spawnParticles(z.x, z.y + 1.15, z.z, '#FB923C', 2);
          this.spawnDamagePopup(z.x, z.y + 1.6, z.z, Math.max(2, z.burnDps * 0.48), 'normal', 'fire');
        }
        if (z.hp <= 0) diedFromFire = true;
      }
      if (z.bleedTimer > 0 && z.bleedStacks > 0 && z.hp > 0) {
        z.bleedTimer -= dt;
        const bleedDps = z.bleedStacks * 11;
        z.hp -= bleedDps * dt;
        if (emitDotVfx) {
          this.spawnParticles(z.x, z.y + 1.0, z.z, '#E11D48', 2);
          this.spawnDamagePopup(z.x, z.y + 1.45, z.z, Math.max(2, bleedDps * 0.48), 'normal', 'bleed');
        }
        if (z.bleedTimer <= 0) z.bleedStacks = 0;
      }
      if (z.corrosiveTimer > 0 && z.hp > 0) {
        z.corrosiveTimer -= dt;
        const acidDps = Math.max(14, z.poisonDps);
        z.hp -= acidDps * dt;
        if (emitDotVfx) {
          this.spawnParticles(z.x, z.y + 0.9, z.z, '#A3E635', 2);
          this.spawnDamagePopup(z.x, z.y + 1.35, z.z, Math.max(2, acidDps * 0.48), 'normal', 'corrosive');
        }
      } else if (z.poisonTimer > 0 && z.hp > 0) {
        z.poisonTimer -= dt;
        z.hp -= z.poisonDps * dt;
      }
      if (z.frostTimer > 0) {
        z.frostTimer -= dt;
        z.slowTimer = Math.max(z.slowTimer, 0.25);
        if (emitDotVfx) {
          this.spawnParticles(z.x, z.y + 1.1, z.z, '#67E8F9', 1);
        }
        if (z.frostTimer <= 0) z.frostStacks = 0;
      }
      if (z.shockTimer > 0) {
        z.shockTimer -= dt;
      }
      if (z.hp <= 0) {
        this.handleZombieDeath(z, -1, diedFromFire, z.x, z.z);
        continue;
      }

      // Pulse main heart + any grafted biomorphic weakspots
      const beat = 1 + Math.pow(Math.sin(elapsed * 5.2 + z.id), 4) * 0.25;
      if (z.rig.heartMesh) {
        z.rig.heartMesh.scale.setScalar(beat);
      }
      for (let w = 0; w < z.rig.extraWeakspots.length; w++) {
        const wBeat = 1 + Math.pow(Math.sin(elapsed * 5.8 + z.id + w * 1.4), 4) * 0.28;
        z.rig.extraWeakspots[w].scale.setScalar(wBeat);
      }

      if (z.rig.tendrils.length > 0) {
        for (let t = 0; t < z.rig.tendrils.length; t++) {
          const td = z.rig.tendrils[t];
          td.rotation.x = 0.35 + Math.sin(elapsed * 3.8 + t * 1.7) * 0.3;
        }
      }

      // Animate grafted Resident Evil extra heads & thrashing limbs asynchronously!
      for (let h = 0; h < z.rig.extraHeads.length; h++) {
        const eh = z.rig.extraHeads[h];
        const baseZ = (eh.userData.baseRotZ as number) ?? 0;
        const baseY = (eh.userData.baseRotY as number) ?? 0;
        eh.rotation.z = baseZ + Math.sin(elapsed * 11 + z.id + h * 2.3) * 0.18;
        eh.rotation.y = baseY + Math.cos(elapsed * 6.5 + h * 1.9) * 0.22;
        const ej = eh.userData.jawNode as THREE.Group | undefined;
        if (ej) {
          ej.rotation.x =
            z.aiState === 'windup' || z.aiState === 'linking'
              ? 0.85
              : 0.16 + Math.max(0, Math.sin(elapsed * 10.5 + z.id + h * 2.1)) * 0.38;
        }
      }
      for (let l = 0; l < z.rig.extraLimbs.length; l++) {
        const limb = z.rig.extraLimbs[l];
        const baseX = (limb.userData.baseRotX as number) ?? -0.4;
        const baseZ = (limb.userData.baseRotZ as number) ?? 0;
        const thrashAmp = z.aiState === 'windup' ? 1.05 : z.aiState === 'linking' ? 0.55 : 0.38;
        limb.rotation.x = baseX + Math.sin(elapsed * 7.5 + z.id + l * 1.8) * thrashAmp;
        limb.rotation.z = baseZ + Math.cos(elapsed * 5.8 + z.id + l * 2.4) * 0.28;
      }

      // Handle Resident Evil Biomorphic Linking Pull & Fusion
      if (z.aiState === 'linking') {
        const partner =
          z.linkPartnerId !== null
            ? this.zombies.find((o) => o.id === z.linkPartnerId) ?? null
            : null;
        if (!partner || partner.aiState !== 'linking' || z.staggerTimer > 0) {
          this.severMonsterLink(z, false);
        } else {
          const pdx = partner.x - z.x;
          const pdz = partner.z - z.z;
          const pDist = Math.hypot(pdx, pdz);
          z.linkProgress += dt / 1.65;
          if (pDist > 0.05) {
            const pullSpeed = 2.6 + z.linkProgress * 2.8;
            z.x += (pdx / pDist) * pullSpeed * dt;
            z.z += (pdz / pDist) * pullSpeed * dt;
            z.rig.torso.rotation.y = Math.atan2(pdx, pdz);
          }
          // Reaching, convulsing tentacles & screaming jaws during amalgamation
          z.rig.leftArm.rotation.x = -1.25 + Math.sin(elapsed * 16 + z.id) * 0.28;
          z.rig.rightArm.rotation.x = -1.25 - Math.sin(elapsed * 16 + z.id) * 0.28;
          z.rig.jawNode.rotation.x = 0.72;
          z.rig.eyeMat.emissiveIntensity = 6.2;
          z.rig.headGroup.rotation.z = Math.sin(elapsed * 22 + z.id) * 0.26;
          this.constrainToArenaAndObstacles(z, z.radius, 0);
          z.y = groundHeightAt(z.x, z.z);
          z.rig.root.position.set(z.x, z.y, z.z);

          // Host executes the fusion once merged or timer completes
          const isHost = z.maxHp > partner.maxHp || (z.maxHp === partner.maxHp && z.id < partner.id);
          if (isHost && (z.linkProgress >= 1.0 || (pDist < z.radius + partner.radius + 0.15 && z.linkProgress >= 0.42))) {
            this.fuseMonsters(z, partner);
            // Re-sync loop index in case splicing donor shifted indices
            i = Math.min(i, this.zombies.length);
          }
          continue;
        }
      }

      let target: ActivePlayer | null = null;
      let bestDist = Infinity;
      for (const p of this.players) {
        if (p.downed) continue;
        const d = Math.hypot(p.x - z.x, p.z - z.z);
        if (d < bestDist) {
          bestDist = d;
          target = p;
        }
      }

      // Apply knockback velocity & friction decay
      z.x += z.vx * dt;
      z.z += z.vz * dt;
      z.vx *= Math.exp(-8 * dt);
      z.vz *= Math.exp(-8 * dt);

      if (target) {
        const dx = target.x - z.x;
        const dz = target.z - z.z;
        const dist = Math.max(0.001, bestDist);
        const dirX = dx / dist;
        const dirZ = dz / dist;

        const spd = z.speed * (z.slowTimer > 0 ? 0.35 : 1);

        if (z.staggerTimer > 0) {
          z.horrorState = 'stalk';
          z.rig.torso.rotation.y = Math.atan2(dirX, dirZ);
          z.rig.chestGroup.rotation.x = -0.14;
          z.rig.headGroup.rotation.x = -0.38;
        } else if (z.aiState === 'windup') {
          z.aiTimer -= dt;
          z.horrorTimer = Math.max(0, z.aiTimer);
          const progress = THREE.MathUtils.clamp(
            1 - z.aiTimer / Math.max(0.05, z.horrorTotal),
            0,
            1
          );
          z.rig.torso.rotation.y = Math.atan2(dirX, dirZ);

          const isSlam = z.pendingAttack === 'slam';
          const isPounceWindup = z.horrorState === 'lunge_pounce';
          const isSpitRetch = z.horrorState === 'spit_retch';

          // Stepped 12fps Spider-Verse monster strike windup animation
          const zStepProg = stepSteps(progress, Math.max(5, Math.round(z.horrorTotal * 12)));
          poseZombieHorrorAttack(z.rig, {
            horrorState: isSpitRetch
              ? 'spit_retch'
              : isSlam
                ? 'multi_slam'
                : isPounceWindup
                  ? 'windup_shriek'
                  : 'windup_shriek',
            progress: zStepProg,
            kind: z.kind,
            time: step12(elapsed + z.id),
          });

          if (z.aiTimer <= 0) {
            z.rig.chestGroup.rotation.x = 0;
            z.rig.eyeMat.emissiveIntensity = 3.4;

            if (isSpitRetch) {
              // Release terrifying composite bio-horror projectile volley
              if (z.kind === 'spitter') {
                this.spawnBioHorrorProjectile(z, target, 'bile_sac', 0);
                soundFX.playBioSpit('bile_sac');
              } else if (z.kind === 'boss') {
                this.spawnBioHorrorProjectile(z, target, 'charnel_orb', -0.28);
                this.spawnBioHorrorProjectile(z, target, 'charnel_orb', 0);
                this.spawnBioHorrorProjectile(z, target, 'charnel_orb', 0.28);
                soundFX.playBioSpit('charnel_orb');
              } else {
                // Fused Abomination Bone & Sinew Shard 3-way fan
                this.spawnBioHorrorProjectile(z, target, 'bone_shard', -0.22);
                this.spawnBioHorrorProjectile(z, target, 'bone_shard', 0);
                this.spawnBioHorrorProjectile(z, target, 'bone_shard', 0.22);
                soundFX.playBioSpit('bone_shard');
              }
              z.aiState = 'recover';
              z.horrorState = 'recover';
              z.aiTimer = 0.55;
            } else if (isSlam) {
              const slamRadius = z.kind === 'boss' ? 5.1 : 3.8 + (z.fusionCount - 1) * 0.58;
              poseZombieHorrorAttack(z.rig, {
                horrorState: 'multi_slam',
                progress: 1,
                kind: z.kind,
                time: elapsed,
              });
              this.spawnRingVfx(z.x, z.z, '#dc2626', 0.5, slamRadius, 0.38);
              this.spawnBreakableShards(z.x, z.y + 0.25, z.z, '#57534e', 9);
              soundFX.playExplosion();
              soundFX.playHorrorImpact(true);
              this.cameraShake = Math.max(this.cameraShake, z.kind === 'boss' ? 0.52 : 0.34);
              this.triggerHitStop(z.kind === 'boss' ? 0.068 : 0.048, 0.013);
              this.spawnComicPop(
                z.x,
                z.y + (z.kind === 'boss' ? 2.6 : 1.7),
                z.z,
                z.kind === 'boss' ? 'KRAKOOM!' : 'SLAM!',
                '#FDE047',
                '#7F1D1D',
                'jagged',
                z.kind === 'boss' ? 1.25 : 1.05,
                true
              );
              for (const pl of this.players) {
                if (pl.downed) continue;
                const dPl = Math.hypot(pl.x - z.x, pl.z - z.z);
                const hAbove = pl.y - groundHeightAt(pl.x, pl.z);
                if (dPl <= slamRadius && hAbove < 0.85) {
                  this.damagePlayer(pl, Math.round(z.damage * 1.28), true);
                }
              }
              z.aiState = 'recover';
              z.horrorState = 'recover';
              z.aiTimer = 0.72;
              z.pendingAttack = 'melee';
            } else if (isPounceWindup) {
              // Launch violent predatory lunge toward player!
              const pouncePower = z.kind === 'runner' ? 21.5 : 17.5;
              z.vx = dirX * pouncePower;
              z.vz = dirZ * pouncePower;
              z.hasDealtStrikeHit = false;
              soundFX.playMonsterLunge();
              this.spawnParticles(z.x, z.y + 0.4, z.z, '#991b1b', 7);
              z.aiState = 'recover';
              z.horrorState = 'lunge_pounce';
              z.horrorTotal = 0.42;
              z.aiTimer = 0.42;
            } else {
              z.vx += dirX * 12.0;
              z.vz += dirZ * 12.0;
              z.rig.leftArm.rotation.x = 0.65;
              z.rig.rightArm.rotation.x = 0.75;
              if (Math.hypot(target.x - z.x, target.z - z.z) <= z.radius + 1.85) {
                this.damagePlayer(target, z.damage, z.kind === 'brute' || z.kind === 'boss' || z.fusionCount >= 2);
              }
              z.aiState = 'recover';
              z.horrorState = 'recover';
              z.aiTimer = 0.42;
            }
          }
        } else if (z.aiState === 'recover') {
          z.aiTimer -= dt;
          if (z.horrorState === 'lunge_pounce') {
            const pProg = THREE.MathUtils.clamp(1 - z.aiTimer / Math.max(0.05, z.horrorTotal), 0, 1);
            poseZombieHorrorAttack(z.rig, {
              horrorState: 'lunge_pounce',
              progress: stepSteps(pProg, 5),
              kind: z.kind,
              time: step12(elapsed + z.id),
            });
            if (!z.hasDealtStrikeHit && Math.hypot(target.x - z.x, target.z - z.z) <= z.radius + 1.45) {
              z.hasDealtStrikeHit = true;
              this.damagePlayer(target, Math.round(z.damage * 1.18), true);
            }
          } else {
            z.rig.jawNode.rotation.x = 0.18;
          }
          if (z.aiTimer <= 0) {
            z.aiState = 'chase';
            z.horrorState = 'stalk';
          }
        } else {
          if (z.kind === 'spitter' && dist < 16.5 && dist > 4.2 && z.attackCooldown <= 0) {
            z.aiState = 'windup';
            z.horrorState = 'spit_retch';
            z.horrorTotal = 0.48;
            z.aiTimer = 0.48;
            z.attackCooldown = 2.65;
            soundFX.playMonsterShriek('spitter');
          } else if (
            z.kind === 'boss' &&
            dist >= 5.2 &&
            dist <= 22.0 &&
            z.bioVolleyCooldown <= 0
          ) {
            // Valkor Boss: Screaming Charnel Orb barrage!
            z.aiState = 'windup';
            z.horrorState = 'spit_retch';
            z.horrorTotal = 0.65;
            z.aiTimer = 0.65;
            z.bioVolleyCooldown = 5.4;
            soundFX.playMonsterShriek('boss');
            this.spawnRingVfx(z.x, z.z, '#dc2626', 0.6, 3.8, 0.55);
          } else if (
            z.fusionCount >= 2 &&
            z.kind !== 'boss' &&
            dist >= 4.8 &&
            dist <= 16.5 &&
            z.bioVolleyCooldown <= 0
          ) {
            // Fused Bio-Amalgam: Barbed Bone & Sinew Shard 3-shard fan!
            z.aiState = 'windup';
            z.horrorState = 'spit_retch';
            z.horrorTotal = 0.56;
            z.aiTimer = 0.56;
            z.bioVolleyCooldown = 5.8;
            soundFX.playMonsterShriek('brute');
          } else if (
            (z.kind === 'runner' || (z.kind === 'shambler' && z.fusionCount >= 2)) &&
            dist >= 3.4 &&
            dist <= 9.2 &&
            z.pounceCooldown <= 0
          ) {
            // Terrifying Predator Pounce Windup & Shriek!
            z.aiState = 'windup';
            z.pendingAttack = 'melee';
            z.horrorState = 'lunge_pounce';
            z.horrorTotal = z.kind === 'runner' ? 0.44 : 0.52;
            z.aiTimer = z.horrorTotal;
            z.pounceCooldown = z.kind === 'runner' ? 3.8 : 5.2;
            soundFX.playMonsterShriek(z.kind);
            this.spawnComicPop(
              z.x,
              z.y + 1.9,
              z.z,
              z.kind === 'runner' ? 'SKREEE!' : 'SHRIEK!',
              '#FB7185',
              '#16060D',
              'scream',
              1.0
            );
            if (this.coopRole === 'host') {
              coopClient.sendCombatEvent({ kind: 'horror_shriek', x: z.x, y: z.y, z: z.z, style: z.kind });
            }
          } else if (
            (z.kind === 'brute' || z.kind === 'boss' || z.fusionCount >= 2) &&
            dist <= (z.kind === 'boss' ? 4.8 : 3.6 + (z.fusionCount - 1) * 0.45) &&
            z.slamCooldown <= 0
          ) {
            // Telegraphed Multi-Limb / Ground-Slam shockwave with horror roar
            z.aiState = 'windup';
            z.pendingAttack = 'slam';
            z.horrorState = 'multi_slam';
            z.horrorTotal = z.kind === 'boss' ? 0.78 : 0.7;
            z.aiTimer = z.horrorTotal;
            z.slamCooldown = z.kind === 'boss' ? 5.6 : 6.2;
            z.attackCooldown = 1.6;
            soundFX.playMonsterShriek(z.kind === 'boss' ? 'boss' : 'brute');
            this.spawnRingVfx(
              z.x,
              z.z,
              z.fusionCount >= 2 ? '#e11d48' : '#fb923c',
              0.4,
              z.kind === 'boss' ? 5.1 : 3.8 + (z.fusionCount - 1) * 0.58,
              z.aiTimer
            );
          } else if (dist <= z.radius + 1.38 && z.attackCooldown <= 0) {
            z.aiState = 'windup';
            z.pendingAttack = 'melee';
            z.horrorState = 'windup_shriek';
            z.horrorTotal =
              z.kind === 'runner' ? 0.34 : z.kind === 'boss' || z.kind === 'brute' ? 0.56 : 0.44;
            z.aiTimer = z.horrorTotal;
            z.attackCooldown = z.kind === 'runner' ? 0.92 : 1.28;
            if (Math.random() < 0.42) {
              soundFX.playMonsterShriek(z.kind);
            }
          } else {
            let navDirX = dirX;
            let navDirZ = dirZ;
            let batteringDoor = false;

            // Closed Bulkhead Door Battering & Doorway Corridor Navigation
            if (this.arena) {
              // Check if monster is right against a closed security bulkhead door -> batter it open!
              if (z.doorBangCooldown > 0) z.doorBangCooldown -= dt;
              for (const item of this.arena.interactables) {
                if (item.kind !== 'security_door' || item.open || item.breached) continue;
                const dDoor = Math.hypot(item.x - z.x, item.z - z.z);
                if (dDoor < 2.45 + z.radius) {
                  batteringDoor = true;
                  z.rig.torso.rotation.y = Math.atan2(item.x - z.x, item.z - z.z);
                  if (z.doorBangCooldown <= 0) {
                    z.doorBangCooldown = z.kind === 'brute' || z.kind === 'boss' ? 0.72 : 1.05;
                    const dmgDoor = z.kind === 'boss' ? 45 : z.kind === 'brute' ? 28 : 14;
                    item.integrity = Math.max(0, item.integrity - dmgDoor);
                    soundFX.playDoorBang();
                    this.spawnParticles(item.x, 1.4, item.z, '#f59e0b', 6);
                    this.cameraShake = Math.max(this.cameraShake, 0.08);
                    z.rig.leftArm.rotation.x = -1.75;
                    z.rig.rightArm.rotation.x = -1.75;
                    if (item.integrity <= 0) {
                      item.breached = true;
                      item.open = true;
                      if (item.collider) item.collider.active = false;
                      soundFX.playExplosion();
                      this.spawnBreakableShards(item.x, 1.4, item.z, '#64748b', 10);
                      this.showBanner(`${item.label} BREACHED!`, 2.2);
                    }
                  }
                  break;
                }
              }

              // If a wall stands between monster and target, route through the best hallway portal
              if (!batteringDoor && dist > 3.0) {
                const midWallBlocked =
                  this.hitsBlockingObstacle(z.x + dirX * Math.min(dist * 0.45, 3.2), z.z + dirZ * Math.min(dist * 0.45, 3.2), 1.0) ||
                  this.hitsBlockingObstacle(z.x + dirX * Math.min(dist * 0.75, 6.0), z.z + dirZ * Math.min(dist * 0.75, 6.0), 1.0);
                if (midWallBlocked) {
                  let bestPortalScore = Infinity;
                  let bestPx = target.x;
                  let bestPz = target.z;
                  for (const portal of this.arena.portals) {
                    const dSelf = Math.hypot(portal.x - z.x, portal.z - z.z);
                    if (dSelf < 1.15) continue;
                    const dTgt = Math.hypot(target.x - portal.x, target.z - portal.z);
                    // Prefer open portals over sealed doors, and penalize portals behind walls
                    let penalty = 0;
                    if (portal.doorId !== null) {
                      const dItem = this.arena.interactables.find((it) => it.id === portal.doorId);
                      if (dItem && !dItem.open) penalty += 10.5;
                    }
                    const score = dSelf * 0.9 + dTgt + penalty;
                    if (score < bestPortalScore) {
                      bestPortalScore = score;
                      bestPx = portal.x;
                      bestPz = portal.z;
                    }
                  }
                  const pdx = bestPx - z.x;
                  const pdz = bestPz - z.z;
                  const plen = Math.hypot(pdx, pdz) || 1;
                  navDirX = pdx / plen;
                  navDirZ = pdz / plen;
                }
              }
            }

            if (!batteringDoor) {
              let desiredSteer = 0;
              if (z.kind === 'runner' && dist > 3.2 && dist < 11.5) {
                desiredSteer = z.flankSign * 0.36;
              }
              if (this.arena) {
                const probeD = z.radius + 1.35;
                const px = z.x + navDirX * probeD;
                const pz = z.z + navDirZ * probeD;
                if (this.hitsBlockingObstacle(px, pz, 0.9)) {
                  const rightX = -navDirZ;
                  const rightZ = navDirX;
                  const posClear = !this.hitsBlockingObstacle(
                    z.x + rightX * probeD,
                    z.z + rightZ * probeD,
                    0.9
                  );
                  const negClear = !this.hitsBlockingObstacle(
                    z.x - rightX * probeD,
                    z.z - rightZ * probeD,
                    0.9
                  );
                  const side = posClear && !negClear ? 1 : negClear && !posClear ? -1 : z.flankSign;
                  desiredSteer = side * 1.22;
                }
              }
              z.steerAngle = THREE.MathUtils.damp(z.steerAngle, desiredSteer, 7, dt);
              const cosS = Math.cos(z.steerAngle);
              const sinS = Math.sin(z.steerAngle);
              const moveX = navDirX * cosS - navDirZ * sinS;
              const moveZ = navDirX * sinS + navDirZ * cosS;

              z.x += moveX * spd * dt;
              z.z += moveZ * spd * dt;
              z.rig.torso.rotation.y = Math.atan2(moveX, moveZ);
            }
          }

          // Spasmodic Horror Head Twitches
          z.headTwitchTimer -= dt;
          if (z.headTwitchTimer <= 0) {
            z.headTwitchTimer = 0.45 + Math.random() * 1.55;
            z.headTwitchTargetZ = (Math.random() - 0.5) * 0.92;
          }
          z.rig.headGroup.rotation.z = THREE.MathUtils.damp(
            z.rig.headGroup.rotation.z,
            (z.kind === 'shambler' ? -0.32 : 0) + z.headTwitchTargetZ,
            14,
            dt
          );

          // Archetype-Distinct Monstrous Locomotion (Hunched Runner Gallop, Asymmetrical Dragging Limp, Heavy Ape Lumber, Spitter Waddle & Multi-Limb Scuttle)
          z.walkPhase += dt * spd * (z.kind === 'runner' ? 3.5 : z.kind === 'brute' || z.kind === 'boss' ? 1.85 : 2.45);
          const ph = z.walkPhase;
          if (z.kind === 'runner') {
            // Low hunched near-quadrupedal bounding feral stalker
            const gallop = Math.sin(ph);
            z.rig.chestGroup.rotation.x = 0.78 + Math.sin(ph * 2) * 0.14;
            z.rig.chestGroup.rotation.z = Math.cos(ph) * 0.16;
            z.rig.torso.position.y = -0.14 + Math.abs(Math.sin(ph)) * 0.12;
            z.rig.leftLeg.rotation.x = gallop * 0.95 - 0.25;
            z.rig.rightLeg.rotation.x = Math.sin(ph + 0.7) * 0.95 - 0.25;
            z.rig.leftKnee.rotation.x = Math.max(0.2, -gallop * 1.25 + 0.65);
            z.rig.rightKnee.rotation.x = Math.max(0.2, -Math.sin(ph + 0.7) * 1.25 + 0.65);
            z.rig.leftArm.rotation.x = -1.05 - gallop * 0.62;
            z.rig.rightArm.rotation.x = -1.05 - Math.sin(ph + 0.7) * 0.62;
            z.rig.headGroup.rotation.x = -0.58 + Math.sin(ph * 2) * 0.12;
          } else if (z.kind === 'brute' || z.kind === 'boss') {
            // Heavy gorilla-like swaying lumber with sweeping clawed knuckles
            const sway = Math.sin(ph);
            z.rig.chestGroup.rotation.x = 0.28 + Math.abs(sway) * 0.08;
            z.rig.chestGroup.rotation.z = sway * 0.24;
            z.rig.torso.position.y = Math.abs(Math.cos(ph)) * 0.08;
            z.rig.leftLeg.rotation.x = sway * 0.48;
            z.rig.rightLeg.rotation.x = -sway * 0.48;
            z.rig.leftKnee.rotation.x = Math.max(0.08, -sway * 0.62);
            z.rig.rightKnee.rotation.x = Math.max(0.08, sway * 0.62);
            z.rig.leftArm.rotation.x = -0.55 - sway * 0.52;
            z.rig.rightArm.rotation.x = -0.55 + sway * 0.52;
            z.rig.headGroup.rotation.x = -0.18;
          } else if (z.kind === 'spitter') {
            // Bloated unstable off-phase waddle with pulsing throat sac
            const waddle = Math.sin(ph);
            z.rig.chestGroup.rotation.x = 0.22 + Math.sin(elapsed * 5 + z.id) * 0.08;
            z.rig.chestGroup.rotation.z = waddle * 0.26;
            z.rig.torso.position.y = Math.abs(waddle) * 0.04;
            z.rig.leftLeg.rotation.x = waddle * 0.42;
            z.rig.rightLeg.rotation.x = -waddle * 0.42;
            z.rig.leftKnee.rotation.x = 0.35 + Math.max(0, -waddle) * 0.45;
            z.rig.rightKnee.rotation.x = 0.35 + Math.max(0, waddle) * 0.45;
            z.rig.leftArm.rotation.x = -0.78 + Math.sin(ph * 1.4) * 0.26;
            z.rig.rightArm.rotation.x = -0.78 - Math.sin(ph * 1.4) * 0.26;
            z.rig.headGroup.rotation.x = -0.1 + Math.sin(elapsed * 6.5 + z.id) * 0.14;
          } else {
            // Shambler / Amalgam: disturbing asymmetrical dragging-leg limp & sideways torso list
            const limp = Math.sin(ph);
            const hitch = Math.max(0, Math.sin(ph * 0.5));
            z.rig.chestGroup.rotation.x = 0.34 + hitch * 0.18;
            z.rig.chestGroup.rotation.z = 0.24 + limp * 0.16;
            z.rig.torso.position.y = -0.05 + Math.abs(limp) * 0.06;
            z.rig.leftLeg.rotation.x = limp * 0.68;
            z.rig.leftKnee.rotation.x = Math.max(0.12, -limp * 0.82);
            // Dragging right leg trails stiffly behind
            z.rig.rightLeg.rotation.x = -0.15 + Math.max(0, -limp) * 0.34;
            z.rig.rightKnee.rotation.x = 0.24 + hitch * 0.32;
            // Uneven reaching claw arms (extra erratic if fused amalgam)
            const erratic = z.fusionCount >= 2 ? Math.sin(elapsed * 13 + z.id) * 0.35 : 0;
            z.rig.leftArm.rotation.x = -0.95 + Math.sin(ph * 0.8) * 0.32 + erratic;
            z.rig.rightArm.rotation.x = -0.42 - Math.cos(ph * 0.9) * 0.28 - erratic;
            z.rig.headGroup.rotation.x = -0.22 + Math.sin(elapsed * 7 + z.id) * 0.12;
          }
          z.rig.jawNode.rotation.x = 0.18 + Math.max(0, Math.sin(elapsed * 9.5 + z.id)) * 0.42;
        }

        // Elastic stretching wet mucus/slime tendrils + periodic dripping floor puddles
        for (let di = 0; di < z.rig.slimeDrips.length; di++) {
          const drip = z.rig.slimeDrips[di];
          const stretch = 1.0 + Math.sin(elapsed * 4.4 + z.id * 1.7 + di * 2.1) * 0.28;
          drip.scale.y = stretch;
          drip.rotation.z = Math.sin(elapsed * 3.1 + di + z.id) * 0.12;
        }
        z.slimeDropTimer -= dt;
        if (z.slimeDropTimer <= 0) {
          z.slimeDropTimer = z.kind === 'boss' ? 1.4 : z.kind === 'spitter' ? 1.8 : 3.2 + Math.random() * 2.4;
          this.spawnSlimeDecal(
            z.x + (Math.random() - 0.5) * 0.45,
            z.z + (Math.random() - 0.5) * 0.45,
            0.55 + z.radius * 0.55
          );
        }

        for (let j = i - 1; j >= Math.max(0, i - 10); j--) {
          const o = this.zombies[j];
          if (!o || o.aiState === 'linking') continue;
          const sdx = z.x - o.x;
          const sdz = z.z - o.z;
          const sd = Math.hypot(sdx, sdz);
          const minSep = z.radius + o.radius;
          if (sd > 0.001 && sd < minSep) {
            const push = (minSep - sd) * 0.4;
            z.x += (sdx / sd) * push;
            z.z += (sdz / sd) * push;
          }
        }

        this.constrainToArenaAndObstacles(z, z.radius, 0);
        z.y = groundHeightAt(z.x, z.z);
        z.rig.root.position.set(z.x, z.y, z.z);
      }
    }

    this.updateFleshLinks(dt, elapsed);
  }

  private resolvePlayerZombieCollision(p: ActivePlayer, heightAboveGround: number) {
    if (heightAboveGround > 1.25) return;
    const isIFrameSlip = p.iFrameTimer > 0;
    for (const z of this.zombies) {
      const dx = p.x - z.x;
      const dz = p.z - z.z;
      const d = Math.hypot(dx, dz);
      const isHeavyBody = z.kind === 'brute' || z.kind === 'boss';
      const baseSep = 0.56 + z.radius;
      // Active dodge I-frames let players slip past small/medium zombies while brutes/bosses stay solid
      const minSep = isIFrameSlip && !isHeavyBody ? baseSep * 0.32 : baseSep;
      if (d < minSep) {
        const nx = d > 0.001 ? dx / d : 0;
        const nz = d > 0.001 ? dz / d : 1;
        const push = minSep - d;
        p.x += nx * push;
        p.z += nz * push;
        const vn = p.vx * nx + p.vz * nz;
        if (vn < 0) {
          p.vx -= vn * nx;
          p.vz -= vn * nz;
        }
      }
    }
  }

  private spawnBioHorrorProjectile(
    z: ActiveZombie,
    target: ActivePlayer,
    bioKind: BioProjectileKind,
    yawSpread: number
  ) {
    const startY = z.y + (z.kind === 'boss' ? 2.15 : 1.25);
    const projSpd = bioKind === 'bone_shard' ? 21 : bioKind === 'charnel_orb' ? 12.5 : 15.5;
    const dist = Math.hypot(target.x - z.x, target.z - z.z);
    const flightT = Math.min(1.25, dist / projSpd);
    const leadX = target.x + target.vx * flightT * 0.35 - z.x;
    const leadZ = target.z + target.vz * flightT * 0.35 - z.z;
    const baseYaw = Math.atan2(leadX, leadZ) + yawSpread;
    const horizDx = Math.sin(baseYaw);
    const horizDz = Math.cos(baseYaw);
    const gravityAcc = bioKind === 'bile_sac' ? 0.34 : 0;
    const deltaY = target.y + 1.05 - startY;
    const rawDy = THREE.MathUtils.clamp(
      deltaY / Math.max(1.5, dist) + 0.5 * gravityAcc * flightT,
      -0.38,
      0.62
    );
    const normLen = Math.hypot(horizDx, rawDy, horizDz) || 1;
    const radius = bioKind === 'charnel_orb' ? 0.48 : bioKind === 'bile_sac' ? 0.38 : 0.32;
    const colorHex =
      bioKind === 'bile_sac' ? '#84cc16' : bioKind === 'bone_shard' ? '#f5f5f4' : '#dc2626';

    const mesh = buildHorrorProjectileMesh(bioKind, radius, colorHex);
    mesh.position.set(z.x, startY, z.z);
    this.scene.add(mesh);
    this.spawnParticles(z.x, startY, z.z, colorHex, 5);

    this.projectiles.push({
      id: this.nextProjectileId++,
      mesh,
      ownerSlot: -1,
      x: z.x,
      y: startY,
      z: z.z,
      dx: horizDx / normLen,
      dy: rawDy / normLen,
      dz: horizDz / normLen,
      speed: projSpd,
      gravity: gravityAcc,
      damage:
        bioKind === 'charnel_orb'
          ? Math.round(z.damage * 1.15)
          : bioKind === 'bone_shard'
            ? Math.round(z.damage * 0.85)
            : z.damage,
      rangeLeft: bioKind === 'charnel_orb' ? 28 : 22,
      maxRange: bioKind === 'charnel_orb' ? 28 : 22,
      pierceLeft: 0,
      knockback: 0,
      radius,
      explosionRadius: 0,
      chainCount: 0,
      burnDps: 0,
      slowFactor: 0,
      poisonDps: 0,
      boomerang: false,
      returning: false,
      homing: bioKind === 'charnel_orb',
      hitIds: new Set(),
      isEnemy: true,
      bioKind,
      trailTimer: 0,
      colorHex,
    });
  }

  private damagePlayer(p: ActivePlayer, rawDamage: number, horrorHeavy = false) {
    if (p.downed) return;
    if (p.iFrameTimer > 0) {
      if (p.evadePopupCooldown <= 0) {
        p.evadePopupCooldown = 0.28;
        p.stamina = Math.min(p.maxStamina, p.stamina + 12);
        soundFX.playDash();
        this.spawnParticles(p.x, p.y + 1.0, p.z, '#38bdf8', 6);
        this.spawnDamagePopup(p.x, p.y + 1.9, p.z, 0, 'evade');
      }
      return;
    }
    if (p.invulnTimer > 0) return;
    this.waveTookDamage = true;
    p.passiveOutOfCombatTimer = 0;

    // Vance Warden Passive (Kevlar Plate Carrier): 20% reduced damage + recovers +15 Stamina when hit/blocking
    let dmg = rawDamage * (p.char.id === 'vance_warden' ? 0.8 : 1.0);
    // Titus Gunner Passive (Forged Rebar Armor): below 50% HP grants 30% damage resistance
    if (p.char.id === 'titus_gunner' && p.hp <= p.maxHp * 0.5) {
      dmg *= 0.7;
    }

    const guarded = p.isGuarding && p.stamina > 8;
    if (guarded) {
      dmg *= 0.28;
      p.stamina = Math.max(0, p.stamina - 18);
      p.staminaDelay = 0.6;
      soundFX.playDash();
      this.spawnParticles(p.x, p.y + 1.1, p.z, '#facc15', 6);
    } else {
      this.spawnParticles(p.x, p.y + 1.0, p.z, '#dc2626', horrorHeavy ? 14 : 8);
    }
    if (p.char.id === 'vance_warden') {
      p.stamina = Math.min(p.maxStamina, p.stamina + 15);
    }

    p.hp = Math.max(0, p.hp - dmg);
    p.invulnTimer = 0.38;

    const isLocalHit = p.slotIndex === this.localSlotIndex;
    if (isLocalHit && !guarded) {
      soundFX.playHorrorImpact(horrorHeavy);
      this.horrorBloodFlash = Math.min(1.0, Math.max(this.horrorBloodFlash, horrorHeavy ? 0.96 : 0.62));
      this.horrorBlackout = Math.max(this.horrorBlackout, horrorHeavy ? 0.55 : 0.24);
      this.cameraShake = Math.max(this.cameraShake, horrorHeavy ? 0.44 : 0.26);
      if (horrorHeavy) {
        this.triggerHitStop(0.062, 0.015);
        this.spawnComicPop(p.x, p.y + 1.75, p.z, 'CRUNCH!', '#FECDD3', '#881337', 'jagged', 1.15, true);
      } else {
        this.comicChromaticPulse = Math.max(this.comicChromaticPulse, 0.0085);
      }
    } else {
      this.cameraShake = Math.max(this.cameraShake, 0.2);
    }

    if (this.coopRole === 'host' && p.isRemote && !guarded) {
      coopClient.sendCombatEvent({
        kind: 'horror_hit',
        targetSlot: p.slotIndex,
        severity: horrorHeavy ? 1 : 0.6,
      });
    }

    const padIdx = this.getGamepadIndexForPlayer(p);
    if (padIdx !== null) {
      this.rumbleController(padIdx, horrorHeavy ? 0.92 : 0.65, horrorHeavy ? 0.88 : 0.6, horrorHeavy ? 260 : 180);
    }

    if (p.hp <= 0) {
      p.downed = true;
      p.reviveProgress = 0;
      this.showBanner(`${p.remoteDisplayName || p.char.name} is Down! Stand nearby to Revive`, 2.8);
    }
  }

  private updateProjectiles(dt: number) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const pr = this.projectiles[i];

      if (pr.homing && pr.isEnemy) {
        // Screaming Charnel Orbs gently home toward the nearest living survivor
        let nearestP: ActivePlayer | null = null;
        let bestD = 22;
        for (const pl of this.players) {
          if (pl.downed) continue;
          const d = Math.hypot(pl.x - pr.x, pl.z - pr.z);
          if (d < bestD) {
            bestD = d;
            nearestP = pl;
          }
        }
        if (nearestP) {
          const tx = (nearestP.x - pr.x) / Math.max(0.01, bestD);
          const ty = (nearestP.y + 1.1 - pr.y) / Math.max(1.0, bestD);
          const tz = (nearestP.z - pr.z) / Math.max(0.01, bestD);
          pr.dx = THREE.MathUtils.lerp(pr.dx, tx, dt * 2.4);
          pr.dy = THREE.MathUtils.lerp(pr.dy, ty, dt * 2.2);
          pr.dz = THREE.MathUtils.lerp(pr.dz, tz, dt * 2.4);
          const l = Math.hypot(pr.dx, pr.dy, pr.dz) || 1;
          pr.dx /= l;
          pr.dy /= l;
          pr.dz /= l;
        }
      } else if (pr.homing && this.zombies.length > 0) {
        let nearest: ActiveZombie | null = null;
        let bestD = 16;
        for (const z of this.zombies) {
          const d = Math.hypot(z.x - pr.x, z.z - pr.z);
          if (d < bestD) {
            bestD = d;
            nearest = z;
          }
        }
        if (nearest) {
          const tx = (nearest.x - pr.x) / Math.max(0.01, bestD);
          const tz = (nearest.z - pr.z) / Math.max(0.01, bestD);
          pr.dx = THREE.MathUtils.lerp(pr.dx, tx, dt * 8);
          pr.dz = THREE.MathUtils.lerp(pr.dz, tz, dt * 8);
          const l = Math.hypot(pr.dx, pr.dz) || 1;
          pr.dx /= l;
          pr.dz /= l;
        }
      }

      if (pr.gravity > 0) {
        pr.dy -= pr.gravity * dt;
      }

      const prevX = pr.x;
      const prevY = pr.y;
      const prevZ = pr.z;

      const step = pr.speed * dt;
      pr.x += pr.dx * step;
      pr.y += pr.dy * step;
      pr.z += pr.dz * step;
      pr.rangeLeft -= step;
      pr.mesh.position.set(pr.x, pr.y, pr.z);

      if (pr.bioKind && pr.mesh instanceof THREE.Group) {
        animateHorrorProjectile(pr.mesh, pr.bioKind, this.elapsedSeconds, dt);
        if (pr.bioKind === 'bone_shard') {
          pr.mesh.lookAt(pr.x + pr.dx, pr.y + pr.dy, pr.z + pr.dz);
        }
        pr.trailTimer = (pr.trailTimer ?? 0) - dt;
        if (pr.trailTimer <= 0) {
          pr.trailTimer = pr.bioKind === 'charnel_orb' ? 0.045 : 0.06;
          this.spawnParticles(
            pr.x,
            pr.y,
            pr.z,
            pr.bioKind === 'bile_sac' ? '#84cc16' : pr.bioKind === 'charnel_orb' ? '#dc2626' : '#991b1b',
            1
          );
        }
      } else if (pr.boomerang) {
        pr.mesh.rotation.y += dt * 16;
        if (!pr.returning && pr.rangeLeft <= pr.maxRange * 0.5) {
          pr.returning = true;
          pr.dx = -pr.dx;
          pr.dy = -pr.dy;
          pr.dz = -pr.dz;
          pr.hitIds.clear();
        }
      } else if (pr.gravity > 0 && !pr.isEnemy) {
        pr.mesh.lookAt(pr.x + pr.dx, pr.y + pr.dy, pr.z + pr.dz);
      }

      const midX = (prevX + pr.x) * 0.5;
      const midY = (prevY + pr.y) * 0.5;
      const midZ = (prevZ + pr.z) * 0.5;
      const gy = groundHeightAt(pr.x, pr.z);
      let removeProj = pr.rangeLeft <= 0 || pr.y < gy + 0.06;
      let hitSurfaceOrPlayer = pr.y < gy + 0.06;
      if (this.arena && !removeProj) {
        const b = this.arena.arenaHalfSize + 1;
        if (Math.abs(pr.x) > b || Math.abs(pr.z) > b) {
          removeProj = true;
        } else if (
          this.hitsBlockingObstacle(midX, midZ, Math.max(0, midY - groundHeightAt(midX, midZ))) ||
          this.hitsBlockingObstacle(pr.x, pr.z, Math.max(0, pr.y - gy))
        ) {
          removeProj = true;
          hitSurfaceOrPlayer = true;
          // Realistic concrete dust puff + incandescent ricochet spark flecks on impact
          if (!pr.bioKind) {
            this.spawnParticles(pr.x, pr.y, pr.z, '#fde047', 4);
            this.spawnParticles(pr.x, pr.y, pr.z, '#78716c', 3);
          }
        }
      }

      // Swept segment helpers (prevPos -> currPos) so fast sniper/rifle rounds never tunnel
      const segDx = pr.x - prevX;
      const segDz = pr.z - prevZ;
      const segLenSq = segDx * segDx + segDz * segDz;

      if (!removeProj) {
        if (pr.isEnemy) {
          for (const p of this.players) {
            if (p.downed) continue;
            const tSeg =
              segLenSq > 0.0001
                ? THREE.MathUtils.clamp(((p.x - prevX) * segDx + (p.z - prevZ) * segDz) / segLenSq, 0, 1)
                : 1;
            const cx = prevX + segDx * tSeg;
            const cz = prevZ + segDz * tSeg;
            const cy = prevY + (pr.y - prevY) * tSeg;
            if (
              Math.hypot(p.x - cx, p.z - cz) <= pr.radius + 0.55 &&
              cy >= p.y - 0.1 &&
              cy <= p.y + 2.05
            ) {
              this.damagePlayer(p, pr.damage, pr.bioKind === 'charnel_orb' || pr.bioKind === 'bone_shard');
              removeProj = true;
              hitSurfaceOrPlayer = true;
              break;
            }
          }
        } else {
          if (this.arena) {
            for (const egg of this.arena.easterEggs) {
              if (!egg.completed && egg.kind === 'golden_duck') {
                const tSeg =
                  segLenSq > 0.0001
                    ? THREE.MathUtils.clamp(((egg.x - prevX) * segDx + (egg.z - prevZ) * segDz) / segLenSq, 0, 1)
                    : 1;
                const cx = prevX + segDx * tSeg;
                const cz = prevZ + segDz * tSeg;
                if (Math.hypot(egg.x - cx, egg.z - cz) <= egg.radius + pr.radius) {
                  this.completeEasterEgg(egg);
                  removeProj = true;
                  break;
                }
              }
            }
          }

          if (!removeProj && this.arena) {
            // Shootable environmental hazards: steam valves & high-voltage electrical panels
            for (const item of this.arena.interactables) {
              if (
                (item.kind !== 'steam_valve' && item.kind !== 'electric_panel') ||
                item.cooldown > 0 ||
                item.activeTimer > 0
              ) {
                continue;
              }
              const tSeg =
                segLenSq > 0.0001
                  ? THREE.MathUtils.clamp(((item.x - prevX) * segDx + (item.z - prevZ) * segDz) / segLenSq, 0, 1)
                  : 1;
              const cx = prevX + segDx * tSeg;
              const cz = prevZ + segDz * tSeg;
              if (Math.hypot(item.x - cx, item.z - cz) <= 0.85 + pr.radius) {
                this.activateInteractableHazard(item, pr.ownerSlot);
                removeProj = true;
                break;
              }
            }
          }

          if (!removeProj && this.arena) {
            for (const prop of this.arena.destructibles) {
              if (!prop.alive) continue;
              const tSeg =
                segLenSq > 0.0001
                  ? THREE.MathUtils.clamp(((prop.x - prevX) * segDx + (prop.z - prevZ) * segDz) / segLenSq, 0, 1)
                  : 1;
              const cx = prevX + segDx * tSeg;
              const cz = prevZ + segDz * tSeg;
              if (Math.hypot(prop.x - cx, prop.z - cz) <= prop.radius + pr.radius) {
                prop.hp -= pr.damage;
                if (prop.hp <= 0) {
                  this.destroyProp(prop, pr.ownerSlot);
                }
                if (pr.pierceLeft <= 0) {
                  removeProj = true;
                  break;
                }
              }
            }
          }

          if (!removeProj) {
            for (let zi = this.zombies.length - 1; zi >= 0; zi--) {
              const z = this.zombies[zi];
              if (pr.hitIds.has(z.id)) continue;
              const hitDist = z.radius + pr.radius;
              const tSeg =
                segLenSq > 0.0001
                  ? THREE.MathUtils.clamp(((z.x - prevX) * segDx + (z.z - prevZ) * segDz) / segLenSq, 0, 1)
                  : 1;
              const hitX = prevX + segDx * tSeg;
              const hitY = prevY + (pr.y - prevY) * tSeg;
              const hitZ = prevZ + segDz * tSeg;
              const relY = hitY - z.y;
              const fuseHeightMult = 1 + (z.fusionCount - 1) * 0.22;
              const maxHitH =
                (z.kind === 'boss' ? 3.9 : z.kind === 'brute' ? 2.75 : 2.15) * fuseHeightMult;
              if (
                Math.hypot(z.x - hitX, z.z - hitZ) <= hitDist &&
                relY <= maxHitH &&
                relY >= -0.2
              ) {
                pr.hitIds.add(z.id);

                // Weakspot Detection (Head, Glowing Heart Cavity, OR Grafted Amalgamation Shoulder Tumors!)
                const headThreshold =
                  (z.kind === 'boss' ? 2.35 : z.kind === 'brute' ? 1.72 : 1.28) * fuseHeightMult;
                const heartMin =
                  (z.kind === 'boss' ? 1.55 : z.kind === 'brute' ? 1.18 : 0.88) * fuseHeightMult;
                const heartMax =
                  (z.kind === 'boss' ? 2.15 : z.kind === 'brute' ? 1.58 : 1.22) * fuseHeightMult;
                const isGraftedTumor =
                  z.fusionCount >= 2 && relY >= heartMin && relY <= headThreshold * 1.12;
                const isWeakpoint =
                  relY >= headThreshold || (relY >= heartMin && relY <= heartMax) || isGraftedTumor;
                const shooter = this.players.find((pl) => pl.slotIndex === pr.ownerSlot);
                // Kael Deadeye Passive (Steady Breath): +30% weakspot damage while zoomed in / ADS
                const weakspotMult =
                  shooter?.char.id === 'kael_deadeye' && shooter.isAiming ? 2.1 : 1.8;
                // Sylvie Hunter Passive (Apex Tracker): shots past 12m deal +28% bonus damage
                const traveledDist = pr.maxRange - pr.rangeLeft;
                const longRangeMult =
                  shooter?.char.id === 'sylvie_hunter' && traveledDist >= 12 ? 1.28 : 1.0;
                const hitDmg = (isWeakpoint ? pr.damage * weakspotMult : pr.damage) * longRangeMult;

                if (this.coopRole === 'peer' && pr.ownerSlot === this.localSlotIndex) {
                  // Send authoritative enemy hit to Host + show crisp local hit feedback immediately
                  coopClient.sendCombatEvent({
                    kind: 'damage_enemy',
                    zombieId: z.id,
                    damage: Math.round(hitDmg),
                    wasWeakspot: isWeakpoint,
                    x: hitX,
                    y: hitY,
                    z: hitZ,
                  });
                  this.hitMarker = isWeakpoint ? 'weakspot' : 'hit';
                  this.hitMarkerTimer = 0.14;
                  soundFX.playHit(isWeakpoint);
                  this.spawnBloodBurst(hitX, hitY, hitZ, shooter?.x ?? hitX, shooter?.z ?? hitZ, isWeakpoint ? 10 : 6);
                  this.spawnDamagePopup(hitX, hitY + 0.35, hitZ, Math.round(hitDmg), isWeakpoint ? 'weakspot' : 'normal');
                } else {
                  if (pr.burnDps > 0) {
                    z.burnDps = Math.max(z.burnDps, pr.burnDps);
                    z.burnTimer = 2.8;
                  }
                  if (pr.poisonDps > 0) {
                    z.poisonDps = Math.max(z.poisonDps, pr.poisonDps);
                    z.poisonTimer = 3.2;
                  }
                  if (pr.slowFactor > 0) {
                    z.slowTimer = Math.max(z.slowTimer, 2.0);
                  }

                  this.damageZombie(
                    z,
                    hitDmg,
                    pr.ownerSlot,
                    pr.knockback,
                    hitX,
                    hitZ,
                    pr.burnDps > 0 || pr.element === 'fire',
                    isWeakpoint || pr.knockback >= 4,
                    isWeakpoint,
                    false,
                    pr.element
                  );

                  // Apply native weapon element + any collected elemental relics!
                  const hitElements: Exclude<ElementType, 'physical'>[] = [];
                  if (pr.element && pr.element !== 'physical') {
                    hitElements.push(pr.element);
                  }
                  for (const ge of this.mods.grantedElements) {
                    if (!hitElements.includes(ge)) hitElements.push(ge);
                  }
                  for (const elem of hitElements) {
                    if (z.hp > 0) {
                      this.applyElementalEffect(z, elem, hitDmg, pr.ownerSlot, isWeakpoint);
                    }
                  }

                  if (pr.explosionRadius > 0) {
                    this.spawnRingVfx(hitX, hitZ, '#F97316', 0.4, pr.explosionRadius, 0.25);
                    this.damageZombiesInRadius(
                      hitX,
                      hitZ,
                      pr.explosionRadius,
                      pr.damage * 0.65,
                      pr.ownerSlot,
                      5.5,
                      true
                    );
                    soundFX.playExplosion();
                  }

                  if (pr.chainCount > 0) {
                    this.triggerChainLightning(z, pr.damage * 0.6, pr.chainCount, pr.ownerSlot);
                  }
                }

                if (pr.pierceLeft > 0) {
                  pr.pierceLeft -= 1;
                } else {
                  removeProj = true;
                  break;
                }
              }
            }
          }
        }
      }

      if (removeProj) {
        if (pr.bioKind && hitSurfaceOrPlayer) {
          soundFX.playBioImpact(pr.bioKind);
          const splashCol =
            pr.bioKind === 'bile_sac' ? '#84cc16' : pr.bioKind === 'bone_shard' ? '#e7e5e4' : '#dc2626';
          this.spawnParticles(pr.x, Math.max(gy + 0.15, pr.y), pr.z, splashCol, 12);
          this.spawnRingVfx(pr.x, pr.z, splashCol, 0.3, pr.bioKind === 'bile_sac' ? 2.4 : 1.75, 0.34);
          if (pr.bioKind === 'bile_sac' && this.coopRole !== 'peer') {
            this.spawnSlimeDecal(pr.x, pr.z, 2.35);
            this.spawnHazardZone(pr.x, pr.z, 2.35, 5.5, 'enemy_acid', -1, '#65a30d', 15);
          }
          if (this.coopRole === 'host') {
            coopClient.sendCombatEvent({
              kind: 'bio_impact',
              x: pr.x,
              y: pr.y,
              z: pr.z,
              bioKind: pr.bioKind,
            });
          }
        }
        this.scene.remove(pr.mesh);
        this.disposeProjectileMesh(pr.mesh);
        this.projectiles.splice(i, 1);
      }
    }
  }

  private applyElementalEffect(
    z: ActiveZombie,
    element: Exclude<ElementType, 'physical'>,
    hitDmg: number,
    ownerSlot: number,
    isWeakspot: boolean
  ) {
    if (element === 'fire') {
      z.burnDps = Math.max(z.burnDps, Math.max(22, hitDmg * 0.38));
      z.burnTimer = Math.max(z.burnTimer, 3.8);
      this.spawnParticles(z.x, z.y + 1.2, z.z, '#FB923C', 4);
      if (ownerSlot === this.localSlotIndex && Math.random() < 0.28) {
        this.spawnComicPop(z.x, z.y + 1.7, z.z, 'FWOOSH!', '#FDBA74', '#431407', 'burst', 0.9);
      }
    } else if (element === 'electric') {
      if (z.shockTimer <= 0) {
        z.shockTimer = 1.4;
        if (z.kind !== 'boss') z.staggerTimer = Math.max(z.staggerTimer, 0.24);
        this.spawnParticles(z.x, z.y + 1.2, z.z, '#38BDF8', 5);
        this.triggerChainLightning(z, hitDmg * 0.55, 2, ownerSlot);
        if (ownerSlot === this.localSlotIndex) {
          this.triggerHitStop(0.044, 0.01);
          this.spawnComicPop(z.x, z.y + 1.85, z.z, 'ZAP!', '#7DD3FC', '#082F49', 'jagged', 1.02);
        }
      }
    } else if (element === 'bleed') {
      z.bleedStacks = Math.min(5, z.bleedStacks + 1);
      z.bleedTimer = 5.0;
      if (z.bleedStacks >= 5) {
        z.bleedStacks = 0;
        const burst = Math.min(340, Math.round(95 + z.maxHp * 0.09));
        this.spawnRingVfx(z.x, z.z, '#E11D48', 0.3, 2.3, 0.28);
        this.spawnBloodBurst(z.x, z.y + 1.15, z.z, z.x, z.z, 18);
        this.spawnDamagePopup(
          z.x,
          z.y + (z.kind === 'boss' ? 2.85 : 1.9),
          z.z,
          burst,
          'proc',
          'bleed',
          'HEMORRHAGE'
        );
        if (ownerSlot === this.localSlotIndex) {
          this.triggerHitStop(0.068, 0.014);
          this.spawnComicPop(z.x, z.y + 2.1, z.z, 'REND!', '#FDA4AF', '#881337', 'jagged', 1.2, true);
        }
        this.damageZombie(z, burst, ownerSlot, 3.0, z.x, z.z, false, true, false, true, 'bleed');
      }
    } else if (element === 'corrosive') {
      const wasMelted = z.corrosiveTimer > 0;
      z.corrosiveTimer = 5.2;
      z.poisonDps = Math.max(z.poisonDps, 16);
      this.spawnParticles(z.x, z.y + 1.0, z.z, '#A3E635', 4);
      if (!wasMelted && ownerSlot === this.localSlotIndex) {
        this.spawnDamagePopup(
          z.x,
          z.y + (z.kind === 'boss' ? 2.8 : 1.85),
          z.z,
          0,
          'proc',
          'corrosive',
          'ARMOR MELT'
        );
        this.spawnComicPop(z.x, z.y + 1.95, z.z, 'HISS!', '#BEF264', '#1A2E05', 'burst', 0.96);
      }
    } else if (element === 'frost') {
      z.frostStacks = Math.min(4, z.frostStacks + 1);
      z.frostTimer = 4.2;
      z.slowTimer = Math.max(z.slowTimer, 4.2);
      this.spawnParticles(z.x, z.y + 1.1, z.z, '#67E8F9', 4);
      if (z.frostStacks >= 4 || (z.frostStacks >= 2 && isWeakspot)) {
        z.frostStacks = 0;
        const shatterDmg = Math.round(hitDmg * 0.72 + 28);
        this.spawnRingVfx(z.x, z.z, '#67E8F9', 0.3, 2.4, 0.26);
        this.spawnParticles(z.x, z.y + 1.15, z.z, '#CFFAFE', 10);
        this.spawnDamagePopup(
          z.x,
          z.y + (z.kind === 'boss' ? 2.85 : 1.9),
          z.z,
          shatterDmg,
          'proc',
          'frost',
          'SHATTER'
        );
        if (ownerSlot === this.localSlotIndex) {
          this.triggerHitStop(0.065, 0.013);
          this.spawnComicPop(z.x, z.y + 2.1, z.z, 'SHATTER!', '#CFFAFE', '#083344', 'jagged', 1.18, true);
        }
        this.damageZombie(z, shatterDmg, ownerSlot, 3.2, z.x, z.z, false, true, false, true, 'frost');
      }
    }
  }

  private getZombieStatusSummary(z: ActiveZombie): ElementStatusSnapshot[] {
    const out: ElementStatusSnapshot[] = [];
    if (z.burnTimer > 0) out.push({ element: 'fire', stacks: 1, remaining: z.burnTimer });
    if (z.shockTimer > 0) out.push({ element: 'electric', stacks: 1, remaining: z.shockTimer });
    if (z.bleedTimer > 0 && z.bleedStacks > 0) {
      out.push({ element: 'bleed', stacks: z.bleedStacks, remaining: z.bleedTimer });
    }
    if (z.corrosiveTimer > 0) {
      out.push({ element: 'corrosive', stacks: 1, remaining: z.corrosiveTimer });
    }
    if (z.frostTimer > 0 && z.frostStacks > 0) {
      out.push({ element: 'frost', stacks: z.frostStacks, remaining: z.frostTimer });
    }
    return out;
  }

  private triggerChainLightning(
    source: ActiveZombie,
    dmg: number,
    bounces: number,
    ownerSlot: number
  ) {
    let remaining = bounces;
    for (const z of this.zombies) {
      if (z.id === source.id) continue;
      if (Math.hypot(z.x - source.x, z.z - source.z) < 6.5) {
        this.spawnRingVfx(z.x, z.z, '#38BDF8', 0.2, 1.5, 0.2);
        // Spawn a crisp visible electric arc streak between source and chained monster
        const mx = (source.x + z.x) * 0.5;
        const my = (source.y + z.y) * 0.5 + 1.15;
        const mz = (source.z + z.z) * 0.5;
        this.spawnParticles(mx, my, mz, '#7DD3FC', 5);
        this.damageZombie(z, dmg, ownerSlot, 0.8, source.x, source.z, false, false, false, true, 'electric');
        remaining--;
        if (remaining <= 0) break;
      }
    }
  }

  private destroyProp(prop: DestructibleProp, ownerSlot: number) {
    prop.alive = false;
    if (this.arena) {
      this.arena.group.remove(prop.mesh);
    }
    const py = groundHeightAt(prop.x, prop.z) + 0.6;
    if (prop.kind === 'barrel') {
      soundFX.playExplosion();
      this.cameraShake = Math.max(this.cameraShake, 0.35);
      this.spawnRingVfx(prop.x, prop.z, '#EF4444', 0.5, 5.2, 0.38);
      this.spawnParticles(prop.x, py, prop.z, '#F97316', 14);
      this.spawnBreakableShards(prop.x, py, prop.z, '#991b1b', 10);
      this.damageZombiesInRadius(
        prop.x,
        prop.z,
        5.2,
        145 * this.mods.damageMult,
        ownerSlot,
        9.5,
        true
      );
      this.runBarrelsDetonated += 1;
      this.callbacks.onIncrementLifetimeStat('barrels', 1);
      if (this.runBarrelsDetonated >= 3) {
        this.tryUnlock('brock_breacher');
      }
    } else {
      soundFX.playPickup();
      this.spawnParticles(prop.x, py, prop.z, '#10B981', 8);
      this.spawnBreakableShards(prop.x, py, prop.z, '#475569', 9);
      this.spawnPickup(prop.x, prop.z, Math.random() < 0.45 ? 'medkit' : 'core', 5);
      this.saveSnapshot.totalCratesSmashed += 1;
      this.callbacks.onIncrementLifetimeStat('crates', 1);
      if (this.saveSnapshot.totalCratesSmashed >= 6) {
        this.tryUnlock('vesper_toxin');
      }
    }

    // Ripper Saw Passive (Scrap Scavenger): smashing crates/barrels grants +25% fire rate for 4s & refunds shells
    const owner = this.players.find((pl) => pl.slotIndex === ownerSlot);
    if (owner && owner.char.id === 'ripper_saw' && !owner.downed) {
      owner.passiveFireBuffTimer = 4.0;
      if (owner.loadout.primaryMagSize > 0) {
        owner.primaryAmmo = Math.min(owner.loadout.primaryMagSize, owner.primaryAmmo + 2);
      }
      owner.sidearmAmmo = Math.min(owner.loadout.sidearm.magSize, owner.sidearmAmmo + 2);
    }
  }

  private damageZombiesInRadius(
    cx: number,
    cz: number,
    radius: number,
    damage: number,
    ownerSlot: number,
    knockback: number,
    isFireOrExplosion = false
  ): number {
    let hitCount = 0;
    let killCount = 0;
    for (let i = this.zombies.length - 1; i >= 0; i--) {
      const z = this.zombies[i];
      if (Math.hypot(z.x - cx, z.z - cz) <= radius + z.radius) {
        const wasAlive = z.hp > 0;
        this.damageZombie(
          z,
          damage,
          ownerSlot,
          knockback,
          cx,
          cz,
          isFireOrExplosion,
          true,
          false
        );
        if (wasAlive && z.hp <= 0) killCount++;
        hitCount++;
      }
    }
    if (isFireOrExplosion && killCount >= 6) {
      this.tryUnlock('jax_demolisher');
    }
    return hitCount;
  }

  private damageZombie(
    z: ActiveZombie,
    damage: number,
    ownerSlot: number,
    knockback: number,
    fromX: number,
    fromZ: number,
    isFireOrExplosion = false,
    stagger = false,
    isWeakspot = false,
    isSecondaryPassive = false,
    element: ElementType = 'physical'
  ) {
    const owner = this.players.find((p) => p.slotIndex === ownerSlot);
    // Mira Frost Passive (Foam Extinguisher Coat): chilled targets take +18% bonus damage
    // Corrosive Armor Melt: +35% amplified damage from all sources!
    const frostPassiveMult = owner?.char.id === 'mira_frost' && z.slowTimer > 0 ? 1.18 : 1.0;
    const corrosiveMult = z.corrosiveTimer > 0 ? 1.35 : 1.0;
    const finalDamage = damage * frostPassiveMult * corrosiveMult;

    z.hp -= finalDamage;
    z.hitFlashTimer = 0.09;
    const elemFlashColor =
      element !== 'physical' ? ELEMENT_META[element].color : isWeakspot ? '#fb7185' : '#ffffff';
    z.rig.bodyMat.emissive.set(elemFlashColor);
    if (isWeakspot) {
      z.weakspotFlashTimer = 0.16;
      z.rig.weakspotMat.emissiveIntensity = 7.5;
    }

    if ((stagger || isWeakspot) && z.aiState === 'linking') {
      this.severMonsterLink(z, true);
    }

    if (stagger && z.kind !== 'boss') {
      z.staggerTimer = 0.22;
      if (z.aiState === 'windup') {
        z.aiState = 'recover';
        z.aiTimer = 0.25;
      }
    }

    if (owner) {
      owner.damageDealt += Math.round(finalDamage);
      owner.modCharge = Math.min(100, owner.modCharge + (isWeakspot ? 11 : 6));
    }

    if (ownerSlot === this.localSlotIndex) {
      this.hitMarker = z.hp <= 0 ? 'kill' : isWeakspot ? 'weakspot' : 'hit';
      this.hitMarkerTimer = 0.2;
      this.spawnDamagePopup(
        z.x,
        z.y + (z.kind === 'boss' ? 2.5 : 1.5),
        z.z,
        finalDamage,
        isWeakspot ? 'weakspot' : stagger ? 'crit' : 'normal',
        element
      );
      if (isWeakspot) {
        this.triggerHitStop(0.048, 0.011);
        this.spawnComicPop(
          z.x,
          z.y + (z.kind === 'boss' ? 2.8 : 1.85),
          z.z,
          z.hp <= 0 ? 'KRAK!' : 'POW!',
          '#FDE047',
          '#9F1239',
          'jagged',
          z.hp <= 0 ? 1.15 : 0.98
        );
      } else if (isFireOrExplosion) {
        this.triggerHitStop(0.056, 0.013);
        this.spawnComicPop(
          z.x,
          z.y + 1.8,
          z.z,
          'BOOM!',
          '#FEF08A',
          '#C2410C',
          'burst',
          1.12
        );
      } else if (!isSecondaryPassive) {
        this.gunComicPopCounter += 1;
        if (this.gunComicPopCounter % 4 === 0 || z.hp <= 0) {
          this.spawnComicPop(
            z.x,
            z.y + 1.55,
            z.z,
            z.hp <= 0 ? 'BLAM!' : 'BANG!',
            '#F8FAFC',
            '#18121E',
            'burst',
            0.84
          );
        }
      }
    }

    if (knockback > 0) {
      const dx = z.x - fromX;
      const dz = z.z - fromZ;
      const d = Math.hypot(dx, dz) || 1;
      const kbResist = z.kind === 'boss' ? 0.15 : z.kind === 'brute' ? 0.45 : 1.0;
      z.vx += (dx / d) * knockback * 2.1 * kbResist;
      z.vz += (dz / d) * knockback * 2.1 * kbResist;
    }

    this.spawnBloodBurst(
      z.x,
      z.y + 1.05,
      z.z,
      fromX,
      fromZ,
      isWeakspot ? 18 : stagger ? 13 : 9
    );
    if (isWeakspot || stagger || finalDamage >= 36) {
      const dirX = (z.x - fromX) / Math.max(0.1, Math.hypot(z.x - fromX, z.z - fromZ));
      const dirZ = (z.z - fromZ) / Math.max(0.1, Math.hypot(z.x - fromX, z.z - fromZ));
      this.spawnBloodDecal(
        z.x + dirX * 0.7,
        z.z + dirZ * 0.7,
        isWeakspot ? 1.35 : 0.95
      );
    }

    if (z.hp <= 0) {
      this.handleZombieDeath(
        z,
        ownerSlot,
        isFireOrExplosion,
        fromX,
        fromZ,
        isWeakspot,
        isSecondaryPassive
      );
    } else {
      if (isWeakspot) soundFX.playWeakspotHit();
      else soundFX.playHit(false);
    }
  }

  private handleZombieDeath(
    z: ActiveZombie,
    ownerSlot: number,
    isFireOrExplosion = false,
    fromX = z.x,
    fromZ = z.z,
    wasWeakspot = false,
    isSecondaryPassive = false
  ) {
    this.severMonsterLink(z, false);
    const idx = this.zombies.indexOf(z);
    if (idx === -1) return;
    this.zombies.splice(idx, 1);

    // Transfer rig into Ragdoll Corpse Physics instead of popping out!
    const dx = z.x - fromX;
    const dz = z.z - fromZ;
    const d = Math.hypot(dx, dz) || 1;
    if (this.corpses.length >= 16) {
      const oldest = this.corpses.shift();
      if (oldest) {
        this.scene.remove(oldest.rig.root);
        this.disposeObject3D(oldest.rig.root);
      }
    }
    this.corpses.push({
      rig: z.rig,
      x: z.x,
      y: z.y,
      z: z.z,
      vx: (dx / d) * (5.2 + Math.random() * 2.8),
      vy: 3.4 + Math.random() * 1.6,
      vz: (dz / d) * (5.2 + Math.random() * 2.8),
      rotX: 0,
      rotZ: 0,
      angVelX: (Math.random() > 0.25 ? -1 : 1) * 8.2,
      angVelZ: (Math.random() - 0.5) * 4.5,
      age: 0,
      maxAge: 3.8,
    });
    this.spawnBloodDecal(z.x, z.z, z.kind === 'boss' ? 3.8 : z.kind === 'brute' ? 2.7 : 1.85);
    this.spawnGoreGibs(z.x, z.y + 0.95, z.z, z.kind === 'boss' ? 9 : z.kind === 'brute' ? 6 : 4);

    if (this.lockedTargetId === z.id) {
      this.lockedTargetId = null;
    }

    this.totalKills += 1;
    this.saveSnapshot.totalKills += 1;
    this.callbacks.onIncrementLifetimeStat('kills', 1);

    if (this.saveSnapshot.totalKills >= 120) {
      this.tryUnlock('sylvie_hunter');
    }

    if (isFireOrExplosion) {
      this.runFireExplodeKills += 1;
      if (this.runFireExplodeKills >= 10) {
        this.tryUnlock('soren_pyro');
      }
    }

    if (z.kind === 'boss') {
      this.callbacks.onIncrementLifetimeStat('bosses', 1);
      this.tryUnlock('cole_gunslinger');
      this.showBanner('ABOMINATION FELLED', 2.8);
      if (this.floor >= 4) {
        this.tryUnlock('omega_sniper');
      }
    }

    soundFX.playHit(true);
    this.spawnBloodBurst(z.x, z.y + 1.0, z.z, fromX, fromZ, z.kind === 'boss' ? 36 : 24);

    const owner = this.players.find((p) => p.slotIndex === ownerSlot);
    if (owner) {
      owner.kills += 1;
      owner.passiveKillCount += 1;
      if (this.mods.lifesteal > 0 && !owner.downed) {
        owner.hp = Math.min(owner.maxHp, owner.hp + this.mods.lifesteal);
      }

      if (!owner.downed) {
        // Lyra Spark Passive (Surgical Precision): weakspot kills shave 1.0s off skill cooldown
        if (owner.char.id === 'lyra_spark' && wasWeakspot) {
          owner.powerCooldown = Math.max(0, owner.powerCooldown - 1.0);
        }
        // Orion Orbital Passive (Marine Demolitionist): kills trigger 2.5m frag burst & +12% Mod charge
        if (owner.char.id === 'orion_orbital' && !isSecondaryPassive) {
          owner.modCharge = Math.min(100, owner.modCharge + 12);
          this.spawnRingVfx(z.x, z.z, '#f97316', 0.35, 2.5, 0.25);
          for (let ji = this.zombies.length - 1; ji >= 0; ji--) {
            const nz = this.zombies[ji];
            if (Math.hypot(nz.x - z.x, nz.z - z.z) <= 2.5 + nz.radius) {
              this.damageZombie(
                nz,
                42 * this.mods.damageMult,
                ownerSlot,
                4.5,
                z.x,
                z.z,
                true,
                true,
                false,
                true
              );
            }
          }
        }
        // Vesper Toxin Passive (Bio-Hazard Contagion): poisoned monsters burst spreading 28 corrosive DPS
        if (owner.char.id === 'vesper_toxin' && z.poisonTimer > 0) {
          this.spawnRingVfx(z.x, z.z, '#84cc16', 0.4, 3.6, 0.35);
          this.spawnParticles(z.x, z.y + 0.8, z.z, '#a3e635', 10);
          for (const nz of this.zombies) {
            if (Math.hypot(nz.x - z.x, nz.z - z.z) <= 3.6 + nz.radius) {
              nz.poisonDps = Math.max(nz.poisonDps, 28 * this.mods.damageMult);
              nz.poisonTimer = Math.max(nz.poisonTimer, 3.5);
            }
          }
        }
        // Kuro Ronin Passive (Iaido Flow): melee/close-quarters kills heal +8 HP
        if (owner.char.id === 'kuro_ronin' && Math.hypot(z.x - owner.x, z.z - owner.z) <= 4.2) {
          owner.hp = Math.min(owner.maxHp, owner.hp + 8);
        }
        // Jax Demolisher Passive (Blast Padding): explosive kills refund 25% of current magazine
        if (owner.char.id === 'jax_demolisher' && isFireOrExplosion) {
          if (owner.activeSlot === 'primary' && owner.loadout.primaryMagSize > 0) {
            const refund = Math.max(1, Math.ceil(owner.loadout.primaryMagSize * 0.25));
            owner.primaryAmmo = Math.min(owner.loadout.primaryMagSize, owner.primaryAmmo + refund);
          } else {
            const refund = Math.max(1, Math.ceil(owner.loadout.sidearm.magSize * 0.25));
            owner.sidearmAmmo = Math.min(owner.loadout.sidearm.magSize, owner.sidearmAmmo + refund);
          }
        }
        // Zeke Grav Passive (Kinetic Siphon): every 4th kill pulls nearby monsters inward & +15% Mod charge
        if (owner.char.id === 'zeke_grav' && owner.passiveKillCount % 4 === 0) {
          owner.modCharge = Math.min(100, owner.modCharge + 15);
          this.spawnRingVfx(z.x, z.z, '#a855f7', 5.8, 0.3, 0.38);
          for (const nz of this.zombies) {
            const pdx = z.x - nz.x;
            const pdz = z.z - nz.z;
            const pd = Math.hypot(pdx, pdz);
            if (pd > 0.3 && pd <= 6.5) {
              nz.vx += (pdx / pd) * 14;
              nz.vz += (pdz / pd) * 14;
            }
          }
        }
        // Cole Gunslinger Passive (Quickdraw Cylinder): weakspot kills auto-load +2 rounds & +35% reload speed
        if (owner.char.id === 'cole_gunslinger' && wasWeakspot) {
          if (owner.activeSlot === 'primary' && owner.loadout.primaryMagSize > 0) {
            owner.primaryAmmo = Math.min(owner.loadout.primaryMagSize, owner.primaryAmmo + 2);
          } else {
            owner.sidearmAmmo = Math.min(owner.loadout.sidearm.magSize, owner.sidearmAmmo + 2);
          }
          owner.passiveReloadBuffTimer = 3.0;
        }
        // Crimson Vamp Passive (Bloodlust Rush): every kill restores +10 HP & +15% move speed for 3s
        if (owner.char.id === 'crimson_vamp') {
          owner.hp = Math.min(owner.maxHp, owner.hp + 10);
          owner.passiveHasteTimer = 3.0;
        }
        // Omega Sniper Passive (.50 Cal Overkill): weakspot kills prime the next shot for +45% explosive blast
        if (owner.char.id === 'omega_sniper' && wasWeakspot) {
          owner.passiveOverkillReady = true;
        }
      }
    }

    const roll = Math.random();
    if (roll < 0.08) {
      this.spawnPickup(z.x, z.z, 'medkit', 25);
    } else if (roll < 0.72) {
      this.spawnPickup(z.x, z.z, 'core', z.coreDrop);
    }
  }

  private spawnPickup(x: number, z: number, kind: 'core' | 'medkit', value: number) {
    const isCore = kind === 'core';
    const mesh = new THREE.Mesh(
      isCore ? this.coreGeo : this.medkitGeo,
      new THREE.MeshStandardMaterial({
        color: isCore ? '#10b981' : '#ef4444',
        emissive: isCore ? '#10b981' : '#ef4444',
        emissiveIntensity: 1.5,
        roughness: 0.25,
      })
    );
    mesh.position.set(x, groundHeightAt(x, z) + 0.45, z);
    this.scene.add(mesh);
    this.pickups.push({ mesh, kind, x, z, value, age: 0 });
  }

  private updatePickups(dt: number, elapsed: number) {
    const magnetRange = 3.8 * this.mods.pickupRadiusMult;
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const pk = this.pickups[i];
      pk.age += dt;
      pk.mesh.rotation.y += dt * 2.5;
      pk.mesh.position.y = groundHeightAt(pk.x, pk.z) + 0.45 + Math.sin(elapsed * 4 + i) * 0.1;

      let collected = false;
      for (const p of this.players) {
        if (p.downed) continue;
        const dx = p.x - pk.x;
        const dz = p.z - pk.z;
        const d = Math.hypot(dx, dz);
        if (d < magnetRange && d > 0.01) {
          pk.x += (dx / d) * 12 * dt;
          pk.z += (dz / d) * 12 * dt;
          pk.mesh.position.x = pk.x;
          pk.mesh.position.z = pk.z;
        }
        if (d < 1.15) {
          if (pk.kind === 'core') {
            this.runBioCores += pk.value;
            // Ripper Saw Passive (Scrap Scavenger): looting cores grants +25% fire rate for 4s & refunds shells
            if (p.char.id === 'ripper_saw') {
              p.passiveFireBuffTimer = 4.0;
              if (p.loadout.primaryMagSize > 0) {
                p.primaryAmmo = Math.min(p.loadout.primaryMagSize, p.primaryAmmo + 1);
              }
            }
          } else {
            p.hp = Math.min(p.maxHp, p.hp + pk.value);
          }
          soundFX.playPickup();
          collected = true;
          break;
        }
      }
      if (collected) {
        this.scene.remove(pk.mesh);
        this.disposeMeshMaterial(pk.mesh);
        this.pickups.splice(i, 1);
      }
    }
  }

  private spawnRingVfx(
    x: number,
    z: number,
    color: string,
    startScale: number,
    endScale: number,
    maxAge: number
  ) {
    const mesh = new THREE.Mesh(
      this.ringGeo,
      new THREE.MeshBasicMaterial({
        color,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
      })
    );
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, groundHeightAt(x, z) + 0.14, z);
    mesh.scale.setScalar(startScale);
    this.scene.add(mesh);
    this.vfxRings.push({ mesh, age: 0, maxAge, startScale, endScale, yRise: 0 });
  }

  private spawnParticles(x: number, y: number, z: number, color: string, count: number) {
    const mat = this.getSharedBasicMat(color);
    for (let i = 0; i < count; i++) {
      if (this.particles.length > 140) break;
      const mesh = new THREE.Mesh(this.particleGeo, mat);
      mesh.position.set(x, y, z);
      this.scene.add(mesh);
      this.particles.push({
        mesh,
        vx: (Math.random() - 0.5) * 7,
        vy: 2 + Math.random() * 4.5,
        vz: (Math.random() - 0.5) * 7,
        life: 0,
        maxLife: 0.35 + Math.random() * 0.25,
      });
    }
  }

  private updateVfxAndParticles(dt: number) {
    for (let i = this.vfxRings.length - 1; i >= 0; i--) {
      const v = this.vfxRings[i];
      v.age += dt;
      const t = Math.min(1, v.age / v.maxAge);
      const s = THREE.MathUtils.lerp(v.startScale, v.endScale, t);
      v.mesh.scale.setScalar(s);
      const mat = v.mesh.material as THREE.MeshBasicMaterial;
      mat.opacity = (1 - t) * 0.85;
      if (v.age >= v.maxAge) {
        this.scene.remove(v.mesh);
        this.disposeMeshMaterial(v.mesh);
        this.vfxRings.splice(i, 1);
      }
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life += dt;
      pt.vy -= 14 * dt;
      pt.mesh.position.x += pt.vx * dt;
      const floorY = groundHeightAt(pt.mesh.position.x, pt.mesh.position.z) + 0.08;
      pt.mesh.position.y = Math.max(floorY, pt.mesh.position.y + pt.vy * dt);
      pt.mesh.position.z += pt.vz * dt;
      pt.mesh.scale.setScalar(Math.max(0.05, 1 - pt.life / pt.maxLife));
      if (pt.life >= pt.maxLife) {
        this.scene.remove(pt.mesh);
        this.disposeMeshMaterial(pt.mesh);
        this.particles.splice(i, 1);
      }
    }
  }

  private constrainToArenaAndObstacles(
    entity: { x: number; z: number },
    radius: number,
    heightAboveGround: number
  ) {
    if (!this.arena) return;
    const limit = this.arena.arenaHalfSize - radius;
    entity.x = THREE.MathUtils.clamp(entity.x, -limit, limit);
    entity.z = THREE.MathUtils.clamp(entity.z, -limit, limit);

    for (const obs of this.arena.obstacles) {
      if (obs.active === false) continue;
      if (obs.vaultable && heightAboveGround > obs.height * 0.65) {
        continue;
      }
      const closestX = THREE.MathUtils.clamp(entity.x, obs.x - obs.halfW, obs.x + obs.halfW);
      const closestZ = THREE.MathUtils.clamp(entity.z, obs.z - obs.halfD, obs.z + obs.halfD);
      const dx = entity.x - closestX;
      const dz = entity.z - closestZ;
      const distSq = dx * dx + dz * dz;
      if (distSq < radius * radius) {
        const dist = Math.sqrt(distSq);
        if (dist > 0.0001) {
          const push = radius - dist;
          entity.x += (dx / dist) * push;
          entity.z += (dz / dist) * push;
        } else {
          entity.z += radius;
        }
      }
    }
  }

  private hitsTallObstacle(x: number, z: number): boolean {
    if (!this.arena) return false;
    for (const obs of this.arena.obstacles) {
      if (obs.active === false) continue;
      if (!obs.vaultable && x >= obs.x - obs.halfW && x <= obs.x + obs.halfW && z >= obs.z - obs.halfD && z <= obs.z + obs.halfD) {
        return true;
      }
    }
    return false;
  }

  private hitsBlockingObstacle(x: number, z: number, relY: number): boolean {
    if (!this.arena) return false;
    for (const obs of this.arena.obstacles) {
      if (obs.active === false) continue;
      if (relY <= obs.height && x >= obs.x - obs.halfW && x <= obs.x + obs.halfW && z >= obs.z - obs.halfD && z <= obs.z + obs.halfD) {
        return true;
      }
    }
    return false;
  }

  private updateCoopCamera(dt: number) {
    if (this.players.length === 0) return;

    if (Math.abs(this.currentFov - 54) > 0.1) {
      this.currentFov = THREE.MathUtils.damp(this.currentFov, 54, 10, dt);
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }

    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    let sumX = 0;
    let sumZ = 0;
    let count = 0;

    for (const p of this.players) {
      if (p.downed && this.players.some((o) => !o.downed)) continue;
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minZ = Math.min(minZ, p.z);
      maxZ = Math.max(maxZ, p.z);
      sumX += p.x;
      sumZ += p.z;
      count++;
    }

    if (count === 0) return;
    const cx = sumX / count;
    const cz = sumZ / count;
    const spread = Math.max(maxX - minX, maxZ - minZ);
    const zoomOffset = THREE.MathUtils.clamp(spread * 0.72, 0, 14);

    const desiredY = 9.8 + zoomOffset * 0.65;
    const desiredZ = cz + 12.2 + zoomOffset * 0.55;

    this.camTarget.x = THREE.MathUtils.damp(this.camTarget.x, cx, 7, dt);
    this.camTarget.y = 0.85;
    this.camTarget.z = THREE.MathUtils.damp(this.camTarget.z, cz, 7, dt);

    this.camPos.x = THREE.MathUtils.damp(this.camPos.x, cx, 7, dt);
    this.camPos.y = THREE.MathUtils.damp(this.camPos.y, desiredY, 5, dt);
    this.camPos.z = THREE.MathUtils.damp(this.camPos.z, desiredZ, 7, dt);

    if (this.cameraShake > 0) {
      this.cameraShake = Math.max(0, this.cameraShake - dt * 1.4);
      _v3C.set(
        (Math.random() - 0.5) * this.cameraShake,
        (Math.random() - 0.5) * this.cameraShake,
        (Math.random() - 0.5) * this.cameraShake
      );
      this.camera.position.copy(this.camPos).add(_v3C);
    } else {
      this.camera.position.copy(this.camPos);
    }
    this.camera.lookAt(this.camTarget);

    this.keyLight.position.set(cx + 18, 28, cz + 14);
    this.keyLight.target.position.set(cx, 0, cz);
    this.keyLight.target.updateMatrixWorld();

    this.flashlight.castShadow = false;
    this.flashlight.intensity = 16;
    this.flashlight.position.set(cx, 6.5, cz + 4);
    this.flashlightTarget.position.set(cx, 0, cz - 4);
    this.flashlightTarget.updateMatrixWorld();
    this.flashlightCone.visible = false;
    this.lanternLight.intensity = 1.8;
    this.lanternLight.position.set(cx, 2.2, cz);
  }

  // ===================== ONLINE CO-OP MULTIPLAYER SYNC =====================

  public configureCoopSession(
    role: 'offline' | 'host' | 'peer',
    code: string | null,
    localSlotIndex: number,
    members: CoopMemberInfo[]
  ) {
    this.coopRole = role;
    this.coopCode = code;
    this.localSlotIndex = localSlotIndex;
    this.coopMemberNames.clear();
    for (const m of members) {
      this.coopMemberNames.set(m.slotIndex, m.displayName);
    }

    if (role !== 'offline' && members.length > 0) {
      const nextSquad: SquadMemberConfig[] = [0, 1, 2, 3].map((slotIdx) => {
        const mem = members.find((m) => m.slotIndex === slotIdx);
        return {
          slotIndex: slotIdx,
          label: mem?.displayName || `Player ${slotIdx + 1}`,
          active: Boolean(mem),
          characterId: mem?.characterId || this.squadConfigs[slotIdx]?.characterId || 'kael_deadeye',
          inputScheme: slotIdx === localSlotIndex ? 'p1_kb_mouse' : 'p2_kb_arrows',
          autoAim: false,
        };
      });
      this.squadConfigs = nextSquad;

      // Keep active players in sync if already mid-run
      if (this.phase === 'playing' || this.phase === 'paused') {
        for (const p of this.players) {
          p.isRemote = p.slotIndex !== this.localSlotIndex;
          p.remoteDisplayName = this.coopMemberNames.get(p.slotIndex);
        }
        for (const mem of members) {
          if (!this.players.some((pl) => pl.slotIndex === mem.slotIndex)) {
            this.spawnSingleCoopPlayer(mem);
          }
        }
      } else if (this.phase === 'menu') {
        this.rebuildMenuShowcase();
      }
    } else if (role === 'offline') {
      this.localSlotIndex = 0;
      for (const p of this.players) {
        p.isRemote = false;
        p.remoteDisplayName = undefined;
      }
    }
    this.emitHud();
  }

  public startCoopRun(room: CoopRoomState, localSlotIndex: number, isDropIn: boolean) {
    const role: 'host' | 'peer' =
      room.members.find((m) => m.slotIndex === localSlotIndex)?.isHost ? 'host' : 'peer';
    this.configureCoopSession(role, room.code, localSlotIndex, room.members);

    soundFX.unlock();
    this.clearEntities();
    this.floor = Math.max(1, room.floor || 1);
    this.wave = Math.max(1, room.wave || 1);
    this.runBioCores = 0;
    this.totalKills = 0;
    this.runBarrelsDetonated = 0;
    this.elapsedSeconds = 0;
    this.extractionOpen = false;
    this.activeRelics = [];
    this.mods = this.defaultMods();
    this.camYaw = Math.PI;
    this.camPitch = -0.1;
    this.recoilPitch = 0;
    this.lockedTargetId = null;
    this.hitMarker = 'none';
    this.hitMarkerTimer = 0;
    this.horrorBloodFlash = 0;
    this.horrorBlackout = 0;
    this.phase = 'playing';

    this.loadArenaForFloor(this.floor);
    this.spawnSquadPlayers();
    const localP = this.getLocalPlayer();
    if (localP) {
      this.camPos.set(localP.x - 0.78, localP.y + 1.9, localP.z + 2.95);
    }

    if (role === 'host') {
      this.beginWave(1);
      this.showBanner(`Co-op Room ${room.code} · Sector 01`, 2.8);
    } else {
      this.showBanner(
        isDropIn ? `Dropped Into Squad ${room.code}!` : `Joined Co-op Run · Room ${room.code}`,
        2.8
      );
    }
    this.emitHud();
  }

  public handlePeerDropIn(peer: CoopMemberInfo) {
    this.coopMemberNames.set(peer.slotIndex, peer.displayName);
    if (this.phase !== 'playing' && this.phase !== 'paused') return;
    if (!this.players.some((p) => p.slotIndex === peer.slotIndex)) {
      this.spawnSingleCoopPlayer(peer);
      this.showBanner(`${peer.displayName} dropped into the fight!`, 2.6);
      soundFX.playPickup();
      this.emitHud();
    }
  }

  private spawnSingleCoopPlayer(member: CoopMemberInfo) {
    const char = CHARACTER_MAP.get(member.characterId) ?? CHARACTER_MAP.get('kael_deadeye');
    if (!char) return;
    const loadout = getRemnantLoadout(char);
    const weightSpec = getCharacterWeightSpec(char);
    const rig = buildCharacterRig(
      char,
      member.slotIndex,
      this.shadowTex,
      this.armorMaps,
      this.skinMaps,
      this.fabricMaps
    );
    const anchor = this.players[0];
    const x = (anchor ? anchor.x : 0) + (member.slotIndex - 1.5) * 1.4;
    const z = (anchor ? anchor.z : 2.0) + 1.2;
    const y = groundHeightAt(x, z);
    rig.root.position.set(x, y, z);
    rig.bodyGroup.rotation.y = this.camYaw;
    this.scene.add(rig.root);
    this.spawnRingVfx(x, z, char.visuals.accentColor, 0.4, 2.6, 0.45);

    this.players.push({
      slotIndex: member.slotIndex,
      char,
      loadout,
      inputScheme: member.slotIndex === this.localSlotIndex ? 'p1_kb_mouse' : 'p2_kb_arrows',
      autoAim: false,
      rig,
      x,
      y,
      z,
      vx: 0,
      vy: 0,
      vz: 0,
      grounded: true,
      aimAngle: this.camYaw,
      hp: char.maxHp,
      maxHp: char.maxHp,
      stamina: 100,
      maxStamina: 100,
      staminaDelay: 0,
      flasks: 3,
      maxFlasks: 3,
      isGuarding: false,
      isAiming: false,
      isSprinting: false,
      sprintLatched: false,
      activeSlot: 'primary',
      primaryAmmo: loadout.primaryMagSize,
      sidearmAmmo: loadout.sidearm.magSize,
      reloadTimer: 0,
      reloadTotal: 1,
      modCharge: 40,
      downed: false,
      reviveProgress: 0,
      fireCooldown: 0,
      meleeCooldown: 0,
      powerCooldown: 0,
      dashCooldown: 0,
      rollTimer: 0,
      rollTotal: weightSpec.rollDuration,
      backstepTimer: 0,
      backstepTotal: weightSpec.backstepDuration,
      rollRecoveryTimer: 0,
      iFrameTimer: 0,
      evadePopupCooldown: 0,
      rollDirX: 0,
      rollDirZ: -1,
      weightTier: weightSpec.tier,
      weightSpec,
      meleeSwingTimer: 0,
      comboStep: 0,
      invulnTimer: 1.5,
      walkPhase: 0,
      kills: 0,
      damageDealt: 0,
      muzzleFlashTimer: 0,
      prevSwapPressed: false,
      prevReloadPressed: false,
      prevRelicPressed: false,
      prevModPressed: false,
      prevDodgePressed: false,
      prevJumpPressed: false,
      prevSprintClick: false,
      prevFirePressed: false,
      bufferedSemiFire: 0,
      weaponRecoil: 0,
      landingDip: 0,
      leanAngle: 0,
      bodyPitch: 0,
      wasGrounded: true,
      bufferedDodge: 0,
      bufferedJump: 0,
      bufferedMelee: 0,
      specialMoveTimer: 0,
      specialMoveTotal: 0.48,
      specialMoveStyle: 'nova_burst',
      specialMoveColor: char.visuals.accentColor,
      passiveShotCount: 0,
      passiveKillCount: 0,
      passiveHasteTimer: 0,
      passiveFireBuffTimer: 0,
      passiveReloadBuffTimer: 0,
      passiveSustainedFire: 0,
      passiveMeleeStacks: 0,
      passiveMeleeStackTimer: 0,
      passiveOutOfCombatTimer: 0,
      passiveOverkillReady: char.id === 'omega_sniper',
      isCrouching: false,
      flashlightOn: true,
      prevCrouchPressed: false,
      prevFlashlightPressed: false,
      prevL1Pressed: false,
      l1HeldTime: 0,
      l1ChordUsed: false,
      isRemote: member.slotIndex !== this.localSlotIndex,
      remoteDisplayName: member.displayName,
      remoteTargetX: x,
      remoteTargetY: y,
      remoteTargetZ: z,
      remoteTargetAim: this.camYaw,
    });
  }

  private broadcastCoopFrame() {
    const localP = this.getLocalPlayer();
    if (localP) {
      const state: CoopPlayerNetState = {
        x: Number(localP.x.toFixed(2)),
        y: Number(localP.y.toFixed(2)),
        z: Number(localP.z.toFixed(2)),
        vx: Number(localP.vx.toFixed(2)),
        vz: Number(localP.vz.toFixed(2)),
        aimAngle: Number(localP.aimAngle.toFixed(3)),
        isAiming: localP.isAiming,
        isSprinting: localP.isSprinting,
        isCrouching: localP.isCrouching,
        flashlightOn: localP.flashlightOn,
        activeSlot: localP.activeSlot,
        rollTimer: Number(localP.rollTimer.toFixed(2)),
        meleeSwingTimer: Number(localP.meleeSwingTimer.toFixed(2)),
        specialMoveTimer: Number(localP.specialMoveTimer.toFixed(2)),
        specialMoveStyle: localP.specialMoveStyle,
        hp: Math.ceil(localP.hp),
        maxHp: localP.maxHp,
        downed: localP.downed,
        reviveProgress: Number(localP.reviveProgress.toFixed(2)),
        kills: localP.kills,
        damageDealt: Math.round(localP.damageDealt),
      };
      coopClient.sendPlayerState(state);
    }

    if (this.coopRole === 'host') {
      const playersMap: CoopWorldSnapshot['players'] = {};
      for (const pl of this.players) {
        playersMap[pl.slotIndex] = {
          hp: Math.ceil(pl.hp),
          maxHp: pl.maxHp,
          downed: pl.downed,
          reviveProgress: Number(pl.reviveProgress.toFixed(2)),
          kills: pl.kills,
          damageDealt: Math.round(pl.damageDealt),
          flasks: pl.flasks,
        };
      }
      const activeBoss = this.zombies.find((z) => z.kind === 'boss');
      const snapshot: CoopWorldSnapshot = {
        floor: this.floor,
        wave: this.wave,
        totalWavesInFloor: this.totalWavesInFloor,
        enemiesRemaining: this.zombies.length + this.waveSpawnRemaining,
        extractionOpen: this.extractionOpen,
        totalKills: this.totalKills,
        elapsedSeconds: Math.round(this.elapsedSeconds),
        bannerText: this.bannerText,
        boss: activeBoss
          ? {
              name: ZOMBIE_TITLES.boss,
              hp: Math.max(0, Math.ceil(activeBoss.hp)),
              maxHp: activeBoss.maxHp,
            }
          : null,
        players: playersMap,
        zombies: this.zombies.slice(0, 44).map((z) => ({
          id: z.id,
          kind: z.kind,
          x: Number(z.x.toFixed(2)),
          y: Number(z.y.toFixed(2)),
          z: Number(z.z.toFixed(2)),
          aimAngle: Number(z.rig.torso.rotation.y.toFixed(2)),
          hp: Math.max(0, Math.ceil(z.hp)),
          maxHp: z.maxHp,
          fusedCount: z.fusionCount,
          horrorState: z.horrorState,
          horrorTimer: Number(z.horrorTimer.toFixed(2)),
        })),
        projectiles: this.projectiles
          .filter((pr) => pr.isEnemy)
          .slice(0, 32)
          .map((pr) => ({
            id: pr.id ?? 0,
            x: Number(pr.x.toFixed(2)),
            y: Number(pr.y.toFixed(2)),
            z: Number(pr.z.toFixed(2)),
            vx: Number((pr.dx * pr.speed).toFixed(2)),
            vy: Number((pr.dy * pr.speed).toFixed(2)),
            vz: Number((pr.dz * pr.speed).toFixed(2)),
            fromEnemy: true,
            bioKind: pr.bioKind,
            radius: pr.radius,
            color: pr.colorHex ?? '#84cc16',
          })),
      };
      coopClient.sendWorldSnapshot(snapshot);
    }
  }

  public applyRemotePlayerState(slotIndex: number, state: CoopPlayerNetState) {
    const p = this.players.find((pl) => pl.slotIndex === slotIndex);
    if (!p || !p.isRemote) return;
    p.remoteTargetX = state.x;
    p.remoteTargetY = state.y;
    p.remoteTargetZ = state.z;
    p.vx = state.vx;
    p.vz = state.vz;
    p.remoteTargetAim = state.aimAngle;
    p.isAiming = state.isAiming;
    p.isSprinting = state.isSprinting;
    p.isCrouching = state.isCrouching;
    p.flashlightOn = state.flashlightOn;
    if (p.activeSlot !== state.activeSlot) {
      p.activeSlot = state.activeSlot;
      p.rig.primaryMesh.visible = p.activeSlot === 'primary';
      p.rig.sidearmMesh.visible = p.activeSlot === 'sidearm';
    }
    p.rollTimer = state.rollTimer;
    p.meleeSwingTimer = state.meleeSwingTimer;
    p.specialMoveTimer = state.specialMoveTimer;
    if (state.specialMoveStyle) {
      p.specialMoveStyle = state.specialMoveStyle as SpecialMoveStyle;
    }
  }

  public applyWorldSnapshot(snapshot: CoopWorldSnapshot) {
    if (this.coopRole !== 'peer') return;
    if (snapshot.floor !== this.floor) {
      this.floor = snapshot.floor;
      this.loadArenaForFloor(this.floor);
    }
    this.wave = snapshot.wave;
    this.totalWavesInFloor = snapshot.totalWavesInFloor;
    this.waveSpawnRemaining = Math.max(0, snapshot.enemiesRemaining - snapshot.zombies.length);
    this.extractionOpen = snapshot.extractionOpen;
    this.totalKills = snapshot.totalKills;
    if (snapshot.bannerText && snapshot.bannerText !== this.bannerText) {
      this.showBanner(snapshot.bannerText, 2.0);
    }

    // Sync authoritative HP, downed, kills for all squad slots
    for (const pl of this.players) {
      const st = snapshot.players[pl.slotIndex];
      if (!st) continue;
      pl.hp = st.hp;
      pl.maxHp = st.maxHp;
      pl.downed = st.downed;
      pl.reviveProgress = st.reviveProgress;
      pl.kills = st.kills;
      pl.damageDealt = st.damageDealt;
      pl.flasks = st.flasks;
    }

    // Reconcile synced zombies on peer
    const seenIds = new Set<number>();
    for (const nz of snapshot.zombies) {
      seenIds.add(nz.id);
      let z = this.zombies.find((oz) => oz.id === nz.id);
      if (!z) {
        const baseScale =
          nz.kind === 'boss' ? 1.85 : nz.kind === 'brute' ? 1.38 : nz.kind === 'runner' ? 0.92 : 1.05;
        const rig = buildZombieRig(nz.kind, this.shadowTex, this.fleshMaps);
        rig.torso.scale.setScalar(baseScale);
        rig.root.position.set(nz.x, nz.y, nz.z);
        this.scene.add(rig.root);
        const created: ActiveZombie = {
          id: nz.id,
          kind: nz.kind,
          rig,
          x: nz.x,
          y: nz.y,
          z: nz.z,
          vx: 0,
          vy: 0,
          vz: 0,
          hp: nz.hp,
          maxHp: nz.maxHp,
          speed: 3.4,
          damage: 18,
          radius: nz.kind === 'boss' ? 1.35 : nz.kind === 'brute' ? 0.9 : 0.56,
          coreDrop: 2,
          scoreValue: 50,
          attackCooldown: 0,
          slamCooldown: 0,
          slowTimer: 0,
          burnTimer: 0,
          burnDps: 0,
          poisonTimer: 0,
          poisonDps: 0,
          hitFlashTimer: 0,
          weakspotFlashTimer: 0,
          walkPhase: 0,
          aiState: 'chase',
          aiTimer: 0,
          pendingAttack: 'melee',
          staggerTimer: 0,
          flankSign: 1,
          steerAngle: 0,
          baseScale,
          fusionCount: 1,
          linkPartnerId: null,
          linkProgress: 0,
          linkCooldown: 0,
          headTwitchTimer: 1,
          headTwitchTargetZ: 0,
          slimeDropTimer: 2,
          doorBangCooldown: 0,
          horrorState: nz.horrorState,
          horrorTimer: nz.horrorTimer,
          horrorTotal: 0.5,
          pounceCooldown: 3,
          bioVolleyCooldown: 4,
          hasDealtStrikeHit: false,
          bleedStacks: 0,
          bleedTimer: 0,
          corrosiveTimer: 0,
          frostStacks: 0,
          frostTimer: 0,
          shockTimer: 0,
          elemDotTick: 0,
          netTargetX: nz.x,
          netTargetZ: nz.z,
          netTargetYaw: nz.aimAngle,
        };
        this.zombies.push(created);
        z = created;
      }
      z.netTargetX = nz.x;
      z.netTargetZ = nz.z;
      z.netTargetYaw = nz.aimAngle;
      z.hp = nz.hp;
      z.maxHp = nz.maxHp;
      z.horrorState = nz.horrorState;
      z.horrorTimer = nz.horrorTimer;
      while (z.fusionCount < nz.fusedCount) {
        z.fusionCount += 1;
        graftFusedMonsterLimb(z.rig, z.fusionCount);
        z.rig.torso.scale.setScalar(z.baseScale * (1 + (z.fusionCount - 1) * 0.22));
      }
    }

    // Remove killed zombies cleanly on peer
    for (let i = this.zombies.length - 1; i >= 0; i--) {
      const z = this.zombies[i];
      if (!seenIds.has(z.id)) {
        this.spawnBloodBurst(z.x, z.y + 1.0, z.z, z.x, z.z, 10);
        this.scene.remove(z.rig.root);
        this.disposeObject3D(z.rig.root);
        this.zombies.splice(i, 1);
      }
    }

    // Reconcile synced enemy bio-projectiles on peer
    const seenProj = new Set<number>();
    for (const np of snapshot.projectiles) {
      seenProj.add(np.id);
      let pr = this.projectiles.find((p) => p.isEnemy && p.id === np.id);
      if (!pr) {
        const mesh = np.bioKind
          ? buildHorrorProjectileMesh(np.bioKind, np.radius, np.color)
          : new THREE.Mesh(this.sphereGeo, this.getSharedBasicMat(np.color));
        mesh.position.set(np.x, np.y, np.z);
        this.scene.add(mesh);
        const spd = Math.hypot(np.vx, np.vy, np.vz) || 12;
        pr = {
          id: np.id,
          mesh,
          ownerSlot: -1,
          x: np.x,
          y: np.y,
          z: np.z,
          dx: np.vx / spd,
          dy: np.vy / spd,
          dz: np.vz / spd,
          speed: spd,
          gravity: np.bioKind === 'bile_sac' ? 0.34 : 0,
          damage: 0,
          rangeLeft: 24,
          maxRange: 24,
          pierceLeft: 0,
          knockback: 0,
          radius: np.radius,
          explosionRadius: 0,
          chainCount: 0,
          burnDps: 0,
          slowFactor: 0,
          poisonDps: 0,
          boomerang: false,
          returning: false,
          homing: false,
          hitIds: new Set(),
          isEnemy: true,
          bioKind: np.bioKind,
          trailTimer: 0,
          colorHex: np.color,
        };
        this.projectiles.push(pr);
      } else {
        pr.x = THREE.MathUtils.lerp(pr.x, np.x, 0.55);
        pr.y = THREE.MathUtils.lerp(pr.y, np.y, 0.55);
        pr.z = THREE.MathUtils.lerp(pr.z, np.z, 0.55);
      }
    }
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const pr = this.projectiles[i];
      if (pr.isEnemy && pr.id !== undefined && !seenProj.has(pr.id)) {
        this.scene.remove(pr.mesh);
        this.disposeProjectileMesh(pr.mesh);
        this.projectiles.splice(i, 1);
      }
    }
  }

  public applyRemoteCombatEvent(fromSlot: number, event: CoopCombatEvent) {
    const actor = this.players.find((pl) => pl.slotIndex === fromSlot);

    if (event.kind === 'damage_enemy' && this.coopRole === 'host' && event.zombieId !== undefined) {
      const z = this.zombies.find((oz) => oz.id === event.zombieId);
      if (z) {
        this.damageZombie(
          z,
          Math.min(450, Math.max(1, event.damage ?? 25)),
          fromSlot,
          2.2,
          event.x ?? z.x,
          event.z ?? z.z,
          false,
          Boolean(event.wasWeakspot),
          Boolean(event.wasWeakspot)
        );
      }
      return;
    }

    if (event.kind === 'horror_hit' && event.targetSlot === this.localSlotIndex) {
      const heavy = (event.severity ?? 0.6) >= 0.85;
      soundFX.playHorrorImpact(heavy);
      this.horrorBloodFlash = Math.min(1, Math.max(this.horrorBloodFlash, heavy ? 0.95 : 0.6));
      this.horrorBlackout = Math.max(this.horrorBlackout, heavy ? 0.52 : 0.24);
      this.cameraShake = Math.max(this.cameraShake, heavy ? 0.42 : 0.25);
      return;
    }

    if (event.kind === 'horror_shriek') {
      soundFX.playMonsterShriek((event.style as ZombieKind) || 'runner');
      return;
    }

    if (event.kind === 'bio_impact' && event.bioKind) {
      soundFX.playBioImpact(event.bioKind);
      const bx = event.x ?? 0;
      const by = event.y ?? 0.5;
      const bz = event.z ?? 0;
      const col =
        event.bioKind === 'bile_sac' ? '#84cc16' : event.bioKind === 'bone_shard' ? '#e7e5e4' : '#dc2626';
      this.spawnParticles(bx, by, bz, col, 10);
      this.spawnRingVfx(bx, bz, col, 0.3, event.bioKind === 'bile_sac' ? 2.4 : 1.7, 0.32);
      return;
    }

    if (!actor || !actor.isRemote) return;
    if (event.kind === 'fire') {
      actor.muzzleFlashTimer = 0.08;
      actor.weaponRecoil = 0.55;
      soundFX.playShot(actor.char.weapon.id);
      if (event.x !== undefined && event.y !== undefined && event.z !== undefined) {
        this.spawnParticles(event.x, event.y, event.z, event.color || '#fef3c7', 3);
      }
    } else if (event.kind === 'melee') {
      actor.meleeSwingTimer = 0.24;
      soundFX.playMeleeSwing();
      this.spawnRingVfx(actor.x, actor.z, actor.char.visuals.accentColor, 0.4, 2.3, 0.2);
    } else if (event.kind === 'special') {
      actor.specialMoveTimer = 0.48;
      actor.specialMoveTotal = 0.48;
      if (event.style) actor.specialMoveStyle = event.style as SpecialMoveStyle;
      soundFX.playPower();
      this.spawnRingVfx(actor.x, actor.z, event.color || actor.char.visuals.accentColor, 0.45, 4.2, 0.38);
    } else if (event.kind === 'mod') {
      soundFX.playPower();
      this.spawnRingVfx(actor.x, actor.z, event.color || actor.loadout.mod.color, 0.35, 3.0, 0.32);
    } else if (event.kind === 'relic') {
      soundFX.playRelicHeal();
      this.spawnRingVfx(actor.x, actor.z, '#e11d48', 0.4, 2.4, 0.42);
    }
  }

  private updateRemotePlayerVisual(p: ActivePlayer, dt: number, elapsed: number) {
    p.x = THREE.MathUtils.damp(p.x, p.remoteTargetX, 16, dt);
    p.y = THREE.MathUtils.damp(p.y, p.remoteTargetY, 16, dt);
    p.z = THREE.MathUtils.damp(p.z, p.remoteTargetZ, 16, dt);
    p.aimAngle = this.dampAngle(p.aimAngle, p.remoteTargetAim, 16, dt);
    p.rig.root.position.set(p.x, p.y, p.z);
    p.rig.bodyGroup.rotation.y = p.aimAngle;

    if (p.downed) {
      p.rig.bodyGroup.rotation.z = Math.PI / 2;
      p.rig.bodyGroup.position.y = 0.35;
      return;
    }
    p.rig.bodyGroup.rotation.z = 0;
    p.rig.bodyGroup.position.y = 0;

    const horizSpeed = Math.hypot(p.vx, p.vz);
    const speedNorm = Math.min(1.4, horizSpeed / Math.max(0.1, p.char.moveSpeed));
    const crouchYOff = p.isCrouching ? 0.26 : 0;
    if (speedNorm > 0.08) {
      p.walkPhase += dt * (p.isSprinting ? 14 : 10.5) * speedNorm;
      const swing = Math.sin(p.walkPhase);
      p.rig.leftLeg.rotation.x = swing * 0.65;
      p.rig.rightLeg.rotation.x = -swing * 0.65;
      p.rig.leftKnee.rotation.x = Math.max(0, -Math.sin(p.walkPhase - 0.5)) * 0.85;
      p.rig.rightKnee.rotation.x = Math.max(0, Math.sin(p.walkPhase - 0.5)) * 0.85;
    } else {
      p.rig.leftLeg.rotation.x = THREE.MathUtils.damp(p.rig.leftLeg.rotation.x, 0, 12, dt);
      p.rig.rightLeg.rotation.x = THREE.MathUtils.damp(p.rig.rightLeg.rotation.x, 0, 12, dt);
    }
    p.rig.rollPivot.position.y = THREE.MathUtils.damp(p.rig.rollPivot.position.y, 0.88 - crouchYOff, 14, dt);
    p.rig.rollPivot.rotation.x = p.rollTimer > 0 ? p.rig.rollPivot.rotation.x + dt * 12 : THREE.MathUtils.damp(p.rig.rollPivot.rotation.x, 0, 16, dt);

    p.weaponRecoil = THREE.MathUtils.damp(p.weaponRecoil, 0, 14, dt);
    if (p.meleeSwingTimer > 0) p.meleeSwingTimer = Math.max(0, p.meleeSwingTimer - dt);
    if (p.specialMoveTimer > 0) p.specialMoveTimer = Math.max(0, p.specialMoveTimer - dt);
    if (p.muzzleFlashTimer > 0) {
      p.muzzleFlashTimer = Math.max(0, p.muzzleFlashTimer - dt);
      p.rig.muzzleFlashMesh.visible = p.muzzleFlashTimer > 0;
    } else {
      p.rig.muzzleFlashMesh.visible = false;
    }

    poseCharacterArmsForWeapon(p.rig, {
      stance: p.activeSlot === 'sidearm' ? 'pistol' : p.rig.primaryStance,
      aimPitch: 0,
      isAiming: p.isAiming,
      isSprinting: p.isSprinting,
      recoil: p.weaponRecoil,
      reloadFrac: 0,
      meleeSwing: p.meleeSwingTimer > 0 ? 1 - p.meleeSwingTimer / 0.24 : 0,
      runCycle: p.walkPhase,
    });
    if (p.specialMoveTimer > 0) {
      poseCharacterSpecialMove(p.rig, {
        style: p.specialMoveStyle,
        progress: 1 - p.specialMoveTimer / Math.max(0.01, p.specialMoveTotal),
      });
    }
    if (p.rig.capeNode) {
      p.rig.capeNode.rotation.x = 0.14 + Math.min(0.6, horizSpeed * 0.05) + Math.sin(elapsed * 5 + p.slotIndex) * 0.04;
    }
  }

  private updatePeerInterpolatedZombies(dt: number, elapsed: number) {
    for (const z of this.zombies) {
      z.x = THREE.MathUtils.damp(z.x, z.netTargetX ?? z.x, 14, dt);
      z.z = THREE.MathUtils.damp(z.z, z.netTargetZ ?? z.z, 14, dt);
      z.y = groundHeightAt(z.x, z.z);
      z.rig.root.position.set(z.x, z.y, z.z);
      z.rig.torso.rotation.y = this.dampAngle(z.rig.torso.rotation.y, z.netTargetYaw ?? 0, 14, dt);

      if (z.horrorState !== 'stalk' && z.horrorState !== 'recover') {
        poseZombieHorrorAttack(z.rig, {
          horrorState: z.horrorState,
          progress: 0.65,
          kind: z.kind,
          time: elapsed + z.id,
        });
      } else {
        z.walkPhase += dt * 7.2;
        const sw = Math.sin(z.walkPhase);
        z.rig.leftLeg.rotation.x = sw * 0.55;
        z.rig.rightLeg.rotation.x = -sw * 0.55;
        z.rig.leftArm.rotation.x = -0.85 + sw * 0.3;
        z.rig.rightArm.rotation.x = -0.85 - sw * 0.3;
        z.rig.jawNode.rotation.x = 0.2 + Math.max(0, Math.sin(elapsed * 9 + z.id)) * 0.35;
      }
    }
  }

  private emitHud() {
    const activeBoss = this.zombies.find((z) => z.kind === 'boss');
    let lockOnTarget: LockOnHudState | null = null;

    if (this.lockedTargetId !== null && this.phase === 'playing') {
      const lz = this.zombies.find((z) => z.id === this.lockedTargetId);
      if (lz) {
        const lockH =
          (lz.kind === 'boss' ? 2.4 : lz.kind === 'brute' ? 1.7 : 1.25) *
          (1 + (lz.fusionCount - 1) * 0.2);
        _projVec.set(lz.x, lz.y + lockH, lz.z).project(this.camera);
        if (_projVec.z < 1) {
          lockOnTarget = {
            screenX: (_projVec.x * 0.5 + 0.5) * 100,
            screenY: (-_projVec.y * 0.5 + 0.5) * 100,
            name: this.getZombieDisplayName(lz),
            hp: Math.max(0, Math.ceil(lz.hp)),
            maxHp: lz.maxHp,
            statuses: this.getZombieStatusSummary(lz),
          };
        }
      }
    }

    const damagePopups: DamagePopup[] = [];
    const comicPops: ComicPopItem[] = [];
    if (this.phase === 'playing') {
      for (const wp of this.worldPopups) {
        _projVec.set(wp.wx, wp.wy, wp.wz).project(this.camera);
        if (_projVec.z < 1) {
          damagePopups.push({
            id: wp.id,
            screenX: (_projVec.x * 0.5 + 0.5) * 100,
            screenY: (-_projVec.y * 0.5 + 0.5) * 100,
            amount: wp.amount,
            kind: wp.kind,
            element: wp.element,
            label: wp.label,
            age: wp.age,
          });
        }
      }
      for (const cp of this.worldComicPops) {
        _projVec.set(cp.wx, cp.wy, cp.wz).project(this.camera);
        if (_projVec.z < 1) {
          let sx = (_projVec.x * 0.5 + 0.5) * 100;
          let sy = (-_projVec.y * 0.5 + 0.5) * 100;
          // Nudge away from center reticle so comic pops never obscure aiming
          const dxC = sx - 50;
          const dyC = sy - 50;
          if (Math.hypot(dxC, dyC) < 11) {
            sx += dxC >= 0 ? 11 : -11;
            sy -= 7;
          }
          if (sx >= 6 && sx <= 94 && sy >= 10 && sy <= 88) {
            comicPops.push({
              id: cp.id,
              screenX: sx,
              screenY: sy,
              text: cp.text,
              color: cp.color,
              bgColor: cp.bgColor,
              tiltDeg: cp.tiltDeg,
              scale: cp.scale,
              variant: cp.variant,
              age: cp.age,
              maxAge: cp.maxAge,
            });
          }
        }
      }
    }

    this.callbacks.onHudUpdate({
      phase: this.phase,
      floor: this.floor,
      wave: this.wave,
      totalWavesInFloor: this.totalWavesInFloor,
      biome: this.currentBiome,
      enemiesRemaining: this.zombies.length + this.waveSpawnRemaining,
      extractionOpen: this.extractionOpen,
      runBioCores: this.runBioCores,
      totalKills: this.totalKills,
      elapsedSeconds: this.elapsedSeconds,
      isOverShoulder: this.isOverShoulderActive(),
      shoulderSide: this.shoulderSide,
      pointerLocked: this.pointerLocked,
      hitMarker: this.hitMarker,
      crosshairSpread: this.crosshairSpread,
      damagePopups,
      comicPops,
      boss: activeBoss
        ? {
            name: ZOMBIE_TITLES.boss,
            hp: Math.max(0, Math.ceil(activeBoss.hp)),
            maxHp: activeBoss.maxHp,
            statuses: this.getZombieStatusSummary(activeBoss),
          }
        : null,
      lockOnTarget,
      players: this.players.map((p) => {
        const isPrimary = p.activeSlot === 'primary';
        const maxAmmo = isPrimary ? p.loadout.primaryMagSize : p.loadout.sidearm.magSize;
        const ammo = isPrimary ? p.primaryAmmo : p.sidearmAmmo;

        // Build live passive status indicator for HUD & Pause Dossier
        let passiveActiveLabel: string | null = null;
        if (p.char.id === 'kael_deadeye' && p.isAiming) passiveActiveLabel = 'Steady Breath Active';
        else if (p.char.id === 'nyx_reaper' && p.passiveHasteTimer > 0)
          passiveActiveLabel = `Parkour Rush ${p.passiveHasteTimer.toFixed(1)}s`;
        else if (p.char.id === 'titus_gunner' && p.hp <= p.maxHp * 0.5)
          passiveActiveLabel = 'Juggernaut Grit Active';
        else if (p.char.id === 'soren_pyro' && p.passiveSustainedFire > 0.15)
          passiveActiveLabel = `Tracer Ramp +${Math.round(p.passiveSustainedFire * 25)}% ROF`;
        else if (p.char.id === 'kuro_ronin' && p.passiveMeleeStacks > 0)
          passiveActiveLabel = `Iaido Flow x${p.passiveMeleeStacks}`;
        else if (p.char.id === 'aria_medic' && p.passiveOutOfCombatTimer >= 4.0 && p.hp < p.maxHp)
          passiveActiveLabel = 'Triage Regen Active';
        else if (p.char.id === 'cole_gunslinger' && p.passiveReloadBuffTimer > 0)
          passiveActiveLabel = `Quickdraw ${p.passiveReloadBuffTimer.toFixed(1)}s`;
        else if (p.char.id === 'ripper_saw' && p.passiveFireBuffTimer > 0)
          passiveActiveLabel = `Scavenger ROF ${p.passiveFireBuffTimer.toFixed(1)}s`;
        else if (p.char.id === 'crimson_vamp' && p.passiveHasteTimer > 0)
          passiveActiveLabel = `Bloodlust ${p.passiveHasteTimer.toFixed(1)}s`;
        else if (p.char.id === 'omega_sniper' && p.passiveOverkillReady)
          passiveActiveLabel = 'Overkill Round Primed';
        else if (p.char.id === 'brock_breacher' && p.passiveShotCount % 3 === 2)
          passiveActiveLabel = 'Stagger Shot Ready';
        else if (p.char.id === 'zeke_grav')
          passiveActiveLabel = `Siphon ${p.passiveKillCount % 4}/4 Kills`;

        const style = p.char.weapon.gunVisual;
        const primaryMode: WeaponDossierSnapshot['firingMode'] = p.char.weapon.meleeArc
          ? 'Melee'
          : style === 'm4a1' ||
              style === 'ak47' ||
              style === 'mp5sd' ||
              style === 'mp7_smg' ||
              style === 'p90_bullpup' ||
              style === 'm60_lmg' ||
              style === 'as_val' ||
              style === 'aa12_drum' ||
              style === 'dual_glock'
            ? 'Full-Auto'
            : 'Semi-Auto';

        const primaryElement = resolveWeaponElement(p.char.weapon, p.char.id);
        const sidearmElement = resolveSidearmElement(p.char);
        const modElement = resolveModElement(p.loadout.mod.id);
        const powerElement = resolvePowerElement(p.char.power.id);

        const primarySpec: WeaponDossierSnapshot = {
          name: p.char.weapon.name,
          caliber: p.char.weapon.caliber,
          damage: Math.round(p.char.weapon.damage * this.mods.damageMult),
          fireRate: Number((p.char.weapon.fireRate * this.mods.fireRateMult).toFixed(1)),
          magSize: p.loadout.primaryMagSize,
          reloadTime: Number(p.loadout.primaryReloadTime.toFixed(1)),
          pierce: p.char.weapon.pierce + this.mods.pierceBonus + (p.char.id === 'sylvie_hunter' ? 1 : 0),
          knockback: Number(p.char.weapon.knockback.toFixed(1)),
          range: p.char.weapon.range,
          firingMode: primaryMode,
          ammo: p.primaryAmmo,
          element: primaryElement,
        };

        const sidearmSpec: WeaponDossierSnapshot = {
          name: p.loadout.sidearm.name,
          caliber: '9mm / .357 Tactical',
          damage: Math.round(p.loadout.sidearm.damage * this.mods.damageMult),
          fireRate: Number((p.loadout.sidearm.fireRate * this.mods.fireRateMult).toFixed(1)),
          magSize: p.loadout.sidearm.magSize,
          reloadTime: Number(p.loadout.sidearm.reloadTime.toFixed(1)),
          pierce: this.mods.pierceBonus,
          knockback: Number(p.loadout.sidearm.knockback.toFixed(1)),
          range: p.loadout.sidearm.range,
          firingMode: 'Semi-Auto',
          ammo: p.sidearmAmmo,
          element: sidearmElement,
        };

        return {
          slotIndex: p.slotIndex,
          characterId: p.char.id,
          name: p.char.name,
          title: p.char.title,
          archetype: p.char.archetype,
          accentColor: p.char.visuals.accentColor,
          passiveName: p.char.passiveName,
          passiveDesc: p.char.passiveDesc,
          passiveActiveLabel,
          hp: Math.ceil(p.hp),
          maxHp: p.maxHp,
          stamina: Math.round(p.stamina),
          maxStamina: p.maxStamina,
          flasks: p.flasks,
          maxFlasks: p.maxFlasks,
          isGuarding: p.isGuarding,
          isAiming: p.isAiming,
          isSprinting: p.isSprinting,
          isCrouching: p.isCrouching,
          flashlightOn: p.flashlightOn,
          remoteDisplayName: p.remoteDisplayName,
          isLocalControlled: !p.isRemote,
          activeSlot: p.activeSlot,
          activeWeaponName: isPrimary ? p.char.weapon.name : p.loadout.sidearm.name,
          primaryName: p.char.weapon.name,
          sidearmName: p.loadout.sidearm.name,
          primarySpec,
          sidearmSpec,
          ammo,
          maxAmmo,
          isReloading: p.reloadTimer > 0,
          reloadProgress: p.reloadTimer > 0 ? 1 - p.reloadTimer / Math.max(0.01, p.reloadTotal) : 0,
          modCharge: Math.round(p.modCharge),
          modName: p.loadout.mod.name,
          modDesc: p.loadout.mod.description,
          modColor: p.loadout.mod.color,
          modElement,
          activeElement: isPrimary ? primaryElement : sidearmElement,
          powerName: p.char.power.name,
          powerDesc: p.char.power.description,
          powerElement,
          downed: p.downed,
          reviveProgress: p.reviveProgress,
          powerCooldownRemaining: Math.max(0, p.powerCooldown),
          powerCooldownTotal:
            p.char.power.cooldown * this.mods.cooldownMult * (p.char.id === 'lyra_spark' ? 0.8 : 1.0),
          dashCooldownRemaining: Math.max(0, p.dashCooldown),
          dashCooldownTotal:
            p.weightSpec.cooldown *
            (p.char.id === 'echo_chrono' ? 0.75 : 1.0) *
            this.mods.dashCooldownMult,
          kills: p.kills,
          damageDealt: p.damageDealt,
          inputScheme: p.inputScheme,
          weightTier: p.weightTier,
          weightSummary: {
            label: p.weightSpec.label,
            iFrameMs: Math.round(p.weightSpec.iFrameWindow * 1000),
            staminaCost: p.weightSpec.staminaCost,
            dodgeType: p.weightSpec.isFlop ? 'Heavy Belly-Flop' : 'Combat Shoulder Roll',
          },
        };
      }),
      draftOptions: this.draftOptions,
      activeRelics: this.activeRelics,
      squadModSummary: {
        damagePct: Math.round((this.mods.damageMult - 1) * 100),
        fireRatePct: Math.round((this.mods.fireRateMult - 1) * 100),
        moveSpeedPct: Math.round((this.mods.moveSpeedMult - 1) * 100),
        critPct: Math.round(this.mods.critBonus * 100),
        cooldownPct: Math.round((1 - this.mods.cooldownMult) * 100),
        lifestealPct: Math.round(this.mods.lifesteal),
      },
      bannerText: this.bannerText,
      eggPrompt: this.eggPrompt,
      coopCode: this.coopCode,
      coopRole: this.coopRole,
      horrorBloodFlash: this.horrorBloodFlash,
      horrorBlackout: this.horrorBlackout,
      triggerTelemetry: this.lastTriggerTelemetry,
    });
  }

  public dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);

    if (document.pointerLockElement === this.renderer.domElement) {
      document.exitPointerLock?.();
    }

    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('blur', this.handleWindowBlur);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('mousemove', this.handleMouseMove);
    window.removeEventListener('mouseup', this.handleMouseUp);
    window.removeEventListener('wheel', this.handleWheel);
    document.removeEventListener('pointerlockchange', this.handlePointerLockChange);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);

    const dom = this.renderer.domElement;
    dom.removeEventListener('mousedown', this.handleMouseDown);
    dom.removeEventListener('mouseleave', this.handleMouseLeave);
    dom.removeEventListener('contextmenu', this.handleContextMenu);
    dom.removeEventListener('webglcontextlost', this.handleContextLost);
    dom.removeEventListener('webglcontextrestored', this.handleContextRestored);

    this.clearEntities();
    if (this.arena) this.arena.dispose();
    this.skyDome.mesh.geometry.dispose();
    (this.skyDome.mesh.material as THREE.Material).dispose();
    this.ashPoints.geometry.dispose();
    (this.ashPoints.material as THREE.Material).dispose();
    this.flashlightCone.geometry.dispose();
    (this.flashlightCone.material as THREE.Material).dispose();
    this.shadowTex.dispose();
    this.bloodDecalTex.dispose();
    this.slimeDecalTex.dispose();
    this.armorMaps.dispose();
    this.fleshMaps.dispose();
    this.skinMaps.dispose();
    this.fabricMaps.dispose();
    this.sphereGeo.dispose();
    this.tracerGeo.dispose();
    this.ringGeo.dispose();
    this.discGeo.dispose();
    this.decalGeo.dispose();
    this.shellGeo.dispose();
    this.shardGeo.dispose();
    this.particleGeo.dispose();
    this.coreGeo.dispose();
    this.medkitGeo.dispose();
    this.fleshStrandGeo.dispose();
    this.sharedBasicMats.forEach((m) => m.dispose());
    this.sharedBasicMats.clear();
    this.sharedStdMats.forEach((m) => m.dispose());
    this.sharedStdMats.clear();
    if (this.composer) {
      this.composer.dispose();
    }
    if (this.composerTarget) {
      this.composerTarget.dispose();
      this.composerTarget = null;
    }
    if (this.envTex) {
      this.envTex.dispose();
      this.envTex = null;
    }
    this.renderer.dispose();
    if (dom.parentNode === this.container) {
      this.container.removeChild(dom);
    }
  }
}
