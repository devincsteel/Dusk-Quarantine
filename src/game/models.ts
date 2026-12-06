import * as THREE from 'three';
import {
  BioProjectileKind,
  CharacterDef,
  GunVisualStyle,
  MonsterHorrorState,
} from './types';

export type WeaponHoldStance = 'rifle' | 'pistol' | 'dual' | 'katana' | 'bow';

export interface CharacterRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  rollPivot: THREE.Group;
  torsoGroup: THREE.Group;
  headGroup: THREE.Group;
  leftLeg: THREE.Group;
  leftKnee: THREE.Group;
  rightLeg: THREE.Group;
  rightKnee: THREE.Group;
  leftArm: THREE.Group;
  leftElbow: THREE.Group;
  leftHand: THREE.Group;
  rightArm: THREE.Group;
  rightElbow: THREE.Group;
  rightHand: THREE.Group;
  weaponGroup: THREE.Group;
  primaryMesh: THREE.Group;
  sidearmMesh: THREE.Group;
  modGlowMat: THREE.MeshStandardMaterial;
  capeNode: THREE.Object3D | null;
  muzzlePoint: THREE.Object3D;
  ejectionPort: THREE.Object3D;
  muzzleFlashMesh: THREE.Group;
  ringMesh: THREE.Mesh;
  primaryStance: WeaponHoldStance;
}

export interface ZombieRig {
  root: THREE.Group;
  torso: THREE.Group;
  chestGroup: THREE.Group;
  graftGroup: THREE.Group;
  headGroup: THREE.Group;
  jawNode: THREE.Group;
  leftLeg: THREE.Group;
  leftKnee: THREE.Group;
  rightLeg: THREE.Group;
  rightKnee: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  heartMesh: THREE.Mesh | null;
  tendrils: THREE.Object3D[];
  slimeDrips: THREE.Object3D[];
  extraLimbs: THREE.Object3D[];
  extraHeads: THREE.Object3D[];
  extraWeakspots: THREE.Mesh[];
  bodyMat: THREE.MeshStandardMaterial;
  sinewMat: THREE.MeshPhysicalMaterial;
  goreMat: THREE.MeshPhysicalMaterial;
  slimeMat: THREE.MeshPhysicalMaterial;
  boneMat: THREE.MeshStandardMaterial;
  eyeMat: THREE.MeshStandardMaterial;
  weakspotMat: THREE.MeshStandardMaterial;
}

export interface DetailMapSet {
  map?: THREE.Texture;
  normalMap: THREE.Texture;
  roughnessMap: THREE.Texture;
}

const SLOT_RING_COLORS = ['#F59E0B', '#38BDF8', '#10B981', '#EC4899'];

const COMIC_INK_OUTLINE_MAT = new THREE.MeshBasicMaterial({
  color: '#090612',
  side: THREE.BackSide,
});
COMIC_INK_OUTLINE_MAT.userData.shared = true;

let _spiderVerseToonGradient: THREE.DataTexture | null = null;
function getSpiderVerseToonGradient(): THREE.DataTexture {
  if (_spiderVerseToonGradient) return _spiderVerseToonGradient;
  // Crisp 4-step Spider-Verse cel shading ramp with lifted bright shadow floor
  const data = new Uint8Array([
    112, 112, 112, 255,
    172, 172, 172, 255,
    224, 224, 224, 255,
    255, 255, 255, 255,
  ]);
  const tex = new THREE.DataTexture(data, 4, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  _spiderVerseToonGradient = tex;
  return tex;
}

const _hslScratch = { h: 0, s: 0, l: 0 };
/**
 * Lifts dark realistic hex colors into vivid, readable Spider-Verse comic film hues
 * while preserving each survivor's signature color identity.
 */
function boostSpiderVerseColor(
  hex: string,
  satBoost = 0.28,
  minLight = 0.38,
  maxLight = 0.84
): THREE.Color {
  const c = new THREE.Color(hex);
  c.getHSL(_hslScratch);
  const s = _hslScratch.s < 0.04 ? _hslScratch.s : Math.min(0.96, _hslScratch.s + satBoost);
  const l = Math.max(minLight, Math.min(maxLight, _hslScratch.l * 1.18 + 0.08));
  c.setHSL(_hslScratch.h, s, l);
  return c;
}

const _outlineCenter = new THREE.Vector3();
const _outlineSize = new THREE.Vector3();

/**
 * Wraps solid silhouette meshes in a Spider-Verse inverted-hull black ink outline.
 * Expands around each geometry's exact bounding-box center so asymmetrical limbs,
 * lathes, firearms, and monster claws get crisp uniform comic ink borders.
 */
function applyComicInkOutlines(
  root: THREE.Object3D,
  thicknessScale = 1.072,
  excluded?: Set<THREE.Object3D>
): void {
  const targets: THREE.Mesh[] = [];
  const collect = (obj: THREE.Object3D) => {
    if (excluded?.has(obj)) return;
    if ((obj as THREE.Mesh).isMesh) {
      const mesh = obj as THREE.Mesh;
      if (!mesh.userData.isComicOutline && !mesh.userData.hasComicOutline) {
        const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
        const isTransparent = Boolean(mat && (mat.transparent || mat.opacity < 0.95));
        const isDoubleSided = Boolean(mat && mat.side === THREE.DoubleSide);
        if (!isTransparent && !isDoubleSided && mesh.geometry) {
          targets.push(mesh);
        }
      }
    }
    for (const child of obj.children) {
      collect(child);
    }
  };
  collect(root);

  for (const mesh of targets) {
    const geo = mesh.geometry;
    if (!geo.boundingBox) geo.computeBoundingBox();
    const bb = geo.boundingBox;
    if (!bb) continue;
    bb.getSize(_outlineSize);
    // Skip razor-thin flat cards/decals/planes
    if (_outlineSize.x < 0.008 || _outlineSize.y < 0.008 || _outlineSize.z < 0.008) continue;
    bb.getCenter(_outlineCenter);

    const outline = new THREE.Mesh(geo, COMIC_INK_OUTLINE_MAT);
    outline.userData.isComicOutline = true;
    outline.castShadow = false;
    outline.receiveShadow = false;
    outline.scale.setScalar(thicknessScale);
    outline.position.copy(_outlineCenter).multiplyScalar(1 - thicknessScale);
    mesh.userData.hasComicOutline = true;
    mesh.add(outline);
  }
}

function applySkinSubsurfaceScattering<
  T extends THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial,
>(
  mat: T,
  opts: {
    scatterColor: string;
    power: number;
    wrap: number;
    distortion: number;
    cacheKey: string;
  }
): T {
  mat.customProgramCacheKey = () => opts.cacheKey;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSssColor = { value: new THREE.Color(opts.scatterColor) };
    shader.uniforms.uSssPower = { value: opts.power };
    shader.uniforms.uSssWrap = { value: opts.wrap };
    shader.uniforms.uSssDistortion = { value: opts.distortion };

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec3 uSssColor;
        uniform float uSssPower;
        uniform float uSssWrap;
        uniform float uSssDistortion;`
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        {
          vec3 sssAccum = vec3(0.0);
          IncidentLight sssLight;
          float sssRim = pow( 1.0 - saturate( dot( geometryNormal, geometryViewDir ) ), 2.2 );
          float sssThinness = 0.38 + 0.62 * sssRim;
          float sssShadow;
          float sssNdl;
          float sssTerm;
          vec3 sssHalf;
          float sssBack;
          float sssWrapLight;
          #if NUM_DIR_LIGHTS > 0
          #pragma unroll_loop_start
          for ( int i = 0; i < NUM_DIR_LIGHTS; i ++ ) {
            getDirectionalLightInfo( directionalLights[ i ], sssLight );
            #if defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_DIR_LIGHT_SHADOWS )
            sssShadow = ( sssLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ], directionalLightShadows[ i ].shadowMapSize, directionalLightShadows[ i ].shadowIntensity, directionalLightShadows[ i ].shadowBias, directionalLightShadows[ i ].shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;
            sssLight.color *= mix( 0.22, 1.0, sssShadow );
            #endif
            sssNdl = dot( geometryNormal, sssLight.direction );
            sssTerm = smoothstep( -0.52, 0.35, sssNdl ) * ( 1.0 - saturate( sssNdl ) );
            sssHalf = normalize( sssLight.direction + geometryNormal * uSssDistortion );
            sssBack = pow( saturate( dot( geometryViewDir, -sssHalf ) ), 2.6 ) * sssThinness;
            sssWrapLight = saturate( ( sssNdl + uSssWrap ) / ( 1.0 + uSssWrap ) );
            sssAccum += sssLight.color * ( sssTerm * 0.85 + sssBack * 0.72 + sssWrapLight * 0.16 );
          }
          #pragma unroll_loop_end
          #endif
          #if NUM_SPOT_LIGHTS > 0
          #pragma unroll_loop_start
          for ( int i = 0; i < NUM_SPOT_LIGHTS; i ++ ) {
            getSpotLightInfo( spotLights[ i ], geometryPosition, sssLight );
            #if defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_SPOT_LIGHT_SHADOWS )
            sssShadow = ( sssLight.visible && receiveShadow ) ? getShadow( spotShadowMap[ i ], spotLightShadows[ i ].shadowMapSize, spotLightShadows[ i ].shadowIntensity, spotLightShadows[ i ].shadowBias, spotLightShadows[ i ].shadowRadius, vSpotLightCoord[ i ] ) : 1.0;
            sssLight.color *= mix( 0.18, 1.0, sssShadow );
            #endif
            sssNdl = dot( geometryNormal, sssLight.direction );
            sssTerm = smoothstep( -0.52, 0.35, sssNdl ) * ( 1.0 - saturate( sssNdl ) );
            sssHalf = normalize( sssLight.direction + geometryNormal * uSssDistortion );
            sssBack = pow( saturate( dot( geometryViewDir, -sssHalf ) ), 2.6 ) * sssThinness;
            sssAccum += sssLight.color * ( sssTerm * 0.68 + sssBack * 0.62 );
          }
          #pragma unroll_loop_end
          #endif
          #if NUM_POINT_LIGHTS > 0
          #pragma unroll_loop_start
          for ( int i = 0; i < NUM_POINT_LIGHTS; i ++ ) {
            getPointLightInfo( pointLights[ i ], geometryPosition, sssLight );
            sssNdl = dot( geometryNormal, sssLight.direction );
            sssTerm = smoothstep( -0.52, 0.35, sssNdl ) * ( 1.0 - saturate( sssNdl ) );
            sssHalf = normalize( sssLight.direction + geometryNormal * uSssDistortion );
            sssBack = pow( saturate( dot( geometryViewDir, -sssHalf ) ), 2.6 ) * sssThinness;
            sssAccum += sssLight.color * ( sssTerm * 0.68 + sssBack * 0.62 );
          }
          #pragma unroll_loop_end
          #endif
          reflectedLight.directDiffuse += sssAccum * uSssColor * diffuseColor.rgb * uSssPower;
          reflectedLight.indirectDiffuse += reflectedLight.indirectDiffuse * uSssColor * ( 0.14 + 0.42 * sssRim ) * uSssPower;
        }`
      );
  };
  return mat;
}

