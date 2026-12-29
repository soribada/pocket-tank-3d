import * as THREE from 'three';
import { CAMO_SKINS, TANK_SPECS, TankId, TankSpec, getTankSpecById } from './TankSpecs';

export interface BuiltTankRig {
  root: THREE.Group;
  hullGroup: THREE.Group;
  turretGroup: THREE.Group;
  gunPivot: THREE.Group;
  recoilGroup: THREE.Group;
  muzzlePoint: THREE.Object3D;
  antennaPivot: THREE.Group;
  exhaustPoints: THREE.Object3D[];
  specialSpinPart?: THREE.Object3D;
  hoverFans?: THREE.Object3D[];
  arcBolts?: THREE.Line[];
  wheels: THREE.Object3D[];
  trackTexture: THREE.CanvasTexture;
  frostOverlayMeshes: THREE.Mesh[];
  setBarrelElevation: (rad: number) => void;
  setFacing: (dir: 1 | -1) => void;
  triggerRecoil: () => void;
  setWeatherSurface: (weather: 'clear' | 'sunset' | 'rainstorm' | 'blizzard') => void;
  updateAnimation: (dt: number, time: number, windStrength: number) => void;
}

/**
 * Generates a realistic 3D HDR-style PMREM environment cubemap so metallic/PBR tank armor,
 * gun barrels, optics, and water reflect 3D sky, horizon sunlight, and ground bounce light.
 */
export function buildRealisticPMREMEnvironment(
  renderer: THREE.WebGLRenderer,
  skyHex: string = '#7dd3fc',
  sunHex: string = '#fff7ed',
  groundHex: string = '#1e293b'
): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();

  const domeGeo = new THREE.SphereGeometry(40, 28, 18);
  const pos = domeGeo.attributes.position as THREE.BufferAttribute;
  const cols: number[] = [];
  const topCol = new THREE.Color(skyHex).multiplyScalar(0.88);
  const horCol = new THREE.Color(sunHex);
  const botCol = new THREE.Color(groundHex).multiplyScalar(0.58);
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const ny = pos.getY(i) / 40;
    if (ny >= 0) {
      tmp.copy(horCol).lerp(topCol, Math.pow(ny, 0.52));
    } else {
      tmp.copy(horCol).lerp(botCol, Math.pow(-ny, 0.44));
    }
    cols.push(tmp.r, tmp.g, tmp.b);
  }
  domeGeo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  const dome = new THREE.Mesh(
    domeGeo,
    new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })
  );
  envScene.add(dome);

  // Key sun specular card + secondary sky fill card + warm horizon bounce strip
  const sunCard = new THREE.Mesh(
    new THREE.SphereGeometry(4.5, 14, 14),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(sunHex).multiplyScalar(2.6) })
  );
  sunCard.position.set(16, 20, 14);
  envScene.add(sunCard);

  const rimCard = new THREE.Mesh(
    new THREE.BoxGeometry(16, 9, 1),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(skyHex).multiplyScalar(1.7) })
  );
  rimCard.position.set(-18, 11, -16);
  rimCard.lookAt(0, 0, 0);
  envScene.add(rimCard);

  const rt = pmrem.fromScene(envScene, 0.03);
  pmrem.dispose();
  domeGeo.dispose();
  return rt.texture;
}

interface PBRTextureBundle {
  diffuse: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
  roughness: THREE.CanvasTexture;
}

const textureCache = new Map<string, PBRTextureBundle>();
let cachedContactShadowTex: THREE.CanvasTexture | null = null;
let cachedHeadlightBeamTex: THREE.CanvasTexture | null = null;

function getContactShadowTexture(): THREE.CanvasTexture {
  if (cachedContactShadowTex) return cachedContactShadowTex;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 10, 64, 64, 62);
  grad.addColorStop(0, 'rgba(3, 6, 10, 0.78)');
  grad.addColorStop(0.55, 'rgba(5, 9, 15, 0.45)');
  grad.addColorStop(1, 'rgba(5, 9, 15, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  cachedContactShadowTex = new THREE.CanvasTexture(c);
  return cachedContactShadowTex;
}

function getHeadlightBeamTexture(): THREE.CanvasTexture {
  if (cachedHeadlightBeamTex) return cachedHeadlightBeamTex;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 32, 128, 32);
  grad.addColorStop(0, 'rgba(254, 243, 199, 0.48)');
  grad.addColorStop(0.45, 'rgba(253, 230, 138, 0.18)');
  grad.addColorStop(1, 'rgba(253, 230, 138, 0.0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(0, 26);
  ctx.lineTo(128, 2);
  ctx.lineTo(128, 62);
  ctx.lineTo(0, 38);
  ctx.closePath();
  ctx.fill();
  cachedHeadlightBeamTex = new THREE.CanvasTexture(c);
  cachedHeadlightBeamTex.colorSpace = THREE.SRGBColorSpace;
  return cachedHeadlightBeamTex;
}

