import * as THREE from 'three';

export interface PBRTextureSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  dispose: () => void;
}

/**
 * Converts a grayscale height canvas into a tangent-space RGB normal map.
 */
function buildNormalMapFromHeightCanvas(
  heightCanvas: HTMLCanvasElement,
  strength: number,
  repeatX: number,
  repeatY: number,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const w = heightCanvas.width;
  const h = heightCanvas.height;
  const hCtx = heightCanvas.getContext('2d')!;
  const src = hCtx.getImageData(0, 0, w, h).data;

  const outCanvas = document.createElement('canvas');
  outCanvas.width = w;
  outCanvas.height = h;
  const oCtx = outCanvas.getContext('2d')!;
  const outImg = oCtx.createImageData(w, h);
  const dst = outImg.data;

  const sample = (x: number, y: number) => {
    const cx = ((x % w) + w) % w;
    const cy = ((y % h) + h) % h;
    return src[(cy * w + cx) * 4] / 255;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const left = sample(x - 1, y);
      const right = sample(x + 1, y);
      const up = sample(x, y - 1);
      const down = sample(x, y + 1);

      const dx = (left - right) * strength;
      const dy = (up - down) * strength;
      const dz = 1.0;
      const len = Math.sqrt(dx * dx + dy * dy + dz * dz);

      const idx = (y * w + x) * 4;
      dst[idx] = Math.round(((dx / len) * 0.5 + 0.5) * 255);
      dst[idx + 1] = Math.round(((dy / len) * 0.5 + 0.5) * 255);
      dst[idx + 2] = Math.round(((dz / len) * 0.5 + 0.5) * 255);
      dst[idx + 3] = 255;
    }
  }

  oCtx.putImageData(outImg, 0, 0);
  const tex = new THREE.CanvasTexture(outCanvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = Math.min(maxAnisotropy, 8);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Upscaled 1024x1024 procedural ground PBR texture set (albedo + normal + roughness).
 */
export function createGroundPBRSet(
  baseHex: string,
  accentHex: string,
  maxAnisotropy: number,
  repeat = 26
): PBRTextureSet {
  const size = 1024;
  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const ctx = albedoCanvas.getContext('2d')!;

  const heightCanvas = document.createElement('canvas');
  heightCanvas.width = size;
  heightCanvas.height = size;
  const hCtx = heightCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;

  // Base fill
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, size, size);

  hCtx.fillStyle = '#808080';
  hCtx.fillRect(0, 0, size, size);

  rCtx.fillStyle = '#d4d4d4';
  rCtx.fillRect(0, 0, size, size);

  // Fine aggregate concrete/mineral noise & micro-pitting
  for (let i = 0; i < 18000; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const r = 1 + Math.random() * 3.2;
    const dark = Math.random() > 0.45;
    ctx.fillStyle = dark ? 'rgba(0,0,0,0.09)' : 'rgba(255,255,255,0.045)';
    ctx.fillRect(x, y, r, r);

    const hv = dark ? 110 : 146;
    hCtx.fillStyle = `rgb(${hv},${hv},${hv})`;
    hCtx.fillRect(x, y, r, r);

    const rv = 175 + Math.floor(Math.random() * 65);
    rCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
    rCtx.fillRect(x, y, r + 1, r + 1);
  }

  // Rainwater puddles & dried blood blotches (darkened wet albedo + mirror-smooth glossy roughness)
  for (let i = 0; i < 24; i++) {
    const px = Math.random() * size;
    const py = Math.random() * size;
    const rad = 36 + Math.random() * 96;
    const isBlood = i < 7;
    const grad = ctx.createRadialGradient(px, py, 4, px, py, rad);
    grad.addColorStop(0, isBlood ? 'rgba(95,8,12,0.5)' : 'rgba(4,6,12,0.44)');
    grad.addColorStop(0.7, isBlood ? 'rgba(62,4,8,0.28)' : 'rgba(6,8,14,0.22)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(px, py, rad, 0, Math.PI * 2);
    ctx.fill();

    const rGrad = rCtx.createRadialGradient(px, py, 6, px, py, rad);
    rGrad.addColorStop(0, isBlood ? 'rgba(22,22,22,0.96)' : 'rgba(18,18,18,0.94)');
    rGrad.addColorStop(0.68, isBlood ? 'rgba(48,48,48,0.75)' : 'rgba(42,42,42,0.72)');
    rGrad.addColorStop(1, 'rgba(210,210,210,0)');
    rCtx.fillStyle = rGrad;
    rCtx.beginPath();
    rCtx.arc(px, py, rad, 0, Math.PI * 2);
    rCtx.fill();
  }

  // Heavy industrial concrete expansion joints (4x4 slabs)
  const step = size / 4;
  ctx.strokeStyle = 'rgba(0,0,0,0.52)';
  ctx.lineWidth = 5;
  hCtx.strokeStyle = '#1a1a1a';
  hCtx.lineWidth = 6;
  for (let g = 0; g <= 4; g++) {
    const pos = g * step;
    ctx.beginPath();
    ctx.moveTo(pos, 0);
    ctx.lineTo(pos, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, pos);
    ctx.lineTo(size, pos);
    ctx.stroke();

    hCtx.beginPath();
    hCtx.moveTo(pos, 0);
    hCtx.lineTo(pos, size);
    hCtx.stroke();
    hCtx.beginPath();
    hCtx.moveTo(0, pos);
    hCtx.lineTo(size, pos);
    hCtx.stroke();
  }

  // Subtle chamfer highlight along slab edges + metal grate plates
  ctx.strokeStyle = 'rgba(255,255,255,0.06)';
  ctx.lineWidth = 2;
  hCtx.strokeStyle = '#bcbcbc';
  hCtx.lineWidth = 2;
  for (let gx = 0; gx < 4; gx++) {
    for (let gy = 0; gy < 4; gy++) {
      ctx.strokeRect(gx * step + 7, gy * step + 7, step - 14, step - 14);
      hCtx.strokeRect(gx * step + 7, gy * step + 7, step - 14, step - 14);

      if ((gx + gy) % 3 === 0) {
        ctx.fillStyle = accentHex;
        ctx.globalAlpha = 0.22;
        ctx.fillRect(gx * step + 18, gy * step + 18, step - 36, step - 36);
        ctx.globalAlpha = 1;

        // Diamond-plate tread dots in heightmap
        hCtx.fillStyle = '#dadada';
        for (let dx = 28; dx < step - 28; dx += 20) {
          for (let dy = 28; dy < step - 28; dy += 20) {
            hCtx.fillRect(gx * step + dx, gy * step + dy, 6, 3);
          }
        }
      }
    }
  }

  // Surface hairline fractures / cracks
  ctx.strokeStyle = 'rgba(0,0,0,0.42)';
  ctx.lineWidth = 2;
  hCtx.strokeStyle = '#222222';
  hCtx.lineWidth = 3;
  for (let c = 0; c < 14; c++) {
    let cx = Math.random() * size;
    let cy = Math.random() * size;
    ctx.beginPath();
    hCtx.beginPath();
    ctx.moveTo(cx, cy);
    hCtx.moveTo(cx, cy);
    for (let s = 0; s < 5; s++) {
      cx += (Math.random() - 0.5) * 65;
      cy += (Math.random() - 0.5) * 65;
      ctx.lineTo(cx, cy);
      hCtx.lineTo(cx, cy);
    }
    ctx.stroke();
    hCtx.stroke();
  }

  const map = new THREE.CanvasTexture(albedoCanvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(repeat, repeat);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = Math.min(maxAnisotropy, 8);
  map.needsUpdate = true;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(repeat, repeat);
  roughnessMap.anisotropy = Math.min(maxAnisotropy, 8);
  roughnessMap.needsUpdate = true;

  const normalMap = buildNormalMapFromHeightCanvas(
    heightCanvas,
    2.6,
    repeat,
    repeat,
    maxAnisotropy
  );

  return {
    map,
    normalMap,
    roughnessMap,
    dispose: () => {
      map.dispose();
      normalMap.dispose();
      roughnessMap.dispose();
    },
  };
}

/**
 * Upscaled 512x512 brushed armor / carbon-weave normal & roughness maps for characters and structures.
 */
export function createArmorDetailMaps(maxAnisotropy: number): {
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  dispose: () => void;
} {
  const size = 512;
  const hCanvas = document.createElement('canvas');
  hCanvas.width = size;
  hCanvas.height = size;
  const hCtx = hCanvas.getContext('2d')!;

  const rCanvas = document.createElement('canvas');
  rCanvas.width = size;
  rCanvas.height = size;
  const rCtx = rCanvas.getContext('2d')!;

  hCtx.fillStyle = '#808080';
  hCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#909090';
  rCtx.fillRect(0, 0, size, size);

  // Micro carbon/ballistic weave
  for (let y = 0; y < size; y += 8) {
    for (let x = 0; x < size; x += 8) {
      const alt = ((x + y) / 8) % 2 === 0;
      hCtx.fillStyle = alt ? '#969696' : '#6c6c6c';
      hCtx.fillRect(x, y, 6, 6);
      rCtx.fillStyle = alt ? '#7c7c7c' : '#a8a8a8';
      rCtx.fillRect(x, y, 6, 6);
    }
  }

  // Armor panel seams & rivets
  hCtx.strokeStyle = '#202020';
  hCtx.lineWidth = 4;
  hCtx.strokeRect(24, 24, size - 48, size - 48);
  hCtx.beginPath();
  hCtx.moveTo(0, size / 2);
  hCtx.lineTo(size, size / 2);
  hCtx.stroke();

  // Scratches
  hCtx.strokeStyle = '#404040';
  hCtx.lineWidth = 1.5;
  rCtx.strokeStyle = '#383838';
  rCtx.lineWidth = 2;
  for (let i = 0; i < 24; i++) {
    const sx = Math.random() * size;
    const sy = Math.random() * size;
    const ex = sx + (Math.random() - 0.5) * 70;
    const ey = sy + (Math.random() - 0.5) * 40;
    hCtx.beginPath();
    hCtx.moveTo(sx, sy);
    hCtx.lineTo(ex, ey);
    hCtx.stroke();
    rCtx.beginPath();
    rCtx.moveTo(sx, sy);
    rCtx.lineTo(ex, ey);
    rCtx.stroke();
  }

  const normalMap = buildNormalMapFromHeightCanvas(hCanvas, 2.0, 2, 2, maxAnisotropy);
  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(2, 2);
  roughnessMap.anisotropy = Math.min(maxAnisotropy, 4);
  roughnessMap.needsUpdate = true;

  return {
    normalMap,
    roughnessMap,
    dispose: () => {
      normalMap.dispose();
      roughnessMap.dispose();
    },
  };
}

/**
 * Organic scarred, wet mucus-coated normal + roughness map for slimy monster flesh.
 */
export function createFleshDetailMaps(maxAnisotropy: number): {
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  dispose: () => void;
} {
  const size = 512;
  const hCanvas = document.createElement('canvas');
  hCanvas.width = size;
  hCanvas.height = size;
  const hCtx = hCanvas.getContext('2d')!;

  const rCanvas = document.createElement('canvas');
  rCanvas.width = size;
  rCanvas.height = size;
  const rCtx = rCanvas.getContext('2d')!;

  hCtx.fillStyle = '#7e7e7e';
  hCtx.fillRect(0, 0, size, size);
  // Damp glossy baseline (low roughness = wet glistening slime film)
  rCtx.fillStyle = '#4c4c4c';
  rCtx.fillRect(0, 0, size, size);

  // Mottled decaying skin blisters & swollen wet pustules
  for (let i = 0; i < 2400; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const r = 2 + Math.random() * 9.5;
    const v = 84 + Math.floor(Math.random() * 110);
    hCtx.fillStyle = `rgba(${v},${v},${v},0.42)`;
    hCtx.beginPath();
    hCtx.arc(x, y, r, 0, Math.PI * 2);
    hCtx.fill();

    // Pustule crowns are extra wet/specular
    const rv = v > 150 ? 18 : 88;
    rCtx.fillStyle = `rgba(${rv},${rv},${rv},0.35)`;
    rCtx.beginPath();
    rCtx.arc(x, y, r * 0.9, 0, Math.PI * 2);
    rCtx.fill();
  }

  // Vertical dripping mucus & slime rivulets running downward
  for (let i = 0; i < 42; i++) {
    let sx = Math.random() * size;
    let sy = Math.random() * size;
    const w = 2.5 + Math.random() * 5.5;
    hCtx.strokeStyle = 'rgba(225,225,225,0.65)';
    hCtx.lineWidth = w;
    rCtx.strokeStyle = 'rgba(10,10,10,0.92)'; // near mirror-wet slime streak
    rCtx.lineWidth = w + 3.5;
    hCtx.beginPath();
    rCtx.beginPath();
    hCtx.moveTo(sx, sy);
    rCtx.moveTo(sx, sy);
    for (let s = 0; s < 5; s++) {
      sx += (Math.random() - 0.5) * 18;
      sy += 18 + Math.random() * 34;
      hCtx.lineTo(sx, sy);
      rCtx.lineTo(sx, sy);
    }
    hCtx.stroke();
    rCtx.stroke();

    // Thick droplet bead at bottom of each slime trail
    hCtx.fillStyle = 'rgba(242,242,242,0.85)';
    hCtx.beginPath();
    hCtx.arc(sx, sy, w * 0.85, 0, Math.PI * 2);
    hCtx.fill();
    rCtx.fillStyle = 'rgba(8,8,8,0.96)';
    rCtx.beginPath();
    rCtx.arc(sx, sy, w * 1.1, 0, Math.PI * 2);
    rCtx.fill();
  }

  // Dark wet necrotic veins & ribbed tendon ridges
  hCtx.strokeStyle = '#d4d4d4';
  hCtx.lineWidth = 3.2;
  rCtx.strokeStyle = '#181818';
  rCtx.lineWidth = 5;
  for (let i = 0; i < 26; i++) {
    let vx = Math.random() * size;
    let vy = Math.random() * size;
    hCtx.beginPath();
    rCtx.beginPath();
    hCtx.moveTo(vx, vy);
    rCtx.moveTo(vx, vy);
    for (let s = 0; s < 4; s++) {
      vx += (Math.random() - 0.5) * 60;
      vy += (Math.random() - 0.5) * 60;
      hCtx.lineTo(vx, vy);
      rCtx.lineTo(vx, vy);
    }
    hCtx.stroke();
    rCtx.stroke();
  }

  const normalMap = buildNormalMapFromHeightCanvas(hCanvas, 3.2, 1, 1, maxAnisotropy);
  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = Math.min(maxAnisotropy, 4);
  roughnessMap.needsUpdate = true;

  return {
    normalMap,
    roughnessMap,
    dispose: () => {
      normalMap.dispose();
      roughnessMap.dispose();
    },
  };
}

/**
 * Translucent wet bio-slime puddle decal texture dripped by slimy monsters.
 */
export function createSlimeDecalTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const cx = size / 2;
  const cy = size / 2;
  const grad = ctx.createRadialGradient(cx, cy, size * 0.04, cx, cy, size * 0.44);
  grad.addColorStop(0, 'rgba(66, 98, 42, 0.88)');
  grad.addColorStop(0.5, 'rgba(54, 82, 34, 0.72)');
  grad.addColorStop(0.8, 'rgba(38, 58, 28, 0.35)');
  grad.addColorStop(1, 'rgba(20, 32, 16, 0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.44, 0, Math.PI * 2);
  ctx.fill();

  for (let i = 0; i < 18; i++) {
    const ang = (i / 18) * Math.PI * 2 + (Math.random() - 0.5) * 0.3;
    const dist = size * (0.12 + Math.random() * 0.3);
    const r = 5 + Math.random() * 14;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(132, 185, 76, 0.42)' : 'rgba(42, 66, 26, 0.62)';
    ctx.beginPath();
    ctx.arc(cx + Math.cos(ang) * dist, cy + Math.sin(ang) * dist, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Specular wet sheen highlight bubbles
  for (let i = 0; i < 10; i++) {
    const bx = cx + (Math.random() - 0.5) * size * 0.45;
    const by = cy + (Math.random() - 0.5) * size * 0.45;
    ctx.fillStyle = 'rgba(220, 255, 190, 0.55)';
    ctx.beginPath();
    ctx.arc(bx, by, 2 + Math.random() * 3.5, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Fine 256x256 dermal pore & micro-crease normal + oil/sweat roughness maps for human skin SSS.
 */
export function createSkinDetailMaps(maxAnisotropy: number): {
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  dispose: () => void;
} {
  const size = 256;
  const hCanvas = document.createElement('canvas');
  hCanvas.width = size;
  hCanvas.height = size;
  const hCtx = hCanvas.getContext('2d')!;

  const rCanvas = document.createElement('canvas');
  rCanvas.width = size;
  rCanvas.height = size;
  const rCtx = rCanvas.getContext('2d')!;

  hCtx.fillStyle = '#808080';
  hCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#b8b8b8';
  rCtx.fillRect(0, 0, size, size);

  // Subtle organic skin pores & micro-cells
  for (let i = 0; i < 4200; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const r = 0.7 + Math.random() * 1.4;
    const isPore = Math.random() > 0.35;
    hCtx.fillStyle = isPore ? 'rgba(92,92,92,0.42)' : 'rgba(154,154,154,0.34)';
    hCtx.beginPath();
    hCtx.arc(x, y, r, 0, Math.PI * 2);
    hCtx.fill();

    const rv = isPore ? 196 : 162;
    rCtx.fillStyle = `rgba(${rv},${rv},${rv},0.3)`;
    rCtx.fillRect(x, y, r + 1, r + 1);
  }

  // Fine skin micro-creases
  hCtx.strokeStyle = 'rgba(104,104,104,0.35)';
  hCtx.lineWidth = 1;
  for (let i = 0; i < 42; i++) {
    const sx = Math.random() * size;
    const sy = Math.random() * size;
    hCtx.beginPath();
    hCtx.moveTo(sx, sy);
    hCtx.lineTo(sx + (Math.random() - 0.5) * 26, sy + (Math.random() - 0.5) * 18);
    hCtx.stroke();
  }

  const normalMap = buildNormalMapFromHeightCanvas(hCanvas, 0.95, 2, 2, maxAnisotropy);
  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(2, 2);
  roughnessMap.anisotropy = Math.min(maxAnisotropy, 4);
  roughnessMap.needsUpdate = true;

  return {
    normalMap,
    roughnessMap,
    dispose: () => {
      normalMap.dispose();
      roughnessMap.dispose();
    },
  };
}

/**
 * Upscaled 512x512 reinforced steel container / pillar PBR set.
 */
export function createHazardCratePBRSet(
  accentHex: string,
  maxAnisotropy: number
): PBRTextureSet {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const hCanvas = document.createElement('canvas');
  hCanvas.width = size;
  hCanvas.height = size;
  const hCtx = hCanvas.getContext('2d')!;

  const rCanvas = document.createElement('canvas');
  rCanvas.width = size;
  rCanvas.height = size;
  const rCtx = rCanvas.getContext('2d')!;

  ctx.fillStyle = '#252c37';
  ctx.fillRect(0, 0, size, size);
  hCtx.fillStyle = '#808080';
  hCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#a8a8a8';
  rCtx.fillRect(0, 0, size, size);

  // Corrugated steel ribs
  for (let y = 40; y < size * 0.68; y += 32) {
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.fillRect(42, y, size - 84, 12);
    hCtx.fillStyle = '#555555';
    hCtx.fillRect(42, y, size - 84, 12);
    hCtx.fillStyle = '#b4b4b4';
    hCtx.fillRect(42, y + 12, size - 84, 10);
  }

  // Hazard stripe band
  ctx.fillStyle = accentHex;
  ctx.fillRect(0, size * 0.72, size, size * 0.14);
  ctx.fillStyle = '#11151c';
  for (let x = -size; x < size * 2; x += 56) {
    ctx.beginPath();
    ctx.moveTo(x, size * 0.72);
    ctx.lineTo(x + 28, size * 0.72);
    ctx.lineTo(x + 4, size * 0.86);
    ctx.lineTo(x - 24, size * 0.86);
    ctx.closePath();
    ctx.fill();
  }

  // Heavy structural frame + corner rivets
  ctx.strokeStyle = '#3f4b5e';
  ctx.lineWidth = 26;
  ctx.strokeRect(13, 13, size - 26, size - 26);
  hCtx.strokeStyle = '#d4d4d4';
  hCtx.lineWidth = 24;
  hCtx.strokeRect(13, 13, size - 26, size - 26);

  // Weathering edge chips
  rCtx.strokeStyle = '#404040';
  rCtx.lineWidth = 10;
  rCtx.strokeRect(13, 13, size - 26, size - 26);

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = Math.min(maxAnisotropy, 8);
  map.needsUpdate = true;

  const normalMap = buildNormalMapFromHeightCanvas(hCanvas, 2.4, 1, 1, maxAnisotropy);
  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.anisotropy = Math.min(maxAnisotropy, 4);
  roughnessMap.needsUpdate = true;

  return {
    map,
    normalMap,
    roughnessMap,
    dispose: () => {
      map.dispose();
      normalMap.dispose();
      roughnessMap.dispose();
    },
  };
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createRadialGradient(
    size / 2,
    size / 2,
    size * 0.08,
    size / 2,
    size / 2,
    size * 0.48
  );
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.78)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.35)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Weathered gothic masonry stone & mortar PBR texture set for ruins and arches.
 */
export function createRuinStonePBRSet(
  baseHex: string,
  maxAnisotropy: number
): PBRTextureSet {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const hCanvas = document.createElement('canvas');
  hCanvas.width = size;
  hCanvas.height = size;
  const hCtx = hCanvas.getContext('2d')!;

  const rCanvas = document.createElement('canvas');
  rCanvas.width = size;
  rCanvas.height = size;
  const rCtx = rCanvas.getContext('2d')!;

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, size, size);
  hCtx.fillStyle = '#828282';
  hCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#c8c8c8';
  rCtx.fillRect(0, 0, size, size);

  // Granite / slate speckle
  for (let i = 0; i < 6500; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const w = 1 + Math.random() * 3.5;
    const dark = Math.random() > 0.45;
    ctx.fillStyle = dark ? 'rgba(0,0,0,0.12)' : 'rgba(255,255,255,0.06)';
    ctx.fillRect(x, y, w, w);
    const hv = dark ? 98 : 155;
    hCtx.fillStyle = `rgb(${hv},${hv},${hv})`;
    hCtx.fillRect(x, y, w, w);
  }

  // Carved ashlar stone courses
  const rows = 6;
  const rowH = size / rows;
  ctx.strokeStyle = 'rgba(0,0,0,0.62)';
  ctx.lineWidth = 4;
  hCtx.strokeStyle = '#181818';
  hCtx.lineWidth = 5;
  for (let r = 0; r < rows; r++) {
    const y = r * rowH;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(size, y);
    ctx.stroke();
    hCtx.beginPath();
    hCtx.moveTo(0, y);
    hCtx.lineTo(size, y);
    hCtx.stroke();

    const cols = 3;
    const offset = (r % 2) * (size / (cols * 2));
    for (let c = 0; c <= cols; c++) {
      const x = (c * (size / cols) + offset) % size;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x, y + rowH);
      ctx.stroke();
      hCtx.beginPath();
      hCtx.moveTo(x, y);
      hCtx.lineTo(x, y + rowH);
      hCtx.stroke();
    }
  }

  // Damp moss & soot streaks
  for (let i = 0; i < 10; i++) {
    const mx = Math.random() * size;
    const my = Math.random() * size;
    const rad = 28 + Math.random() * 54;
    const g = ctx.createRadialGradient(mx, my, 4, mx, my, rad);
    g.addColorStop(0, i % 2 === 0 ? 'rgba(20,38,24,0.34)' : 'rgba(8,8,10,0.38)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(mx, my, rad, 0, Math.PI * 2);
    ctx.fill();

    const rg = rCtx.createRadialGradient(mx, my, 4, mx, my, rad);
    rg.addColorStop(0, 'rgba(70,70,70,0.8)');
    rg.addColorStop(1, 'rgba(200,200,200,0)');
    rCtx.fillStyle = rg;
    rCtx.beginPath();
    rCtx.arc(mx, my, rad, 0, Math.PI * 2);
    rCtx.fill();
  }

  const map = new THREE.CanvasTexture(canvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = Math.min(maxAnisotropy, 8);
  map.needsUpdate = true;

  const normalMap = buildNormalMapFromHeightCanvas(hCanvas, 2.5, 1, 1, maxAnisotropy);
  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = Math.min(maxAnisotropy, 4);
  roughnessMap.needsUpdate = true;

  return {
    map,
    normalMap,
    roughnessMap,
    dispose: () => {
      map.dispose();
      normalMap.dispose();
      roughnessMap.dispose();
    },
  };
}

/**
 * Arterial wet blood pool decal texture for corpses & visceral hits.
 */
export function createBloodDecalTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const cx = size / 2;
  const cy = size / 2;
  const grad = ctx.createRadialGradient(cx, cy, size * 0.04, cx, cy, size * 0.44);
  grad.addColorStop(0, 'rgba(72, 2, 6, 0.98)');
  grad.addColorStop(0.45, 'rgba(135, 8, 14, 0.9)');
  grad.addColorStop(0.75, 'rgba(92, 4, 8, 0.56)');
  grad.addColorStop(1, 'rgba(40, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.44, 0, Math.PI * 2);
  ctx.fill();

  // Radial arterial splatter streaks & droplets
  for (let i = 0; i < 24; i++) {
    const ang = (i / 24) * Math.PI * 2 + (Math.random() - 0.5) * 0.25;
    const dist = size * (0.14 + Math.random() * 0.31);
    const r = 4 + Math.random() * 14;
    const sx = cx + Math.cos(ang) * dist;
    const sy = cy + Math.sin(ang) * dist;
    ctx.fillStyle = i % 3 === 0 ? 'rgba(148, 10, 16, 0.85)' : 'rgba(84, 5, 9, 0.78)';
    ctx.beginPath();
    ctx.arc(sx, sy, r, 0, Math.PI * 2);
    ctx.fill();

    // Streak smear outward
    ctx.strokeStyle = 'rgba(115, 6, 12, 0.65)';
    ctx.lineWidth = 2 + Math.random() * 4;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(ang) * (size * 0.12), cy + Math.sin(ang) * (size * 0.12));
    ctx.lineTo(sx + Math.cos(ang) * 14, sy + Math.sin(ang) * 14);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Gritty 512x512 weathered ripstop/canvas cloth PBR set (albedo wear + matte roughness + weave/fold normal).
 * Albedo stays high-key neutral so multiplying by any clothing tint preserves color while adding dirt, seams, and textile weave.
 */
export function createFabricWeatheringMaps(maxAnisotropy: number): PBRTextureSet {
  const size = 512;
  const cCanvas = document.createElement('canvas');
  cCanvas.width = size;
  cCanvas.height = size;
  const cCtx = cCanvas.getContext('2d')!;

  const hCanvas = document.createElement('canvas');
  hCanvas.width = size;
  hCanvas.height = size;
  const hCtx = hCanvas.getContext('2d')!;

  const rCanvas = document.createElement('canvas');
  rCanvas.width = size;
  rCanvas.height = size;
  const rCtx = rCanvas.getContext('2d')!;

  cCtx.fillStyle = '#e8e5e0';
  cCtx.fillRect(0, 0, size, size);
  hCtx.fillStyle = '#808080';
  hCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#e6e6e6'; // matte 0.90 baseline
  rCtx.fillRect(0, 0, size, size);

  // Fine woven ripstop crosshatch threads
  for (let y = 0; y < size; y += 4) {
    const shade = y % 8 === 0 ? 224 : 240;
    cCtx.fillStyle = `rgba(${shade},${shade - 2},${shade - 5},0.55)`;
    cCtx.fillRect(0, y, size, 2);
    hCtx.fillStyle = y % 8 === 0 ? '#6e6e6e' : '#949494';
    hCtx.fillRect(0, y, size, 2);
  }
  for (let x = 0; x < size; x += 4) {
    const shade = x % 8 === 0 ? 218 : 238;
    cCtx.fillStyle = `rgba(${shade},${shade - 2},${shade - 4},0.35)`;
    cCtx.fillRect(x, 0, 2, size);
    hCtx.fillStyle = x % 8 === 0 ? 'rgba(104,104,104,0.45)' : 'rgba(154,154,154,0.45)';
    hCtx.fillRect(x, 0, 2, size);
  }

  // Ripstop reinforcement grid lines every 32px
  cCtx.strokeStyle = 'rgba(170,165,158,0.28)';
  cCtx.lineWidth = 1;
  hCtx.strokeStyle = 'rgba(176,176,176,0.55)';
  hCtx.lineWidth = 1.5;
  for (let g = 0; g < size; g += 32) {
    cCtx.beginPath();
    cCtx.moveTo(g, 0);
    cCtx.lineTo(g, size);
    cCtx.moveTo(0, g);
    cCtx.lineTo(size, g);
    cCtx.stroke();
    hCtx.beginPath();
    hCtx.moveTo(g, 0);
    hCtx.lineTo(g, size);
    hCtx.moveTo(0, g);
    hCtx.lineTo(size, g);
    hCtx.stroke();
  }

  // Subtle fabric tension creases & folds
  for (let i = 0; i < 28; i++) {
    const sx = Math.random() * size;
    const sy = Math.random() * size;
    const angle = (Math.random() - 0.5) * 0.9;
    const len = 48 + Math.random() * 110;
    const ex = sx + Math.cos(angle) * len;
    const ey = sy + Math.sin(angle) * len;
    cCtx.strokeStyle = 'rgba(130,124,118,0.18)';
    cCtx.lineWidth = 5 + Math.random() * 6;
    cCtx.beginPath();
    cCtx.moveTo(sx, sy);
    cCtx.lineTo(ex, ey);
    cCtx.stroke();

    hCtx.strokeStyle = 'rgba(54,54,54,0.34)';
    hCtx.lineWidth = 4;
    hCtx.beginPath();
    hCtx.moveTo(sx, sy);
    hCtx.lineTo(ex, ey);
    hCtx.stroke();
  }

  // Grime, dust, soot & weathered edge mottling
  for (let i = 0; i < 65; i++) {
    const mx = Math.random() * size;
    const my = Math.random() * size;
    const rad = 16 + Math.random() * 58;
    const isMud = i % 3 === 0;
    const cg = cCtx.createRadialGradient(mx, my, 2, mx, my, rad);
    cg.addColorStop(0, isMud ? 'rgba(92,80,68,0.32)' : 'rgba(110,112,116,0.22)');
    cg.addColorStop(1, 'rgba(232,229,224,0)');
    cCtx.fillStyle = cg;
    cCtx.beginPath();
    cCtx.arc(mx, my, rad, 0, Math.PI * 2);
    cCtx.fill();

    // Slightly oilier/worn scuffs or extra-dry dust in roughness
    const rv = isMud ? 248 : 212;
    rCtx.fillStyle = `rgba(${rv},${rv},${rv},0.28)`;
    rCtx.beginPath();
    rCtx.arc(mx, my, rad * 0.75, 0, Math.PI * 2);
    rCtx.fill();
  }

  // Heavy double-stitched tactical garment seams
  cCtx.strokeStyle = 'rgba(72,68,64,0.42)';
  cCtx.setLineDash([6, 4]);
  cCtx.lineWidth = 2;
  hCtx.strokeStyle = '#303030';
  hCtx.lineWidth = 3;
  for (const seamY of [128, 384]) {
    cCtx.beginPath();
    cCtx.moveTo(0, seamY);
    cCtx.lineTo(size, seamY);
    cCtx.stroke();
    hCtx.beginPath();
    hCtx.moveTo(0, seamY);
    hCtx.lineTo(size, seamY);
    hCtx.stroke();
  }
  cCtx.setLineDash([]);

  const map = new THREE.CanvasTexture(cCanvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(2, 2);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = Math.min(maxAnisotropy, 4);
  map.needsUpdate = true;

  const normalMap = buildNormalMapFromHeightCanvas(hCanvas, 2.2, 2, 2, maxAnisotropy);
  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(2, 2);
  roughnessMap.anisotropy = Math.min(maxAnisotropy, 4);
  roughnessMap.needsUpdate = true;

  return {
    map,
    normalMap,
    roughnessMap,
    dispose: () => {
      map.dispose();
      normalMap.dispose();
      roughnessMap.dispose();
    },
  };
}