function buildWeaponMesh(style: GunVisualStyle, accentHex: string): THREE.Group {
  const gun = new THREE.Group();
  const toonGrad = getSpiderVerseToonGradient();
  const parkerizedSteel = new THREE.MeshToonMaterial({
    color: '#4b5a72',
    gradientMap: toonGrad,
  });
  const bluedSteel = new THREE.MeshToonMaterial({
    color: '#6b7e9c',
    gradientMap: toonGrad,
  });
  const polymerMat = new THREE.MeshToonMaterial({
    color: '#2e3547',
    gradientMap: toonGrad,
  });
  const woodMat = new THREE.MeshToonMaterial({
    color: '#b46534',
    gradientMap: toonGrad,
  });
  const brassMat = new THREE.MeshToonMaterial({
    color: '#f0bd4f',
    gradientMap: toonGrad,
  });
  const oliveMat = new THREE.MeshToonMaterial({
    color: '#5c7c54',
    gradientMap: toonGrad,
  });

  if (style === 'katana') {
    const tsuka = new THREE.Mesh(
      new THREE.CylinderGeometry(0.024, 0.028, 0.34, 8),
      polymerMat
    );
    tsuka.rotation.x = Math.PI / 2;
    tsuka.position.z = 0.1;
    const tsuba = new THREE.Mesh(
      new THREE.CylinderGeometry(0.068, 0.068, 0.018, 12),
      brassMat
    );
    tsuba.rotation.x = Math.PI / 2;
    tsuba.position.z = 0.28;
    const blade = new THREE.Mesh(
      new THREE.BoxGeometry(0.014, 0.046, 0.98),
      new THREE.MeshStandardMaterial({
        color: '#e2e8f0',
        roughness: 0.15,
        metalness: 0.96,
      })
    );
    blade.position.set(0, 0.015, 0.78);
    gun.add(tsuka, tsuba, blade);
  } else if (style === 'dual_glock') {
    for (const side of [-0.28, 0.28]) {
      const pGrp = new THREE.Group();
      pGrp.position.set(side, 0, 0.08);
      const slide = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.056, 0.28), parkerizedSteel);
      slide.position.set(0, 0.04, 0.16);
      const frame = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 0.24), polymerMat);
      frame.position.set(0, 0.0, 0.14);
      const grip = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.14, 0.06), polymerMat);
      grip.position.set(0, -0.06, 0.05);
      grip.rotation.x = 0.22;
      const extMag = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.14, 0.042), parkerizedSteel);
      extMag.position.set(0, -0.15, 0.02);
      extMag.rotation.x = 0.22;
      pGrp.add(slide, frame, grip, extMag);
      gun.add(pGrp);
    }
  } else if (style === 'colt_python') {
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.13, 0.068), woodMat);
    grip.position.set(0, -0.05, 0.04);
    grip.rotation.x = 0.3;
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.08, 0.2), bluedSteel);
    frame.position.set(0, 0.03, 0.16);
    const cylinder = new THREE.Mesh(
      new THREE.CylinderGeometry(0.038, 0.038, 0.095, 10),
      bluedSteel
    );
    cylinder.rotation.x = Math.PI / 2;
    cylinder.position.set(0, 0.035, 0.19);
    const barrel = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.055, 0.34), bluedSteel);
    barrel.position.set(0, 0.045, 0.4);
    gun.add(grip, frame, cylinder, barrel);
  } else if (style === 'ak47') {
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.12, 0.32), woodMat);
    stock.position.set(0, -0.02, -0.04);
    stock.rotation.x = 0.08;
    const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.054, 0.085, 0.34), parkerizedSteel);
    receiver.position.set(0, 0.02, 0.26);
    const handguard = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.068, 0.24), woodMat);
    handguard.position.set(0, 0.022, 0.54);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.018, 0.44, 8), bluedSteel);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.025, 0.78);
    const gasTube = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.28, 8), bluedSteel);
    gasTube.rotation.x = Math.PI / 2;
    gasTube.position.set(0, 0.055, 0.58);
    // Iconic curved banana mag
    const magTop = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.15, 0.075), parkerizedSteel);
    magTop.position.set(0, -0.09, 0.34);
    magTop.rotation.x = 0.25;
    const magBot = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.14, 0.07), parkerizedSteel);
    magBot.position.set(0, -0.2, 0.39);
    magBot.rotation.x = 0.55;
    gun.add(stock, receiver, handguard, barrel, gasTube, magTop, magBot);
  } else if (style === 'm4a1' || style === 'as_val' || style === 'mp5sd') {
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.11, 0.26), polymerMat);
    stock.position.set(0, 0.0, -0.02);
    const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.088, 0.32), parkerizedSteel);
    receiver.position.set(0, 0.02, 0.24);
    const shroud = new THREE.Mesh(
      new THREE.CylinderGeometry(0.034, 0.034, style === 'm4a1' ? 0.28 : 0.38, 10),
      style === 'm4a1' ? polymerMat : bluedSteel
    );
    shroud.rotation.x = Math.PI / 2;
    shroud.position.set(0, 0.03, 0.54);
    const barrel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.016, 0.018, style === 'mp5sd' ? 0.14 : 0.32, 8),
      bluedSteel
    );
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.03, 0.76);
    const mag = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.19, 0.065), parkerizedSteel);
    mag.position.set(0, -0.1, 0.32);
    mag.rotation.x = style === 'mp5sd' ? 0.22 : 0.12;
    const optic = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.14, 10), polymerMat);
    optic.rotation.x = Math.PI / 2;
    optic.position.set(0, 0.09, 0.26);
    gun.add(stock, receiver, shroud, barrel, mag, optic);
  } else if (style === 'm870_pump' || style === 'benelli_m4' || style === 'winchester_lever') {
    const isWood = style === 'winchester_lever';
    const stock = new THREE.Mesh(
      new THREE.BoxGeometry(0.046, 0.115, 0.3),
      isWood ? woodMat : polymerMat
    );
    stock.position.set(0, -0.025, 0.0);
    stock.rotation.x = 0.12;
    const receiver = new THREE.Mesh(
      new THREE.BoxGeometry(0.056, 0.085, 0.28),
      isWood ? brassMat : parkerizedSteel
    );
    receiver.position.set(0, 0.025, 0.26);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.022, 0.62, 10), bluedSteel);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.048, 0.66);
    const magTube = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.52, 8), parkerizedSteel);
    magTube.rotation.x = Math.PI / 2;
    magTube.position.set(0, 0.012, 0.6);
    const pump = new THREE.Mesh(
      new THREE.CylinderGeometry(0.03, 0.03, 0.22, 10),
      isWood ? woodMat : polymerMat
    );
    pump.rotation.x = Math.PI / 2;
    pump.position.set(0, 0.01, 0.56);
    gun.add(stock, receiver, barrel, magTube, pump);
  } else if (style === 'coach_gun') {
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.115, 0.3), woodMat);
    stock.position.set(0, -0.03, 0.02);
    stock.rotation.x = 0.14;
    const lock = new THREE.Mesh(new THREE.BoxGeometry(0.064, 0.07, 0.18), bluedSteel);
    lock.position.set(0, 0.02, 0.22);
    const bL = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.54, 10), parkerizedSteel);
    bL.rotation.x = Math.PI / 2;
    bL.position.set(-0.022, 0.035, 0.56);
    const bR = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.54, 10), parkerizedSteel);
    bR.rotation.x = Math.PI / 2;
    bR.position.set(0.022, 0.035, 0.56);
    const forend = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.04, 0.2), woodMat);
    forend.position.set(0, 0.005, 0.44);
    gun.add(stock, lock, bL, bR, forend);
  } else if (style === 'm60_lmg') {
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.12, 0.22), polymerMat);
    stock.position.set(0, 0.0, 0.02);
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.12, 0.52), parkerizedSteel);
    body.position.set(0, 0.03, 0.34);
    const ammoBox = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.16, 0.14), oliveMat);
    ammoBox.position.set(-0.08, -0.02, 0.32);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.026, 0.52, 10), bluedSteel);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.05, 0.8);
    const bipod = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.18, 0.04), parkerizedSteel);
    bipod.position.set(0, -0.07, 0.72);
    gun.add(stock, body, ammoBox, barrel, bipod);
  } else if (style === 'p90_bullpup' || style === 'mp7_smg') {
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(0.056, 0.13, style === 'p90_bullpup' ? 0.46 : 0.36),
      polymerMat
    );
    body.position.set(0, 0.02, 0.28);
    const topMag = new THREE.Mesh(
      new THREE.BoxGeometry(0.046, 0.035, 0.3),
      new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.3, transparent: true, opacity: 0.88 })
    );
    topMag.position.set(0, 0.095, 0.32);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.018, 0.16, 8), bluedSteel);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.03, 0.56);
    gun.add(body, topMag, barrel);
  } else if (style === 'm32_grenade') {
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.1, 0.24), polymerMat);
    stock.position.set(0, 0.0, 0.02);
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.22, 12), oliveMat);
    drum.rotation.x = Math.PI / 2;
    drum.position.set(0, 0.03, 0.28);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.048, 0.42, 12), parkerizedSteel);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.05, 0.58);
    gun.add(stock, drum, barrel);
  } else if (style === 'aa12_drum') {
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.13, 0.52), parkerizedSteel);
    body.position.set(0, 0.03, 0.28);
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.105, 0.09, 14), polymerMat);
    drum.rotation.x = Math.PI / 2;
    drum.position.set(0, -0.1, 0.36);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.34, 10), bluedSteel);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.05, 0.68);
    gun.add(body, drum, barrel);
  } else if (style === 'compound_bow') {
    const riser = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.42, 0.06), oliveMat);
    riser.position.set(0, 0.04, 0.34);
    const limbs = new THREE.Mesh(
      new THREE.TorusGeometry(0.42, 0.018, 6, 14, Math.PI * 0.85),
      polymerMat
    );
    limbs.rotation.y = Math.PI / 2;
    limbs.rotation.z = -Math.PI * 0.425;
    limbs.position.set(0, 0.04, 0.48);
    const arrow = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.72, 6), brassMat);
    arrow.rotation.x = Math.PI / 2;
    arrow.position.set(0, 0.05, 0.45);
    gun.add(riser, limbs, arrow);
  } else {
    // Precision Rifles: M24 Bolt-Action, SVD Dragunov, Barrett M82 .50 BMG
    const isHeavy = style === 'barrett_m82';
    const isSvd = style === 'svd_dragunov';
    const stock = new THREE.Mesh(
      new THREE.BoxGeometry(0.05, 0.12, 0.34),
      isSvd ? woodMat : oliveMat
    );
    stock.position.set(0, -0.01, -0.02);
    const receiver = new THREE.Mesh(
      new THREE.BoxGeometry(0.062, 0.095, isHeavy ? 0.48 : 0.36),
      parkerizedSteel
    );
    receiver.position.set(0, 0.03, 0.28);
    const barrel = new THREE.Mesh(
      new THREE.CylinderGeometry(isHeavy ? 0.024 : 0.016, isHeavy ? 0.028 : 0.02, isHeavy ? 0.82 : 0.68, 10),
      bluedSteel
    );
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.042, isHeavy ? 0.86 : 0.72);
    const scope = new THREE.Mesh(
      new THREE.CylinderGeometry(0.028, 0.028, 0.32, 10),
      parkerizedSteel
    );
    scope.rotation.x = Math.PI / 2;
    scope.position.set(0, 0.115, 0.32);
    if (isHeavy) {
      const muzzleBrake = new THREE.Mesh(new THREE.BoxGeometry(0.078, 0.05, 0.11), bluedSteel);
      muzzleBrake.position.set(0, 0.042, 1.28);
      const mag = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.16, 0.12), parkerizedSteel);
      mag.position.set(0, -0.09, 0.35);
      gun.add(muzzleBrake, mag);
    } else if (isSvd) {
      const mag = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.13, 0.09), parkerizedSteel);
      mag.position.set(0, -0.07, 0.32);
      mag.rotation.x = 0.15;
      gun.add(mag);
    }
    gun.add(stock, receiver, barrel, scope);
  }

  // Sculpted pistol grip & trigger guard on shouldered firearms so the right hand wraps cleanly
  if (
    style !== 'katana' &&
    style !== 'dual_glock' &&
    style !== 'colt_python' &&
    style !== 'compound_bow'
  ) {
    const pGrip = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.125, 0.056), polymerMat);
    pGrip.position.set(0, -0.058, 0.135);
    pGrip.rotation.x = 0.26;
    const guard = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.038, 0.075), parkerizedSteel);
    guard.position.set(0, -0.028, 0.2);
    gun.add(pGrip, guard);
  }

  // Vivid Spider-Verse comic accent stripe on weapon
  const slingTag = new THREE.Mesh(
    new THREE.BoxGeometry(0.032, 0.042, 0.095),
    new THREE.MeshToonMaterial({
      color: boostSpiderVerseColor(accentHex, 0.34, 0.48, 0.78),
      gradientMap: toonGrad,
    })
  );
  slingTag.position.set(0.026, 0.024, 0.18);
  gun.add(slingTag);

  gun.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      obj.castShadow = true;
    }
  });
  return gun;
}

function buildSidearmMesh(accentHex: string, modGlowMat: THREE.MeshStandardMaterial): THREE.Group {
  const pistol = new THREE.Group();
  const toonGrad = getSpiderVerseToonGradient();
  const darkMetal = new THREE.MeshToonMaterial({
    color: '#52627c',
    gradientMap: toonGrad,
  });
  const slide = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.068, 0.3), darkMetal);
  slide.position.set(0, 0.05, 0.18);
  const grip = new THREE.Mesh(
    new THREE.BoxGeometry(0.042, 0.14, 0.068),
    new THREE.MeshToonMaterial({ color: '#323a4f', gradientMap: toonGrad })
  );
  grip.position.set(0, -0.04, 0.06);
  grip.rotation.x = 0.24;
  const barrel = new THREE.Mesh(
    new THREE.CylinderGeometry(0.015, 0.016, 0.22, 8),
    new THREE.MeshToonMaterial({
      color: boostSpiderVerseColor(accentHex, 0.32, 0.48, 0.8),
      gradientMap: toonGrad,
    })
  );
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.045, 0.35);
  const modCore = new THREE.Mesh(new THREE.SphereGeometry(0.02, 8, 8), modGlowMat);
  modCore.position.set(0, 0.045, 0.28);
  pistol.add(slide, grip, barrel, modCore);
  pistol.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) obj.castShadow = true;
  });
  return pistol;
}

function createSculptedLathe(
  profile: [number, number][],
  radialSegments = 14
): THREE.LatheGeometry {
  const pts = profile.map(([r, y]) => new THREE.Vector2(r, y));
  const geo = new THREE.LatheGeometry(pts, radialSegments);
  geo.computeVertexNormals();
  return geo;
}