function createArmorPBRTextures(
  pattern: TankSpec['camoPattern'],
  primaryHex: string,
  secondaryHex: string,
  accentHex: string
): PBRTextureBundle {
  const key = `v2_${pattern}_${primaryHex}_${secondaryHex}_${accentHex}`;
  const cached = textureCache.get(key);
  if (cached) return cached;

  const S = 512;
  const diffCanvas = document.createElement('canvas');
  diffCanvas.width = S;
  diffCanvas.height = S;
  const dctx = diffCanvas.getContext('2d')!;

  // 1. Rolled Homogeneous Armor (RHA) Steel Base Coat + Subtle Vertical Baked AO
  const baseGrad = dctx.createLinearGradient(0, 0, 0, S);
  baseGrad.addColorStop(0, primaryHex);
  baseGrad.addColorStop(0.75, secondaryHex);
  baseGrad.addColorStop(1, '#1c1f1d');
  dctx.fillStyle = primaryHex;
  dctx.fillRect(0, 0, S, S);
  dctx.globalAlpha = 0.34;
  dctx.fillStyle = baseGrad;
  dctx.fillRect(0, 0, S, S);
  dctx.globalAlpha = 1.0;

  // 2. Authentic Military Camouflage Patterns
  if (pattern === 'nato' || pattern === 'arctic' || pattern === 'siege_khaki') {
    dctx.fillStyle = secondaryHex;
    for (let i = 0; i < 14; i++) {
      dctx.beginPath();
      const cx = ((i * 137) % 440) + 36;
      const cy = ((i * 193) % 440) + 36;
      dctx.ellipse(cx, cy, 88, 46, (i * 0.68) % Math.PI, 0, Math.PI * 2);
      dctx.fill();
    }
    dctx.fillStyle =
      pattern === 'arctic' ? '#f8fafc' : pattern === 'siege_khaki' ? '#231f18' : '#182116';
    for (let i = 0; i < 9; i++) {
      dctx.beginPath();
      dctx.ellipse(((i * 179) % 430) + 40, ((i * 107) % 430) + 40, 54, 27, i * 1.1, 0, Math.PI * 2);
      dctx.fill();
    }
  } else if (pattern === 'digital_olive') {
    dctx.fillStyle = secondaryHex;
    for (let y = 0; y < S; y += 24) {
      for (let x = 0; x < S; x += 24) {
        const hash = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
        const frac = hash - Math.floor(hash);
        if (frac > 0.52) {
          dctx.fillRect(x, y, 48, 24);
        } else if (frac < 0.16) {
          dctx.fillStyle = '#1b2419';
          dctx.fillRect(x, y, 24, 24);
          dctx.fillStyle = secondaryHex;
        }
      }
    }
  } else if (pattern === 'industrial') {
    dctx.fillStyle = secondaryHex;
    dctx.fillRect(0, 300, S, 212);
    dctx.save();
    dctx.beginPath();
    dctx.rect(0, 238, S, 54);
    dctx.clip();
    dctx.fillStyle = accentHex;
    dctx.fillRect(0, 238, S, 54);
    dctx.fillStyle = '#18181b';
    for (let sx = -80; sx < 600; sx += 52) {
      dctx.beginPath();
      dctx.moveTo(sx, 292);
      dctx.lineTo(sx + 26, 292);
      dctx.lineTo(sx + 54, 238);
      dctx.lineTo(sx + 28, 238);
      dctx.closePath();
      dctx.fill();
    }
    dctx.restore();
  } else if (pattern === 'stealth_carbon' || pattern === 'valkyrie_aero') {
    dctx.fillStyle = secondaryHex;
    dctx.beginPath();
    dctx.moveTo(0, 0);
    dctx.lineTo(300, 0);
    dctx.lineTo(170, S);
    dctx.lineTo(0, S);
    dctx.closePath();
    dctx.fill();

    // Subtle carbon-composite hex/weave lines
    dctx.strokeStyle = 'rgba(255,255,255,0.05)';
    dctx.lineWidth = 1;
    for (let y = 0; y < S; y += 12) {
      dctx.beginPath();
      dctx.moveTo(0, y);
      dctx.lineTo(S, y);
      dctx.stroke();
    }
    dctx.strokeStyle = accentHex;
    dctx.globalAlpha = 0.45;
    dctx.lineWidth = 4;
    dctx.strokeRect(20, 20, S - 40, S - 40);
    dctx.globalAlpha = 1;
  } else if (pattern === 'tesla_gunmetal') {
    dctx.fillStyle = secondaryHex;
    dctx.fillRect(0, 0, S, 184);
    dctx.strokeStyle = accentHex;
    dctx.lineWidth = 6;
    dctx.beginPath();
    dctx.moveTo(0, 188);
    dctx.lineTo(S, 188);
    dctx.stroke();
  }

  // 3. Cast-Steel Micro-Grain, Rain/Oil Grime Streaks & Lower Mud/Dust Weathering
  for (let i = 0; i < 4200; i++) {
    const gx = (i * 79) % S;
    const gy = (i * 131) % S;
    dctx.fillStyle = i % 3 === 0 ? 'rgba(255,255,255,0.055)' : 'rgba(0,0,0,0.08)';
    dctx.fillRect(gx, gy, 2, 2);
  }
  // Vertical oil & rain grime streaks from rivets
  for (let sx = 28; sx < S - 20; sx += 44) {
    const streakGrad = dctx.createLinearGradient(sx, 28, sx, 150);
    streakGrad.addColorStop(0, 'rgba(12, 15, 18, 0.28)');
    streakGrad.addColorStop(1, 'rgba(12, 15, 18, 0.0)');
    dctx.fillStyle = streakGrad;
    dctx.fillRect(sx - 2, 28, 5, 120);
  }
  // Lower-chassis battlefield mud/dust spatter
  const mudColor = pattern === 'arctic' ? 'rgba(226, 232, 240, 0.26)' : 'rgba(58, 48, 36, 0.32)';
  dctx.fillStyle = mudColor;
  for (let m = 0; m < 190; m++) {
    const mx = (m * 97) % S;
    const my = S - 105 + ((m * 43) % 105);
    const mr = 3 + (m % 8);
    dctx.beginPath();
    dctx.arc(mx, my, mr, 0, Math.PI * 2);
    dctx.fill();
  }

  // 4. Welded Armor Plate Seams, AO Shadow Grooves, Chipped Bare-Metal Edges & Tactical Chevron Stencil
  dctx.strokeStyle = 'rgba(0, 0, 0, 0.62)';
  dctx.lineWidth = 4;
  dctx.strokeRect(14, 14, 484, 234);
  dctx.strokeRect(14, 262, 234, 236);
  dctx.strokeRect(264, 262, 234, 236);

  // Chipped bare-steel edge wear highlights
  dctx.strokeStyle = 'rgba(226, 232, 240, 0.24)';
  dctx.lineWidth = 1.6;
  dctx.setLineDash([14, 9, 5, 12]);
  dctx.strokeRect(17, 17, 478, 228);
  dctx.strokeRect(17, 265, 228, 230);
  dctx.setLineDash([]);

  // Tactical NATO Military Unit Chevron Stencil
  dctx.save();
  dctx.strokeStyle = 'rgba(248, 250, 252, 0.36)';
  dctx.lineWidth = 6;
  dctx.beginPath();
  dctx.moveTo(356, 392);
  dctx.lineTo(382, 358);
  dctx.lineTo(408, 392);
  dctx.stroke();
  dctx.restore();

  // Raised Armor Bolts / Rivets with dark AO ring
  for (let rx = 32; rx <= 480; rx += 38) {
    for (const ry of [26, 234, 482]) {
      dctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
      dctx.beginPath();
      dctx.arc(rx + 1, ry + 2, 4.2, 0, Math.PI * 2);
      dctx.fill();
      dctx.fillStyle = 'rgba(226, 232, 240, 0.42)';
      dctx.beginPath();
      dctx.arc(rx, ry, 3.0, 0, Math.PI * 2);
      dctx.fill();
    }
  }

  // 5. High-Contrast 512x512 Bump Map (Weld Beads, Anti-Slip Coating, Recessed Panel Grooves, Bolts)
  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = S;
  bumpCanvas.height = S;
  const bctx = bumpCanvas.getContext('2d')!;
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, S, S);

  // Cast steel & anti-slip micro-texture
  for (let i = 0; i < 6500; i++) {
    const gx = (i * 73) % S;
    const gy = (i * 139) % S;
    bctx.fillStyle = i % 2 === 0 ? '#989898' : '#686868';
    bctx.fillRect(gx, gy, 2, 2);
  }
  // Anti-slip grit patch on upper hull deck
  bctx.fillStyle = 'rgba(195,195,195,0.35)';
  bctx.fillRect(42, 46, 428, 168);
  for (let i = 0; i < 2400; i++) {
    const ax = 44 + ((i * 61) % 424);
    const ay = 48 + ((i * 89) % 164);
    bctx.fillStyle = i % 2 === 0 ? '#bcbcbc' : '#585858';
    bctx.fillRect(ax, ay, 2, 2);
  }

  bctx.strokeStyle = '#1f1f1f';
  bctx.lineWidth = 6;
  bctx.strokeRect(14, 14, 484, 234);
  bctx.strokeRect(14, 262, 234, 236);
  bctx.strokeRect(264, 262, 234, 236);

  bctx.fillStyle = '#f0f0f0';
  for (let rx = 32; rx <= 480; rx += 38) {
    for (const ry of [26, 234, 482]) {
      bctx.beginPath();
      bctx.arc(rx, ry, 4.2, 0, Math.PI * 2);
      bctx.fill();
    }
  }

  // 6. 512x512 Roughness Map (Polished worn steel edges vs matte armor & dusty mud)
  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = S;
  roughCanvas.height = S;
  const rctx = roughCanvas.getContext('2d')!;
  rctx.fillStyle =
    pattern === 'stealth_carbon' || pattern === 'tesla_gunmetal' || pattern === 'valkyrie_aero'
      ? '#626262'
      : '#969696';
  rctx.fillRect(0, 0, S, S);
  // Polished low-roughness worn metal edges
  rctx.strokeStyle = '#2e2e2e';
  rctx.lineWidth = 8;
  rctx.strokeRect(14, 14, 484, 234);
  rctx.strokeRect(14, 262, 234, 236);
  // Matte high-roughness lower mud band
  rctx.fillStyle = 'rgba(215, 215, 215, 0.45)';
  rctx.fillRect(0, S - 95, S, 95);

  const diffuse = new THREE.CanvasTexture(diffCanvas);
  diffuse.wrapS = diffuse.wrapT = THREE.RepeatWrapping;
  diffuse.colorSpace = THREE.SRGBColorSpace;

  const bump = new THREE.CanvasTexture(bumpCanvas);
  bump.wrapS = bump.wrapT = THREE.RepeatWrapping;

  const roughness = new THREE.CanvasTexture(roughCanvas);
  roughness.wrapS = roughness.wrapT = THREE.RepeatWrapping;

  const bundle = { diffuse, bump, roughness };
  textureCache.set(key, bundle);
  return bundle;
}

function createTrackBeltTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#15181c';
  ctx.fillRect(0, 0, 256, 256);

  for (let y = 0; y < 256; y += 32) {
    // Forged steel track shoe frame
    ctx.fillStyle = '#333a43';
    ctx.fillRect(8, y + 3, 240, 22);
    // Deep link hinge shadow
    ctx.fillStyle = '#090b0e';
    ctx.fillRect(0, y + 26, 256, 6);
    // Twin octagonal NATO rubber road pads
    ctx.fillStyle = '#1f2329';
    ctx.fillRect(22, y + 6, 86, 15);
    ctx.fillRect(148, y + 6, 86, 15);
    // Polished steel grouser cleats & center guide tooth
    ctx.fillStyle = '#788494';
    ctx.fillRect(118, y + 4, 20, 19);
    ctx.fillRect(10, y + 8, 8, 12);
    ctx.fillRect(238, y + 8, 8, 12);
    // Subtle dried earth dust in track recesses
    ctx.fillStyle = 'rgba(110, 96, 78, 0.22)';
    ctx.fillRect(14, y + 23, 228, 3);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 5);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function buildDetailedTank(
  tankId: TankId,
  skinId: string = 'default'
): BuiltTankRig {
  const spec = getTankSpecById(tankId);
  const skin = CAMO_SKINS.find((s) => s.id === skinId);

  const primary = skin?.tintPrimary ?? spec.primaryColor;
  const secondary = skin?.tintSecondary ?? spec.secondaryColor;
  const accent = skin?.tintAccent ?? spec.accentColor;

  const pbr = createArmorPBRTextures(spec.camoPattern, primary, secondary, accent);
  const trackTexture = createTrackBeltTexture();

  const armorMat = new THREE.MeshStandardMaterial({
    map: pbr.diffuse,
    bumpMap: pbr.bump,
    bumpScale: 0.068,
    roughnessMap: pbr.roughness,
    roughness: 0.54,
    metalness: 0.5,
    envMapIntensity: 1.22,
  });

  const darkSteelMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#21272f'),
    bumpMap: pbr.bump,
    bumpScale: 0.036,
    roughness: 0.36,
    metalness: 0.82,
    envMapIntensity: 1.42,
  });

  const chromeMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#cbd5e1'),
    roughness: 0.17,
    metalness: 0.94,
    envMapIntensity: 1.55,
  });

  const accentMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(accent),
    roughness: 0.28,
    metalness: 0.68,
    envMapIntensity: 1.3,
  });

  const glowMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(accent),
    emissive: new THREE.Color(accent),
    emissiveIntensity: 1.08,
    roughness: 0.16,
  });

  const opticGlassMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#064e3b'),
    emissive: new THREE.Color('#047857'),
    emissiveIntensity: 0.35,
    roughness: 0.06,
    metalness: 0.92,
    envMapIntensity: 2.1,
  });

  const boreDarkMat = new THREE.MeshBasicMaterial({ color: '#05070b' });

  const trackMat = new THREE.MeshStandardMaterial({
    map: trackTexture,
    bumpMap: trackTexture,
    bumpScale: 0.065,
    roughness: 0.76,
    metalness: 0.34,
  });

  const root = new THREE.Group();

  // Ground Contact Ambient Occlusion Shadow Decal (grounds 60-ton tank onto terrain!)
  const contactShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(4.85, 3.35),
    new THREE.MeshBasicMaterial({
      map: getContactShadowTexture(),
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    })
  );
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.set(0, 0.03, 0);
  root.add(contactShadow);

  const hullGroup = new THREE.Group();
  root.add(hullGroup);

  const frostOverlayMeshes: THREE.Mesh[] = [];
  const wheels: THREE.Object3D[] = [];
  const hoverFans: THREE.Object3D[] = [];
  const headlightBeams: THREE.Mesh[] = [];

  // =====================================================
  // PART 1: Sloped Composite Armor Hull
  // =====================================================
  const hullShape = new THREE.Shape();
  if (tankId === 'phantom_stealth' || tankId === 'valkyrie_hover') {
    hullShape.moveTo(-1.92, 0.38);
    hullShape.lineTo(-1.48, 0.94);
    hullShape.lineTo(0.92, 0.98);
    hullShape.lineTo(2.08, 0.58);
    hullShape.lineTo(1.54, 0.28);
    hullShape.closePath();
  } else if (tankId === 'mole_breaker' || tankId === 'goliath_siege') {
    hullShape.moveTo(-1.9, 0.3);
    hullShape.lineTo(-1.68, 1.12);
    hullShape.lineTo(1.15, 1.14);
    hullShape.lineTo(1.86, 0.68);
    hullShape.lineTo(1.48, 0.24);
    hullShape.closePath();
  } else {
    hullShape.moveTo(-1.88, 0.34);
    hullShape.lineTo(-1.64, 0.97);
    hullShape.lineTo(0.98, 1.0);
    hullShape.lineTo(1.98, 0.62);
    hullShape.lineTo(1.48, 0.25);
    hullShape.closePath();
  }

  const hullWidth = 1.72;
  const hullGeo = new THREE.ExtrudeGeometry(hullShape, {
    depth: hullWidth,
    bevelEnabled: true,
    bevelThickness: 0.085,
    bevelSize: 0.075,
    bevelSegments: 3,
  });
  hullGeo.translate(0, 0, -hullWidth / 2);
  const uvAttr = hullGeo.attributes.uv;
  for (let i = 0; i < uvAttr.count; i++) {
    uvAttr.setXY(i, uvAttr.getX(i) * 0.35, uvAttr.getY(i) * 0.35);
  }
  const hullMesh = new THREE.Mesh(hullGeo, armorMat);
  hullMesh.castShadow = true;
  hullMesh.receiveShadow = true;
  hullGroup.add(hullMesh);
  frostOverlayMeshes.push(hullMesh);

  // =====================================================
  // PART 2: Engine Louver Deck, Armored Glacis Applique & Tow Shackles
  // =====================================================
  const engineDeck = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.1, 1.32), darkSteelMat);
  engineDeck.position.set(-1.14, 1.02, 0);
  engineDeck.castShadow = true;
  hullGroup.add(engineDeck);

  // Glacis spare armor plate + front tow hooks
  const glacisPlate = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.08, 1.24), darkSteelMat);
  glacisPlate.position.set(1.42, 0.84, 0);
  glacisPlate.rotation.z = -0.35;
  hullGroup.add(glacisPlate);

  for (const side of [-1, 1]) {
    const shackle = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.026, 8, 14), darkSteelMat);
    shackle.position.set(1.9, 0.52, side * 0.52);
    shackle.rotation.y = Math.PI / 2;
    hullGroup.add(shackle);
  }

  // =====================================================
  // PART 3..12: Running Gear (Tracks & 12 Roadwheels OR 4 Hover Lift Turbines!)
  // =====================================================
  if (tankId === 'valkyrie_hover') {
    // VALKYRIE HOVER: 4 High-Thrust Ducted Lift Turbine Pods + Swept Vector Aero Wings!
    const podOffsets = [
      { x: -1.25, z: -1.16 },
      { x: 1.18, z: -1.16 },
      { x: -1.25, z: 1.16 },
      { x: 1.18, z: 1.16 },
    ];
    for (const po of podOffsets) {
      const podGroup = new THREE.Group();
      podGroup.position.set(po.x, 0.36, po.z);
      podGroup.rotation.x = po.z > 0 ? 0.12 : -0.12;

      const shroud = new THREE.Mesh(
        new THREE.CylinderGeometry(0.46, 0.42, 0.32, 20, 1, true),
        armorMat
      );
      const outerRim = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.055, 10, 20), darkSteelMat);
      outerRim.rotation.x = Math.PI / 2;
      outerRim.position.y = 0.14;

      const glowRing = new THREE.Mesh(new THREE.TorusGeometry(0.35, 0.04, 8, 20), glowMat);
      glowRing.rotation.x = Math.PI / 2;
      glowRing.position.y = -0.12;

      const thrusterDisc = new THREE.Mesh(
        new THREE.CircleGeometry(0.34, 18),
        new THREE.MeshBasicMaterial({
          color: accent,
          transparent: true,
          opacity: 0.65,
          side: THREE.DoubleSide,
        })
      );
      thrusterDisc.rotation.x = Math.PI / 2;
      thrusterDisc.position.y = -0.06;

      // Spinning Rotor Blades inside duct
      const rotorGroup = new THREE.Group();
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.18, 12), chromeMat);
      rotorGroup.add(hub);
      for (let b = 0; b < 4; b++) {
        const blade = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.025, 0.11), chromeMat);
        blade.rotation.y = (b * Math.PI) / 4;
        rotorGroup.add(blade);
      }

      podGroup.add(shroud, outerRim, glowRing, thrusterDisc, rotorGroup);
      hullGroup.add(podGroup);
      hoverFans.push(rotorGroup);
    }

    // Swept Vector Side Stabilizer Wings
    for (const side of [-1, 1]) {
      const wing = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.08, 0.42), armorMat);
      wing.position.set(-0.15, 0.74, side * 1.12);
      wing.rotation.y = side * -0.24;
      wing.castShadow = true;
      hullGroup.add(wing);
    }
  } else {
    // Tracked Tanks: Left & Right Continuous Caterpillar Track Belts + 12 Roadwheels + Sprockets + ERA Skirts
    const trackShape = new THREE.Shape();
    trackShape.absarc(-1.4, 0.42, 0.37, Math.PI * 0.5, Math.PI * 1.5, false);
    trackShape.lineTo(1.4, 0.05);
    trackShape.absarc(1.4, 0.42, 0.37, -Math.PI * 0.5, Math.PI * 0.5, false);
    trackShape.lineTo(-1.4, 0.79);

    const trackHole = new THREE.Path();
    trackHole.absarc(-1.4, 0.42, 0.27, Math.PI * 0.5, Math.PI * 1.5, false);
    trackHole.lineTo(1.4, 0.15);
    trackHole.absarc(1.4, 0.42, 0.27, -Math.PI * 0.5, Math.PI * 0.5, false);
    trackHole.lineTo(-1.4, 0.69);
    trackShape.holes.push(trackHole);

    const trackBeltGeo = new THREE.ExtrudeGeometry(trackShape, {
      depth: 0.42,
      bevelEnabled: true,
      bevelThickness: 0.025,
      bevelSize: 0.025,
      bevelSegments: 2,
    });
    trackBeltGeo.translate(0, 0, -0.21);

    const roadWheelGeo = new THREE.CylinderGeometry(0.245, 0.245, 0.34, 18);
    roadWheelGeo.rotateX(Math.PI / 2);
    const tireRimGeo = new THREE.CylinderGeometry(0.17, 0.17, 0.36, 14);
    tireRimGeo.rotateX(Math.PI / 2);
    const hubCapGeo = new THREE.CylinderGeometry(0.09, 0.09, 0.38, 10);
    hubCapGeo.rotateX(Math.PI / 2);

    const sprocketGeo = new THREE.CylinderGeometry(0.28, 0.28, 0.36, 12);
    sprocketGeo.rotateX(Math.PI / 2);

    for (const side of [-1, 1]) {
      const zPos = side * 1.07;
      const beltMesh = new THREE.Mesh(trackBeltGeo, trackMat);
      beltMesh.position.z = zPos;
      beltMesh.castShadow = true;
      beltMesh.receiveShadow = true;
      hullGroup.add(beltMesh);

      const returnRollerGeo = new THREE.CylinderGeometry(0.095, 0.095, 0.3, 12);
      returnRollerGeo.rotateX(Math.PI / 2);

      for (let w = 0; w < 6; w++) {
        const wx = -1.2 + w * 0.48;
        const wheelGroup = new THREE.Group();
        wheelGroup.position.set(wx, 0.34, zPos);

        const rubber = new THREE.Mesh(roadWheelGeo, darkSteelMat);
        const steelDisc = new THREE.Mesh(tireRimGeo, armorMat);
        const hub = new THREE.Mesh(hubCapGeo, chromeMat);
        wheelGroup.add(rubber, steelDisc, hub);
        hullGroup.add(wheelGroup);
        wheels.push(wheelGroup);
      }

      // 3 Upper Track Return Rollers supporting upper track run
      for (const rx of [-0.88, 0.0, 0.88]) {
        const rRoller = new THREE.Mesh(returnRollerGeo, darkSteelMat);
        rRoller.position.set(rx, 0.63, zPos);
        hullGroup.add(rRoller);
        wheels.push(rRoller);
      }

      for (const sx of [-1.44, 1.44]) {
        const spGroup = new THREE.Group();
        spGroup.position.set(sx, 0.45, zPos);
        const spMesh = new THREE.Mesh(sprocketGeo, darkSteelMat);
        const spBolt = new THREE.Mesh(hubCapGeo, accentMat);
        spGroup.add(spMesh, spBolt);
        // Toothed drive sprocket lugs
        for (let t = 0; t < 8; t++) {
          const ang = (t * Math.PI * 2) / 8;
          const tooth = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.06, 0.34), chromeMat);
          tooth.position.set(Math.cos(ang) * 0.28, Math.sin(ang) * 0.28, 0);
          tooth.rotation.z = ang;
          spGroup.add(tooth);
        }
        hullGroup.add(spGroup);
        wheels.push(spGroup);
      }

      // ERA Reactive Armor Side Skirts + Front/Rear Armored Fenders & Mudflaps
      const skirtGroup = new THREE.Group();
      for (let b = 0; b < 5; b++) {
        const eraBlock = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.3, 0.13), armorMat);
        eraBlock.position.set(-1.18 + b * 0.6, 0.73, zPos + side * 0.2);
        eraBlock.rotation.x = side * 0.12;
        eraBlock.castShadow = true;
        skirtGroup.add(eraBlock);
      }
      const frontFender = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.12, 0.46), armorMat);
      frontFender.position.set(1.74, 0.75, zPos);
      frontFender.rotation.z = -0.35;

      const rearMudflap = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.28, 0.44), darkSteelMat);
      rearMudflap.position.set(-1.84, 0.56, zPos);
      rearMudflap.rotation.z = 0.22;

      // Braided Steel Recovery Tow Cable clamped along hull side
      const towCable = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 2.2, 8), chromeMat);
      towCable.rotation.z = Math.PI / 2;
      towCable.position.set(-0.1, 0.92, zPos * 0.82);

      skirtGroup.add(frontFender, rearMudflap, towCable);
      hullGroup.add(skirtGroup);
    }
  }

  // =====================================================
  // PART 13: Dual Rear Diesel Exhaust Pipes & Weather-Reactive Tactical Headlights
  // =====================================================
  const exhaustPoints: THREE.Object3D[] = [];
  const pipeGeo = new THREE.CylinderGeometry(0.085, 0.095, 0.4, 12);
  pipeGeo.rotateZ(Math.PI / 3);
  const beamGeo = new THREE.PlaneGeometry(3.4, 1.35);
  beamGeo.translate(1.7, 0, 0);

  for (const side of [-1, 1]) {
    const pipe = new THREE.Mesh(pipeGeo, darkSteelMat);
    pipe.position.set(-1.9, 0.8, side * 0.54);
    hullGroup.add(pipe);

    const emitter = new THREE.Object3D();
    emitter.position.set(-2.06, 0.9, side * 0.54);
    hullGroup.add(emitter);
    exhaustPoints.push(emitter);

    const lampHousing = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.095, 0.13, 12), darkSteelMat);
    lampHousing.rotation.z = Math.PI / 2;
    lampHousing.position.set(1.82, 0.74, side * 0.64);
    const lampLens = new THREE.Mesh(
      new THREE.CylinderGeometry(0.07, 0.07, 0.14, 12),
      new THREE.MeshStandardMaterial({
        color: '#fef3c7',
        emissive: '#fbbf24',
        emissiveIntensity: 1.25,
      })
    );
    lampLens.rotation.z = Math.PI / 2;
    lampLens.position.copy(lampHousing.position);

    // Volumetric Headlight Cone (illuminates automatically in Rainstorm, Blizzard & Sunset!)
    const beamMesh = new THREE.Mesh(
      beamGeo,
      new THREE.MeshBasicMaterial({
        map: getHeadlightBeamTexture(),
        transparent: true,
        opacity: 0.55,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    beamMesh.position.set(1.88, 0.72, side * 0.64);
    beamMesh.rotation.z = -0.14;
    beamMesh.visible = false;
    headlightBeams.push(beamMesh);

    hullGroup.add(lampHousing, lampLens, beamMesh);
  }

  // =====================================================
  // PART 14: Turret Ring Collar, Armored Turret, Smoke Launchers, Periscopes & Roof MG
  // =====================================================
  const turretGroup = new THREE.Group();
  turretGroup.position.set(-0.08, 1.02, 0);
  hullGroup.add(turretGroup);

  const turretCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.76, 0.8, 0.12, 24), darkSteelMat);
  turretCollar.position.y = 0.02;
  turretGroup.add(turretCollar);

  const turretShape = new THREE.Shape();
  if (tankId === 'phantom_stealth' || tankId === 'valkyrie_hover') {
    turretShape.moveTo(-1.12, 0.04);
    turretShape.lineTo(-0.82, 0.56);
    turretShape.lineTo(0.5, 0.58);
    turretShape.lineTo(1.12, 0.18);
    turretShape.closePath();
  } else if (tankId === 'goliath_siege') {
    turretShape.moveTo(-1.22, 0.04);
    turretShape.lineTo(-1.05, 0.76);
    turretShape.lineTo(0.52, 0.78);
    turretShape.lineTo(1.02, 0.28);
    turretShape.closePath();
  } else if (tankId === 'hydra_mlrs') {
    turretShape.moveTo(-0.98, 0.04);
    turretShape.lineTo(-0.86, 0.48);
    turretShape.lineTo(0.56, 0.48);
    turretShape.lineTo(0.84, 0.14);
    turretShape.closePath();
  } else {
    turretShape.moveTo(-1.12, 0.04);
    turretShape.lineTo(-0.86, 0.62);
    turretShape.lineTo(0.5, 0.64);
    turretShape.lineTo(1.04, 0.24);
    turretShape.closePath();
  }

  const tWidth = 1.3;
  const turretGeo = new THREE.ExtrudeGeometry(turretShape, {
    depth: tWidth,
    bevelEnabled: true,
    bevelThickness: 0.09,
    bevelSize: 0.085,
    bevelSegments: 3,
  });
  turretGeo.translate(0, 0, -tWidth / 2);
  const tUv = turretGeo.attributes.uv;
  for (let i = 0; i < tUv.count; i++) {
    tUv.setXY(i, tUv.getX(i) * 0.4, tUv.getY(i) * 0.4);
  }
  const turretMesh = new THREE.Mesh(turretGeo, armorMat);
  turretMesh.castShadow = true;
  turretMesh.receiveShadow = true;
  turretGroup.add(turretMesh);
  frostOverlayMeshes.push(turretMesh);

  // Turret Cheek 2x3 Smoke Grenade Dischargers
  const smokeTubeGeo = new THREE.CylinderGeometry(0.038, 0.038, 0.22, 8);
  smokeTubeGeo.rotateZ(-Math.PI / 3);
  for (const side of [-1, 1]) {
    for (let s = 0; s < 3; s++) {
      const tube = new THREE.Mesh(smokeTubeGeo, darkSteelMat);
      tube.position.set(0.32 + s * 0.09, 0.36 + s * 0.04, side * 0.75);
      tube.rotation.y = side * 0.22;
      turretGroup.add(tube);
    }
  }

  // Commander Cupola + 6 Coated Periscope Vision Blocks + Roof Heavy MG + CITV Thermal Optic
  const cupolaY = tankId === 'goliath_siege' ? 0.82 : 0.68;
  const cupola = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.31, 0.16, 16), darkSteelMat);
  cupola.position.set(-0.28, cupolaY, -0.26);
  turretGroup.add(cupola);

  for (let p = 0; p < 6; p++) {
    const pang = (p * Math.PI * 2) / 6;
    const periscope = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.055, 0.07), opticGlassMat);
    periscope.position.set(
      -0.28 + Math.cos(pang) * 0.24,
      cupolaY + 0.06,
      -0.26 + Math.sin(pang) * 0.24
    );
    periscope.rotation.y = -pang;
    turretGroup.add(periscope);
  }

  // Roof Heavy Machine Gun (Pintle + Ammo Box + Receiver + Chrome Barrel)
  const mgPintle = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.2, 8), darkSteelMat);
  mgPintle.position.set(-0.18, cupolaY + 0.16, -0.26);
  const mgReceiver = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.1, 0.08), darkSteelMat);
  mgReceiver.position.set(-0.1, cupolaY + 0.25, -0.26);
  const mgAmmoBox = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.12, 0.1), accentMat);
  mgAmmoBox.position.set(-0.12, cupolaY + 0.22, -0.36);
  const mgBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.022, 0.48, 8), chromeMat);
  mgBarrel.rotation.z = -Math.PI / 2;
  mgBarrel.position.set(0.26, cupolaY + 0.26, -0.26);
  turretGroup.add(mgPintle, mgReceiver, mgAmmoBox, mgBarrel);

  const citvBody = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.25, 0.22), darkSteelMat);
  citvBody.position.set(0.2, cupolaY + 0.03, 0.32);
  const citvLens = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.11, 0.14), opticGlassMat);
  citvLens.position.set(0.3, cupolaY + 0.04, 0.32);
  turretGroup.add(citvBody, citvLens);

  // =====================================================
  // PART 15: Flexible Swaying Whip Antenna
  // =====================================================
  const antennaPivot = new THREE.Group();
  antennaPivot.position.set(-0.84, cupolaY - 0.08, 0.46);
  turretGroup.add(antennaPivot);

  const antBase = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, 0.12, 8), darkSteelMat);
  const antRod = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.026, 1.2, 8), chromeMat);
  antRod.position.y = 0.6;
  const antTip = new THREE.Mesh(new THREE.SphereGeometry(0.042, 8, 8), glowMat);
  antTip.position.y = 1.22;
  antennaPivot.add(antBase, antRod, antTip);

  // =====================================================
  // PART 16..22: Gun Pivot, Mantlet & Signature Weapon Systems for All 8 Tanks
  // =====================================================
  const gunPivot = new THREE.Group();
  gunPivot.position.set(0.76, tankId === 'goliath_siege' ? 0.44 : 0.36, 0);
  turretGroup.add(gunPivot);

  const recoilGroup = new THREE.Group();
  gunPivot.add(recoilGroup);

  const mantlet = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.36, 0.58), darkSteelMat);
  mantlet.castShadow = true;
  recoilGroup.add(mantlet);

  const muzzlePoint = new THREE.Object3D();
  let specialSpinPart: THREE.Object3D | undefined;
  const arcBolts: THREE.Line[] = [];

  if (tankId === 'titan_k9') {
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 2.45, 18), darkSteelMat);
    barrel.rotation.z = -Math.PI / 2;
    barrel.position.x = 1.26;
    barrel.castShadow = true;

    const thermalSleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.9, 16), armorMat);
    thermalSleeve.rotation.z = -Math.PI / 2;
    thermalSleeve.position.x = 0.72;

    const evacuator = new THREE.Mesh(new THREE.CylinderGeometry(0.165, 0.165, 0.5, 18), armorMat);
    evacuator.rotation.z = -Math.PI / 2;
    evacuator.position.x = 1.32;
    evacuator.castShadow = true;

    const muzzleBrake = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.25, 0.3), darkSteelMat);
    muzzleBrake.position.x = 2.52;
    const muzzleVent = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.27, 0.16), accentMat);
    muzzleVent.position.x = 2.52;

    recoilGroup.add(barrel, thermalSleeve, evacuator, muzzleBrake, muzzleVent);
    muzzlePoint.position.set(2.7, 0, 0);

    const bustle = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.36, 1.12), darkSteelMat);
    bustle.position.set(-1.16, 0.38, 0);
    turretGroup.add(bustle);
  } else if (tankId === 'mole_breaker') {
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.155, 0.175, 1.5, 18), darkSteelMat);
    barrel.rotation.z = -Math.PI / 2;
    barrel.position.x = 0.8;
    barrel.castShadow = true;

    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.36, 16), accentMat);
    collar.rotation.z = -Math.PI / 2;
    collar.position.x = 0.55;

    const heavyBrake = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.18, 0.28, 12), darkSteelMat);
    heavyBrake.rotation.z = -Math.PI / 2;
    heavyBrake.position.x = 1.58;

    recoilGroup.add(barrel, collar, heavyBrake);
    muzzlePoint.position.set(1.75, 0, 0);

    // Massive Front Rotating Tungsten Excavator Drill + Hydraulic Arms
    const drillMount = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.48, 1.32), darkSteelMat);
    drillMount.position.set(1.82, 0.48, 0);
    hullGroup.add(drillMount);

    const drillGroup = new THREE.Group();
    drillGroup.position.set(2.0, 0.48, 0);
    const drillCone = new THREE.Mesh(new THREE.ConeGeometry(0.45, 1.26, 14), chromeMat);
    drillCone.rotation.z = -Math.PI / 2;
    drillCone.position.x = 0.56;
    drillCone.castShadow = true;
    drillGroup.add(drillCone);

    for (let r = 0; r < 3; r++) {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.36 - r * 0.095, 0.042, 8, 18),
        accentMat
      );
      ring.rotation.y = Math.PI / 2;
      ring.rotation.x = 0.35;
      ring.position.x = 0.18 + r * 0.28;
      drillGroup.add(ring);
    }
    hullGroup.add(drillGroup);
    specialSpinPart = drillGroup;
  } else if (tankId === 'hydra_mlrs') {
    const podBox = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.76, 1.02), armorMat);
    podBox.position.set(0.5, 0.18, 0);
    podBox.castShadow = true;
    recoilGroup.add(podBox);

    const tubeGeo = new THREE.CylinderGeometry(0.1, 0.1, 1.52, 12);
    tubeGeo.rotateZ(-Math.PI / 2);
    const tipGeo = new THREE.ConeGeometry(0.082, 0.2, 10);
    tipGeo.rotateZ(-Math.PI / 2);

    for (let row = -1; row <= 1; row++) {
      for (let col = -1; col <= 1; col++) {
        const tube = new THREE.Mesh(tubeGeo, darkSteelMat);
        tube.position.set(0.5, 0.18 + row * 0.22, col * 0.28);
        const warhead = new THREE.Mesh(tipGeo, accentMat);
        warhead.position.set(1.28, 0.18 + row * 0.22, col * 0.28);
        recoilGroup.add(tube, warhead);
      }
    }
    muzzlePoint.position.set(1.42, 0.18, 0);

    const radarGroup = new THREE.Group();
    radarGroup.position.set(-0.5, 0.65, 0.24);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 0.24, 8), darkSteelMat);
    const dish = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.36, 0.74), accentMat);
    dish.position.y = 0.24;
    dish.rotation.z = -0.22;
    radarGroup.add(mast, dish);
    turretGroup.add(radarGroup);
    specialSpinPart = radarGroup;
  } else if (tankId === 'phantom_stealth') {
    const shroud = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.3, 0.42), armorMat);
    shroud.position.x = 0.48;
    recoilGroup.add(shroud);

    for (const vSide of [-1, 1]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(2.45, 0.09, 0.26), darkSteelMat);
      rail.position.set(1.3, vSide * 0.1, 0);
      rail.castShadow = true;
      recoilGroup.add(rail);
    }
    for (let c = 0; c < 5; c++) {
      const coil = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.26, 0.3), glowMat);
      coil.position.set(0.98 + c * 0.36, 0, 0);
      recoilGroup.add(coil);
    }
    muzzlePoint.position.set(2.58, 0, 0);
  } else if (tankId === 'frost_warden') {
    for (const zSide of [-1, 1]) {
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.105, 2.02, 16), chromeMat);
      barrel.rotation.z = -Math.PI / 2;
      barrel.position.set(1.06, 0, zSide * 0.2);
      barrel.castShadow = true;

      const cryoJacket = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.76, 14), armorMat);
      cryoJacket.rotation.z = -Math.PI / 2;
      cryoJacket.position.set(0.76, 0, zSide * 0.2);

      const cryoTip = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.24, 14), glowMat);
      cryoTip.rotation.z = -Math.PI / 2;
      cryoTip.position.set(2.04, 0, zSide * 0.2);

      recoilGroup.add(barrel, cryoJacket, cryoTip);
    }
    muzzlePoint.position.set(2.2, 0, 0);

    const tankGeo = new THREE.CylinderGeometry(0.23, 0.23, 0.96, 16);
    tankGeo.rotateX(Math.PI / 2);
    for (const ty of [0.24, 0.56]) {
      const cryoTank = new THREE.Mesh(
        tankGeo,
        new THREE.MeshStandardMaterial({
          color: '#bae6fd',
          metalness: 0.72,
          roughness: 0.2,
          envMapIntensity: 1.4,
        })
      );
      cryoTank.position.set(-1.2, ty, 0);
      turretGroup.add(cryoTank);
    }
  } else if (tankId === 'volt_tesla') {
    const copperMat = new THREE.MeshStandardMaterial({
      color: '#d97706',
      metalness: 0.88,
      roughness: 0.2,
      envMapIntensity: 1.45,
    });

    const coreRod = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.125, 1.82, 16), chromeMat);
    coreRod.rotation.z = -Math.PI / 2;
    coreRod.position.x = 0.96;
    recoilGroup.add(coreRod);

    for (let k = 0; k < 4; k++) {
      const toroid = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.044, 10, 20), copperMat);
      toroid.rotation.y = Math.PI / 2;
      toroid.position.x = 0.54 + k * 0.35;
      recoilGroup.add(toroid);
    }

    const emitterOrb = new THREE.Mesh(new THREE.SphereGeometry(0.17, 16, 16), glowMat);
    emitterOrb.position.x = 1.92;
    recoilGroup.add(emitterOrb);

    for (let p = 0; p < 3; p++) {
      const ang = (p * Math.PI * 2) / 3;
      const prong = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.05, 0.05), copperMat);
      prong.position.set(1.82, Math.cos(ang) * 0.23, Math.sin(ang) * 0.23);
      recoilGroup.add(prong);
    }
    muzzlePoint.position.set(2.14, 0, 0);

    for (const side of [-1, 1]) {
      const coilTower = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.16, 0.44, 14), copperMat);
      coilTower.position.set(-0.64, 0.7, side * 0.37);
      const topSphere = new THREE.Mesh(new THREE.SphereGeometry(0.15, 14, 14), glowMat);
      topSphere.position.set(-0.64, 0.98, side * 0.37);
      turretGroup.add(coilTower, topSphere);
    }

    const arcMat = new THREE.LineBasicMaterial({ color: '#7dd3fc' });
    for (let a = 0; a < 2; a++) {
      const pts = Array.from({ length: 6 }, (_, idx) =>
        new THREE.Vector3(-0.64, 0.98, -0.37 + idx * 0.148)
      );
      const arcGeo = new THREE.BufferGeometry().setFromPoints(pts);
      const arcLine = new THREE.Line(arcGeo, arcMat);
      turretGroup.add(arcLine);
      arcBolts.push(arcLine);
    }
  } else if (tankId === 'goliath_siege') {
    // TANK 7: GOLIATH SIEGE — Super-Heavy 240mm Siege Howitzer + Twin Hydraulic Cylinders + Rear Stabilizer Spade + Crane
    const heavyBarrel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.22, 2.38, 20),
      darkSteelMat
    );
    heavyBarrel.rotation.z = -Math.PI / 2;
    heavyBarrel.position.x = 1.24;
    heavyBarrel.castShadow = true;

    // Twin upper hydraulic recoil cylinders
    for (const zSide of [-1, 1]) {
      const hydro = new THREE.Mesh(
        new THREE.CylinderGeometry(0.065, 0.065, 1.35, 12),
        chromeMat
      );
      hydro.rotation.z = -Math.PI / 2;
      hydro.position.set(0.75, 0.22, zSide * 0.14);
      recoilGroup.add(hydro);
    }

    const siegeCollar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.26, 0.26, 0.44, 18),
      armorMat
    );
    siegeCollar.rotation.z = -Math.PI / 2;
    siegeCollar.position.x = 0.92;

    const multiBaffleBrake = new THREE.Mesh(
      new THREE.BoxGeometry(0.46, 0.36, 0.44),
      darkSteelMat
    );
    multiBaffleBrake.position.x = 2.46;
    const warningBand = new THREE.Mesh(
      new THREE.CylinderGeometry(0.2, 0.2, 0.14, 18),
      accentMat
    );
    warningBand.rotation.z = -Math.PI / 2;
    warningBand.position.x = 2.02;

    recoilGroup.add(heavyBarrel, siegeCollar, multiBaffleBrake, warningBand);
    muzzlePoint.position.set(2.74, 0, 0);

    // Rear Hydraulic Earth-Anchor Recoil Spade
    const spadeArmL = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.1, 0.12), darkSteelMat);
    spadeArmL.position.set(-2.08, 0.34, -0.52);
    spadeArmL.rotation.z = 0.32;
    const spadeArmR = spadeArmL.clone();
    spadeArmR.position.z = 0.52;
    const spadeBlade = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.38, 1.36), armorMat);
    spadeBlade.position.set(-2.38, 0.22, 0);
    spadeBlade.rotation.z = -0.25;
    hullGroup.add(spadeArmL, spadeArmR, spadeBlade);

    // Turret Ammo-Loading Crane Boom
    const craneBoom = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.1, 0.12), accentMat);
    craneBoom.position.set(-0.72, 0.86, 0.48);
    turretGroup.add(craneBoom);
  } else if (tankId === 'valkyrie_hover') {
    // TANK 8: VALKYRIE HOVER — Twin Graviton Accelerator Cannons + Top Tactical Drone Pod!
    const coreHousing = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.32, 0.52), armorMat);
    coreHousing.position.x = 0.55;
    recoilGroup.add(coreHousing);

    for (const zSide of [-1, 1]) {
      const upperRail = new THREE.Mesh(new THREE.BoxGeometry(2.25, 0.075, 0.14), chromeMat);
      upperRail.position.set(1.22, 0.08, zSide * 0.17);
      const lowerRail = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.075, 0.14), darkSteelMat);
      lowerRail.position.set(1.15, -0.08, zSide * 0.17);
      const plasmaStrip = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.045, 0.08), glowMat);
      plasmaStrip.position.set(1.18, 0, zSide * 0.17);
      recoilGroup.add(upperRail, lowerRail, plasmaStrip);
    }
    muzzlePoint.position.set(2.42, 0, 0);

    // Top Tactical Drone Launch Bay
    const dronePod = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.24, 0.52), darkSteelMat);
    dronePod.position.set(-0.72, 0.68, 0);
    const droneAccent = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.06, 0.44), accentMat);
    droneAccent.position.set(-0.72, 0.81, 0);
    turretGroup.add(dronePod, droneAccent);
  }

  // Hollow dark cannon bore cavity right inside the muzzle opening for authentic gun realism
  if (tankId !== 'hydra_mlrs' && tankId !== 'volt_tesla') {
    const boreRadius = tankId === 'goliath_siege' ? 0.13 : tankId === 'mole_breaker' ? 0.11 : 0.068;
    const boreHole = new THREE.Mesh(
      new THREE.CylinderGeometry(boreRadius, boreRadius, 0.08, 14),
      boreDarkMat
    );
    boreHole.rotation.z = -Math.PI / 2;
    boreHole.position.set(muzzlePoint.position.x - 0.03, muzzlePoint.position.y, 0);
    recoilGroup.add(boreHole);
  }

  recoilGroup.add(muzzlePoint);

  let recoilOffset = 0;
  let recoilVel = 0;
  let antennaKick = 0;
  let facingDir: 1 | -1 = 1;

  const setFacing = (dir: 1 | -1) => {
    facingDir = dir;
    hullGroup.scale.x = dir;
  };

  const setBarrelElevation = (rad: number) => {
    const clamped = Math.max(-0.18, Math.min(1.43, rad));
    gunPivot.rotation.z = clamped;
  };

  const triggerRecoil = () => {
    recoilOffset = tankId === 'goliath_siege' ? -0.52 : -0.38;
    recoilVel = 1.75;
    antennaKick = 0.52;
  };

  const setWeatherSurface = (weather: 'clear' | 'sunset' | 'rainstorm' | 'blizzard') => {
    if (weather === 'rainstorm') {
      // Wet rain-slicked steel sheen + tactical headlights cutting through the downpour
      armorMat.roughness = 0.27;
      armorMat.metalness = 0.58;
      armorMat.envMapIntensity = 1.75;
      armorMat.emissive.set('#000000');
      armorMat.emissiveIntensity = 0;
      trackMat.roughness = 0.45;
      for (const b of headlightBeams) {
        b.visible = true;
        (b.material as THREE.MeshBasicMaterial).opacity = 0.62;
      }
    } else if (weather === 'blizzard') {
      // Cold frosted armor dusting + warm headlights cutting through blizzard fog
      armorMat.roughness = 0.62;
      armorMat.metalness = 0.44;
      armorMat.envMapIntensity = 1.45;
      armorMat.emissive.set('#cbd5e1');
      armorMat.emissiveIntensity = 0.08;
      trackMat.roughness = 0.82;
      for (const b of headlightBeams) {
        b.visible = true;
        (b.material as THREE.MeshBasicMaterial).opacity = 0.52;
      }
    } else if (weather === 'sunset') {
      // Warm dusk rim reflections + subtle dusk headlight beams
      armorMat.roughness = 0.48;
      armorMat.metalness = 0.52;
      armorMat.envMapIntensity = 1.5;
      armorMat.emissive.set('#000000');
      armorMat.emissiveIntensity = 0;
      trackMat.roughness = 0.74;
      for (const b of headlightBeams) {
        b.visible = true;
        (b.material as THREE.MeshBasicMaterial).opacity = 0.34;
      }
    } else {
      // Standard sunny battlefield matte-satin military coat
      armorMat.roughness = 0.54;
      armorMat.metalness = 0.5;
      armorMat.envMapIntensity = 1.22;
      armorMat.emissive.set('#000000');
      armorMat.emissiveIntensity = 0;
      trackMat.roughness = 0.76;
      for (const b of headlightBeams) {
        b.visible = false;
      }
    }
  };

  const updateAnimation = (dt: number, time: number, windStrength: number) => {
    if (recoilOffset < 0 || Math.abs(recoilVel) > 0.001) {
      recoilOffset += recoilVel * dt;
      if (recoilOffset >= 0) {
        recoilOffset = 0;
        recoilVel = 0;
      } else {
        recoilVel += 3.3 * dt;
      }
      recoilGroup.position.x = recoilOffset;
    }

    antennaKick *= Math.exp(-4.5 * dt);
    const windBend = windStrength * 0.07 * facingDir;
    antennaPivot.rotation.z =
      -0.08 + windBend + Math.sin(time * 5.4) * (0.04 + Math.abs(windStrength) * 0.025) - antennaKick;
    antennaPivot.rotation.x = Math.cos(time * 4.1) * 0.03;

    if (specialSpinPart) {
      if (tankId === 'mole_breaker') {
        specialSpinPart.rotation.x += dt * 8.0;
      } else if (tankId === 'hydra_mlrs') {
        specialSpinPart.rotation.y += dt * 2.2;
      }
    }

    // Valkyrie Hover levitation bobbing & high-speed turbine rotor spin
    if (tankId === 'valkyrie_hover') {
      hullGroup.position.y = 0.16 + Math.sin(time * 3.4) * 0.085;
      for (const fan of hoverFans) {
        fan.rotation.y += dt * 22.0;
      }
    }

    if (arcBolts.length > 0) {
      for (const bolt of arcBolts) {
        const pos = bolt.geometry.attributes.position as THREE.BufferAttribute;
        for (let i = 1; i < pos.count - 1; i++) {
          const t = i / (pos.count - 1);
          pos.setXYZ(
            i,
            -0.64 + (Math.random() - 0.5) * 0.15,
            0.98 + Math.sin(t * Math.PI) * 0.15 + (Math.random() - 0.5) * 0.15,
            -0.37 + t * 0.74
          );
        }
        pos.needsUpdate = true;
      }
    }
  };

  setBarrelElevation(0.32);

  return {
    root,
    hullGroup,
    turretGroup,
    gunPivot,
    recoilGroup,
    muzzlePoint,
    antennaPivot,
    exhaustPoints,
    specialSpinPart,
    hoverFans,
    arcBolts,
    wheels,
    trackTexture,
    frostOverlayMeshes,
    setBarrelElevation,
    setFacing,
    triggerRecoil,
    setWeatherSurface,
    updateAnimation,
  };
}

