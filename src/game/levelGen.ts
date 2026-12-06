import * as THREE from 'three';
import {
  createArmorDetailMaps,
  createGroundPBRSet,
  createHazardCratePBRSet,
  createRuinStonePBRSet,
} from './textures';
import { BiomeDef } from './types';

export interface ObstacleCollider {
  x: number;
  z: number;
  halfW: number;
  halfD: number;
  height: number;
  vaultable: boolean;
  /** Dynamic toggle for operable bulkhead doors (defaults to true when omitted). */
  active?: boolean;
  /** Optional link back to an operable door interactable ID. */
  doorId?: number;
}

export interface DestructibleProp {
  id: number;
  kind: 'barrel' | 'crate';
  x: number;
  z: number;
  radius: number;
  hp: number;
  mesh: THREE.Group;
  alive: boolean;
}

export type EasterEggKind =
  | 'radio_beacon'
  | 'katana_shrine'
  | 'golden_duck'
  | 'void_obelisk'
  | 'blood_altar';

export interface EasterEggProp {
  id: number;
  kind: EasterEggKind;
  characterId: string;
  label: string;
  x: number;
  z: number;
  radius: number;
  progress: number;
  completed: boolean;
  mesh: THREE.Group;
  animNode: THREE.Object3D;
}

export type InteractableKind =
  | 'security_door'
  | 'steam_valve'
  | 'electric_panel'
  | 'loot_locker'
  | 'med_cabinet'
  | 'ammo_crate';

export interface InteractableProp {
  id: number;
  kind: InteractableKind;
  label: string;
  x: number;
  z: number;
  radius: number;
  /** Facing / vent direction vector in XZ */
  dirX: number;
  dirZ: number;
  /** Bulkhead door state */
  open: boolean;
  slideProgress: number; // 0 = closed, 1 = fully open
  integrity: number;
  maxIntegrity: number;
  breached: boolean;
  /** Reusable hazard cooldown & active discharge timer */
  cooldown: number;
  activeTimer: number;
  /** Loot container opened state */
  opened: boolean;
  /** Animated 3D sub-nodes */
  mesh: THREE.Group;
  movingNode: THREE.Object3D;
  secondaryMovingNode?: THREE.Object3D;
  ledMat?: THREE.MeshStandardMaterial;
  /** Linked dynamic obstacle collider (for security doors) */
  collider?: ObstacleCollider;
  /** Orientation for sliding door panels */
  orientation?: 'ns' | 'ew';
}

export interface DoorwayPortal {
  id: number;
  x: number;
  z: number;
  orientation: 'ns' | 'ew';
  width: number;
  doorId: number | null;
}

export interface RoomZone {
  id: string;
  name: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface GeneratedArena {
  group: THREE.Group;
  arenaHalfSize: number;
  obstacles: ObstacleCollider[];
  destructibles: DestructibleProp[];
  interactables: InteractableProp[];
  portals: DoorwayPortal[];
  rooms: RoomZone[];
  easterEggs: EasterEggProp[];
  flickerLights: { light: THREE.PointLight; baseIntensity: number; phase: number }[];
  worldStonePos: THREE.Vector3;
  worldStoneCrystal: THREE.Object3D;
  worldStoneLight: THREE.PointLight;
  portalPos: THREE.Vector3;
  portalRing: THREE.Mesh;
  portalBeacon: THREE.PointLight;
  dispose: () => void;
}

/**
 * Shared deterministic terrain elevation heightfield.
 * Flat concrete/tile elevation inside the 60m quarantine compound so hallway walls,
 * sliding bulkhead doors, lockers, puddles, and actors sit flush with zero floating gaps,
 * rising smoothly into rugged rocky terrain outside the compound perimeter.
 */
export function groundHeightAt(x: number, z: number): number {
  const maxAbs = Math.max(Math.abs(x), Math.abs(z));
  // Subtle organic courtyard flagstone wear strictly inside the open central square
  if (maxAbs <= 31.2) {
    const courtDist = Math.max(Math.abs(x), Math.abs(z));
    if (courtDist < 9.5) {
      const fade = Math.max(0, 1 - courtDist / 9.5);
      return (Math.sin(x * 0.28) * Math.cos(z * 0.28) * 0.045) * fade;
    }
    return 0;
  }

  // Smooth transition into outer quarantine cliff ridge
  const rim = Math.min(30, maxAbs - 31.2);
  return (
    Math.pow(rim * 0.17, 1.32) +
    Math.sin(x * 0.21) * Math.cos(z * 0.21) * Math.min(0.95, rim * 0.14)
  );
}

function mulberry32(seed: number) {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function buildJerseyBarrierGeometry(length: number): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-0.46, 0);
  shape.lineTo(0.46, 0);
  shape.lineTo(0.4, 0.22);
  shape.lineTo(0.22, 0.54);
  shape.lineTo(0.16, 1.04);
  shape.lineTo(-0.16, 1.04);
  shape.lineTo(-0.22, 0.54);
  shape.lineTo(-0.4, 0.22);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: length,
    bevelEnabled: true,
    bevelThickness: 0.04,
    bevelSize: 0.035,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -length / 2);
  return geo;
}

function buildJaggedRockGeometry(rand: () => number): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(2.8, 1);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);
    const noise = 0.78 + rand() * 0.44;
    pos.setXYZ(i, vx * noise, vy * (0.75 + rand() * 0.45), vz * noise);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Diegetic scenery-tied Easter Egg props placed inside specific facility rooms and hallways.
 */