export function buildCharacterRig(
  char: CharacterDef,
  slotIndex: number,
  shadowTex: THREE.Texture,
  armorMaps?: DetailMapSet,
  skinMaps?: DetailMapSet,
  fabricMaps?: DetailMapSet
): CharacterRig {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);
  bodyGroup.scale.setScalar(char.visuals.scale);

  // Center-of-mass pivot for authentic combat shoulder rolls, dives & upper-body leans
  const rollPivot = new THREE.Group();
  rollPivot.position.set(0, 0.88, 0);
  bodyGroup.add(rollPivot);

  void armorMaps;
  void skinMaps;
  void fabricMaps;

  // Into the Spider-Verse crisp cel-shaded comic film materials & lifted vibrant hues
  const toonGrad = getSpiderVerseToonGradient();
  const noOutlineNodes = new Set<THREE.Object3D>();

  const jacketColor = boostSpiderVerseColor(char.visuals.armorColor, 0.32, 0.4, 0.76);
  const pantsColor = boostSpiderVerseColor(char.visuals.secondaryColor, 0.24, 0.32, 0.64);
  const accentColor = boostSpiderVerseColor(char.visuals.accentColor, 0.38, 0.5, 0.82);
  const skinColor = boostSpiderVerseColor(char.visuals.skinTone, 0.1, 0.44, 0.84);
  const hairColor = boostSpiderVerseColor(char.visuals.hairColor, 0.16, 0.22, 0.78);

  const jacketMat = new THREE.MeshToonMaterial({
    color: jacketColor,
    emissive: jacketColor,
    emissiveIntensity: 0.09,
    gradientMap: toonGrad,
  });

  const pantsMat = new THREE.MeshToonMaterial({
    color: pantsColor,
    emissive: pantsColor,
    emissiveIntensity: 0.07,
    gradientMap: toonGrad,
  });

  const accentMat = new THREE.MeshToonMaterial({
    color: accentColor,
    emissive: accentColor,
    emissiveIntensity: 0.16,
    gradientMap: toonGrad,
  });

  const comicWhiteMat = new THREE.MeshToonMaterial({
    color: '#f5f4fb',
    emissive: '#e6e4f2',
    emissiveIntensity: 0.08,
    gradientMap: toonGrad,
  });

  const comicInkMat = new THREE.MeshBasicMaterial({
    color: '#0b0814',
  });

  const tacticalRigMat = new THREE.MeshToonMaterial({
    color: '#343c52',
    emissive: '#1e2436',
    emissiveIntensity: 0.08,
    gradientMap: toonGrad,
  });

  const leatherMat = new THREE.MeshToonMaterial({
    color: '#594036',
    emissive: '#2c1e18',
    emissiveIntensity: 0.07,
    gradientMap: toonGrad,
  });

  const gunmetalMat = new THREE.MeshToonMaterial({
    color: '#697b96',
    gradientMap: toonGrad,
  });

  const skinMat = new THREE.MeshToonMaterial({
    color: skinColor,
    emissive: skinColor,
    emissiveIntensity: 0.08,
    gradientMap: toonGrad,
  });

  const hairMat = new THREE.MeshToonMaterial({
    color: hairColor,
    emissive: hairColor,
    emissiveIntensity: 0.06,
    gradientMap: toonGrad,
  });

  const bootMat = new THREE.MeshToonMaterial({
    color: accentColor,
    emissive: accentColor,
    emissiveIntensity: 0.12,
    gradientMap: toonGrad,
  });

  const gloveMat = new THREE.MeshToonMaterial({
    color: '#2c3347',
    gradientMap: toonGrad,
  });

  const shadowPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(1.55, 1.55),
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.62,
    })
  );
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.y = 0.02;
  root.add(shadowPlane);

  const ringColor = SLOT_RING_COLORS[slotIndex % SLOT_RING_COLORS.length];
  const ringMesh = new THREE.Mesh(
    new THREE.RingGeometry(0.56, 0.66, 32),
    new THREE.MeshBasicMaterial({
      color: ringColor,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    })
  );
  ringMesh.rotation.x = -Math.PI / 2;
  ringMesh.position.y = 0.03;
  root.add(ringMesh);

  // Sculpted Adult Legs with Articulated Knees, Tactical Pads, Drop-Leg Holster & Laced Combat Boots
  const thighGeo = createSculptedLathe(
    [
      [0.058, -0.43],
      [0.068, -0.34],
      [0.084, -0.2],
      [0.092, -0.08],
      [0.086, 0.0],
      [0.065, 0.03],
    ],
    12
  );
  const calfGeo = createSculptedLathe(
    [
      [0.046, -0.37],
      [0.056, -0.28],
      [0.069, -0.15],
      [0.065, -0.05],
      [0.056, 0.0],
    ],
    12
  );

  const buildLeg = (xPos: number, isRight: boolean) => {
    const leg = new THREE.Group();
    leg.position.set(xPos, -0.02, 0);

    const thigh = new THREE.Mesh(thighGeo, pantsMat);
    thigh.scale.set(0.96, 1, 1.06);
    thigh.castShadow = true;
    thigh.receiveShadow = true;
    leg.add(thigh);

    // Cargo pocket on outer thigh
    const pocket = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.14, 0.11), pantsMat);
    pocket.position.set(isRight ? 0.082 : -0.082, -0.2, 0.01);
    leg.add(pocket);

    if (isRight) {
      // Tactical drop-leg pistol holster + dual thigh straps
      const strapA = new THREE.Mesh(new THREE.TorusGeometry(0.082, 0.011, 6, 14), leatherMat);
      strapA.rotation.x = Math.PI / 2;
      strapA.position.y = -0.15;
      const strapB = strapA.clone();
      strapB.position.y = -0.25;
      const holster = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.15, 0.085), leatherMat);
      holster.position.set(0.095, -0.2, 0.02);
      holster.rotation.z = -0.08;
      leg.add(strapA, strapB, holster);
    }

    // Articulated Knee Joint
    const knee = new THREE.Group();
    knee.position.set(0, -0.42, 0);
    leg.add(knee);

    // Hard-shell contoured tactical kneepad + elastic strap
    const kneePad = new THREE.Mesh(
      new THREE.CylinderGeometry(0.062, 0.056, 0.115, 10, 1, false, -Math.PI * 0.42, Math.PI * 0.84),
      tacticalRigMat
    );
    kneePad.position.set(0, 0.0, 0.018);
    const kneeStrap = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.01, 6, 12), leatherMat);
    kneeStrap.rotation.x = Math.PI / 2;
    kneeStrap.position.y = 0.0;
    knee.add(kneePad, kneeStrap);

    const shin = new THREE.Mesh(calfGeo, pantsMat);
    shin.scale.set(0.95, 1, 1.04);
    shin.castShadow = true;
    shin.receiveShadow = true;
    knee.add(shin);

    // Spider-Verse Chunky Streetwear High-Top Sneakers (padded collar, bright upper, white midsole & toe cap)
    const bootGroup = new THREE.Group();
    bootGroup.position.set(0, -0.37, 0);
    const bootCuff = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.058, 0.14, 10), jacketMat);
    bootCuff.position.y = 0.048;
    const collarStripe = new THREE.Mesh(new THREE.TorusGeometry(0.061, 0.011, 6, 12), comicWhiteMat);
    collarStripe.rotation.x = Math.PI / 2;
    collarStripe.position.y = 0.1;
    const bootFoot = new THREE.Mesh(new THREE.BoxGeometry(0.106, 0.068, 0.225), bootMat);
    bootFoot.position.set(0, -0.028, 0.05);
    const lacePanel = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.048, 0.105), comicWhiteMat);
    lacePanel.position.set(0, 0.008, 0.078);
    lacePanel.rotation.x = 0.38;
    const bootToe = new THREE.Mesh(new THREE.SphereGeometry(0.053, 10, 8), comicWhiteMat);
    bootToe.scale.set(1.02, 0.72, 1.18);
    bootToe.position.set(0, -0.034, 0.15);
    const sole = new THREE.Mesh(new THREE.BoxGeometry(0.114, 0.03, 0.262), comicWhiteMat);
    sole.position.set(0, -0.064, 0.056);
    const outsole = new THREE.Mesh(new THREE.BoxGeometry(0.116, 0.012, 0.265), bootMat);
    outsole.position.set(0, -0.08, 0.056);
    bootGroup.add(bootCuff, collarStripe, bootFoot, lacePanel, bootToe, sole, outsole);
    bootGroup.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) o.castShadow = true;
    });
    knee.add(bootGroup);

    return { leg, knee };
  };

  const leftLegBuilt = buildLeg(-0.115, false);
  const rightLegBuilt = buildLeg(0.115, true);
  const leftLeg = leftLegBuilt.leg;
  const leftKnee = leftLegBuilt.knee;
  const rightLeg = rightLegBuilt.leg;
  const rightKnee = rightLegBuilt.knee;
  rollPivot.add(leftLeg, rightLeg);

  // Anatomical Pelvis, Duty Belt, Steel Buckle & Hip Pouches
  const pelvisGeo = createSculptedLathe(
    [
      [0.148, -0.07],
      [0.184, -0.01],
      [0.172, 0.08],
      [0.156, 0.12],
    ],
    14
  );
  const pelvis = new THREE.Mesh(pelvisGeo, pantsMat);
  pelvis.scale.set(1.12, 1, 0.72);
  pelvis.castShadow = true;
  rollPivot.add(pelvis);

  const belt = new THREE.Mesh(new THREE.TorusGeometry(0.168, 0.024, 8, 20), leatherMat);
  belt.rotation.x = Math.PI / 2;
  belt.scale.set(1.14, 0.74, 1);
  belt.position.y = 0.085;
  const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.044, 0.02), gunmetalMat);
  buckle.position.set(0, 0.085, 0.132);
  const hipPouchL = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.095, 0.048), tacticalRigMat);
  hipPouchL.position.set(-0.178, 0.065, 0.04);
  hipPouchL.rotation.y = 0.35;
  const ifakPouch = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.085, 0.06), tacticalRigMat);
  ifakPouch.position.set(0.06, 0.075, -0.135);
  rollPivot.add(belt, buckle, hipPouchL, ifakPouch);

  // Articulated Upper Body Torso Group (allows tactical lean, breathing, shoulder roll tuck)
  const torsoGroup = new THREE.Group();
  torsoGroup.position.set(0, 0.08, 0);
  rollPivot.add(torsoGroup);

  // Stylized Spider-Verse heroic V-taper torso silhouette
  const torsoGeo = createSculptedLathe(
    [
      [0.128, 0.0],
      [0.142, 0.09],
      [0.178, 0.22],
      [0.222, 0.37],
      [0.228, 0.45],
      [0.172, 0.525],
      [0.084, 0.565],
    ],
    16
  );
  const torsoMesh = new THREE.Mesh(torsoGeo, jacketMat);
  torsoMesh.scale.set(1.16, 1, 0.69);
  torsoMesh.castShadow = true;
  torsoMesh.receiveShadow = true;
  torsoGroup.add(torsoMesh);

  // Oversized popped Spider-Verse streetwear collar + graphic accent trim & diagonal comic chest stripe
  const collar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.128, 0.142, 0.115, 14, 1, true, Math.PI * 0.16, Math.PI * 1.68),
    jacketMat
  );
  collar.material.side = THREE.DoubleSide;
  collar.rotation.y = Math.PI;
  collar.position.set(0, 0.56, -0.008);
  const collarTrim = new THREE.Mesh(new THREE.TorusGeometry(0.128, 0.014, 6, 16), accentMat);
  collarTrim.rotation.x = Math.PI / 2;
  collarTrim.position.set(0, 0.612, -0.008);
  const zipperPlacket = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.48, 0.024), comicWhiteMat);
  zipperPlacket.position.set(0, 0.26, 0.148);
  const chestChevronL = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.044, 0.026), accentMat);
  chestChevronL.position.set(-0.082, 0.365, 0.152);
  chestChevronL.rotation.z = -0.34;
  const chestChevronR = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.044, 0.026), accentMat);
  chestChevronR.position.set(0.082, 0.365, 0.152);
  chestChevronR.rotation.z = 0.34;
  const chestWhiteStripe = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.022, 0.024), comicWhiteMat);
  chestWhiteStripe.position.set(0, 0.285, 0.154);
  torsoGroup.add(collar, collarTrim, zipperPlacket, chestChevronL, chestChevronR, chestWhiteStripe);

  // Graphic shoulder sling straps + shoulder radio + stylized utility pouches
  const strapGeo = new THREE.BoxGeometry(0.04, 0.45, 0.022);
  for (const sx of [-0.115, 0.115]) {
    const fStrap = new THREE.Mesh(strapGeo, tacticalRigMat);
    fStrap.position.set(sx, 0.3, 0.142);
    fStrap.rotation.z = sx > 0 ? -0.12 : 0.12;
    const bStrap = new THREE.Mesh(strapGeo, tacticalRigMat);
    bStrap.position.set(sx, 0.3, -0.142);
    torsoGroup.add(fStrap, bStrap);
  }
  const radioBody = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.085, 0.032), gunmetalMat);
  radioBody.position.set(-0.152, 0.425, 0.138);
  const radioWhip = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.005, 0.22, 6), accentMat);
  radioWhip.position.set(-0.16, 0.555, 0.134);
  radioWhip.rotation.z = 0.15;
  torsoGroup.add(radioBody, radioWhip);

  for (let p = -1; p <= 1; p++) {
    const magPouch = new THREE.Mesh(new THREE.BoxGeometry(0.054, 0.095, 0.042), tacticalRigMat);
    magPouch.position.set(p * 0.074, 0.145, 0.16);
    torsoGroup.add(magPouch);
  }

  // Distinct Character Outfit Layering
  const outfit = char.visuals.outfitStyle;
  if (
    outfit === 'leather_trench' ||
    outfit === 'lab_coat' ||
    outfit === 'velvet_tailcoat' ||
    outfit === 'swamp_poncho'
  ) {
    const coatSkirt = new THREE.Mesh(
      new THREE.CylinderGeometry(0.205, 0.295, 0.52, 16, 1, true, Math.PI * 0.22, Math.PI * 1.56),
      jacketMat
    );
    coatSkirt.material.side = THREE.DoubleSide;
    coatSkirt.scale.set(1.12, 1, 0.78);
    coatSkirt.position.set(0, -0.24, -0.01);
    coatSkirt.rotation.y = Math.PI;
    torsoGroup.add(coatSkirt);
  }
  if (outfit === 'swat_vest' || outfit === 'eod_rig' || outfit === 'blackops_rig') {
    const plateCarrier = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.34, 0.26),
      tacticalRigMat
    );
    plateCarrier.position.set(0, 0.3, 0.01);
    const neckGuard = new THREE.Mesh(new THREE.TorusGeometry(0.115, 0.028, 8, 16), tacticalRigMat);
    neckGuard.rotation.x = Math.PI / 2;
    neckGuard.position.set(0, 0.49, 0);
    torsoGroup.add(plateCarrier, neckGuard);
  } else if (outfit === 'turnout_coat' || outfit === 'rescue_drysuit') {
    const stripe = new THREE.Mesh(
      new THREE.TorusGeometry(0.195, 0.02, 6, 18),
      new THREE.MeshStandardMaterial({ color: '#d4b429', roughness: 0.45, metalness: 0.12 })
    );
    stripe.rotation.x = Math.PI / 2;
    stripe.scale.set(1.14, 0.74, 1);
    stripe.position.y = 0.16;
    torsoGroup.add(stripe);
  } else if (outfit === 'yakuza_suit' || outfit === 'velvet_tailcoat') {
    const shirt = new THREE.Mesh(
      new THREE.BoxGeometry(0.11, 0.3, 0.05),
      new THREE.MeshStandardMaterial({ color: '#d8dadf', roughness: 0.85 })
    );
    shirt.position.set(0, 0.34, 0.135);
    const tie = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.25, 0.024), accentMat);
    tie.position.set(0, 0.31, 0.165);
    torsoGroup.add(shirt, tie);
  } else if (outfit === 'denim_sheriff') {
    const star = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.032, 0),
      new THREE.MeshStandardMaterial({ color: '#c49b38', metalness: 0.85, roughness: 0.32 })
    );
    star.scale.set(1, 1, 0.28);
    star.position.set(-0.115, 0.37, 0.162);
    torsoGroup.add(star);
  } else if (outfit === 'marine_fatigues' || outfit === 'welder_apron') {
    const bandolier = new THREE.Mesh(new THREE.TorusGeometry(0.245, 0.026, 7, 18), leatherMat);
    bandolier.rotation.set(0.68, 0.45, 0.48);
    bandolier.position.y = 0.29;
    torsoGroup.add(bandolier);
  } else if (outfit === 'winter_parka' || outfit === 'ghillie_cloak') {
    const furCollar = new THREE.Mesh(new THREE.TorusGeometry(0.145, 0.048, 8, 16), accentMat);
    furCollar.rotation.x = Math.PI / 2;
    furCollar.position.y = 0.53;
    torsoGroup.add(furCollar);
  }

  // Sculpted Articulated Human Arms (Deltoids, Biceps, Elbow Pads, Forearms, Wrist Watch & Gloved Hands)
  const bicepGeo = createSculptedLathe(
    [
      [0.044, -0.27],
      [0.054, -0.18],
      [0.062, -0.08],
      [0.066, 0.0],
      [0.045, 0.04],
    ],
    10
  );
  const forearmGeo = createSculptedLathe(
    [
      [0.034, -0.26],
      [0.042, -0.17],
      [0.051, -0.06],
      [0.046, 0.0],
    ],
    10
  );

  const bareForearm =
    outfit === 'marine_fatigues' || outfit === 'mechanic_coveralls' || outfit === 'camo_flannel';

  const buildArticulatedArm = (side: -1 | 1) => {
    const arm = new THREE.Group();
    arm.position.set(side * 0.232, 0.455, 0.01);

    const shoulderCap = new THREE.Mesh(new THREE.SphereGeometry(0.072, 10, 8), jacketMat);
    shoulderCap.scale.set(0.95, 1.05, 0.95);
    arm.add(shoulderCap);

    const upper = new THREE.Mesh(bicepGeo, jacketMat);
    upper.castShadow = true;
    arm.add(upper);

    // Forearm pivot at elbow (length L1 = 0.27 downward along -Y)
    const elbowGroup = new THREE.Group();
    elbowGroup.position.set(0, -0.27, 0);
    arm.add(elbowGroup);

    const elbowPad = new THREE.Mesh(new THREE.SphereGeometry(0.049, 8, 8), tacticalRigMat);
    elbowPad.scale.set(0.95, 1.05, 0.72);
    elbowPad.position.set(0, 0, -0.022);
    elbowGroup.add(elbowPad);

    const fore = new THREE.Mesh(forearmGeo, bareForearm ? skinMat : jacketMat);
    fore.castShadow = true;
    elbowGroup.add(fore);

    // Graphic Spider-Verse bright sleeve cuff / wrist wrap
    const cuff = new THREE.Mesh(
      new THREE.TorusGeometry(0.042, 0.011, 6, 12),
      side < 0 ? accentMat : comicWhiteMat
    );
    cuff.rotation.x = Math.PI / 2;
    cuff.position.y = -0.22;
    elbowGroup.add(cuff);

    if (side < 0) {
      // Comic field watch on left wrist
      const watchBand = new THREE.Mesh(new THREE.TorusGeometry(0.037, 0.008, 6, 12), tacticalRigMat);
      watchBand.rotation.x = Math.PI / 2;
      watchBand.position.y = -0.195;
      const watchFace = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.012, 10), comicWhiteMat);
      watchFace.rotation.x = Math.PI / 2;
      watchFace.position.set(0, -0.195, 0.036);
      elbowGroup.add(watchBand, watchFace);
    }

    // Sculpted Gloved Hand (palm + curled trigger/grip fingers + thumb)
    const handGroup = new THREE.Group();
    handGroup.position.set(0, -0.27, 0.0);
    const palm = new THREE.Mesh(new THREE.BoxGeometry(0.054, 0.068, 0.034), gloveMat);
    const fingers = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.046, 0.042), gloveMat);
    fingers.position.set(0, -0.042, 0.018);
    fingers.rotation.x = 0.58;
    const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.013, 0.032, 4, 6), gloveMat);
    thumb.position.set(side < 0 ? 0.032 : -0.032, -0.01, 0.022);
    thumb.rotation.set(0.55, 0, side < 0 ? -0.48 : 0.48);
    handGroup.add(palm, fingers, thumb);
    elbowGroup.add(handGroup);

    return { arm, elbowGroup, handGroup };
  };

  const leftArmBuilt = buildArticulatedArm(-1);
  const rightArmBuilt = buildArticulatedArm(1);
  const leftArm = leftArmBuilt.arm;
  const leftElbow = leftArmBuilt.elbowGroup;
  const leftHand = leftArmBuilt.handGroup;
  const rightArm = rightArmBuilt.arm;
  const rightElbow = rightArmBuilt.elbowGroup;
  const rightHand = rightArmBuilt.handGroup;
  torsoGroup.add(leftArm, rightArm);

  // Backpacks, Tactical Packs, Scabbards & Flowing Weathered Capes
  const bpGroup = new THREE.Group();
  bpGroup.position.set(0, 0.3, -0.175);
  let capeNode: THREE.Object3D | null = null;
  if (char.visuals.hasCape) {
    const cape = new THREE.Mesh(
      new THREE.CylinderGeometry(0.19, 0.33, 0.88, 14, 1, true, Math.PI * 0.64, Math.PI * 0.72),
      outfit === 'ghillie_cloak' ? jacketMat : accentMat
    );
    cape.material.side = THREE.DoubleSide;
    cape.position.set(0, -0.42, 0.04);
    const capePivot = new THREE.Group();
    capePivot.position.set(0, 0.21, 0.04);
    capePivot.rotation.x = 0.1;
    capePivot.add(cape);
    bpGroup.add(capePivot);
    capeNode = capePivot;
  }
  if (outfit === 'turnout_coat' || outfit === 'hazmat_suit') {
    const tank = new THREE.Mesh(
      new THREE.CylinderGeometry(0.068, 0.068, 0.36, 12),
      outfit === 'turnout_coat'
        ? new THREE.MeshStandardMaterial({ color: '#ca8a04', roughness: 0.42, metalness: 0.55 })
        : new THREE.MeshStandardMaterial({ color: '#166534', roughness: 0.52, metalness: 0.3 })
    );
    tank.position.set(0, 0.02, -0.04);
    bpGroup.add(tank);
  } else if (outfit === 'camo_flannel') {
    const quiver = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.036, 0.48, 10), leatherMat);
    quiver.rotation.z = -0.36;
    bpGroup.add(quiver);
  } else if (outfit === 'yakuza_suit') {
    const scabbard = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.02, 0.84, 8), leatherMat);
    scabbard.rotation.z = 0.52;
    bpGroup.add(scabbard);
  } else {
    const packMain = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.32, 0.12), tacticalRigMat);
    packMain.castShadow = true;
    const packTop = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.09, 0.11), pantsMat);
    packTop.position.set(0, 0.17, -0.01);
    const bedroll = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.27, 10), accentMat);
    bedroll.rotation.z = Math.PI / 2;
    bedroll.position.set(0, -0.175, -0.015);
    const packPocket = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.14, 0.05), pantsMat);
    packPocket.position.set(0, -0.04, -0.075);
    bpGroup.add(packMain, packTop, bedroll, packPocket);
  }
  torsoGroup.add(bpGroup);

  // Realistic Adult Neck & Sculpted Cranial/Jaw Head (7.5-head ratio — ZERO Roblox cartoon face!)
  const neckGeo = createSculptedLathe(
    [
      [0.068, 0.0],
      [0.056, 0.055],
      [0.054, 0.11],
    ],
    12
  );
  const neck = new THREE.Mesh(neckGeo, skinMat);
  neck.position.set(0, 0.535, 0.005);
  torsoGroup.add(neck);

  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.73, 0.018);
  // Expressive Spider-Verse animated film proportions (slightly bolder stylized head silhouette)
  headGroup.scale.setScalar(1.08);

  // Sleek animated Spider-Verse head silhouette: sharp tapered chin, crisp cheekbones, rounded cranium
  const headProfileGeo = createSculptedLathe(
    [
      [0.018, -0.132],
      [0.052, -0.114],
      [0.086, -0.078],
      [0.106, -0.022],
      [0.114, 0.034],
      [0.11, 0.09],
      [0.088, 0.13],
      [0.046, 0.146],
      [0.0, 0.15],
    ],
    18
  );
  const cranium = new THREE.Mesh(headProfileGeo, skinMat);
  cranium.scale.set(0.88, 1.0, 1.02);
  cranium.castShadow = true;
  cranium.receiveShadow = true;
  headGroup.add(cranium);

  // Expressive Into the Spider-Verse Animated Eyes (bright white sclera, bold ink upper lash, colored iris & dual catchlights)
  const scleraMat = new THREE.MeshBasicMaterial({ color: '#ffffff' });
  const irisMat = new THREE.MeshBasicMaterial({
    color: boostSpiderVerseColor(char.visuals.accentColor, 0.4, 0.44, 0.66),
  });
  const catchlightMat = new THREE.MeshBasicMaterial({ color: '#ffffff' });
  const mouthMat = new THREE.MeshBasicMaterial({ color: '#2b151e' });

  for (const ex of [-0.04, 0.04]) {
    const isLeft = ex < 0;
    const eyeWhite = new THREE.Mesh(new THREE.SphereGeometry(0.021, 10, 8), scleraMat);
    eyeWhite.scale.set(1.18, 0.88, 0.42);
    eyeWhite.position.set(ex, 0.014, 0.098);
    noOutlineNodes.add(eyeWhite);

    // Bold comic ink upper eyelash arch
    const upperLash = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.01, 0.012), comicInkMat);
    upperLash.position.set(ex, 0.031, 0.105);
    upperLash.rotation.z = isLeft ? -0.12 : 0.12;
    noOutlineNodes.add(upperLash);

    // Vibrant stylized iris + crisp black pupil
    const iris = new THREE.Mesh(new THREE.SphereGeometry(0.013, 10, 8), irisMat);
    iris.scale.set(1.0, 1.06, 0.35);
    iris.position.set(ex, 0.013, 0.105);
    noOutlineNodes.add(iris);

    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.0075, 8, 8), comicInkMat);
    pupil.scale.set(1.0, 1.05, 0.35);
    pupil.position.set(ex, 0.013, 0.109);
    noOutlineNodes.add(pupil);

    // Signature Spider-Verse dual sparkling specular eye catchlights
    const glintMain = new THREE.Mesh(new THREE.SphereGeometry(0.0046, 6, 6), catchlightMat);
    glintMain.position.set(ex - 0.0055, 0.019, 0.112);
    const glintSub = new THREE.Mesh(new THREE.SphereGeometry(0.0024, 6, 6), catchlightMat);
    glintSub.position.set(ex + 0.005, 0.009, 0.112);
    noOutlineNodes.add(glintMain);
    noOutlineNodes.add(glintSub);

    // Expressive angled graphic eyebrows
    const eyebrow = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.012, 0.014), comicInkMat);
    eyebrow.position.set(ex, 0.048, 0.11);
    eyebrow.rotation.z = isLeft ? -0.16 : 0.16;
    noOutlineNodes.add(eyebrow);

    headGroup.add(eyeWhite, upperLash, iris, pupil, glintMain, glintSub, eyebrow);
  }

  // Stylized graphic cel-shaded nose bridge & crisp tip
  const noseBridge = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.048, 0.034), skinMat);
  noseBridge.position.set(0, -0.012, 0.106);
  noseBridge.rotation.x = -0.24;
  const noseTip = new THREE.Mesh(new THREE.SphereGeometry(0.013, 8, 6), skinMat);
  noseTip.scale.set(1.0, 0.72, 0.92);
  noseTip.position.set(0, -0.032, 0.12);
  noOutlineNodes.add(noseBridge);
  noOutlineNodes.add(noseTip);
  headGroup.add(noseBridge, noseTip);

  // Confident Spider-Verse comic smirk line
  const mouthLine = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.008, 0.01), mouthMat);
  mouthLine.position.set(0.003, -0.068, 0.098);
  mouthLine.rotation.z = 0.08;
  noOutlineNodes.add(mouthLine);
  headGroup.add(mouthLine);

  // Stylized ears
  for (const sx of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.024, 8, 6), skinMat);
    ear.scale.set(0.36, 1.16, 0.72);
    ear.position.set(sx * 0.099, 0.0, -0.008);
    headGroup.add(ear);
  }

  // Facial Hair conforming closely to sculpted adult jawline
  if (char.visuals.facialHair === 'beard') {
    const beard = new THREE.Mesh(
      new THREE.CylinderGeometry(0.096, 0.064, 0.098, 12, 1, false, -Math.PI * 0.42, Math.PI * 0.84),
      hairMat
    );
    beard.scale.set(0.92, 1, 1.12);
    beard.position.set(0, -0.078, 0.006);
    const chinBeard = new THREE.Mesh(new THREE.SphereGeometry(0.058, 10, 8), hairMat);
    chinBeard.scale.set(0.95, 0.88, 0.92);
    chinBeard.position.set(0, -0.105, 0.055);
    headGroup.add(beard, chinBeard);
  } else if (char.visuals.facialHair === 'mustache') {
    const stache = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.016, 0.02), hairMat);
    stache.position.set(0, -0.055, 0.105);
    headGroup.add(stache);
  } else if (char.visuals.facialHair === 'stubble') {
    const stubble = new THREE.Mesh(
      new THREE.CylinderGeometry(0.093, 0.062, 0.072, 12, 1, false, -Math.PI * 0.4, Math.PI * 0.8),
      new THREE.MeshStandardMaterial({ color: '#272420', roughness: 0.95, transparent: true, opacity: 0.42 })
    );
    stubble.scale.set(0.92, 1, 1.08);
    stubble.position.set(0, -0.082, 0.008);
    headGroup.add(stubble);
  }

  // Realistic Layered Hair & Weathered Tactical Headwear
  const hs = char.visuals.hairStyle;
  const hairBase = new THREE.Mesh(
    new THREE.SphereGeometry(0.118, 14, 12, 0, Math.PI * 2, 0, Math.PI * 0.54),
    hairMat
  );
  hairBase.scale.set(0.9, 1.02, 1.05);
  hairBase.position.set(0, 0.032, -0.006);
  hairBase.rotation.x = -0.22;
  headGroup.add(hairBase);

  if (hs === 'ballcap' || hs === 'trucker_cap') {
    const capCrown = new THREE.Mesh(
      new THREE.SphereGeometry(0.124, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.5),
      hs === 'trucker_cap' ? accentMat : jacketMat
    );
    capCrown.scale.set(0.92, 1.0, 1.06);
    capCrown.position.set(0, 0.044, -0.002);
    const brim = new THREE.Mesh(
      new THREE.CylinderGeometry(0.125, 0.125, 0.012, 14, 1, false, -Math.PI * 0.34, Math.PI * 0.68),
      jacketMat
    );
    brim.position.set(0, 0.052, 0.082);
    brim.rotation.x = 0.08;
    headGroup.add(capCrown, brim);
  } else if (hs === 'beanie') {
    const beanie = new THREE.Mesh(
      new THREE.SphereGeometry(0.128, 14, 12, 0, Math.PI * 2, 0, Math.PI * 0.56),
      accentMat
    );
    beanie.scale.set(0.92, 1.05, 1.06);
    beanie.position.set(0, 0.05, -0.005);
    const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.114, 0.022, 8, 16), accentMat);
    cuff.rotation.x = Math.PI / 2;
    cuff.scale.set(0.92, 1.05, 1);
    cuff.position.set(0, 0.056, -0.002);
    headGroup.add(beanie, cuff);
  } else if (hs === 'fire_helmet') {
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(0.136, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.52),
      jacketMat
    );
    dome.position.y = 0.04;
    const wideBrim = new THREE.Mesh(new THREE.CylinderGeometry(0.175, 0.195, 0.016, 16), jacketMat);
    wideBrim.position.set(0, 0.052, -0.02);
    const shield = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.068, 0.022), leatherMat);
    shield.position.set(0, 0.115, 0.122);
    headGroup.add(dome, wideBrim, shield);
  } else if (hs === 'witch_hat' || hs === 'cowboy_hat' || hs === 'sheriff_hat' || hs === 'boonie_hat') {
    const hatMat = hs === 'boonie_hat' ? jacketMat : leatherMat;
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.225, 0.014, 18), hatMat);
    brim.position.y = 0.088;
    const crown = new THREE.Mesh(
      hs === 'witch_hat'
        ? new THREE.ConeGeometry(0.115, 0.28, 12)
        : new THREE.CylinderGeometry(0.095, 0.112, 0.125, 14),
      hatMat
    );
    crown.position.y = hs === 'witch_hat' ? 0.22 : 0.145;
    headGroup.add(brim, crown);
  } else if (hs === 'braided_ponytail') {
    const tail = new THREE.Mesh(new THREE.CapsuleGeometry(0.03, 0.24, 6, 8), hairMat);
    tail.position.set(0, -0.03, -0.125);
    tail.rotation.x = 0.32;
    headGroup.add(tail);
  } else if (hs === 'bob_cut') {
    const bob = new THREE.Mesh(
      new THREE.CylinderGeometry(0.12, 0.136, 0.17, 14, 1, false, Math.PI * 0.22, Math.PI * 1.56),
      hairMat
    );
    bob.scale.set(0.92, 1, 1.04);
    bob.rotation.y = Math.PI;
    bob.position.y = -0.005;
    headGroup.add(bob);
  } else if (hs === 'welding_mask') {
    const mask = new THREE.Mesh(new THREE.BoxGeometry(0.165, 0.145, 0.045), gunmetalMat);
    mask.position.set(0, 0.15, 0.085);
    mask.rotation.x = -0.58;
    headGroup.add(mask);
  } else if (hs === 'respirator_hood' || hs === 'ghillie_hood') {
    const hood = new THREE.Mesh(
      new THREE.SphereGeometry(0.138, 14, 12, 0, Math.PI * 2, 0, Math.PI * 0.72),
      jacketMat
    );
    hood.scale.set(0.94, 1.05, 1.08);
    hood.position.set(0, 0.025, -0.005);
    hood.rotation.x = -0.28;
    headGroup.add(hood);
    if (hs === 'respirator_hood') {
      const snout = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.042, 0.06, 10), tacticalRigMat);
      snout.rotation.x = Math.PI / 2;
      snout.position.set(0, -0.045, 0.112);
      for (const fx of [-0.046, 0.046]) {
        const filter = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.042, 8), gunmetalMat);
        filter.rotation.z = fx < 0 ? 0.55 : -0.55;
        filter.position.set(fx, -0.056, 0.115);
        headGroup.add(filter);
      }
      headGroup.add(snout);
    }
  } else if (hs === 'nvg_helmet') {
    const helmet = new THREE.Mesh(
      new THREE.SphereGeometry(0.134, 14, 12, 0, Math.PI * 2, 0, Math.PI * 0.56),
      tacticalRigMat
    );
    helmet.scale.set(0.94, 1.02, 1.08);
    helmet.position.set(0, 0.042, -0.005);
    const mount = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.036, 0.045), gunmetalMat);
    mount.position.set(0, 0.072, 0.125);
    const lensMat = new THREE.MeshStandardMaterial({
      color: '#22c55e',
      emissive: '#16a34a',
      emissiveIntensity: 0.9,
      roughness: 0.15,
    });
    for (const nx of [-0.032, 0.032]) {
      const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.017, 0.082, 8), gunmetalMat);
      tube.rotation.x = Math.PI / 2;
      tube.position.set(nx, 0.062, 0.155);
      const lens = new THREE.Mesh(new THREE.CircleGeometry(0.014, 8), lensMat);
      lens.position.set(nx, 0.062, 0.197);
      headGroup.add(tube, lens);
    }
    headGroup.add(helmet, mount);
  } else if (hs === 'tactical_shades') {
    const shades = new THREE.Mesh(
      new THREE.BoxGeometry(0.148, 0.028, 0.038),
      new THREE.MeshStandardMaterial({ color: '#0f1216', roughness: 0.22, metalness: 0.5 })
    );
    shades.position.set(0, 0.014, 0.105);
    headGroup.add(shades);
  } else if (hs === 'headlamp_scrubs') {
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.115, 0.01, 6, 16), tacticalRigMat);
    band.rotation.x = Math.PI / 2;
    band.position.y = 0.065;
    const lamp = new THREE.Mesh(
      new THREE.CylinderGeometry(0.018, 0.018, 0.03, 8),
      new THREE.MeshStandardMaterial({ color: '#fef08a', emissive: '#fef08a', emissiveIntensity: 1.6 })
    );
    lamp.rotation.x = Math.PI / 2;
    lamp.position.set(0, 0.068, 0.122);
    headGroup.add(band, lamp);
  } else if (hs === 'wild_silver') {
    for (const sx of [-1, 1]) {
      const tuft = new THREE.Mesh(new THREE.ConeGeometry(0.042, 0.09, 6), hairMat);
      tuft.position.set(sx * 0.095, 0.065, -0.01);
      tuft.rotation.z = -sx * 0.72;
      headGroup.add(tuft);
    }
  }

  torsoGroup.add(headGroup);

  const modGlowMat = new THREE.MeshStandardMaterial({
    color: char.visuals.accentColor,
    emissive: char.visuals.accentColor,
    emissiveIntensity: 0.4,
    roughness: 0.25,
  });

  // Weapon Group nested in torsoGroup, seated properly into the right shoulder pocket
  const weaponGroup = new THREE.Group();
  const gv = char.weapon.gunVisual;
  const primaryStance: WeaponHoldStance =
    gv === 'dual_glock'
      ? 'dual'
      : gv === 'colt_python'
        ? 'pistol'
        : gv === 'katana'
          ? 'katana'
          : gv === 'compound_bow'
            ? 'bow'
            : 'rifle';

  weaponGroup.position.set(
    primaryStance === 'pistol' || primaryStance === 'dual' ? 0.0 : 0.145,
    primaryStance === 'pistol' ? 0.37 : 0.4,
    primaryStance === 'pistol' ? 0.34 : 0.14
  );

  const primaryMesh = buildWeaponMesh(gv, char.visuals.accentColor);
  const modCrystal = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.022, 0.056), modGlowMat);
  modCrystal.position.set(0, 0.058, 0.42);
  primaryMesh.add(modCrystal);

  const sidearmMesh = buildSidearmMesh(char.visuals.accentColor, modGlowMat);
  sidearmMesh.visible = false;

  weaponGroup.add(primaryMesh, sidearmMesh);
  torsoGroup.add(weaponGroup);

  const muzzleZ =
    gv === 'barrett_m82'
      ? 1.32
      : gv === 'm24_bolt' || gv === 'svd_dragunov' || gv === 'm60_lmg'
        ? 1.06
        : gv === 'm870_pump' || gv === 'benelli_m4' || gv === 'winchester_lever' || gv === 'ak47'
          ? 0.98
          : gv === 'colt_python' || gv === 'dual_glock'
            ? 0.54
            : 0.9;

  const muzzlePoint = new THREE.Object3D();
  muzzlePoint.position.set(0, 0.036, muzzleZ);
  weaponGroup.add(muzzlePoint);

  const ejectionPort = new THREE.Object3D();
  ejectionPort.position.set(0.042, 0.038, 0.27);
  weaponGroup.add(ejectionPort);

  // Volumetric multi-fin star-shaped directional muzzle flash attached right at the barrel crown
  const muzzleFlashMesh = new THREE.Group();
  const flashCoreMat = new THREE.MeshBasicMaterial({
    color: '#fffbeb',
    transparent: true,
    opacity: 0.95,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const flashOuterMat = new THREE.MeshBasicMaterial({
    color: '#fb923c',
    transparent: true,
    opacity: 0.82,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  // Forward ballistic flame cone
  const flameCone = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.44, 7, 1, true), flashOuterMat);
  flameCone.rotation.x = Math.PI / 2;
  flameCone.position.z = 0.22;
  const flameCore = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.26, 6), flashCoreMat);
  flameCore.rotation.x = Math.PI / 2;
  flameCore.position.z = 0.13;
  // Crossed star compensator gas fins (3 planes at 60-degree intervals)
  const finGeo = new THREE.PlaneGeometry(0.28, 0.085);
  for (let f = 0; f < 3; f++) {
    const fin = new THREE.Mesh(finGeo, flashOuterMat);
    fin.position.z = 0.05;
    fin.rotation.z = (f * Math.PI) / 3;
    muzzleFlashMesh.add(fin);
  }
  muzzleFlashMesh.add(flameCone, flameCore);
  muzzleFlashMesh.visible = false;
  muzzlePoint.add(muzzleFlashMesh);

  const rig: CharacterRig = {
    root,
    bodyGroup,
    rollPivot,
    torsoGroup,
    headGroup,
    leftLeg,
    leftKnee,
    rightLeg,
    rightKnee,
    leftArm,
    leftElbow,
    leftHand,
    rightArm,
    rightElbow,
    rightHand,
    weaponGroup,
    primaryMesh,
    sidearmMesh,
    modGlowMat,
    capeNode,
    muzzlePoint,
    ejectionPort,
    muzzleFlashMesh,
    ringMesh,
    primaryStance,
  };

  // Apply crisp, sleek Spider-Verse inverted-hull ink outlines (excluding facial details & FX)
  noOutlineNodes.add(muzzleFlashMesh);
  noOutlineNodes.add(ringMesh);
  applyComicInkOutlines(bodyGroup, 1.044, noOutlineNodes);

  // Pose arms immediately onto the weapon grip so character previews & spawn frames look authentic
  poseCharacterArmsForWeapon(rig, {
    stance: primaryStance,
    aimPitch: 0,
    isAiming: false,
    isSprinting: false,
    recoil: 0,
    reloadFrac: 0,
    meleeSwing: 0,
    runCycle: 0,
  });

  return rig;
}