/**
 * Generates crisp 3D PBR Studio Thumbnails for all 8 Hangar cards
 */
export class TankStudioThumbnailGenerator {
  private cache = new Map<string, string>();

  public generateAll(skinId: string = 'default'): Map<TankId, string> {
    const ids = TANK_SPECS.map((t) => t.id);
    const result = new Map<TankId, string>();

    const allCached = ids.every((id) => this.cache.has(`${id}_${skinId}`));
    if (allCached) {
      for (const id of ids) {
        result.set(id, this.cache.get(`${id}_${skinId}`)!);
      }
      return result;
    }

    const canvas = document.createElement('canvas');
    canvas.width = 460;
    canvas.height = 270;

    const renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: true,
    });
    renderer.setSize(460, 270, false);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.22;

    const scene = new THREE.Scene();
    const envTex = buildRealisticPMREMEnvironment(renderer, '#93c5fd', '#fffbeb', '#0f172a');
    scene.environment = envTex;

    const camera = new THREE.PerspectiveCamera(32, 460 / 270, 0.1, 50);
    camera.position.set(5.1, 2.65, 5.6);
    camera.lookAt(0.25, 0.88, 0);

    const hemi = new THREE.HemisphereLight('#dbeafe', '#1e293b', 1.2);
    const keyLight = new THREE.DirectionalLight('#fffbeb', 2.5);
    keyLight.position.set(6, 10, 7);
    const rimLight = new THREE.DirectionalLight('#60a5fa', 1.6);
    rimLight.position.set(-6, 4, -5);

    const pedestal = new THREE.Mesh(
      new THREE.CylinderGeometry(2.65, 2.85, 0.18, 40),
      new THREE.MeshStandardMaterial({
        color: '#172230',
        metalness: 0.65,
        roughness: 0.3,
      })
    );
    pedestal.position.y = -0.09;
    const pedestalRing = new THREE.Mesh(
      new THREE.RingGeometry(2.48, 2.58, 48),
      new THREE.MeshBasicMaterial({ color: '#f4a62a', side: THREE.DoubleSide })
    );
    pedestalRing.rotation.x = -Math.PI / 2;
    pedestalRing.position.y = 0.01;

    scene.add(hemi, keyLight, rimLight, pedestal, pedestalRing);

    for (const id of ids) {
      const cacheKey = `${id}_${skinId}`;
      if (this.cache.has(cacheKey)) {
        result.set(id, this.cache.get(cacheKey)!);
        continue;
      }
      const rig = buildDetailedTank(id, skinId);
      rig.setBarrelElevation(0.28);
      rig.root.rotation.y = -0.38;
      rig.updateAnimation(0.016, 1.2, 0.5);
      scene.add(rig.root);

      renderer.render(scene, camera);
      const dataUrl = canvas.toDataURL('image/png');
      this.cache.set(cacheKey, dataUrl);
      result.set(id, dataUrl);

      scene.remove(rig.root);
    }

    envTex.dispose();
    renderer.dispose();
    return result;
  }
}