function buildSceneryEasterEggMesh(
  kind: EasterEggKind,
  metalMat: THREE.MeshStandardMaterial,
  darkSteelMat: THREE.MeshStandardMaterial
): {
  mesh: THREE.Group;
  animNode: THREE.Object3D;
} {
  const g = new THREE.Group();
  const animNode = new THREE.Group();
  g.add(animNode);

  if (kind === 'katana_shrine') {
    // Padlocked Armory Locker #04 concealing a glowing Crimson Katana weapon rack
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.05, 2.25, 0.72), darkSteelMat);
    body.position.y = 1.125;
    body.castShadow = true;
    body.receiveShadow = true;
    const trim = new THREE.Mesh(
      new THREE.BoxGeometry(1.08, 0.14, 0.74),
      new THREE.MeshStandardMaterial({ color: '#991b1b', roughness: 0.55, metalness: 0.4 })
    );
    trim.position.y = 2.08;
    const padlock = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 0.18, 0.08),
      new THREE.MeshStandardMaterial({
        color: '#f43f5e',
        emissive: '#f43f5e',
        emissiveIntensity: 2.1,
        metalness: 0.7,
        roughness: 0.25,
      })
    );
    padlock.position.set(0.32, 1.15, 0.39);
    const bladeGlow = new THREE.Mesh(
      new THREE.BoxGeometry(0.05, 1.35, 0.08),
      new THREE.MeshStandardMaterial({
        color: '#fb7185',
        emissive: '#f43f5e',
        emissiveIntensity: 2.6,
        roughness: 0.2,
      })
    );
    bladeGlow.position.set(-0.08, 1.15, 0.37);
    bladeGlow.rotation.z = 0.08;
    animNode.add(padlock, bladeGlow);
    g.add(body, trim);
  } else if (kind === 'radio_beacon') {
    // Encrypted Emergency Comms Desk & Tuning Console in South Comms Wing
    const desk = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.96, 0.95), darkSteelMat);
    desk.position.y = 0.48;
    desk.castShadow = true;
    const consoleBox = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.65, 0.55), metalMat);
    consoleBox.position.set(0, 1.24, -0.08);
    const screen = new THREE.Mesh(
      new THREE.PlaneGeometry(0.74, 0.38),
      new THREE.MeshStandardMaterial({
        color: '#818cf8',
        emissive: '#6366f1',
        emissiveIntensity: 2.2,
        roughness: 0.15,
      })
    );
    screen.position.set(-0.14, 1.26, 0.21);
    const antenna = new THREE.Mesh(
      new THREE.CylinderGeometry(0.025, 0.04, 1.35, 8),
      metalMat
    );
    antenna.position.set(0.55, 1.92, -0.2);
    const beaconBulb = new THREE.Mesh(
      new THREE.SphereGeometry(0.09, 10, 8),
      new THREE.MeshStandardMaterial({
        color: '#a5b4fc',
        emissive: '#6366f1',
        emissiveIntensity: 3.0,
      })
    );
    beaconBulb.position.set(0.55, 2.62, -0.2);
    animNode.add(beaconBulb);
    g.add(desk, consoleBox, screen, antenna);
  } else if (kind === 'blood_altar') {
    // Quarantine Bio-Transfusion Med-Station in West Med Ward
    const stand = new THREE.Mesh(new THREE.BoxGeometry(1.15, 1.12, 0.8), metalMat);
    stand.position.y = 0.56;
    stand.castShadow = true;
    const glassCylinder = new THREE.Mesh(
      new THREE.CylinderGeometry(0.28, 0.28, 0.88, 14),
      new THREE.MeshPhysicalMaterial({
        color: '#dc2626',
        emissive: '#e11d48',
        emissiveIntensity: 2.2,
        roughness: 0.12,
        clearcoat: 1.0,
        transparent: true,
        opacity: 0.9,
      })
    );
    glassCylinder.position.set(0, 1.56, 0);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.12, 14), darkSteelMat);
    cap.position.y = 2.02;
    animNode.add(glassCylinder);
    g.add(stand, cap);
  } else if (kind === 'void_obelisk') {
    // Pressurized Specimen Containment Chamber Console in East Lab Wing
    const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.88, 0.72, 12), darkSteelMat);
    pedestal.position.y = 0.36;
    pedestal.castShadow = true;
    const glassVat = new THREE.Mesh(
      new THREE.CylinderGeometry(0.58, 0.58, 1.75, 16, 1, true),
      new THREE.MeshPhysicalMaterial({
        color: '#c084fc',
        roughness: 0.1,
        metalness: 0.1,
        transparent: true,
        opacity: 0.28,
        side: THREE.DoubleSide,
      })
    );
    glassVat.position.y = 1.6;
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.64, 0.22, 12), darkSteelMat);
    cap.position.y = 2.55;
    const specimenCore = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.36, 1),
      new THREE.MeshPhysicalMaterial({
        color: '#a855f7',
        emissive: '#9333ea',
        emissiveIntensity: 2.6,
        roughness: 0.15,
        clearcoat: 1.0,
      })
    );
    specimenCore.position.y = 1.6;
    animNode.add(specimenCore);
    g.add(pedestal, glassVat, cap);
  } else {
    // Golden Duck tucked on top of a steel maintenance shelf in NW corridor alcove
    const shelf = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.92, 0.68), darkSteelMat);
    shelf.position.y = 0.46;
    shelf.castShadow = true;
    const goldMat = new THREE.MeshPhysicalMaterial({
      color: '#facc15',
      emissive: '#ca8a04',
      emissiveIntensity: 1.25,
      metalness: 0.92,
      roughness: 0.14,
      clearcoat: 0.8,
    });
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.28, 14, 10), goldMat);
    body.scale.set(1.0, 0.85, 1.25);
    body.position.y = 1.15;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.18, 12, 10), goldMat);
    head.position.set(0, 1.4, 0.18);
    const beak = new THREE.Mesh(
      new THREE.ConeGeometry(0.075, 0.18, 8),
      new THREE.MeshStandardMaterial({ color: '#f97316', roughness: 0.35 })
    );
    beak.rotation.x = Math.PI / 2;
    beak.position.set(0, 1.38, 0.38);
    animNode.add(body, head, beak);
    g.add(shelf);
  }

  return { mesh: g, animNode };
}