// Reusable zero-GC scratch vectors/quaternions for the 2-bone analytical arm IK solver
const _ikS = new THREE.Vector3();
const _ikT = new THREE.Vector3();
const _ikDiff = new THREE.Vector3();
const _ikDir = new THREE.Vector3();
const _ikPole = new THREE.Vector3();
const _ikBend = new THREE.Vector3();
const _ikElbow = new THREE.Vector3();
const _ikUpperDir = new THREE.Vector3();
const _ikForeDir = new THREE.Vector3();
const _ikNegY = new THREE.Vector3(0, -1, 0);
const _ikQUpper = new THREE.Quaternion();
const _ikQForeWorld = new THREE.Quaternion();
const _ikQUpperInv = new THREE.Quaternion();
const _ikQForeLocal = new THREE.Quaternion();
const _ikWeaponPos = new THREE.Vector3();
const _ikWeaponQuat = new THREE.Quaternion();
const _ikWeaponEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const _ikLocalGripR = new THREE.Vector3();
const _ikLocalGripL = new THREE.Vector3();

function solveTwoBoneArmInTorsoSpace(
  arm: THREE.Group,
  elbow: THREE.Group,
  targetInTorso: THREE.Vector3,
  poleInTorso: THREE.Vector3
) {
  const L1 = 0.27;
  const L2 = 0.272;
  _ikS.copy(arm.position);
  _ikDiff.subVectors(targetInTorso, _ikS);
  const rawDist = _ikDiff.length();
  if (rawDist < 0.001) return;

  const d = Math.max(0.08, Math.min(L1 + L2 - 0.008, rawDist));
  _ikDir.copy(_ikDiff).multiplyScalar(1 / rawDist);

  // Project pole orthogonal to shoulder->target axis so the elbow bends naturally down/out
  const poleDot = poleInTorso.dot(_ikDir);
  _ikBend.copy(poleInTorso).addScaledVector(_ikDir, -poleDot);
  if (_ikBend.lengthSq() < 0.0001) {
    _ikBend.set(0, -1, 0);
  } else {
    _ikBend.normalize();
  }

  // Law of cosines for exact elbow joint position in torsoGroup local space
  const cosA = Math.max(-1, Math.min(1, (L1 * L1 + d * d - L2 * L2) / (2 * L1 * d)));
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));

  _ikElbow
    .copy(_ikS)
    .addScaledVector(_ikDir, L1 * cosA)
    .addScaledVector(_ikBend, L1 * sinA);

  _ikUpperDir.subVectors(_ikElbow, _ikS).normalize();
  _ikQUpper.setFromUnitVectors(_ikNegY, _ikUpperDir);
  arm.quaternion.copy(_ikQUpper);

  _ikForeDir.subVectors(targetInTorso, _ikElbow).normalize();
  _ikQForeWorld.setFromUnitVectors(_ikNegY, _ikForeDir);
  _ikQUpperInv.copy(_ikQUpper).invert();
  _ikQForeLocal.multiplyQuaternions(_ikQUpperInv, _ikQForeWorld);
  elbow.quaternion.copy(_ikQForeLocal);
}

/**
 * Seats the character's weapon realistically into the shoulder/hands and runs
 * exact 2-bone analytical arm alignment onto the firearm's pistol grip and foregrip.
 */
export function poseCharacterArmsForWeapon(
  rig: CharacterRig,
  opts: {
    stance: WeaponHoldStance;
    aimPitch: number;
    isAiming: boolean;
    isSprinting: boolean;
    recoil: number;
    reloadFrac: number;
    meleeSwing: number;
    runCycle: number;
  }
) {
  const { stance, aimPitch, isAiming, isSprinting, recoil, reloadFrac, meleeSwing, runCycle } = opts;

  // Clamp pitch applied to upper-body weapon aim so limbs never hyperextend
  const clampedPitch = Math.max(-0.85, Math.min(0.82, aimPitch));
  const kickBack = recoil * 0.065;
  const muzzleClimb = recoil * 0.16;

  // Subtle weapon sway while running
  const sprintBlend = isSprinting && !isAiming ? 1 : 0;
  const swayX = Math.sin(runCycle) * (isAiming ? 0.004 : 0.016);
  const swayY = Math.abs(Math.cos(runCycle)) * (isAiming ? 0.004 : 0.014);

  if (stance === 'rifle') {
    // Buttstock tucked firmly into right shoulder pocket; aiming brings optic slightly closer to eye line
    const baseX = isAiming ? 0.115 : 0.155;
    const baseY = isAiming ? 0.435 : 0.39 - sprintBlend * 0.055;
    const baseZ = isAiming ? 0.135 : 0.165 + sprintBlend * 0.03;

    _ikWeaponPos.set(baseX + swayX, baseY - swayY, baseZ - kickBack);
    const pitchRot =
      -clampedPitch - muzzleClimb + (sprintBlend ? 0.34 : isAiming ? -0.02 : 0.05);
    const yawRot = sprintBlend ? -0.58 : isAiming ? -0.06 : -0.14;
    const rollRot = sprintBlend ? 0.18 : 0.0;
    _ikWeaponEuler.set(pitchRot, yawRot, rollRot, 'YXZ');

    // Right hand wraps around the pistol grip; left hand cups the handguard/forend
    _ikLocalGripR.set(0.0, -0.062, 0.135);
    _ikLocalGripL.set(-0.012, -0.018, 0.44);
    if (reloadFrac > 0) {
      // Left support hand drops smoothly toward magazine well during reload
      const magWave = Math.sin(reloadFrac * Math.PI);
      _ikLocalGripL.set(-0.02, -0.14 * magWave - 0.02, 0.31);
      _ikWeaponEuler.z -= magWave * 0.35;
      _ikWeaponEuler.x -= magWave * 0.18;
    }
  } else if (stance === 'pistol') {
    // Classic two-handed Weaver/Isosceles combat pistol hold centered in front of chest
    const baseX = isAiming ? 0.02 : 0.06;
    const baseY = isAiming ? 0.445 : 0.38 - sprintBlend * 0.07;
    const baseZ = isAiming ? 0.36 : 0.32;

    _ikWeaponPos.set(baseX + swayX, baseY - swayY, baseZ - kickBack * 0.8);
    _ikWeaponEuler.set(
      -clampedPitch - muzzleClimb * 1.4 + (sprintBlend ? 0.42 : 0),
      sprintBlend ? -0.25 : 0,
      0,
      'YXZ'
    );
    // Both hands cup the sidearm grip together
    _ikLocalGripR.set(0.018, -0.048, 0.058);
    _ikLocalGripL.set(-0.022, -0.054, 0.055);
    if (reloadFrac > 0) {
      const magWave = Math.sin(reloadFrac * Math.PI);
      _ikLocalGripL.set(-0.06, -0.18 * magWave - 0.05, 0.04);
      _ikWeaponEuler.z -= magWave * 0.3;
    }
  } else if (stance === 'dual') {
    // Dual Glocks held forward in both hands independently
    _ikWeaponPos.set(0.0 + swayX, (isAiming ? 0.43 : 0.38) - swayY, 0.28 - kickBack * 0.7);
    _ikWeaponEuler.set(-clampedPitch - muzzleClimb * 1.2 + (sprintBlend ? 0.32 : 0), 0, 0, 'YXZ');
    _ikLocalGripR.set(0.28, -0.058, 0.125);
    _ikLocalGripL.set(-0.28, -0.058, 0.125);
  } else if (stance === 'bow') {
    // Left arm extended holding the vertical riser; right hand drawing the bowstring back toward cheek
    _ikWeaponPos.set(-0.04 + swayX, 0.42 - swayY, 0.22);
    _ikWeaponEuler.set(-clampedPitch, 0.08, -0.14, 'YXZ');
    _ikLocalGripL.set(0.0, 0.03, 0.34);
    _ikLocalGripR.set(0.06, 0.04, isAiming ? 0.04 : 0.16);
  } else {
    // Katana: two-handed combat guard across torso (swings dynamically during melee slash)
    const slash = meleeSwing > 0 ? Math.sin(meleeSwing * Math.PI) : 0;
    _ikWeaponPos.set(0.08 - slash * 0.22, 0.35 + slash * 0.06, 0.24 + slash * 0.1);
    _ikWeaponEuler.set(0.32 - slash * 0.95, -0.35 + slash * 1.45, -0.45 + slash * 0.65, 'YXZ');
    _ikLocalGripR.set(0.0, 0.0, 0.22);
    _ikLocalGripL.set(0.0, 0.0, 0.04);
  }

  // Apply melee strike lunge twist for non-katana melee button strikes too
  if (meleeSwing > 0 && stance !== 'katana') {
    const slash = Math.sin(meleeSwing * Math.PI);
    _ikWeaponEuler.y += slash * 0.95;
    _ikWeaponEuler.x += slash * 0.25;
    _ikWeaponPos.z += slash * 0.12;
  }

  _ikWeaponQuat.setFromEuler(_ikWeaponEuler);
  rig.weaponGroup.position.copy(_ikWeaponPos);
  rig.weaponGroup.quaternion.copy(_ikWeaponQuat);

  // Transform weapon-local grip anchors into torsoGroup local space
  _ikT.copy(_ikLocalGripR).applyQuaternion(_ikWeaponQuat).add(_ikWeaponPos);
  _ikPole.set(0.38, -0.88, -0.22); // Right elbow tucked naturally down & slightly outward
  solveTwoBoneArmInTorsoSpace(rig.rightArm, rig.rightElbow, _ikT, _ikPole);

  _ikT.copy(_ikLocalGripL).applyQuaternion(_ikWeaponQuat).add(_ikWeaponPos);
  _ikPole.set(-0.28, -0.94, -0.14); // Left elbow tucked under the forend
  solveTwoBoneArmInTorsoSpace(rig.leftArm, rig.leftElbow, _ikT, _ikPole);

  // Subtle cheek-weld head tilt when aiming down sights with a shouldered rifle
  if (stance === 'rifle' && isAiming) {
    rig.headGroup.rotation.z = -0.14;
    rig.headGroup.rotation.x = -clampedPitch * 0.45;
  } else {
    rig.headGroup.rotation.z = 0;
    rig.headGroup.rotation.x = -clampedPitch * 0.35;
  }
}

export type SpecialMoveStyle =
  | 'slam_charge'
  | 'blink_dash'
  | 'turret_drop'
  | 'nova_burst'
  | 'whirlwind_slash'
  | 'orbital_flare'
  | 'totem_plant'
  | 'fan_hammer'
  | 'siphon_burst'
  | 'mine_scatter';

const _smTargetR = new THREE.Vector3();
const _smTargetL = new THREE.Vector3();
const _smPoleR = new THREE.Vector3();
const _smPoleL = new THREE.Vector3();
const _smEuler = new THREE.Euler(0, 0, 0, 'YXZ');

/**
 * Fast, snappy upper-body Special Move animation (0..1 progress) that layers
 * over active movement & stride so the player retains 100% movement freedom.
 */
export function poseCharacterSpecialMove(
  rig: CharacterRig,
  opts: {
    style: SpecialMoveStyle;
    progress: number;
  }
) {
  const t = Math.max(0, Math.min(1, opts.progress));
  // Envelope: crisp 15% windup, peak hold/strike, smooth 30% blend back to combat stance
  const env =
    t < 0.16
      ? t / 0.16
      : t > 0.72
        ? Math.max(0, 1 - (t - 0.72) / 0.28)
        : 1;
  const smoothEnv = env * env * (3 - 2 * env);
  const strike = Math.sin(Math.min(1, Math.max(0, (t - 0.12) / 0.62)) * Math.PI);

  // Surge weapon/armor emissive glow during the special move
  rig.modGlowMat.emissiveIntensity = Math.max(
    rig.modGlowMat.emissiveIntensity,
    3.5 + smoothEnv * 4.5
  );

  // Default torso & weapon offsets (layered cleanly without touching leg stride)
  let torsoX = rig.torsoGroup.rotation.x;
  let torsoY = 0;
  let torsoZ = rig.torsoGroup.rotation.z;
  let weaponOffsetY = 0;
  let weaponOffsetZ = 0;
  let weaponRotX = 0;
  let weaponRotY = 0;
  let weaponRotZ = 0;
  let overrideLeftArm = false;
  let overrideRightArm = false;

  switch (opts.style) {
    case 'slam_charge': {
      // Wind up high then slam fist/shockwave downward
      const windup = t < 0.28 ? Math.sin((t / 0.28) * Math.PI * 0.5) : 0;
      const slam = t >= 0.28 ? Math.sin(Math.min(1, (t - 0.28) / 0.45) * Math.PI) : 0;
      torsoX += -0.26 * windup + 0.52 * slam;
      torsoY += -0.35 * windup + 0.42 * slam;
      weaponRotX -= 0.4 * windup - 0.35 * slam;
      overrideLeftArm = true;
      _smTargetL.set(
        -0.28 + slam * 0.26,
        0.52 + windup * 0.34 - slam * 0.44,
        0.18 + slam * 0.36
      );
      _smPoleL.set(-0.6, -0.3, -0.5);
      break;
    }
    case 'blink_dash': {
      // Low aerodynamic shadow-lunge twist with trailing off-hand
      torsoX += 0.36 * smoothEnv;
      torsoY += -0.68 * smoothEnv;
      torsoZ += 0.22 * smoothEnv;
      weaponRotY -= 0.72 * smoothEnv;
      weaponRotZ += 0.48 * smoothEnv;
      overrideLeftArm = true;
      _smTargetL.set(-0.42, 0.36, -0.26 * smoothEnv + 0.12);
      _smPoleL.set(-0.7, -0.5, -0.4);
      break;
    }
    case 'turret_drop': {
      // Tactical underhand/side toss with left hand while weapon stays ready
      const toss = Math.sin(Math.min(1, t / 0.78) * Math.PI);
      torsoX += 0.22 * toss;
      torsoY += 0.38 * toss;
      weaponRotY -= 0.28 * toss;
      overrideLeftArm = true;
      const arcZ = -0.15 + Math.min(1, t * 1.9) * 0.72;
      _smTargetL.set(-0.34 + toss * 0.16, 0.28 + toss * 0.18, arcZ);
      _smPoleL.set(-0.65, -0.7, -0.2);
      break;
    }
    case 'nova_burst': {
      // Cross-chest gather -> explosive double-arm outward shockwave spread
      const gather = t < 0.26 ? t / 0.26 : Math.max(0, 1 - (t - 0.26) / 0.18);
      const burst = t >= 0.24 ? Math.sin(Math.min(1, (t - 0.24) / 0.56) * Math.PI) : 0;
      torsoX += 0.24 * gather - 0.34 * burst;
      rig.headGroup.rotation.x -= 0.28 * burst;
      weaponOffsetY += 0.14 * burst;
      weaponRotX -= 0.45 * burst;
      overrideLeftArm = true;
      _smTargetL.set(-0.14 * gather - 0.58 * burst, 0.42 + 0.14 * burst, 0.34 * gather + 0.12 * burst);
      _smPoleL.set(-0.85, -0.45, -0.25);
      break;
    }
    case 'whirlwind_slash': {
      // Fast 360-degree torso & weapon slash spin while legs keep full movement
      const spin = t < 0.78 ? (t / 0.78) * Math.PI * 2 : Math.PI * 2;
      torsoY += spin;
      torsoX += 0.18 * smoothEnv;
      weaponOffsetZ += 0.14 * smoothEnv;
      weaponRotY += 0.85 * smoothEnv;
      weaponRotZ -= 0.55 * smoothEnv;
      break;
    }
    case 'orbital_flare': {
      // Left hand snaps straight overhead launching target designator/flare
      torsoX -= 0.22 * strike;
      torsoY += 0.32 * strike;
      rig.headGroup.rotation.x -= 0.32 * strike;
      weaponOffsetY -= 0.08 * strike;
      weaponRotX += 0.22 * strike;
      overrideLeftArm = true;
      _smTargetL.set(-0.24, 0.56 + 0.46 * strike, 0.18);
      _smPoleL.set(-0.6, 0.2, -0.6);
      break;
    }
    case 'totem_plant': {
      // Punch downward into the earth sending out a restorative/aegis wave
      const plant = Math.sin(Math.min(1, t / 0.82) * Math.PI);
      torsoX += 0.38 * plant;
      weaponOffsetY -= 0.1 * plant;
      weaponRotX += 0.32 * plant;
      overrideLeftArm = true;
      _smTargetL.set(-0.14, 0.42 - 0.42 * plant, 0.38);
      _smPoleL.set(-0.7, -0.2, -0.4);
      break;
    }
    case 'fan_hammer': {
      // Gunslinger rapid fanning across the receiver with crisp recoil flicker
      const flick = Math.sin(t * Math.PI * 6) * smoothEnv;
      torsoY -= 0.28 * smoothEnv;
      weaponRotX -= 0.22 * smoothEnv + Math.abs(flick) * 0.18;
      weaponOffsetZ -= 0.05 * Math.abs(flick);
      overrideLeftArm = true;
      _smTargetL.set(-0.04 + flick * 0.18, 0.44 + flick * 0.08, 0.36);
      _smPoleL.set(-0.55, -0.75, -0.1);
      break;
    }
    case 'siphon_burst': {
      // Left palm thrusts straight forward then pulls energy inward to chest
      const reach = t < 0.48 ? Math.sin((t / 0.48) * Math.PI * 0.5) : Math.max(0, 1 - (t - 0.48) / 0.52);
      const pull = t >= 0.42 ? Math.sin(Math.min(1, (t - 0.42) / 0.46) * Math.PI) : 0;
      torsoX += 0.16 * reach - 0.22 * pull;
      torsoY += 0.42 * reach - 0.22 * pull;
      weaponRotY -= 0.36 * reach;
      overrideLeftArm = true;
      _smTargetL.set(-0.18 - 0.08 * reach, 0.46, 0.2 + 0.42 * reach - 0.18 * pull);
      _smPoleL.set(-0.65, -0.65, -0.25);
      break;
    }
    case 'mine_scatter': {
      // Sweeping left-arm arc scattering charges left-to-right across the lane
      const sweep = Math.sin(t * Math.PI * 2) * smoothEnv;
      torsoY += sweep * 0.48;
      torsoX += 0.16 * smoothEnv;
      overrideLeftArm = true;
      _smTargetL.set(-0.22 + sweep * 0.34, 0.36 + 0.08 * smoothEnv, 0.34 + 0.22 * smoothEnv);
      _smPoleL.set(-0.6, -0.65, -0.25);
      break;
    }
  }

  rig.torsoGroup.rotation.set(torsoX, torsoY, torsoZ);

  if (weaponOffsetY !== 0 || weaponOffsetZ !== 0 || weaponRotX !== 0 || weaponRotY !== 0 || weaponRotZ !== 0) {
    rig.weaponGroup.position.y += weaponOffsetY;
    rig.weaponGroup.position.z += weaponOffsetZ;
    _smEuler.setFromQuaternion(rig.weaponGroup.quaternion, 'YXZ');
    _smEuler.x += weaponRotX;
    _smEuler.y += weaponRotY;
    _smEuler.z += weaponRotZ;
    rig.weaponGroup.quaternion.setFromEuler(_smEuler);
  }

  if (overrideLeftArm) {
    solveTwoBoneArmInTorsoSpace(rig.leftArm, rig.leftElbow, _smTargetL, _smPoleL);
  }
  if (overrideRightArm) {
    solveTwoBoneArmInTorsoSpace(rig.rightArm, rig.rightElbow, _smTargetR, _smPoleR);
  }
}