export function generateProceduralLevel(
  floor: number,
  biome: BiomeDef,
  maxAnisotropy: number
): GeneratedArena {
  const rand = mulberry32(floor * 9173 + 1337);
  const group = new THREE.Group();
  const arenaHalfSize = 29.5;
  const obstacles: ObstacleCollider[] = [];
  const destructibles: DestructibleProp[] = [];
  const interactables: InteractableProp[] = [];
  const portals: DoorwayPortal[] = [];
  const easterEggs: EasterEggProp[] = [];
  const flickerLights: { light: THREE.PointLight; baseIntensity: number; phase: number }[] = [];
  const disposables: { dispose: () => void }[] = [];

  // 1024x1024 PBR industrial compound floor + outer cliff mesh
  const groundPbr = createGroundPBRSet(
    biome.groundBase,
    biome.groundAccent,
    maxAnisotropy,
    38
  );
  disposables.push(groundPbr);

  const groundMat = new THREE.MeshPhysicalMaterial({
    map: groundPbr.map,
    normalMap: groundPbr.normalMap,
    normalScale: new THREE.Vector2(1.7, 1.7),
    roughnessMap: groundPbr.roughnessMap,
    roughness: 0.78,
    metalness: 0.18,
    clearcoat: 0.36,
    clearcoatRoughness: 0.22,
    envMapIntensity: 1.3,
  });

  const groundGeo = new THREE.PlaneGeometry(190, 190, 104, 104);
  groundGeo.rotateX(-Math.PI / 2);
  const gPos = groundGeo.attributes.position;
  for (let i = 0; i < gPos.count; i++) {
    const gx = gPos.getX(i);
    const gz = gPos.getZ(i);
    gPos.setY(i, groundHeightAt(gx, gz));
  }
  groundGeo.computeVertexNormals();
  const groundMesh = new THREE.Mesh(groundGeo, groundMat);
  groundMesh.receiveShadow = true;
  group.add(groundMesh);

  // Architectural PBR materials
  const armorMaps = createArmorDetailMaps(maxAnisotropy);
  const ruinStonePbr = createRuinStonePBRSet(biome.propColor, maxAnisotropy);
  const cratePbr = createHazardCratePBRSet(biome.accentGlow, maxAnisotropy);
  disposables.push(armorMaps, ruinStonePbr, cratePbr);

  const wallConcreteMat = new THREE.MeshStandardMaterial({
    map: ruinStonePbr.map,
    normalMap: ruinStonePbr.normalMap,
    normalScale: new THREE.Vector2(1.35, 1.35),
    roughnessMap: ruinStonePbr.roughnessMap,
    color: '#9ca3af',
    roughness: 0.86,
    metalness: 0.14,
  });

  const curbMat = new THREE.MeshStandardMaterial({
    color: biome.propColor,
    normalMap: armorMaps.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: armorMaps.roughnessMap,
    roughness: 0.62,
    metalness: 0.52,
  });

  const darkSteelMat = new THREE.MeshStandardMaterial({
    color: '#1e242e',
    normalMap: armorMaps.normalMap,
    normalScale: new THREE.Vector2(0.7, 0.7),
    roughness: 0.48,
    metalness: 0.76,
  });

  const bulkheadDoorMat = new THREE.MeshPhysicalMaterial({
    color: '#343d4c',
    normalMap: armorMaps.normalMap,
    normalScale: new THREE.Vector2(0.95, 0.95),
    roughness: 0.42,
    metalness: 0.82,
    clearcoat: 0.25,
  });

  const hazardStripeMat = new THREE.MeshStandardMaterial({
    map: cratePbr.map,
    normalMap: cratePbr.normalMap,
    roughnessMap: cratePbr.roughnessMap,
    roughness: 0.52,
    metalness: 0.45,
  });

  const pipeRedMat = new THREE.MeshStandardMaterial({
    color: '#7f1d1d',
    roughness: 0.46,
    metalness: 0.68,
  });

  const pipeSteelMat = new THREE.MeshStandardMaterial({
    color: '#525b68',
    roughness: 0.36,
    metalness: 0.84,
  });

  const puddleMat = new THREE.MeshPhysicalMaterial({
    color: '#0b1622',
    roughness: 0.05,
    metalness: 0.18,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    transparent: true,
    opacity: 0.82,
  });

  const accentMat = new THREE.MeshStandardMaterial({
    color: biome.accentGlow,
    emissive: biome.accentGlow,
    emissiveIntensity: 2.2,
    roughness: 0.25,
  });

  // Define Room Zones (for atmosphere, floor trim, and reference)
  const rooms: RoomZone[] = [
    { id: 'courtyard', name: 'Central Courtyard', minX: -11, maxX: 11, minZ: -11, maxZ: 11 },
    { id: 'north_armory', name: 'North Armory & Lockers', minX: -11, maxX: 11, minZ: -29, maxZ: -18.5 },
    { id: 'south_comms', name: 'South Comms & Generator', minX: -11, maxX: 11, minZ: 18.5, maxZ: 29 },
    { id: 'west_med', name: 'West Medical Ward', minX: -29, maxX: -18.5, minZ: -11, maxZ: 11 },
    { id: 'east_lab', name: 'East Specimen & Steam Lab', minX: 18.5, maxX: 29, minZ: -11, maxZ: 11 },
  ];

  // Subtle floor zone strips so rooms read distinctly from the courtyard
  const addFloorOverlay = (x: number, z: number, w: number, d: number, tintHex: string) => {
    const slab = new THREE.Mesh(
      new THREE.PlaneGeometry(w, d),
      new THREE.MeshPhysicalMaterial({
        color: tintHex,
        roughness: 0.68,
        metalness: 0.12,
        clearcoat: 0.28,
        transparent: true,
        opacity: 0.32,
      })
    );
    slab.rotation.x = -Math.PI / 2;
    slab.position.set(x, 0.015, z);
    slab.receiveShadow = true;
    group.add(slab);
  };
  addFloorOverlay(0, -23.7, 20.4, 9.6, '#334155'); // Armory concrete slate
  addFloorOverlay(0, 23.7, 20.4, 9.6, '#3f3627'); // Generator oil-stained deck
  addFloorOverlay(-23.7, 0, 9.6, 20.4, '#22443c'); // Clinical med ward tile
  addFloorOverlay(23.7, 0, 9.6, 20.4, '#2d3748'); // Specimen lab steel deck

  // Helper to place solid architectural walls with concrete base plinth + steel coping trim
  const WALL_H = 3.55;
  const addWallSegment = (cx: number, cz: number, w: number, d: number, h = WALL_H) => {
    const gy = groundHeightAt(cx, cz);
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), wallConcreteMat);
    mesh.position.set(cx, gy + h * 0.5, cz);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);

    // Steel baseboard kick-plate & upper I-beam cap for gritty industrial detail
    const kick = new THREE.Mesh(
      new THREE.BoxGeometry(w + 0.08, 0.36, d + 0.08),
      darkSteelMat
    );
    kick.position.set(cx, gy + 0.18, cz);
    const cap = new THREE.Mesh(
      new THREE.BoxGeometry(w + 0.12, 0.16, d + 0.12),
      curbMat
    );
    cap.position.set(cx, gy + h + 0.06, cz);
    group.add(kick, cap);

    obstacles.push({
      x: cx,
      z: cz,
      halfW: w * 0.5,
      halfD: d * 0.5,
      height: h,
      vaultable: false,
      active: true,
    });
  };

  // Helper to build overhead open-top hallway trusses & flickering caged emergency lights
  const addHallwayTruss = (
    cx: number,
    cz: number,
    spanW: number,
    orientation: 'ns' | 'ew',
    withLight = false,
    lightColor = '#fbbf24'
  ) => {
    const truss = new THREE.Group();
    truss.position.set(cx, 0, cz);
    if (orientation === 'ew') truss.rotation.y = Math.PI / 2;

    const beam = new THREE.Mesh(
      new THREE.BoxGeometry(spanW + 0.6, 0.2, 0.24),
      darkSteelMat
    );
    beam.position.set(0, WALL_H - 0.08, 0);
    const pipe = new THREE.Mesh(
      new THREE.CylinderGeometry(0.06, 0.06, spanW + 0.5, 8),
      pipeRedMat
    );
    pipe.rotation.z = Math.PI / 2;
    pipe.position.set(0, WALL_H - 0.32, 0.22);
    truss.add(beam, pipe);

    if (withLight) {
      const cage = new THREE.Mesh(
        new THREE.CylinderGeometry(0.14, 0.18, 0.22, 8),
        darkSteelMat
      );
      cage.position.set(0, WALL_H - 0.24, 0);
      const bulb = new THREE.Mesh(
        new THREE.SphereGeometry(0.11, 8, 8),
        new THREE.MeshStandardMaterial({
          color: lightColor,
          emissive: lightColor,
          emissiveIntensity: 3.2,
        })
      );
      bulb.position.set(0, WALL_H - 0.36, 0);
      truss.add(cage, bulb);

      const pt = new THREE.PointLight(lightColor, 3.8, 12.5, 1.8);
      pt.position.set(cx, WALL_H - 0.52, cz);
      group.add(pt);
      flickerLights.push({
        light: pt,
        baseIntensity: 3.8,
        phase: rand() * Math.PI * 2,
      });
    }
    group.add(truss);
  };

  // =========================================================================
  // 1. COMPOUND PERIMETER OUTER WALLS (60m x 60m)
  // =========================================================================
  const T = 0.9; // Wall thickness
  const P = 29.8; // Outer perimeter half-extent
  addWallSegment(0, -P, P * 2 + T, T, 4.1); // North outer wall
  addWallSegment(0, P, P * 2 + T, T, 4.1); // South outer wall
  addWallSegment(-P, 0, T, P * 2 + T, 4.1); // West outer wall
  addWallSegment(P, 0, T, P * 2 + T, 4.1); // East outer wall

  // =========================================================================
  // 2. CENTRAL COURTYARD ENCLOSURE (23m x 23m) WITH 4 BLAST DOORWAYS (4.4m wide)
  // =========================================================================
  // North Courtyard Wall at z = -11.5 (door gap x in [-2.2, 2.2])
  addWallSegment(-6.85, -11.5, 9.3, T);
  addWallSegment(6.85, -11.5, 9.3, T);
  // South Courtyard Wall at z = +11.5 (door gap x in [-2.2, 2.2])
  addWallSegment(-6.85, 11.5, 9.3, T);
  addWallSegment(6.85, 11.5, 9.3, T);
  // West Courtyard Wall at x = -11.5 (door gap z in [-2.2, 2.2])
  addWallSegment(-11.5, -6.85, T, 9.3);
  addWallSegment(-11.5, 6.85, T, 9.3);
  // East Courtyard Wall at x = +11.5 (door gap z in [-2.2, 2.2])
  addWallSegment(11.5, -6.85, T, 9.3);
  addWallSegment(11.5, 6.85, T, 9.3);

  // =========================================================================
  // 3. FOUR TIGHT CONNECTING HALLWAYS (4.4m wide, 7.0m long) + WING PARTITIONS
  // =========================================================================
  // North Hallway side walls: x = ±2.65, z in [-18.5, -11.5]
  addWallSegment(-2.65, -15.0, T, 7.0);
  addWallSegment(2.65, -15.0, T, 7.0);
  // South Hallway side walls: x = ±2.65, z in [11.5, 18.5]
  addWallSegment(-2.65, 15.0, T, 7.0);
  addWallSegment(2.65, 15.0, T, 7.0);
  // West Hallway side walls: z = ±2.65, x in [-18.5, -11.5]
  addWallSegment(-15.0, -2.65, 7.0, T);
  addWallSegment(-15.0, 2.65, 7.0, T);
  // East Hallway side walls: z = ±2.65, x in [11.5, 18.5]
  addWallSegment(15.0, -2.65, 7.0, T);
  addWallSegment(15.0, 2.65, 7.0, T);

  // Wing Entry Partitions separating hallways from the 4 Outer Wing Rooms
  // Leaving generous 4.4m doorways into each wing AND open bypass links to the corner corridors!
  // North Armory front wall at z = -18.5 (connects x = [-11.5, -2.65] & [2.65, 11.5], leaving corner passages at |x| > 11.5)
  addWallSegment(-7.1, -18.5, 8.9, T);
  addWallSegment(7.1, -18.5, 8.9, T);
  // South Comms front wall at z = +18.5
  addWallSegment(-7.1, 18.5, 8.9, T);
  addWallSegment(7.1, 18.5, 8.9, T);
  // West Medical Ward front wall at x = -18.5
  addWallSegment(-18.5, -7.1, T, 8.9);
  addWallSegment(-18.5, 7.1, T, 8.9);
  // East Specimen Lab front wall at x = +18.5
  addWallSegment(18.5, -7.1, T, 8.9);
  addWallSegment(18.5, 7.1, T, 8.9);

  // Corner Maintenance Service Corridor Inner Divider Pillars/Stubs (creating tight L-shaped service hallways around the 4 corners!)
  // NW Corner Maintenance Loop: corridor wraps around central utility block at (-15.0, -15.0)
  // Leaves 4.2m wide service hallway connecting West Med Ward <-> North Armory!
  addWallSegment(-14.8, -14.8, 3.6, 3.6, 3.4);
  addWallSegment(14.8, -14.8, 3.6, 3.6, 3.4);
  addWallSegment(-14.8, 14.8, 3.6, 3.6, 3.4);
  addWallSegment(14.8, 14.8, 3.6, 3.6, 3.4);

  // Short wing side dividers with 4.4m bypass archways between Wings and Corner Corridors
  // NW bypass gap at x = -11.5, z in [-24.0, -19.0] -> wall stub north of gap
  addWallSegment(-11.5, -26.8, T, 5.2);
  addWallSegment(11.5, -26.8, T, 5.2);
  addWallSegment(-11.5, 26.8, T, 5.2);
  addWallSegment(11.5, 26.8, T, 5.2);

  addWallSegment(-26.8, -11.5, 5.2, T);
  addWallSegment(-26.8, 11.5, 5.2, T);
  addWallSegment(26.8, -11.5, 5.2, T);
  addWallSegment(26.8, 11.5, 5.2, T);

  // Overhead steel hallway trusses + flickering horror emergency lights
  addHallwayTruss(0, -13.5, 4.6, 'ns', true, '#f59e0b');
  addHallwayTruss(0, -16.8, 4.6, 'ns', false);
  addHallwayTruss(0, 13.5, 4.6, 'ns', true, '#f97316');
  addHallwayTruss(0, 16.8, 4.6, 'ns', false);
  addHallwayTruss(-13.5, 0, 4.6, 'ew', true, '#2dd4bf');
  addHallwayTruss(-16.8, 0, 4.6, 'ew', false);
  addHallwayTruss(13.5, 0, 4.6, 'ew', true, '#a3e635');
  addHallwayTruss(16.8, 0, 4.6, 'ew', false);

  // Wing room atmosphere point lights (kept modest for great performance)
  const wingLights: [number, number, string, number][] = [
    [0, -24.0, '#f59e0b', 4.4],
    [0, 24.0, '#818cf8', 4.2],
    [-23.8, 0, '#14b8a6', 4.5],
    [23.8, 0, '#84cc16', 4.4],
  ];
  for (const [lx, lz, col, inten] of wingLights) {
    const pt = new THREE.PointLight(col, inten, 16, 1.7);
    pt.position.set(lx, 3.6, lz);
    group.add(pt);
    flickerLights.push({ light: pt, baseIntensity: inten, phase: rand() * Math.PI * 2 });
  }

  // =========================================================================
  // 4. INTERACTIVE SECURITY BULKHEAD DOORS & DOORWAY PORTAL GRAPH
  // =========================================================================
  let interactId = 1;
  let portalId = 1;

  const addSecurityDoor = (
    x: number,
    z: number,
    orientation: 'ns' | 'ew',
    startOpen: boolean,
    labelPrefix: string
  ) => {
    const doorGroup = new THREE.Group();
    doorGroup.position.set(x, groundHeightAt(x, z), z);
    if (orientation === 'ew') doorGroup.rotation.y = Math.PI / 2;

    // Reinforced steel bulkhead doorframe + lintel
    const jambGeo = new THREE.BoxGeometry(0.42, WALL_H + 0.12, 1.15);
    const jambL = new THREE.Mesh(jambGeo, darkSteelMat);
    jambL.position.set(-2.22, (WALL_H + 0.12) * 0.5, 0);
    const jambR = new THREE.Mesh(jambGeo, darkSteelMat);
    jambR.position.set(2.22, (WALL_H + 0.12) * 0.5, 0);
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(4.95, 0.55, 1.2), darkSteelMat);
    lintel.position.set(0, WALL_H - 0.18, 0);
    const hazardBar = new THREE.Mesh(new THREE.BoxGeometry(4.3, 0.18, 1.24), hazardStripeMat);
    hazardBar.position.set(0, WALL_H - 0.48, 0);
    doorGroup.add(jambL, jambR, lintel, hazardBar);

    // Status LED strip (green = open, red = sealed)
    const ledMat = new THREE.MeshStandardMaterial({
      color: startOpen ? '#22c55e' : '#ef4444',
      emissive: startOpen ? '#22c55e' : '#ef4444',
      emissiveIntensity: 2.6,
      roughness: 0.2,
    });
    const ledFront = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.11, 0.08), ledMat);
    ledFront.position.set(0, WALL_H - 0.16, 0.62);
    const ledBack = ledFront.clone();
    ledBack.position.z = -0.62;
    doorGroup.add(ledFront, ledBack);

    // Dual interlocking heavy blast-door leaves
    const leafGeo = new THREE.BoxGeometry(2.05, WALL_H - 0.55, 0.36);
    const leafL = new THREE.Mesh(leafGeo, bulkheadDoorMat);
    leafL.castShadow = true;
    leafL.receiveShadow = true;
    const leafR = new THREE.Mesh(leafGeo, bulkheadDoorMat);
    leafR.castShadow = true;
    leafR.receiveShadow = true;

    const slideProg = startOpen ? 1 : 0;
    const closedOffset = 1.02;
    const openOffset = 2.75;
    const curOff = closedOffset + (openOffset - closedOffset) * slideProg;
    leafL.position.set(-curOff, (WALL_H - 0.55) * 0.5, 0);
    leafR.position.set(curOff, (WALL_H - 0.55) * 0.5, 0);

    // Reinforced steel crossbars on each door leaf
    const braceGeo = new THREE.BoxGeometry(1.75, 0.14, 0.42);
    for (const leaf of [leafL, leafR]) {
      const b1 = new THREE.Mesh(braceGeo, darkSteelMat);
      b1.position.y = -0.55;
      const b2 = new THREE.Mesh(braceGeo, darkSteelMat);
      b2.position.y = 0.55;
      leaf.add(b1, b2);
    }

    doorGroup.add(leafL, leafR);
    group.add(doorGroup);

    const id = interactId++;
    const collider: ObstacleCollider = {
      x,
      z,
      halfW: orientation === 'ns' ? 2.15 : 0.42,
      halfD: orientation === 'ns' ? 0.42 : 2.15,
      height: WALL_H - 0.4,
      vaultable: false,
      active: !startOpen,
      doorId: id,
    };
    obstacles.push(collider);

    interactables.push({
      id,
      kind: 'security_door',
      label: `${labelPrefix} Bulkhead Door`,
      x,
      z,
      radius: 2.95,
      dirX: orientation === 'ns' ? 0 : 1,
      dirZ: orientation === 'ns' ? 1 : 0,
      open: startOpen,
      slideProgress: slideProg,
      integrity: 100,
      maxIntegrity: 100,
      breached: false,
      cooldown: 0,
      activeTimer: 0,
      opened: startOpen,
      mesh: doorGroup,
      movingNode: leafL,
      secondaryMovingNode: leafR,
      ledMat,
      collider,
      orientation,
    });

    portals.push({
      id: portalId++,
      x,
      z,
      orientation,
      width: 4.3,
      doorId: id,
    });
  };

  // Place 4 Courtyard Bulkhead Doors (North & West start open for immediate exploration; East & South closed to invite tactical breaching/opening)
  addSecurityDoor(0, -11.5, 'ns', true, 'Armory');
  addSecurityDoor(-11.5, 0, 'ew', true, 'Med Ward');
  addSecurityDoor(11.5, 0, 'ew', false, 'Specimen Lab');
  addSecurityDoor(0, 11.5, 'ns', false, 'Comms Wing');

  // Additional open doorway portals at wing thresholds & bypass corridors for monster corridor steering
  const openPortalCoords: [number, number, 'ns' | 'ew'][] = [
    [0, -18.5, 'ns'],
    [0, 18.5, 'ns'],
    [-18.5, 0, 'ew'],
    [18.5, 0, 'ew'],
    [-11.5, -21.2, 'ew'],
    [11.5, -21.2, 'ew'],
    [-11.5, 21.2, 'ew'],
    [11.5, 21.2, 'ew'],
    [-21.2, -11.5, 'ns'],
    [-21.2, 11.5, 'ns'],
    [21.2, -11.5, 'ns'],
    [21.2, 11.5, 'ns'],
  ];
  for (const [px, pz, ori] of openPortalCoords) {
    portals.push({
      id: portalId++,
      x: px,
      z: pz,
      orientation: ori,
      width: 4.4,
      doorId: null,
    });
  }

  // =========================================================================
  // 5. INTERACTABLE HAZARDS: PRESSURIZED STEAM VALVES & HIGH-VOLTAGE PANELS
  // =========================================================================
  const addSteamValve = (x: number, z: number, dirX: number, dirZ: number) => {
    const vg = new THREE.Group();
    vg.position.set(x, groundHeightAt(x, z), z);
    vg.rotation.y = Math.atan2(dirX, dirZ);

    const riser = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14, 0.16, 2.35, 10),
      pipeSteelMat
    );
    riser.position.y = 1.18;
    riser.castShadow = true;

    const manifold = new THREE.Mesh(
      new THREE.CylinderGeometry(0.24, 0.24, 0.5, 10),
      pipeRedMat
    );
    manifold.position.set(0, 1.35, 0.08);
    manifold.rotation.x = Math.PI / 2;

    const nozzle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.1, 0.16, 0.42, 8),
      darkSteelMat
    );
    nozzle.rotation.x = Math.PI / 2;
    nozzle.position.set(0, 1.12, 0.28);

    const wheelGroup = new THREE.Group();
    wheelGroup.position.set(0, 1.42, 0.36);
    const wheelRim = new THREE.Mesh(
      new THREE.TorusGeometry(0.24, 0.036, 8, 16),
      new THREE.MeshStandardMaterial({
        color: '#ef4444',
        emissive: '#991b1b',
        emissiveIntensity: 0.65,
        roughness: 0.35,
        metalness: 0.55,
      })
    );
    const spokeA = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.04, 0.04), pipeRedMat);
    const spokeB = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.44, 0.04), pipeRedMat);
    wheelGroup.add(wheelRim, spokeA, spokeB);

    const gaugeLed = new THREE.MeshStandardMaterial({
      color: '#f97316',
      emissive: '#f97316',
      emissiveIntensity: 2.2,
    });
    const gauge = new THREE.Mesh(new THREE.SphereGeometry(0.075, 8, 8), gaugeLed);
    gauge.position.set(0, 1.88, 0.18);

    vg.add(riser, manifold, nozzle, wheelGroup, gauge);
    group.add(vg);

    interactables.push({
      id: interactId++,
      kind: 'steam_valve',
      label: 'Pressurized Steam Valve',
      x,
      z,
      radius: 2.15,
      dirX,
      dirZ,
      open: false,
      slideProgress: 0,
      integrity: 100,
      maxIntegrity: 100,
      breached: false,
      cooldown: 0,
      activeTimer: 0,
      opened: false,
      mesh: vg,
      movingNode: wheelGroup,
      ledMat: gaugeLed,
    });
  };

  // Place 4 steam valves aiming directly across tight hallway chokepoints!
  addSteamValve(-2.05, -14.8, 1, 0); // North hallway blast
  addSteamValve(2.05, 14.8, -1, 0); // South hallway blast
  addSteamValve(14.8, -2.05, 0, 1); // East lab hallway blast
  addSteamValve(21.2, -5.8, 1, 0); // East specimen lab interior pipe

  const addElectricPanel = (x: number, z: number, dirX: number, dirZ: number) => {
    const eg = new THREE.Group();
    eg.position.set(x, groundHeightAt(x, z), z);
    eg.rotation.y = Math.atan2(dirX, dirZ);

    const box = new THREE.Mesh(new THREE.BoxGeometry(0.76, 1.15, 0.34), hazardStripeMat);
    box.position.y = 1.38;
    box.castShadow = true;

    const conduit = new THREE.Mesh(
      new THREE.CylinderGeometry(0.055, 0.055, 2.2, 8),
      pipeSteelMat
    );
    conduit.position.set(0, 1.1, -0.06);

    const lever = new THREE.Mesh(
      new THREE.BoxGeometry(0.08, 0.34, 0.12),
      new THREE.MeshStandardMaterial({ color: '#facc15', roughness: 0.4, metalness: 0.6 })
    );
    lever.position.set(0.24, 1.42, 0.22);
    lever.rotation.x = -0.35;

    const ledMat = new THREE.MeshStandardMaterial({
      color: '#38bdf8',
      emissive: '#0ea5e9',
      emissiveIntensity: 2.8,
    });
    const sparkOrb = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 8), ledMat);
    sparkOrb.position.set(-0.16, 1.72, 0.2);

    // Glossy wet conductive puddle right in front of the electrical junction box
    const puddle = new THREE.Mesh(new THREE.CircleGeometry(2.35, 20), puddleMat);
    puddle.rotation.x = -Math.PI / 2;
    puddle.position.set(0, 0.02, 2.0);

    eg.add(box, conduit, lever, sparkOrb, puddle);
    group.add(eg);

    interactables.push({
      id: interactId++,
      kind: 'electric_panel',
      label: 'High-Voltage Junction Panel',
      x,
      z,
      radius: 2.25,
      dirX,
      dirZ,
      open: false,
      slideProgress: 0,
      integrity: 100,
      maxIntegrity: 100,
      breached: false,
      cooldown: 0,
      activeTimer: 0,
      opened: false,
      mesh: eg,
      movingNode: lever,
      ledMat,
    });
  };

  // Place 4 high-voltage electrical hazard panels beside flooded corridor floors
  addElectricPanel(-14.8, 2.05, 0, -1); // West Med Hallway flooded floor
  addElectricPanel(2.05, -16.6, -1, 0); // North Armory Hallway junction
  addElectricPanel(-19.2, 16.5, 1, 0); // SW Maintenance Corridor
  addElectricPanel(19.2, -16.5, -1, 0); // NE Maintenance Corridor

  // =========================================================================
  // 6. LOOTABLE SCENERY: ARMORY LOCKERS, MED CABINETS & MILITARY AMMO CRATES
  // =========================================================================
  const addLootLocker = (x: number, z: number, yaw: number) => {
    const lg = new THREE.Group();
    lg.position.set(x, groundHeightAt(x, z), z);
    lg.rotation.y = yaw;

    const shell = new THREE.Mesh(new THREE.BoxGeometry(0.92, 2.15, 0.64), darkSteelMat);
    shell.position.y = 1.075;
    shell.castShadow = true;

    const doorPivot = new THREE.Group();
    doorPivot.position.set(-0.44, 1.08, 0.33);
    const doorMesh = new THREE.Mesh(new THREE.BoxGeometry(0.88, 2.04, 0.05), curbMat);
    doorMesh.position.x = 0.44;
    const handle = new THREE.Mesh(
      new THREE.BoxGeometry(0.05, 0.22, 0.06),
      pipeSteelMat
    );
    handle.position.set(0.76, 0.02, 0.05);
    doorPivot.add(doorMesh, handle);

    const ledMat = new THREE.MeshStandardMaterial({
      color: '#facc15',
      emissive: '#eab308',
      emissiveIntensity: 1.8,
    });
    const indicator = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.07, 0.05), ledMat);
    indicator.position.set(0, 1.98, 0.34);

    lg.add(shell, doorPivot, indicator);
    group.add(lg);

    obstacles.push({
      x,
      z,
      halfW: 0.5,
      halfD: 0.42,
      height: 2.15,
      vaultable: false,
      active: true,
    });

    interactables.push({
      id: interactId++,
      kind: 'loot_locker',
      label: 'Armory Supply Locker',
      x,
      z,
      radius: 2.1,
      dirX: Math.sin(yaw),
      dirZ: Math.cos(yaw),
      open: false,
      slideProgress: 0,
      integrity: 100,
      maxIntegrity: 100,
      breached: false,
      cooldown: 0,
      activeTimer: 0,
      opened: false,
      mesh: lg,
      movingNode: doorPivot,
      ledMat,
    });
  };

  addLootLocker(-4.8, -28.6, 0);
  addLootLocker(4.8, -28.6, 0);
  addLootLocker(-21.2, 24.5, Math.PI * 0.5);

  const addMedCabinet = (x: number, z: number, yaw: number) => {
    const mg = new THREE.Group();
    mg.position.set(x, groundHeightAt(x, z), z);
    mg.rotation.y = yaw;

    const cabinetMat = new THREE.MeshStandardMaterial({
      color: '#cbd5e1',
      roughness: 0.42,
      metalness: 0.32,
    });
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.96, 0.42), cabinetMat);
    body.position.y = 1.48;
    body.castShadow = true;

    const doorPivot = new THREE.Group();
    doorPivot.position.set(-0.42, 1.48, 0.22);
    const door = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.92, 0.05), cabinetMat);
    door.position.x = 0.42;

    const crossMat = new THREE.MeshStandardMaterial({
      color: '#ef4444',
      emissive: '#dc2626',
      emissiveIntensity: 1.6,
    });
    const crossH = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.09, 0.06), crossMat);
    crossH.position.set(0.42, 0, 0.03);
    const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.32, 0.06), crossMat);
    crossV.position.set(0.42, 0, 0.03);
    doorPivot.add(door, crossH, crossV);

    const post = new THREE.Mesh(new THREE.BoxGeometry(0.68, 1.02, 0.34), darkSteelMat);
    post.position.y = 0.51;

    mg.add(post, body, doorPivot);
    group.add(mg);

    interactables.push({
      id: interactId++,
      kind: 'med_cabinet',
      label: 'Emergency Med Cabinet',
      x,
      z,
      radius: 2.15,
      dirX: Math.sin(yaw),
      dirZ: Math.cos(yaw),
      open: false,
      slideProgress: 0,
      integrity: 100,
      maxIntegrity: 100,
      breached: false,
      cooldown: 0,
      activeTimer: 0,
      opened: false,
      mesh: mg,
      movingNode: doorPivot,
      ledMat: crossMat,
    });
  };

  addMedCabinet(-28.7, -2.5, Math.PI * 0.5);
  addMedCabinet(-28.7, 4.8, Math.PI * 0.5);

  const addAmmoCrate = (x: number, z: number, yaw: number) => {
    const ag = new THREE.Group();
    ag.position.set(x, groundHeightAt(x, z), z);
    ag.rotation.y = yaw;

    const oliveMat = new THREE.MeshStandardMaterial({
      color: '#3f4f33',
      roughness: 0.62,
      metalness: 0.36,
    });
    const base = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.56, 0.66), oliveMat);
    base.position.y = 0.28;
    base.castShadow = true;

    const lidPivot = new THREE.Group();
    lidPivot.position.set(0, 0.56, -0.32);
    const lid = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.12, 0.68), oliveMat);
    lid.position.set(0, 0.05, 0.32);
    const latch = new THREE.Mesh(
      new THREE.BoxGeometry(0.18, 0.08, 0.06),
      new THREE.MeshStandardMaterial({ color: '#facc15', metalness: 0.8, roughness: 0.3 })
    );
    latch.position.set(0, 0.0, 0.66);
    lidPivot.add(lid, latch);

    const ledMat = new THREE.MeshStandardMaterial({
      color: '#f59e0b',
      emissive: '#f59e0b',
      emissiveIntensity: 1.9,
    });
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.06, 0.04), ledMat);
    strip.position.set(0, 0.34, 0.34);

    ag.add(base, lidPivot, strip);
    group.add(ag);

    interactables.push({
      id: interactId++,
      kind: 'ammo_crate',
      label: 'Military Ammo Crate',
      x,
      z,
      radius: 2.15,
      dirX: Math.sin(yaw),
      dirZ: Math.cos(yaw),
      open: false,
      slideProgress: 0,
      integrity: 100,
      maxIntegrity: 100,
      breached: false,
      cooldown: 0,
      activeTimer: 0,
      opened: false,
      mesh: ag,
      movingNode: lidPivot,
      ledMat,
    });
  };

  addAmmoCrate(5.6, -21.2, Math.PI);
  addAmmoCrate(-5.8, 25.8, 0);
  addAmmoCrate(24.5, -6.2, -Math.PI * 0.5);

  // =========================================================================
  // 7. INTERIOR TACTICAL COVER, ROOM PROPS, EXPLOSIVE CANISTERS & CRATES
  // =========================================================================
  const barrierGeo = buildJerseyBarrierGeometry(2.6);
  const coverSpots: [number, number, number][] = [
    // Central courtyard low tactical barriers
    [-6.2, -4.5, Math.PI * 0.5],
    [6.2, -4.5, Math.PI * 0.5],
    [6.2, 5.2, Math.PI * 0.5],
    // Wing room cover barricades
    [-4.2, -23.5, 0],
    [4.2, -23.5, 0],
    [-23.2, -3.5, Math.PI * 0.5],
    [23.2, 2.5, Math.PI * 0.5],
    [-2.5, 22.8, Math.PI * 0.5],
  ];

  for (const [cx, cz, yaw] of coverSpots) {
    const gy = groundHeightAt(cx, cz);
    const barrier = new THREE.Mesh(barrierGeo, wallConcreteMat);
    barrier.position.set(cx, gy, cz);
    barrier.rotation.y = yaw;
    barrier.castShadow = true;
    barrier.receiveShadow = true;
    group.add(barrier);

    const rotX = Math.abs(Math.sin(yaw)) > 0.5;
    obstacles.push({
      x: cx,
      z: cz,
      halfW: rotX ? 1.35 : 0.55,
      halfD: rotX ? 0.55 : 1.35,
      height: 1.05,
      vaultable: true,
      active: true,
    });
  }

  // Explosive red fuel canisters & smashable supply crates across hallways and rooms
  const barrelMat = new THREE.MeshPhysicalMaterial({
    color: '#b91c1c',
    roughness: 0.36,
    metalness: 0.42,
    clearcoat: 0.25,
  });
  const barrelBandMat = new THREE.MeshStandardMaterial({
    color: '#facc15',
    emissive: '#ca8a04',
    emissiveIntensity: 0.55,
    roughness: 0.4,
  });

  const barrelSpots: [number, number][] = [
    [0, -15.6],
    [0, 15.6],
    [-15.6, 0],
    [15.6, 0],
    [-6.5, -22.2],
    [6.5, 22.2],
    [-23.4, 6.2],
    [23.4, -2.2],
    [7.4, -7.8],
  ];

  let destructId = 1;
  for (const [bx, bz] of barrelSpots) {
    const bg = new THREE.Group();
    const gy = groundHeightAt(bx, bz);
    bg.position.set(bx, gy, bz);
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.44, 1.18, 12), barrelMat);
    body.position.y = 0.59;
    body.castShadow = true;
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.445, 0.445, 0.14, 12), barrelBandMat);
    band.position.y = 0.72;
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.12, 8), darkSteelMat);
    cap.position.set(0.14, 1.22, 0);
    bg.add(body, band, cap);
    group.add(bg);

    destructibles.push({
      id: destructId++,
      kind: 'barrel',
      x: bx,
      z: bz,
      radius: 0.58,
      hp: 30,
      mesh: bg,
      alive: true,
    });
  }

  const crateSpots: [number, number][] = [
    [-7.6, 8.2],
    [8.2, -1.8],
    [-8.4, -21.0],
    [8.4, -25.0],
    [-24.5, -8.2],
    [24.5, 8.2],
    [3.5, 26.8],
  ];
  for (const [cx, cz] of crateSpots) {
    const cg = new THREE.Group();
    const gy = groundHeightAt(cx, cz);
    cg.position.set(cx, gy, cz);
    const box = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.96, 1.06), hazardStripeMat);
    box.position.y = 0.48;
    box.castShadow = true;
    box.receiveShadow = true;
    cg.add(box);
    group.add(cg);

    destructibles.push({
      id: destructId++,
      kind: 'crate',
      x: cx,
      z: cz,
      radius: 0.74,
      hp: 40,
      mesh: cg,
      alive: true,
    });
  }

  // =========================================================================
  // 8. WORLD STONE (COURTYARD) & EXTRACTION PORTAL (COURTYARD NORTH-CENTER)
  // =========================================================================
  const worldStonePos = new THREE.Vector3(-5.2, groundHeightAt(-5.2, 5.4), 5.4);
  const wsGroup = new THREE.Group();
  wsGroup.position.copy(worldStonePos);

  const wsDais = new THREE.Mesh(
    new THREE.CylinderGeometry(1.45, 1.85, 0.26, 12),
    wallConcreteMat
  );
  wsDais.position.y = 0.13;
  wsDais.receiveShadow = true;
  const wsPlinth = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.96, 0.42, 8), curbMat);
  wsPlinth.position.y = 0.46;
  const wsRuneRing = new THREE.Mesh(
    new THREE.RingGeometry(1.18, 1.38, 28),
    new THREE.MeshBasicMaterial({
      color: '#e11d48',
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.72,
    })
  );
  wsRuneRing.rotation.x = -Math.PI / 2;
  wsRuneRing.position.y = 0.28;

  const worldStoneCrystal = new THREE.Group();
  worldStoneCrystal.position.y = 1.78;
  const crystalMat = new THREE.MeshPhysicalMaterial({
    color: '#3b0712',
    emissive: '#e11d48',
    emissiveIntensity: 2.2,
    roughness: 0.14,
    metalness: 0.35,
    clearcoat: 1.0,
  });
  const shardMain = new THREE.Mesh(new THREE.OctahedronGeometry(0.58, 0), crystalMat);
  shardMain.scale.set(0.75, 1.85, 0.65);
  const shardOrb = new THREE.Mesh(
    new THREE.TorusGeometry(0.84, 0.032, 8, 24),
    new THREE.MeshBasicMaterial({ color: '#fb7185' })
  );
  shardOrb.rotation.x = Math.PI * 0.38;
  worldStoneCrystal.add(shardMain, shardOrb);

  const worldStoneLight = new THREE.PointLight('#e11d48', 7.2, 13, 1.8);
  worldStoneLight.position.set(0, 2.0, 0);

  wsGroup.add(wsDais, wsPlinth, wsRuneRing, worldStoneCrystal, worldStoneLight);
  group.add(wsGroup);
  obstacles.push({
    x: worldStonePos.x,
    z: worldStonePos.z,
    halfW: 1.0,
    halfD: 1.0,
    height: 2.5,
    vaultable: false,
    active: true,
  });

  // Extraction Portal inside Central Courtyard (clear of North hallway entrance)
  const portalPos = new THREE.Vector3(0, groundHeightAt(0, -6.4), -6.4);
  const portalGroup = new THREE.Group();
  portalGroup.position.copy(portalPos);

  const pad = new THREE.Mesh(new THREE.CylinderGeometry(2.35, 2.75, 0.24, 24), curbMat);
  pad.position.y = 0.09;
  pad.receiveShadow = true;
  const padInner = new THREE.Mesh(
    new THREE.CylinderGeometry(1.7, 1.8, 0.28, 24),
    wallConcreteMat
  );
  padInner.position.y = 0.11;
  padInner.receiveShadow = true;

  const archLeft = new THREE.Mesh(
    new THREE.CylinderGeometry(0.28, 0.38, 3.65, 8),
    darkSteelMat
  );
  archLeft.position.set(-1.95, 1.82, 0);
  archLeft.castShadow = true;
  const archRight = new THREE.Mesh(
    new THREE.CylinderGeometry(0.28, 0.38, 3.65, 8),
    darkSteelMat
  );
  archRight.position.set(1.95, 1.82, 0);
  archRight.castShadow = true;
  const archBeam = new THREE.Mesh(
    new THREE.CylinderGeometry(0.32, 0.32, 4.6, 8),
    darkSteelMat
  );
  archBeam.rotation.z = Math.PI / 2;
  archBeam.position.set(0, 3.72, 0);
  archBeam.castShadow = true;

  const portalRingMat = new THREE.MeshStandardMaterial({
    color: '#64748b',
    emissive: '#334155',
    emissiveIntensity: 0.4,
    roughness: 0.22,
    metalness: 0.85,
  });
  const portalRing = new THREE.Mesh(
    new THREE.TorusGeometry(1.38, 0.14, 14, 32),
    portalRingMat
  );
  portalRing.position.set(0, 1.98, 0);

  const portalBeacon = new THREE.PointLight('#10b981', 0, 14, 2);
  portalBeacon.position.set(0, 2.1, 0.5);

  portalGroup.add(pad, padInner, archLeft, archRight, archBeam, portalRing, portalBeacon);
  group.add(portalGroup);

  // =========================================================================
  // 9. SCENERY-TIED SECRET EASTER EGGS INSIDE SPECIFIC WING ROOMS & HALLS
  // =========================================================================
  const eggConfigs: {
    kind: EasterEggKind;
    characterId: string;
    label: string;
    x: number;
    z: number;
    yaw: number;
  }[] = [
    {
      kind: 'katana_shrine',
      characterId: 'kuro_blade',
      label: 'Padlocked Armory Locker #04 · Hold/Press [E / □] to Pry Open',
      x: -7.8,
      z: -28.2,
      yaw: 0,
    },
    {
      kind: 'radio_beacon',
      characterId: 'axon_prime',
      label: 'Encrypted Comms Terminal · Hold/Press [E / □] to Transmit Distress Code',
      x: 7.4,
      z: 27.6,
      yaw: Math.PI,
    },
    {
      kind: 'blood_altar',
      characterId: 'dr_vesper',
      label: 'Bio-Transfusion Station · Hold/Press [E / □] to Offer Sample',
      x: -27.6,
      z: -6.8,
      yaw: Math.PI * 0.5,
    },
    {
      kind: 'void_obelisk',
      characterId: 'nyx_void',
      label: 'Specimen Containment Console · Hold/Press [E / □] to Release Seal',
      x: 27.2,
      z: 6.4,
      yaw: -Math.PI * 0.5,
    },
    {
      kind: 'golden_duck',
      characterId: 'duck_commander',
      label: 'Hidden Maintenance Shelf · Shoot or Press [E / □] on the Golden Duck!',
      x: -18.2,
      z: -18.2,
      yaw: Math.PI * 0.25,
    },
  ];

  eggConfigs.forEach((cfg, idx) => {
    const { mesh, animNode } = buildSceneryEasterEggMesh(cfg.kind, curbMat, darkSteelMat);
    mesh.position.set(cfg.x, groundHeightAt(cfg.x, cfg.z), cfg.z);
    mesh.rotation.y = cfg.yaw;
    group.add(mesh);

    easterEggs.push({
      id: idx + 1,
      kind: cfg.kind,
      characterId: cfg.characterId,
      label: cfg.label,
      x: cfg.x,
      z: cfg.z,
      radius: 2.35,
      progress: 0,
      completed: false,
      mesh,
      animNode,
    });
  });

  // =========================================================================
  // 10. OUTER QUARANTINE HORIZON ROCKS, DEAD TREES & SECURITY TOWERS
  // =========================================================================
  const rockGeo = buildJaggedRockGeometry(rand);
  const rockMat = new THREE.MeshStandardMaterial({
    color: biome.groundAccent,
    normalMap: groundPbr.normalMap,
    normalScale: new THREE.Vector2(1.15, 1.15),
    roughness: 0.92,
    metalness: 0.08,
  });
  const dummy = new THREE.Object3D();
  const outerRockCount = 68;
  const outerRocks = new THREE.InstancedMesh(rockGeo, rockMat, outerRockCount);
  for (let i = 0; i < outerRockCount; i++) {
    const angle = (i / outerRockCount) * Math.PI * 2 + rand() * 0.14;
    const dist = arenaHalfSize + 6.5 + rand() * 24;
    const rx = Math.cos(angle) * dist;
    const rz = Math.sin(angle) * dist;
    const ry = groundHeightAt(rx, rz);
    dummy.position.set(rx, ry + 0.8 + rand() * 1.1, rz);
    dummy.rotation.set(rand() * 0.5, rand() * Math.PI, rand() * 0.5);
    const s = 0.9 + rand() * 1.65;
    dummy.scale.set(s * (0.9 + rand() * 0.45), s * (0.8 + rand() * 0.85), s);
    dummy.updateMatrix();
    outerRocks.setMatrixAt(i, dummy.matrix);
  }
  outerRocks.instanceMatrix.needsUpdate = true;
  outerRocks.computeBoundingSphere();
  group.add(outerRocks);

  const deadWoodMat = new THREE.MeshStandardMaterial({
    color: '#1b1817',
    normalMap: ruinStonePbr.normalMap,
    roughness: 0.95,
  });
  const treeCount = 24;
  const trunkGeo = new THREE.CylinderGeometry(0.14, 0.36, 5.4, 7);
  const treeInst = new THREE.InstancedMesh(trunkGeo, deadWoodMat, treeCount);
  for (let i = 0; i < treeCount; i++) {
    const ang = (i / treeCount) * Math.PI * 2 + rand() * 0.2;
    const dist = arenaHalfSize + 5.2 + rand() * 15;
    const tx = Math.cos(ang) * dist;
    const tz = Math.sin(ang) * dist;
    const ty = groundHeightAt(tx, tz);
    dummy.position.set(tx, ty + 2.3, tz);
    dummy.rotation.set((rand() - 0.5) * 0.25, rand() * Math.PI, (rand() - 0.5) * 0.25);
    const ts = 0.85 + rand() * 0.85;
    dummy.scale.set(ts, ts * (0.9 + rand() * 0.5), ts);
    dummy.updateMatrix();
    treeInst.setMatrixAt(i, dummy.matrix);
  }
  treeInst.instanceMatrix.needsUpdate = true;
  treeInst.computeBoundingSphere();
  group.add(treeInst);

  // Perimeter floodlight poles around the outer compound walls
  const lampPostGeo = new THREE.CylinderGeometry(0.09, 0.15, 6.2, 8);
  const lampHeadGeo = new THREE.SphereGeometry(0.24, 10, 8);
  const lampPostInst = new THREE.InstancedMesh(lampPostGeo, darkSteelMat, 12);
  const lampHeadInst = new THREE.InstancedMesh(lampHeadGeo, accentMat, 12);
  for (let i = 0; i < 12; i++) {
    const ang = (i / 12) * Math.PI * 2;
    const dist = arenaHalfSize + 2.2;
    const lx = Math.cos(ang) * dist;
    const lz = Math.sin(ang) * dist;
    const ly = groundHeightAt(lx, lz);
    dummy.position.set(lx, ly + 3.1, lz);
    dummy.rotation.set(0, -ang, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    lampPostInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(lx, ly + 6.25, lz);
    dummy.updateMatrix();
    lampHeadInst.setMatrixAt(i, dummy.matrix);
  }
  lampPostInst.instanceMatrix.needsUpdate = true;
  lampPostInst.computeBoundingSphere();
  lampHeadInst.instanceMatrix.needsUpdate = true;
  lampHeadInst.computeBoundingSphere();
  group.add(lampPostInst, lampHeadInst);

  const dispose = () => {
    disposables.forEach((d) => d.dispose());
    group.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      if (m.material) {
        if (Array.isArray(m.material)) m.material.forEach((mt) => mt.dispose());
        else m.material.dispose();
      }
    });
  };

  return {
    group,
    arenaHalfSize,
    obstacles,
    destructibles,
    interactables,
    portals,
    rooms,
    easterEggs,
    flickerLights,
    worldStonePos,
    worldStoneCrystal,
    worldStoneLight,
    portalPos,
    portalRing,
    portalBeacon,
    dispose,
  };
}