export type ZombieKind = 'shambler' | 'runner' | 'brute' | 'spitter' | 'boss';

function buildButcherCleaver(goreMat: THREE.Material): THREE.Group {
  const cleaver = new THREE.Group();
  const rustIronMat = new THREE.MeshStandardMaterial({
    color: '#3a312e',
    roughness: 0.62,
    metalness: 0.82,
  });

  const bladeShape = new THREE.Shape();
  bladeShape.moveTo(0, 0);
  bladeShape.lineTo(0.26, 0.04);
  bladeShape.lineTo(0.32, 0.72);
  bladeShape.lineTo(0.18, 0.96);
  bladeShape.lineTo(0.02, 0.88);
  bladeShape.lineTo(0.05, 0.52);
  bladeShape.lineTo(-0.02, 0.35);
  bladeShape.closePath();

  const bladeGeo = new THREE.ExtrudeGeometry(bladeShape, {
    depth: 0.036,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.012,
    bevelSegments: 2,
  });
  bladeGeo.translate(-0.1, 0, -0.018);

  const blade = new THREE.Mesh(bladeGeo, rustIronMat);
  blade.rotation.x = Math.PI / 2;
  blade.castShadow = true;

  const bloodEdge = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.03, 0.65), goreMat);
  bloodEdge.position.set(0.14, 0, 0.52);

  const handle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.035, 0.042, 0.34, 8),
    new THREE.MeshStandardMaterial({ color: '#1c1917', roughness: 0.92 })
  );
  handle.rotation.x = Math.PI / 2;
  handle.position.z = -0.08;

  cleaver.add(blade, bloodEdge, handle);
  return cleaver;
}

function buildEntrailLoop(
  p0: THREE.Vector3,
  p1: THREE.Vector3,
  p2: THREE.Vector3,
  radius: number,
  mat: THREE.Material
): THREE.Mesh {
  const curve = new THREE.CatmullRomCurve3([p0, p1, p2]);
  return new THREE.Mesh(new THREE.TubeGeometry(curve, 10, radius, 7, false), mat);
}

function buildScreamingBioHead(
  fleshMat: THREE.Material,
  boneMat: THREE.Material,
  goreMat: THREE.Material,
  eyeMat: THREE.Material,
  scale = 1.0
): { head: THREE.Group; jaw: THREE.Group } {
  const head = new THREE.Group();
  head.scale.setScalar(scale);

  const skullGeo = createSculptedLathe(
    [
      [0.03, -0.14],
      [0.08, -0.1],
      [0.12, -0.02],
      [0.145, 0.06],
      [0.132, 0.13],
      [0.08, 0.175],
      [0.0, 0.185],
    ],
    14
  );
  const cranium = new THREE.Mesh(skullGeo, fleshMat);
  cranium.scale.set(0.84, 1.05, 1.12);
  cranium.castShadow = true;
  head.add(cranium);

  // Exposed bone zygomatic arches & scarred brow
  const brow = new THREE.Mesh(
    new THREE.TorusGeometry(0.115, 0.024, 6, 12, Math.PI * 0.82),
    boneMat
  );
  brow.rotation.x = Math.PI * 0.46;
  brow.position.set(0, 0.085, 0.045);
  head.add(brow);

  const socketMat = new THREE.MeshStandardMaterial({ color: '#040203', roughness: 0.98 });
  const socketGeo = new THREE.SphereGeometry(0.048, 9, 8);
  const sockL = new THREE.Mesh(socketGeo, socketMat);
  sockL.scale.set(1.05, 0.82, 0.55);
  sockL.position.set(-0.056, 0.036, 0.132);
  const sockR = new THREE.Mesh(socketGeo, socketMat);
  sockR.scale.set(1.18, 0.92, 0.55);
  sockR.position.set(0.058, 0.028, 0.132);
  head.add(sockL, sockR);

  const eyeGeo = new THREE.SphereGeometry(0.017, 8, 8);
  const eyeL = new THREE.Mesh(eyeGeo, eyeMat);
  eyeL.position.set(-0.056, 0.036, 0.156);
  const eyeR = new THREE.Mesh(eyeGeo, eyeMat);
  eyeR.position.set(0.058, 0.028, 0.156);
  head.add(eyeL, eyeR);

  // Split gaping oral cavity with stretched raw muscle cheeks
  const mouthVoid = new THREE.Mesh(new THREE.SphereGeometry(0.078, 10, 8), socketMat);
  mouthVoid.scale.set(1.08, 1.05, 0.65);
  mouthVoid.position.set(0, -0.072, 0.11);
  head.add(mouthVoid);

  for (const sx of [-1, 1]) {
    const cheekSinew = buildEntrailLoop(
      new THREE.Vector3(sx * 0.082, -0.02, 0.1),
      new THREE.Vector3(sx * 0.096, -0.075, 0.125),
      new THREE.Vector3(sx * 0.068, -0.135, 0.095),
      0.015,
      goreMat
    );
    head.add(cheekSinew);
  }

  const toothGeo = new THREE.ConeGeometry(0.013, 0.052, 4);
  for (let t = -3; t <= 3; t++) {
    const tooth = new THREE.Mesh(toothGeo, boneMat);
    tooth.rotation.x = Math.PI;
    tooth.position.set(t * 0.018, -0.035, 0.148 - Math.abs(t) * 0.007);
    head.add(tooth);
  }

  // Split Hinged Lower Mandible (opens wide like a Resident Evil Las Plagas/amalgamation beast)
  const jaw = new THREE.Group();
  jaw.position.set(0, -0.082, 0.05);
  const mandible = new THREE.Mesh(
    new THREE.TorusGeometry(0.078, 0.024, 7, 12, Math.PI),
    boneMat
  );
  mandible.rotation.x = Math.PI * 0.55;
  mandible.position.set(0, -0.055, 0.035);
  jaw.add(mandible);
  for (let t = -2; t <= 2; t++) {
    const lt = new THREE.Mesh(toothGeo, boneMat);
    lt.position.set(t * 0.02, -0.018, 0.1 - Math.abs(t) * 0.005);
    jaw.add(lt);
  }
  head.add(jaw);

  return { head, jaw };
}

function buildBioClawArm(
  fleshMat: THREE.Material,
  sinewMat: THREE.Material,
  boneMat: THREE.Material,
  goreMat: THREE.Material,
  clawTipMat: THREE.Material,
  armLenScale = 1.0,
  swollenShoulder = false
): THREE.Group {
  const arm = new THREE.Group();

  const shoulder = new THREE.Mesh(
    new THREE.IcosahedronGeometry(swollenShoulder ? 0.145 : 0.088, 1),
    fleshMat
  );
  arm.add(shoulder);

  const upperGeo = createSculptedLathe(
    [
      [0.036, 0],
      [0.052, 0.14 * armLenScale],
      [0.064, 0.28 * armLenScale],
      [0.044, 0.34 * armLenScale],
    ],
    9
  );
  const upper = new THREE.Mesh(upperGeo, fleshMat);
  upper.rotation.x = Math.PI / 2.2;
  upper.position.set(0, -0.02, 0.02);
  arm.add(upper);

  const elbowSpike = new THREE.Mesh(new THREE.ConeGeometry(0.026, 0.14, 5), boneMat);
  elbowSpike.rotation.x = -Math.PI * 0.65;
  elbowSpike.position.set(0, -0.04, 0.34 * armLenScale);
  arm.add(elbowSpike);

  const foreGeo = createSculptedLathe(
    [
      [0.03, 0],
      [0.048, 0.16 * armLenScale],
      [0.038, 0.34 * armLenScale],
    ],
    9
  );
  const forearm = new THREE.Mesh(foreGeo, sinewMat);
  forearm.rotation.x = Math.PI / 1.85;
  forearm.position.set(0, -0.06, 0.33 * armLenScale);
  arm.add(forearm);

  const bloodHand = new THREE.Mesh(new THREE.IcosahedronGeometry(0.056, 1), goreMat);
  bloodHand.position.set(0, -0.07, 0.66 * armLenScale);
  arm.add(bloodHand);

  const clawGeo = new THREE.ConeGeometry(0.017, 0.28, 4);
  clawGeo.rotateX(Math.PI / 2);
  for (let c = -1; c <= 1; c++) {
    const claw = new THREE.Mesh(clawGeo, c === 0 ? clawTipMat : goreMat);
    claw.position.set(c * 0.032, -0.07, 0.79 * armLenScale);
    claw.rotation.y = c * 0.16;
    arm.add(claw);
  }
  return arm;
}

export function buildZombieRig(
  kind: ZombieKind,
  shadowTex: THREE.Texture,
  fleshMaps?: DetailMapSet
): ZombieRig {
  const root = new THREE.Group();
  const torso = new THREE.Group();
  root.add(torso);

  let skinColor = '#3f4139';
  let ragColor = '#161515';
  let eyeColor = '#ff1a35';
  let goreColor = '#560708';
  let scale = 1.04;

  if (kind === 'runner') {
    skinColor = '#61191a'; // flayed raw muscle stalker
    ragColor = '#1a0c0d';
    eyeColor = '#ff0a2a';
    scale = 1.0;
  } else if (kind === 'brute') {
    skinColor = '#31322c';
    ragColor = '#1b1815';
    eyeColor = '#f97316';
    scale = 1.66;
  } else if (kind === 'spitter') {
    skinColor = '#25352b';
    ragColor = '#101a14';
    eyeColor = '#4ade80';
    scale = 1.15;
  } else if (kind === 'boss') {
    skinColor = '#261118';
    ragColor = '#0b080c';
    eyeColor = '#ff083c';
    scale = 2.28;
  }

  torso.scale.setScalar(scale);

  const fleshScatterColor =
    kind === 'spitter'
      ? '#22c55e'
      : kind === 'runner' || kind === 'boss'
        ? '#e11d48'
        : '#9b1c1c';

  // Wet, slimy, mucus-coated bio-horror hide (glossy clearcoat over bumpy scarred flesh!)
  const slimeTint =
    kind === 'spitter'
      ? '#65a30d'
      : kind === 'runner' || kind === 'boss'
        ? '#7f1d1d'
        : '#4d5d2b';

  const bodyMat = applySkinSubsurfaceScattering(
    new THREE.MeshPhysicalMaterial({
      color: skinColor,
      roughness: 0.24,
      metalness: 0.04,
      clearcoat: 1.0,
      clearcoatRoughness: 0.07,
      sheen: 0.42,
      sheenRoughness: 0.28,
      sheenColor: new THREE.Color(slimeTint),
      normalMap: fleshMaps?.normalMap ?? null,
      normalScale: new THREE.Vector2(1.95, 1.95),
      roughnessMap: fleshMaps?.roughnessMap ?? null,
    }),
    {
      scatterColor: fleshScatterColor,
      power: kind === 'runner' ? 0.85 : 0.62,
      wrap: 0.48,
      distortion: 0.36,
      cacheKey: 'zombie_slime_hide_sss_v3',
    }
  );
  const sinewMat = applySkinSubsurfaceScattering(
    new THREE.MeshPhysicalMaterial({
      color: '#5a1013',
      roughness: 0.16,
      metalness: 0.06,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      normalMap: fleshMaps?.normalMap ?? null,
      normalScale: new THREE.Vector2(1.6, 1.6),
    }),
    {
      scatterColor: '#ef4444',
      power: 0.94,
      wrap: 0.54,
      distortion: 0.42,
      cacheKey: 'zombie_sinew_sss_v3',
    }
  );
  // Translucent glistening mucus/slime gel for hanging drool threads, shoulder ooze & wet blisters
  const slimeMat = new THREE.MeshPhysicalMaterial({
    color: kind === 'spitter' ? '#84cc16' : kind === 'runner' ? '#991b1b' : '#6b7c32',
    emissive: kind === 'spitter' ? '#365314' : '#2a120c',
    emissiveIntensity: kind === 'spitter' ? 0.6 : 0.22,
    roughness: 0.05,
    metalness: 0.02,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
    transparent: true,
    opacity: 0.78,
  });
  const ragMat = new THREE.MeshStandardMaterial({
    color: ragColor,
    roughness: 0.78,
    metalness: 0.04,
    normalMap: fleshMaps?.normalMap ?? null,
    normalScale: new THREE.Vector2(0.7, 0.7),
  });
  const boneMat = new THREE.MeshStandardMaterial({
    color: '#c2b69e',
    roughness: 0.52,
    metalness: 0.04,
  });
  const goreMat = applySkinSubsurfaceScattering(
    new THREE.MeshPhysicalMaterial({
      color: goreColor,
      roughness: 0.1,
      metalness: 0.06,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
    }),
    {
      scatterColor: '#dc2626',
      power: 0.88,
      wrap: 0.52,
      distortion: 0.4,
      cacheKey: 'zombie_gore_sss_v3',
    }
  );
  const eyeMat = new THREE.MeshStandardMaterial({
    color: eyeColor,
    emissive: eyeColor,
    emissiveIntensity: 3.4,
    roughness: 0.12,
  });
  const weakspotMat = new THREE.MeshStandardMaterial({
    color: kind === 'spitter' ? '#a3e635' : '#fb7185',
    emissive: kind === 'spitter' ? '#4ade80' : '#e11d48',
    emissiveIntensity: 2.1,
    roughness: 0.14,
  });

  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(1.55 * scale, 1.55 * scale),
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.72,
    })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.02;
  root.add(shadow);

  if (kind === 'boss') {
    const bossRing = new THREE.Mesh(
      new THREE.RingGeometry(1.22, 1.48, 32),
      new THREE.MeshBasicMaterial({
        color: '#e11d48',
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.75,
        depthWrite: false,
      })
    );
    bossRing.rotation.x = -Math.PI / 2;
    bossRing.position.y = 0.03;
    root.add(bossRing);
  }

  // Sculpted emaciated/sinewy digitigrade-bent monster legs WITH articulated knee pivots
  const legUpperGeo = createSculptedLathe(
    [
      [0.048, -0.38],
      [0.068, -0.22],
      [0.082, -0.05],
      [0.065, 0.02],
    ],
    10
  );
  const legLowerGeo = createSculptedLathe(
    [
      [0.032, -0.4],
      [0.046, -0.24],
      [0.056, -0.06],
      [0.045, 0.0],
    ],
    10
  );

  const buildZombieLeg = (xPos: number, crooked: number) => {
    const leg = new THREE.Group();
    leg.position.set(xPos, 0.78, 0);
    const thigh = new THREE.Mesh(legUpperGeo, kind === 'runner' ? sinewMat : ragMat);
    thigh.rotation.z = crooked * 0.1;
    thigh.rotation.x = -0.14;
    thigh.castShadow = true;

    const kneePivot = new THREE.Group();
    kneePivot.position.set(0, -0.37, 0.04);
    leg.add(thigh, kneePivot);

    const kneeBone = new THREE.Mesh(new THREE.IcosahedronGeometry(0.064, 1), boneMat);
    const shin = new THREE.Mesh(legLowerGeo, kind === 'runner' ? sinewMat : bodyMat);
    shin.rotation.x = 0.14;
    shin.castShadow = true;

    const clawFoot = new THREE.Mesh(new THREE.ConeGeometry(0.034, 0.18, 5), boneMat);
    clawFoot.rotation.x = Math.PI / 2;
    clawFoot.position.set(0, -0.38, 0.07);
    kneePivot.add(kneeBone, shin, clawFoot);
    return { leg, kneePivot };
  };

  const leftLegBuilt = buildZombieLeg(-0.145, 1);
  const rightLegBuilt = buildZombieLeg(0.145, -1);
  const leftLeg = leftLegBuilt.leg;
  const leftKnee = leftLegBuilt.kneePivot;
  const rightLeg = rightLegBuilt.leg;
  const rightKnee = rightLegBuilt.kneePivot;
  torso.add(leftLeg, rightLeg);

  // Hunched Sculpted Ribcage & Visceral Bio-Horror Thorax
  const chestGroup = new THREE.Group();
  chestGroup.position.set(0, 1.12, 0.08);
  chestGroup.rotation.x = kind === 'runner' ? 0.56 : kind === 'boss' ? 0.24 : 0.34;
  chestGroup.rotation.z = kind === 'shambler' ? 0.12 : 0;
  torso.add(chestGroup);

  const thoraxGeo = createSculptedLathe(
    [
      [0.095, -0.34],
      [0.128, -0.18],
      [0.195, -0.02],
      [0.245, 0.14],
      [0.228, 0.26],
      [0.145, 0.34],
      [0.08, 0.38],
    ],
    14
  );
  const upperThorax = new THREE.Mesh(thoraxGeo, kind === 'runner' ? sinewMat : bodyMat);
  upperThorax.scale.set(
    kind === 'spitter' ? 1.32 : 1.12,
    1.04,
    kind === 'spitter' ? 1.15 : 0.8
  );
  upperThorax.castShadow = true;
  chestGroup.add(upperThorax);

  // Torn rag shroud clinging asymmetrically to lower waist
  const waistRag = new THREE.Mesh(
    new THREE.CylinderGeometry(0.145, 0.195, 0.32, 10, 1, true),
    ragMat
  );
  waistRag.material.side = THREE.DoubleSide;
  waistRag.position.y = -0.24;
  chestGroup.add(waistRag);

  // Split visceral chest cavity + pulsing weakspot organ
  const cavityVoid = new THREE.Mesh(new THREE.IcosahedronGeometry(0.135, 1), goreMat);
  cavityVoid.scale.set(1.0, 1.32, 0.55);
  cavityVoid.position.set(0, 0.1, 0.14);
  chestGroup.add(cavityVoid);

  const heartMesh = new THREE.Mesh(
    new THREE.IcosahedronGeometry(kind === 'boss' ? 0.135 : 0.088, 1),
    weakspotMat
  );
  heartMesh.position.set(0.01, 0.11, 0.185);
  chestGroup.add(heartMesh);

  // Jagged exposed ribs bursting out of chest
  for (let r = 0; r < 4; r++) {
    for (const side of [-1, 1]) {
      const rib = new THREE.Mesh(
        new THREE.TorusGeometry(0.175 - r * 0.016, 0.018, 6, 10, Math.PI * 0.58),
        boneMat
      );
      rib.rotation.x = Math.PI / 2;
      rib.rotation.z = side > 0 ? -0.35 : Math.PI + 0.35;
      rib.position.set(side * 0.032, 0.22 - r * 0.088, 0.03);
      chestGroup.add(rib);
    }
  }

  // Wet arterial tendrils spilling from lacerated abdomen
  const entrail1 = buildEntrailLoop(
    new THREE.Vector3(-0.06, -0.04, 0.14),
    new THREE.Vector3(-0.1, -0.26, 0.22),
    new THREE.Vector3(0.02, -0.14, 0.15),
    0.024,
    goreMat
  );
  const entrail2 = buildEntrailLoop(
    new THREE.Vector3(0.04, -0.06, 0.13),
    new THREE.Vector3(0.12, -0.29, 0.19),
    new THREE.Vector3(0.06, -0.18, 0.12),
    0.02,
    sinewMat
  );
  chestGroup.add(entrail1, entrail2);

  // Protruding serrated dorsal spine spikes
  const spineGeo = new THREE.ConeGeometry(0.038, 0.22, 5);
  for (let s = 0; s < 5; s++) {
    const vert = new THREE.Mesh(spineGeo, boneMat);
    vert.position.set(0, 0.28 - s * 0.115, -0.18);
    vert.rotation.x = -Math.PI * 0.42;
    chestGroup.add(vert);
  }

  // Dedicated anchor group for Resident Evil-style Biomorphic Fusion grafts!
  const graftGroup = new THREE.Group();
  chestGroup.add(graftGroup);

  // Deformed Nightmare Skull with Split Mandible
  const builtHead = buildScreamingBioHead(
    kind === 'runner' ? sinewMat : bodyMat,
    boneMat,
    goreMat,
    eyeMat,
    1.0
  );
  const headGroup = builtHead.head;
  const jawNode = builtHead.jaw;
  headGroup.position.set(0, 1.54, 0.26);
  headGroup.rotation.z = kind === 'shambler' ? -0.3 : 0.08;
  torso.add(headGroup);

  // Gaunt Predator Arms & Jagged Bone/Gore Claws
  const armReach = kind === 'runner' ? 1.24 : 1.04;
  const leftArm = buildBioClawArm(
    kind === 'runner' ? sinewMat : bodyMat,
    sinewMat,
    boneMat,
    goreMat,
    kind === 'boss' ? eyeMat : boneMat,
    armReach,
    kind === 'brute'
  );
  leftArm.position.set(-0.29, 1.28, 0.13);
  leftArm.rotation.x = -0.2;

  const rightArm = buildBioClawArm(
    kind === 'runner' ? sinewMat : bodyMat,
    sinewMat,
    boneMat,
    goreMat,
    kind === 'boss' ? eyeMat : boneMat,
    armReach,
    false
  );
  rightArm.position.set(0.29, 1.28, 0.13);
  rightArm.rotation.x = 0.12;
  torso.add(leftArm, rightArm);

  const tendrils: THREE.Object3D[] = [];
  const extraLimbs: THREE.Object3D[] = [];
  const extraHeads: THREE.Object3D[] = [];
  const extraWeakspots: THREE.Mesh[] = [];

  if (kind === 'shambler') {
    // Impaled rusty rebar + mutated flesh-tendril growth on shoulder
    const pipe = new THREE.Mesh(
      new THREE.CylinderGeometry(0.022, 0.022, 0.78, 8),
      new THREE.MeshStandardMaterial({ color: '#542a16', metalness: 0.78, roughness: 0.55 })
    );
    pipe.rotation.set(0.35, 0, 0.85);
    pipe.position.set(-0.18, 0.2, 0.02);
    const knot = new THREE.Mesh(new THREE.IcosahedronGeometry(0.11, 1), goreMat);
    knot.position.set(0.2, 0.22, -0.06);
    chestGroup.add(pipe, knot);
  } else if (kind === 'spitter') {
    const sacMat = applySkinSubsurfaceScattering(
      new THREE.MeshPhysicalMaterial({
        color: '#4ade80',
        emissive: '#22c55e',
        emissiveIntensity: 1.75,
        roughness: 0.14,
        clearcoat: 0.9,
      }),
      {
        scatterColor: '#86efac',
        power: 1.15,
        wrap: 0.65,
        distortion: 0.5,
        cacheKey: 'spitter_sac_sss_v2',
      }
    );
    const sacOffsets = [
      [0.11, 1.15, -0.18, 0.22],
      [-0.16, 1.32, -0.12, 0.16],
      [0.19, 1.35, -0.06, 0.13],
      [-0.08, 1.0, -0.22, 0.17],
      [0.05, 1.44, 0.04, 0.1],
      [-0.2, 1.12, 0.06, 0.12],
    ];
    for (const [sx, sy, sz, sr] of sacOffsets) {
      const sac = new THREE.Mesh(new THREE.IcosahedronGeometry(sr, 2), sacMat);
      sac.position.set(sx, sy, sz);
      torso.add(sac);
    }
  } else if (kind === 'brute') {
    const hood = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.2, 0.34, 10), ragMat);
    hood.position.set(0, 0.03, 0);
    headGroup.add(hood);

    const tumor = new THREE.Mesh(new THREE.IcosahedronGeometry(0.25, 1), goreMat);
    tumor.position.set(-0.28, 1.38, 0.04);
    const rebar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.026, 0.026, 0.96, 8),
      new THREE.MeshStandardMaterial({ color: '#6b3112', metalness: 0.85, roughness: 0.42 })
    );
    rebar.rotation.z = 0.72;
    rebar.position.set(0, 1.14, 0.05);
    torso.add(tumor, rebar);

    const cleaver = buildButcherCleaver(goreMat);
    cleaver.position.set(0, -0.07, 0.64);
    rightArm.add(cleaver);
  } else if (kind === 'boss') {
    const hornGeo = new THREE.ConeGeometry(0.062, 0.56, 7);
    for (let h = -2; h <= 2; h++) {
      if (h === 0) continue;
      const horn = new THREE.Mesh(hornGeo, boneMat);
      horn.position.set(h * 0.082, 0.25, -0.02);
      horn.rotation.z = -h * 0.28;
      horn.rotation.x = -0.18;
      headGroup.add(horn);
    }

    const scytheGeo = new THREE.ConeGeometry(0.072, 0.88, 5);
    scytheGeo.rotateX(Math.PI / 2);
    const sL = new THREE.Mesh(scytheGeo, goreMat);
    sL.position.set(0, -0.07, 0.98);
    leftArm.add(sL);
    const sR = new THREE.Mesh(scytheGeo, goreMat);
    sR.position.set(0, -0.07, 0.98);
    rightArm.add(sR);

    const tendrilOffsets = [
      [-0.18, 0.25, -0.18, -0.65, 0.4],
      [0.18, 0.25, -0.18, 0.65, 0.4],
      [-0.22, 0.05, -0.16, -0.95, 0.25],
      [0.22, 0.05, -0.16, 0.95, 0.25],
    ];
    for (const [tx, ty, tz, rz, rx] of tendrilOffsets) {
      const tGroup = new THREE.Group();
      tGroup.position.set(tx, ty, tz);
      tGroup.rotation.set(rx, 0, rz);
      const seg1 = new THREE.Mesh(new THREE.CapsuleGeometry(0.04, 0.48, 5, 8), sinewMat);
      seg1.position.y = 0.26;
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.046, 0.46, 5), boneMat);
      tip.position.set(0, 0.68, 0.14);
      tip.rotation.x = 0.55;
      tGroup.add(seg1, tip);
      chestGroup.add(tGroup);
      tendrils.push(tGroup);
    }
  }

  // Animated glistening slime drips, jaw drool strands, and translucent mucus blisters!
  const slimeDrips: THREE.Object3D[] = [];
  const dripGeo = new THREE.ConeGeometry(0.016, 0.28, 6);
  dripGeo.rotateX(Math.PI);
  dripGeo.translate(0, -0.14, 0);
  const beadGeo = new THREE.SphereGeometry(0.022, 6, 6);

  const addSlimeDrip = (parent: THREE.Object3D, x: number, y: number, z: number, lenScale = 1.0) => {
    const dGroup = new THREE.Group();
    dGroup.position.set(x, y, z);
    const strand = new THREE.Mesh(dripGeo, slimeMat);
    strand.scale.set(1, lenScale, 1);
    const bead = new THREE.Mesh(beadGeo, slimeMat);
    bead.position.y = -0.27 * lenScale;
    dGroup.add(strand, bead);
    dGroup.userData.phase = Math.random() * Math.PI * 2;
    dGroup.userData.baseScaleY = lenScale;
    parent.add(dGroup);
    slimeDrips.push(dGroup);
  };

  // Dripping jaw saliva/mucus threads
  addSlimeDrip(jawNode, -0.036, -0.02, 0.095, 0.85);
  addSlimeDrip(jawNode, 0.032, -0.02, 0.09, 1.05);
  // Oozing ribcage & shoulder mucus tendrils
  addSlimeDrip(chestGroup, -0.15, 0.08, 0.14, 1.15);
  addSlimeDrip(chestGroup, 0.16, 0.04, 0.12, 1.25);
  addSlimeDrip(chestGroup, 0.0, -0.18, 0.16, 1.35);
  // Wet glistening slime strands hanging from predator claws
  addSlimeDrip(leftArm, 0, -0.08, 0.56 * armReach, 0.95);
  addSlimeDrip(rightArm, 0, -0.08, 0.56 * armReach, 1.05);

  // Glossy swollen slime blisters clinging to shoulders & spine
  const blisterOffsets: [number, number, number, number][] = [
    [-0.19, 0.25, 0.06, 0.072],
    [0.2, 0.22, -0.04, 0.065],
    [0.08, 0.15, -0.14, 0.082],
    [-0.1, -0.05, -0.13, 0.068],
  ];
  for (const [bx, by, bz, br] of blisterOffsets) {
    const blister = new THREE.Mesh(new THREE.SphereGeometry(br, 8, 6), slimeMat);
    blister.scale.set(1.15, 0.85, 0.95);
    blister.position.set(bx, by, bz);
    chestGroup.add(blister);
  }

  // Apply sleek Spider-Verse comic ink silhouettes to monster anatomy & claws
  applyComicInkOutlines(torso, 1.054, new Set<THREE.Object3D>(slimeDrips));

  return {
    root,
    torso,
    chestGroup,
    graftGroup,
    headGroup,
    jawNode,
    leftLeg,
    leftKnee,
    rightLeg,
    rightKnee,
    leftArm,
    rightArm,
    heartMesh,
    tendrils,
    slimeDrips,
    extraLimbs,
    extraHeads,
    extraWeakspots,
    bodyMat,
    sinewMat,
    goreMat,
    slimeMat,
    boneMat,
    eyeMat,
    weakspotMat,
  };
}

/**
 * Resident Evil-style Biomorphic Amalgamation grafting:
 * Physically fuses an absorbed monster's screaming skull, thrashing clawed limbs,
 * glowing tumorous weakspot, and binding crimson flesh tendrils onto the host monster!
 */
export function graftFusedMonsterLimb(rig: ZombieRig, fusionCount: number): void {
  const stage = Math.max(0, fusionCount - 2);
  const side = stage % 2 === 0 ? 1 : -1;

  // 1. Tumorous fusion flesh mass knotting the absorbed body into the host shoulder/back
  const massPos = new THREE.Vector3(
    side * (0.24 + (stage > 1 ? 0.06 : 0)),
    0.22 + (stage === 2 ? 0.16 : 0),
    stage === 2 ? -0.12 : 0.04
  );
  const tumorMass = new THREE.Mesh(new THREE.IcosahedronGeometry(0.21, 1), rig.sinewMat);
  tumorMass.scale.set(1.15, 1.0, 0.92);
  tumorMass.position.copy(massPos);
  tumorMass.castShadow = true;
  rig.graftGroup.add(tumorMass);

  // 2. Absorbed screaming bio-head erupting asymmetrically from the grafted shoulder/torso
  const { head: graftedHead, jaw: graftedJaw } = buildScreamingBioHead(
    rig.bodyMat,
    rig.boneMat,
    rig.goreMat,
    rig.eyeMat,
    0.84
  );
  graftedHead.position.set(massPos.x + side * 0.14, massPos.y + 0.18, massPos.z + 0.14);
  graftedHead.rotation.set(-0.18 + stage * 0.08, side * 0.45, -side * 0.34);
  graftedHead.userData.jawNode = graftedJaw;
  graftedHead.userData.baseRotZ = graftedHead.rotation.z;
  graftedHead.userData.baseRotY = graftedHead.rotation.y;
  rig.graftGroup.add(graftedHead);
  rig.extraHeads.push(graftedHead);

  // 3. Extra thrashing predator arm + dorsal bone-tendril limb erupting from the fusion socket
  const extraArm = buildBioClawArm(
    rig.sinewMat,
    rig.goreMat,
    rig.boneMat,
    rig.goreMat,
    rig.boneMat,
    1.12,
    true
  );
  extraArm.position.set(massPos.x + side * 0.14, massPos.y + 0.04, massPos.z + 0.06);
  extraArm.rotation.set(-0.48, side * 0.38, -side * 0.32);
  extraArm.userData.baseRotX = extraArm.rotation.x;
  extraArm.userData.baseRotZ = extraArm.rotation.z;
  extraArm.userData.side = side;
  rig.graftGroup.add(extraArm);
  rig.extraLimbs.push(extraArm);

  // Secondary lower grabbing arm or spinal whip
  const whipArm = new THREE.Group();
  whipArm.position.set(massPos.x + side * 0.08, massPos.y - 0.14, massPos.z - 0.08);
  whipArm.rotation.set(0.32, side * 0.6, -side * 0.78);
  const whipSeg = new THREE.Mesh(new THREE.CapsuleGeometry(0.036, 0.52, 5, 8), rig.goreMat);
  whipSeg.position.y = 0.28;
  const whipBlade = new THREE.Mesh(new THREE.ConeGeometry(0.042, 0.42, 5), rig.boneMat);
  whipBlade.position.set(0, 0.68, 0.1);
  whipBlade.rotation.x = 0.48;
  whipArm.add(whipSeg, whipBlade);
  whipArm.userData.baseRotX = whipArm.rotation.x;
  whipArm.userData.baseRotZ = whipArm.rotation.z;
  whipArm.userData.side = side;
  rig.graftGroup.add(whipArm);
  rig.extraLimbs.push(whipArm);

  // 4. Wet crimson connecting flesh-tendrils knitting the grafted horror mass across the host ribcage
  const web1 = buildEntrailLoop(
    new THREE.Vector3(0, 0.12, 0.14),
    new THREE.Vector3(massPos.x * 0.55, massPos.y + 0.12, 0.22),
    massPos.clone().add(new THREE.Vector3(0, 0.08, 0.1)),
    0.032,
    rig.goreMat
  );
  const web2 = buildEntrailLoop(
    new THREE.Vector3(-side * 0.1, 0.28, -0.12),
    new THREE.Vector3(massPos.x * 0.4, massPos.y + 0.25, -0.16),
    massPos.clone().add(new THREE.Vector3(side * 0.05, 0.14, -0.04)),
    0.028,
    rig.sinewMat
  );
  const web3 = buildEntrailLoop(
    new THREE.Vector3(0, -0.06, 0.14),
    new THREE.Vector3(massPos.x * 0.72, massPos.y - 0.12, 0.18),
    massPos.clone().add(new THREE.Vector3(side * 0.06, -0.05, 0.06)),
    0.025,
    rig.goreMat
  );
  rig.graftGroup.add(web1, web2, web3);

  // 5. New pulsing bio-weakspot tumor embedded on the grafted shoulder mass
  const graftedWeakspot = new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.095, 1),
    rig.weakspotMat
  );
  graftedWeakspot.position.copy(massPos).add(new THREE.Vector3(side * 0.14, 0.02, 0.15));
  rig.graftGroup.add(graftedWeakspot);
  rig.extraWeakspots.push(graftedWeakspot);
  applyComicInkOutlines(rig.graftGroup, 1.054);
}

/**
 * Procedural GLSL Storm/Eclipse Sky Dome for deep Remnant 2 atmosphere.
 */
export function buildAtmosphericSkyDome(
  skyTopHex: string,
  fogHex: string
): { mesh: THREE.Mesh; uniforms: { uTime: { value: number }; uTop: { value: THREE.Color }; uHorizon: { value: THREE.Color } } } {
  const uniforms = {
    uTime: { value: 0 },
    uTop: { value: new THREE.Color(skyTopHex) },
    uHorizon: { value: new THREE.Color(fogHex) },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    vertexShader: `
      varying vec3 vWorldDir;
      void main() {
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uTop;
      uniform vec3 uHorizon;
      varying vec3 vWorldDir;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash(i);
        float b = hash(i + vec2(1.0, 0.0));
        float c = hash(i + vec2(0.0, 1.0));
        float d = hash(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }

      void main() {
        vec3 dir = normalize(vWorldDir);
        float h = clamp(dir.y, 0.0, 1.0);
        vec3 col = mix(uHorizon * 1.15, uTop * 0.48, pow(h, 0.52));

        // Multi-octave FBM volumetric storm clouds
        vec2 uv = dir.xz / (h + 0.18);
        float n = noise(uv * 1.35 + vec2(uTime * 0.018, -uTime * 0.014)) * 0.55
                + noise(uv * 2.9 - vec2(uTime * 0.025, uTime * 0.019)) * 0.3
                + noise(uv * 6.2 + vec2(uTime * 0.04, uTime * 0.03)) * 0.15;
        float cloudMask = smoothstep(0.42, 0.86, n) * (1.0 - h * 0.42);
        col += mix(uHorizon * 0.25, vec3(0.18, 0.04, 0.07), cloudMask) * cloudMask;

        // Atmospheric horizon mist band
        float horizonGlow = exp(-abs(dir.y) * 9.5);
        col += uHorizon * horizonGlow * 0.32;

        // Blood-eclipse moon & glowing volumetric corona
        vec3 moonDir = normalize(vec3(-0.42, 0.45, -0.78));
        float sunDot = dot(dir, moonDir);
        float disc = smoothstep(0.9942, 0.9966, sunDot);
        float innerCorona = smoothstep(0.975, 0.9965, sunDot) * 0.68;
        float outerHaze = pow(max(0.0, sunDot), 18.0) * 0.22;
        col += vec3(0.96, 0.22, 0.24) * innerCorona + vec3(0.55, 0.12, 0.18) * outerHaze;
        col = mix(col, vec3(0.04, 0.01, 0.02), disc * 0.94);

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(128, 32, 20), mat);
  return { mesh, uniforms };
}

/**
 * Zero-GC survival-horror attack choreography layered over monster rigs:
 * drives grotesque jaw-unhinging, cranial twitch spasms, hunched predator wind-ups,
 * lunging pounces, violent multi-limb slams, and necrotic spit-retching.
 */
export function poseZombieHorrorAttack(
  rig: ZombieRig,
  opts: {
    horrorState: MonsterHorrorState;
    progress: number;
    kind: ZombieKind;
    time: number;
  }
): void {
  const { horrorState, progress, kind, time } = opts;
  const p = Math.max(0, Math.min(1, progress));
  const jitter = Math.sin(time * 52) * 0.16;
  const rapidTwitch = Math.sin(time * 74) * 0.22;

  if (horrorState === 'windup_shriek') {
    // Predator crouches, arches spine backward, snaps jaw wide open, twitches head & flares eyes
    const swell = Math.sin(p * Math.PI * 0.5);
    rig.chestGroup.rotation.x = -0.44 * swell + jitter * 0.4;
    rig.chestGroup.rotation.z = rapidTwitch * 0.5;
    rig.headGroup.rotation.x = -0.58 * swell + rapidTwitch * 0.55;
    rig.headGroup.rotation.z = Math.sin(time * 41) * 0.38;
    rig.jawNode.rotation.x = 0.72 + 0.48 * swell + Math.abs(Math.sin(time * 32)) * 0.18;
    rig.leftArm.rotation.x = -2.05 * swell + jitter;
    rig.leftArm.rotation.z = -0.55 * swell;
    rig.rightArm.rotation.x = -2.15 * swell - jitter;
    rig.rightArm.rotation.z = 0.55 * swell;
    rig.eyeMat.emissiveIntensity = 4.2 + swell * 4.0;
    rig.weakspotMat.emissiveIntensity = 2.6 + swell * 2.8;
    for (let i = 0; i < rig.extraHeads.length; i++) {
      const eh = rig.extraHeads[i];
      eh.rotation.z = (eh.userData.baseRotZ ?? 0) + Math.sin(time * 48 + i) * 0.45;
      const ej = eh.userData.jawNode as THREE.Group | undefined;
      if (ej) ej.rotation.x = 0.88 + Math.abs(Math.sin(time * 38 + i)) * 0.28;
    }
    for (let i = 0; i < rig.extraLimbs.length; i++) {
      const el = rig.extraLimbs[i];
      el.rotation.x = (el.userData.baseRotX ?? -0.4) - 1.05 * swell + Math.sin(time * 44 + i) * 0.35;
    }
    return;
  }

  if (horrorState === 'lunge_pounce') {
    // Full predatory mid-air leap: torso flat forward, arms splayed forward with claws reaching
    const snap = Math.sin(p * Math.PI);
    rig.chestGroup.rotation.x = 0.78 * snap + 0.25;
    rig.headGroup.rotation.x = -0.35 * snap;
    rig.headGroup.rotation.z = Math.sin(time * 36) * 0.16;
    rig.jawNode.rotation.x = 0.95 + 0.28 * snap;
    rig.leftArm.rotation.x = -1.75 - 0.55 * snap;
    rig.leftArm.rotation.z = -0.32;
    rig.rightArm.rotation.x = -1.75 - 0.55 * snap;
    rig.rightArm.rotation.z = 0.32;
    rig.eyeMat.emissiveIntensity = 7.5;
    for (let i = 0; i < rig.extraLimbs.length; i++) {
      const el = rig.extraLimbs[i];
      el.rotation.x = -1.85 + Math.sin(time * 30 + i * 2) * 0.45;
    }
    return;
  }

  if (horrorState === 'multi_slam') {
    // Brutal multi-limb overhead double slam + tearing rake
    const strikeCurve = p < 0.35 ? -(p / 0.35) : Math.sin(((p - 0.35) / 0.65) * Math.PI);
    const isBoss = kind === 'boss';
    rig.chestGroup.rotation.x = strikeCurve < 0 ? -0.52 * -strikeCurve : 0.72 * strikeCurve;
    rig.chestGroup.rotation.y = Math.sin(p * Math.PI * 2) * (isBoss ? 0.52 : 0.34);
    rig.jawNode.rotation.x = 0.85 + Math.abs(strikeCurve) * 0.35;
    if (strikeCurve < 0) {
      // Wind-up overhead raise
      const up = -strikeCurve;
      rig.leftArm.rotation.x = -2.65 * up;
      rig.rightArm.rotation.x = -2.75 * up;
      rig.leftArm.rotation.z = -0.45 * up;
      rig.rightArm.rotation.z = 0.45 * up;
    } else {
      // Crushing downward impact
      rig.leftArm.rotation.x = -2.4 + strikeCurve * 3.1;
      rig.rightArm.rotation.x = -2.4 + strikeCurve * 3.1;
      rig.leftArm.rotation.z = -0.15;
      rig.rightArm.rotation.z = 0.15;
    }
    rig.eyeMat.emissiveIntensity = 6.2;
    for (let i = 0; i < rig.extraLimbs.length; i++) {
      const el = rig.extraLimbs[i];
      el.rotation.x = strikeCurve < 0 ? -2.2 : 0.65 * strikeCurve;
    }
    return;
  }

  if (horrorState === 'spit_retch') {
    // Sickening heave-back then violent forward vomit convulsion
    const heave = p < 0.45 ? p / 0.45 : 1 - (p - 0.45) / 0.55;
    const convulse = p >= 0.45 ? Math.sin(((p - 0.45) / 0.55) * Math.PI) : 0;
    rig.chestGroup.rotation.x = -0.38 * heave + 0.52 * convulse;
    rig.headGroup.rotation.x = -0.48 * heave + 0.42 * convulse + rapidTwitch * 0.35;
    rig.jawNode.rotation.x = 0.65 + 0.62 * Math.max(heave, convulse);
    rig.leftArm.rotation.x = -0.95 - 0.45 * heave;
    rig.rightArm.rotation.x = -0.95 - 0.45 * heave;
    rig.leftArm.rotation.z = -0.42;
    rig.rightArm.rotation.z = 0.42;
    rig.weakspotMat.emissiveIntensity = 2.8 + Math.max(heave, convulse) * 3.8;
    rig.eyeMat.emissiveIntensity = 5.6;
  }
}

// Shared pooled unit geometries for grotesque composite bio-horror projectiles
let _bioCoreGeo: THREE.IcosahedronGeometry | null = null;
let _bioPustuleGeo: THREE.SphereGeometry | null = null;
let _bioRingGeo: THREE.TorusGeometry | null = null;
let _bioShardGeo: THREE.ConeGeometry | null = null;
let _bioToothGeo: THREE.ConeGeometry | null = null;

function ensureBioProjectileGeos() {
  if (!_bioCoreGeo) {
    _bioCoreGeo = new THREE.IcosahedronGeometry(1, 1);
    _bioPustuleGeo = new THREE.SphereGeometry(0.45, 8, 8);
    _bioRingGeo = new THREE.TorusGeometry(1.18, 0.14, 6, 16);
    _bioShardGeo = new THREE.ConeGeometry(0.36, 2.2, 5);
    _bioToothGeo = new THREE.ConeGeometry(0.22, 0.72, 4);
  }
}

/**
 * Builds composite 5-10 part bio-horror enemy projectiles (Three.js multi-part standard)
 * so ranged monster attacks look genuinely grotesque and dangerous in flight.
 */
export function buildHorrorProjectileMesh(
  bioKind: BioProjectileKind,
  radius: number,
  accentHex: string
): THREE.Group {
  ensureBioProjectileGeos();
  const group = new THREE.Group();
  const s = Math.max(0.18, radius);

  if (bioKind === 'bile_sac') {
    // Writhing, glistening toxic necrotic bile sac with pulsing pustules and trailing droplets
    const coreMat = new THREE.MeshPhysicalMaterial({
      color: '#3f6212',
      emissive: '#84cc16',
      emissiveIntensity: 1.45,
      roughness: 0.08,
      metalness: 0.04,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
    });
    const pustuleMat = new THREE.MeshPhysicalMaterial({
      color: '#bef264',
      emissive: '#65a30d',
      emissiveIntensity: 2.1,
      roughness: 0.06,
      clearcoat: 1.0,
      transparent: true,
      opacity: 0.9,
    });
    const veinMat = new THREE.MeshStandardMaterial({
      color: '#1a2e05',
      roughness: 0.42,
      metalness: 0.05,
    });

    const core = new THREE.Mesh(_bioCoreGeo!, coreMat);
    core.scale.set(s * 1.08, s * 0.92, s * 1.24);
    core.name = 'bioCore';
    group.add(core);

    const offsets: [number, number, number, number][] = [
      [0.65, 0.35, 0.2, 0.62],
      [-0.58, -0.32, 0.32, 0.56],
      [0.18, 0.58, -0.45, 0.5],
      [-0.25, -0.2, -1.15, 0.38],
      [0.14, 0.12, -1.72, 0.25],
    ];
    for (let i = 0; i < offsets.length; i++) {
      const [ox, oy, oz, ps] = offsets[i];
      const sac = new THREE.Mesh(_bioPustuleGeo!, pustuleMat);
      sac.position.set(ox * s, oy * s, oz * s);
      sac.scale.setScalar(s * ps);
      group.add(sac);
    }

    const veinRing = new THREE.Mesh(_bioRingGeo!, veinMat);
    veinRing.scale.setScalar(s * 0.82);
    veinRing.rotation.x = Math.PI * 0.35;
    veinRing.name = 'bioRing';
    group.add(veinRing);
    return group;
  }

  if (bioKind === 'bone_shard') {
    // Jagged spinning bone spearhead wrapped in raw crimson sinew and dark barbed fins
    const boneMat = new THREE.MeshStandardMaterial({
      color: '#d6ccb4',
      emissive: '#450a0a',
      emissiveIntensity: 0.35,
      roughness: 0.46,
      metalness: 0.05,
    });
    const sinewMat = new THREE.MeshPhysicalMaterial({
      color: '#7f1d1d',
      emissive: accentHex || '#e11d48',
      emissiveIntensity: 1.75,
      roughness: 0.14,
      clearcoat: 0.9,
    });

    const spear = new THREE.Mesh(_bioShardGeo!, boneMat);
    spear.rotation.x = Math.PI / 2;
    spear.scale.set(s * 1.05, s * 1.35, s * 1.05);
    group.add(spear);

    const knot = new THREE.Mesh(_bioCoreGeo!, sinewMat);
    knot.scale.set(s * 0.65, s * 0.65, s * 0.85);
    knot.position.z = -s * 0.55;
    knot.name = 'bioCore';
    group.add(knot);

    for (let i = 0; i < 3; i++) {
      const ang = (i / 3) * Math.PI * 2;
      const barb = new THREE.Mesh(_bioToothGeo!, boneMat);
      barb.position.set(Math.cos(ang) * s * 0.55, Math.sin(ang) * s * 0.55, -s * 0.45);
      barb.rotation.z = ang - Math.PI / 2;
      barb.rotation.x = -0.6;
      barb.scale.setScalar(s * 1.15);
      group.add(barb);
    }
    return group;
  }

  // 'charnel_orb': Screaming Arch-Fiend flesh orb encircled by gnashing pale fangs & glowing eyes
  const fleshMat = new THREE.MeshPhysicalMaterial({
    color: '#3b0712',
    emissive: '#9f1239',
    emissiveIntensity: 1.35,
    roughness: 0.14,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
  });
  const fangMat = new THREE.MeshStandardMaterial({
    color: '#dfd5c0',
    roughness: 0.48,
    metalness: 0.04,
  });
  const eyeMat = new THREE.MeshStandardMaterial({
    color: '#ffe4e6',
    emissive: '#ff083c',
    emissiveIntensity: 4.5,
    roughness: 0.1,
  });
  const tendrilRingMat = new THREE.MeshStandardMaterial({
    color: '#1c050a',
    emissive: '#be123c',
    emissiveIntensity: 1.2,
    roughness: 0.28,
  });

  const core = new THREE.Mesh(_bioCoreGeo!, fleshMat);
  core.scale.setScalar(s * 1.12);
  core.name = 'bioCore';
  group.add(core);

  // Orbiting ring of jagged gnashing fangs
  const mawRing = new THREE.Group();
  mawRing.name = 'bioRing';
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const fang = new THREE.Mesh(_bioToothGeo!, fangMat);
    fang.position.set(Math.cos(a) * s * 1.05, Math.sin(a) * s * 1.05, 0);
    fang.rotation.z = a + Math.PI / 2;
    fang.scale.setScalar(s * 1.1);
    mawRing.add(fang);
  }
  const ringBand = new THREE.Mesh(_bioRingGeo!, tendrilRingMat);
  ringBand.scale.setScalar(s * 1.08);
  mawRing.add(ringBand);
  group.add(mawRing);

  // 3 glaring horror eye-sockets staring forward
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.4;
    const eye = new THREE.Mesh(_bioPustuleGeo!, eyeMat);
    eye.position.set(Math.cos(a) * s * 0.56, Math.sin(a) * s * 0.56, s * 0.85);
    eye.scale.setScalar(s * 0.42);
    group.add(eye);
  }

  return group;
}

/**
 * Zero-GC per-frame writhing, pulsing, and spinning animation for bio-horror projectiles.
 */
export function animateHorrorProjectile(
  group: THREE.Object3D,
  bioKind: BioProjectileKind,
  time: number,
  dt: number
): void {
  if (bioKind === 'bile_sac') {
    const pulse = 1 + Math.sin(time * 22) * 0.14;
    group.scale.set(pulse, 1 / Math.sqrt(pulse), pulse);
    group.rotation.z += dt * 4.5;
    const ring = group.getObjectByName('bioRing');
    if (ring) ring.rotation.y += dt * 7.0;
    return;
  }
  if (bioKind === 'bone_shard') {
    group.rotation.z += dt * 16.5;
    return;
  }
  // 'charnel_orb': writhing pulse + gnashing fang-ring rotation
  const throb = 1 + Math.sin(time * 18) * 0.12;
  group.scale.setScalar(throb);
  const mawRing = group.getObjectByName('bioRing');
  if (mawRing) {
    mawRing.rotation.z += dt * 8.5;
    mawRing.rotation.x = Math.sin(time * 9) * 0.55;
  }
}

