import * as THREE from 'three';
import { disposeGeometries } from '../core/dispose';
import { TERRAIN_CONCEPTS, TerrainConceptId, TerrainConceptSpec, getTerrainConceptById } from '../entities/TankSpecs';

export const BATTLEFIELD_WIDTH = 100; // 100m = 1000px scale
export const MIN_X = -50;
export const MAX_X = 50;
export const WATER_LEVEL = 0.0;
export const BEDROCK_BOTTOM = -7.5;

const SAMPLE_COUNT = 401; // 0.25m resolution
const STEP_X = BATTLEFIELD_WIDTH / (SAMPLE_COUNT - 1);
const CHUNK_COUNT = 10;
const SAMPLES_PER_CHUNK = 40;
const HALF_DEPTH_Z = 6.6;
const Z_SLICES = 8;

interface SurfaceProp {
  mesh: THREE.Object3D;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  rotVel: THREE.Vector3;
  falling: boolean;
  splashed: boolean;
  baseOffset: number;
}

interface SplashRing {
  mesh: THREE.Mesh;
  age: number;
  maxAge: number;
}

function hash2D(x: number, y: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function valueNoise2D(x: number, y: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);

  const a = hash2D(xi, yi);
  const b = hash2D(xi + 1, yi);
  const c = hash2D(xi, yi + 1);
  const d = hash2D(xi + 1, yi + 1);

  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}

function ridgedFbm(x: number, y: number): number {
  let sum = 0;
  let amp = 0.55;
  let freq = 1.0;
  for (let o = 0; o < 4; o++) {
    const n = 1.0 - Math.abs(valueNoise2D(x * freq, y * freq) * 2.0 - 1.0);
    sum += n * n * amp;
    freq *= 2.05;
    amp *= 0.48;
  }
  return sum;
}

export class TerrainSystem {
  public readonly group = new THREE.Group();
  public currentConceptId: TerrainConceptId = 'emerald_highlands';

  private initialHeights = new Float32Array(SAMPLE_COUNT);
  private heights = new Float32Array(SAMPLE_COUNT);
  private underArchBottom = new Float32Array(SAMPLE_COUNT); // > BEDROCK_BOTTOM for suspended bridges!
  private scorch = new Float32Array(SAMPLE_COUNT);

  private chunkTopMeshes: THREE.Mesh[] = [];
  private chunkCliffMeshes: THREE.Mesh[] = [];
  private terrainMat: THREE.MeshStandardMaterial;
  private cliffMat: THREE.MeshStandardMaterial;

  private waterMesh: THREE.Mesh;
  private waterGeo: THREE.PlaneGeometry;
  private waterBasePos: Float32Array;
  private seaBedMesh: THREE.Mesh;

  private mountainMesh!: THREE.Mesh;
  private propsGroup = new THREE.Group();
  private seaPropsGroup = new THREE.Group();
  private props: SurfaceProp[] = [];
  private splashRings: SplashRing[] = [];
  private weatherWaterTint = '#0e5a8a';

  constructor(scene: THREE.Scene) {
    scene.add(this.group);
    this.group.add(this.propsGroup, this.seaPropsGroup);

    const detailTex = this.createDetailAlbedoTexture();
    const rockBump = this.createRockFractureBumpTexture();

    this.terrainMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: detailTex,
      bumpMap: rockBump,
      bumpScale: 0.16,
      roughness: 0.82,
      metalness: 0.08,
      envMapIntensity: 0.65,
    });

    this.cliffMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: detailTex,
      bumpMap: rockBump,
      bumpScale: 0.24,
      roughness: 0.86,
      metalness: 0.1,
      envMapIntensity: 0.7,
      side: THREE.DoubleSide,
    });

    // Reflective Water / Molten Lava Surface
    this.waterGeo = new THREE.PlaneGeometry(520, 320, 80, 36);
    this.waterGeo.rotateX(-Math.PI / 2);
    this.waterBasePos = Float32Array.from(
      (this.waterGeo.attributes.position as THREE.BufferAttribute).array
    );

    const waterMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#0e5a8a'),
      bumpMap: rockBump,
      bumpScale: 0.03,
      roughness: 0.12,
      metalness: 0.78,
      envMapIntensity: 1.35,
      transparent: true,
      opacity: 0.9,
    });
    this.waterMesh = new THREE.Mesh(this.waterGeo, waterMat);
    this.waterMesh.position.set(0, WATER_LEVEL, 0);
    this.waterMesh.receiveShadow = true;
    this.group.add(this.waterMesh);

    this.seaBedMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(540, 340),
      new THREE.MeshBasicMaterial({ color: '#061926' })
    );
    this.seaBedMesh.rotation.x = -Math.PI / 2;
    this.seaBedMesh.position.y = -4.5;
    this.group.add(this.seaBedMesh);

    this.buildRealisticMountainRange();

    for (let c = 0; c < CHUNK_COUNT; c++) {
      const topMesh = new THREE.Mesh(new THREE.BufferGeometry(), this.terrainMat);
      topMesh.castShadow = true;
      topMesh.receiveShadow = true;
      this.chunkTopMeshes.push(topMesh);
      this.group.add(topMesh);

      const cliffMesh = new THREE.Mesh(new THREE.BufferGeometry(), this.cliffMat);
      cliffMesh.castShadow = true;
      cliffMesh.receiveShadow = true;
      this.chunkCliffMeshes.push(cliffMesh);
      this.group.add(cliffMesh);
    }

    this.generateNewBattlefield('emerald_highlands');
  }

  public getConceptSpec(): TerrainConceptSpec {
    return getTerrainConceptById(this.currentConceptId);
  }

  public cycleNextConcept(): TerrainConceptSpec {
    const idx = TERRAIN_CONCEPTS.findIndex((c) => c.id === this.currentConceptId);
    const next = TERRAIN_CONCEPTS[(idx + 1) % TERRAIN_CONCEPTS.length];
    this.generateNewBattlefield(next.id);
    return next;
  }

  private createDetailAlbedoTexture(): THREE.CanvasTexture {
    // High-contrast neutral surface grain (multiplies with vertexColors for crisp 3D stone/soil detail)
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#EAEAEA';
    ctx.fillRect(0, 0, 256, 256);

    for (let y = 0; y < 256; y += 2) {
      const band = Math.sin(y * 0.18) * 10;
      ctx.fillStyle = `rgb(${232 + band}, ${232 + band}, ${232 + band})`;
      ctx.fillRect(0, y, 256, 2);
    }
    for (let i = 0; i < 3200; i++) {
      const x = (i * 73) % 256;
      const y = (i * 139) % 256;
      ctx.fillStyle = i % 3 === 0 ? 'rgba(255,255,255,0.28)' : 'rgba(60,60,60,0.18)';
      ctx.fillRect(x, y, (i % 3) + 1, (i % 2) + 1);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(1, 1);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private createRockFractureBumpTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, 256, 256);

    // Horizontal rock strata grooves & craggy micro-facets
    for (let y = 0; y < 256; y += 4) {
      const v = 128 + Math.sin(y * 0.35) * 26 + (hash2D(y, 3) - 0.5) * 24;
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(0, y, 256, 3);
    }
    for (let i = 0; i < 3600; i++) {
      const x = (i * 59) % 256;
      const y = (i * 97) % 256;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(235,235,235,0.35)' : 'rgba(35,35,35,0.38)';
      ctx.fillRect(x, y, 3, 2);
    }
    // Diagonal rock cracks
    ctx.strokeStyle = 'rgba(30,30,30,0.45)';
    ctx.lineWidth = 2;
    for (let k = 0; k < 18; k++) {
      const sx = (k * 47) % 256;
      const sy = (k * 83) % 256;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx + 18, sy + 26);
      ctx.stroke();
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(1, 1);
    return tex;
  }

  /**
   * Builds a realistic 3D ridged-noise mountain range horizon mesh instead of primitive cones/blobs
   */
  private buildRealisticMountainRange(): void {
    const geo = new THREE.PlaneGeometry(420, 130, 128, 36);
    geo.rotateX(-Math.PI / 2);

    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.92,
      metalness: 0.05,
      envMapIntensity: 0.45,
    });

    this.mountainMesh = new THREE.Mesh(geo, mat);
    this.mountainMesh.position.set(0, -1.2, -96);
    this.group.add(this.mountainMesh);
    this.updateMountainPalette('emerald_highlands');
  }

  private updateMountainPalette(conceptId: TerrainConceptId): void {
    const geo = this.mountainMesh.geometry as THREE.BufferGeometry;
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const cols: number[] = [];

    let lowCol = new THREE.Color('#1d3128');
    let midCol = new THREE.Color('#334155');
    let peakCol = new THREE.Color('#cbd5e1');

    if (conceptId === 'red_canyon') {
      lowCol = new THREE.Color('#451a03');
      midCol = new THREE.Color('#9a3412');
      peakCol = new THREE.Color('#fdba74');
    } else if (conceptId === 'volcanic_caldera') {
      lowCol = new THREE.Color('#18181b');
      midCol = new THREE.Color('#27272a');
      peakCol = new THREE.Color('#dc2626');
    } else if (conceptId === 'arctic_glacier') {
      lowCol = new THREE.Color('#1e3a5f');
      midCol = new THREE.Color('#64748b');
      peakCol = new THREE.Color('#f8fafc');
    } else if (conceptId === 'sky_bridge') {
      lowCol = new THREE.Color('#172536');
      midCol = new THREE.Color('#334155');
      peakCol = new THREE.Color('#94a3b8');
    }

    const tmp = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      // Taper down smoothly toward front edge so mountains emerge cleanly out of sea
      const frontFade = Math.min(1, Math.max(0, (62 - z) / 55));
      const backFade = Math.min(1, Math.max(0, (z + 65) / 22));
      const envelope = frontFade * backFade;

      let ridge = ridgedFbm(x * 0.022 + 4.2, z * 0.026 + 1.7);
      if (conceptId === 'red_canyon') {
        // Stepped plateau mesas in distant background!
        ridge = Math.round(ridge * 4.5) / 4.5;
      }
      const h = ridge * 46 * envelope - 1.5 * (1 - envelope);
      pos.setY(i, h);

      const hn = Math.max(0, Math.min(1, h / 34));
      if (hn < 0.55) {
        tmp.copy(lowCol).lerp(midCol, hn / 0.55);
      } else {
        tmp.copy(midCol).lerp(peakCol, (hn - 0.55) / 0.45);
      }
      cols.push(tmp.r, tmp.g, tmp.b);
    }

    pos.needsUpdate = true;
    geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    geo.computeVertexNormals();
  }

  public generateNewBattlefield(
    conceptId: TerrainConceptId = this.currentConceptId,
    seed: number = Math.random() * 100
  ): void {
    this.currentConceptId = conceptId;
    const phase1 = seed * 1.7;
    const phase2 = seed * 3.1;

    for (let i = 0; i < SAMPLE_COUNT; i++) {
      const x = MIN_X + i * STEP_X;
      const nx = x / 50; // -1 .. +1
      const edgeFalloff = Math.max(0, 1 - Math.pow(Math.abs(nx) * 0.99, 10));

      let h = 18.0;
      let archFloor = BEDROCK_BOTTOM;

      if (conceptId === 'emerald_highlands') {
        h =
          18.2 +
          Math.sin(x * 0.11 + phase1) * 3.2 +
          Math.cos(x * 0.22 + phase2) * 1.85 +
          Math.sin(x * 0.45 + phase1 * 0.5) * 0.65;
        const valleyA = Math.exp(-Math.pow((x + 11) / 6.8, 2)) * 3.3;
        const valleyB = Math.exp(-Math.pow((x - 13) / 7.0, 2)) * 3.3;
        const centerHill = Math.exp(-Math.pow(x / 8.0, 2)) * 4.4;
        h = (h - valleyA - valleyB + centerHill) * edgeFalloff;
        h = Math.max(12.0, Math.min(26.8, h));
      } else if (conceptId === 'red_canyon') {
        // Stepped Red Sandstone Twin Mesas + Canyon Saddle + Central Spire!
        const raw =
          17.5 +
          Math.cos(x * 0.095 + phase1 * 0.3) * 3.8 +
          Math.exp(-Math.pow((Math.abs(x) - 29) / 11, 2)) * 4.5 -
          Math.exp(-Math.pow((Math.abs(x) - 12) / 5.5, 2)) * 4.2 +
          Math.exp(-Math.pow(x / 4.8, 2)) * 5.2;
        // Smooth stepped mesa terraces
        const terraced = Math.floor(raw / 2.6) * 2.6 + ((raw % 2.6) / 2.6) * 0.85;
        h = Math.max(11.8, Math.min(26.5, terraced * edgeFalloff));
      } else if (conceptId === 'volcanic_caldera') {
        // Twin outer volcanic caldera rims sloping into a fiery central crater basin with jagged obsidian peak
        const rimLeft = Math.exp(-Math.pow((x + 25) / 12, 2)) * 6.4;
        const rimRight = Math.exp(-Math.pow((x - 25) / 12, 2)) * 6.4;
        const calderaDip = Math.exp(-Math.pow(x / 13.5, 2)) * 4.8;
        const jagged =
          Math.sin(x * 0.32 + phase1) * 1.15 + Math.cos(x * 0.65 + phase2) * 0.55;
        h = (16.8 + rimLeft + rimRight - calderaDip + jagged) * edgeFalloff;
        h = Math.max(11.5, Math.min(27.0, h));
      } else if (conceptId === 'arctic_glacier') {
        // Crisp stepped glacier shelves & central ice ridge
        const shelfL = Math.exp(-Math.pow((x + 31) / 13, 2)) * 4.6;
        const shelfR = Math.exp(-Math.pow((x - 31) / 13, 2)) * 4.6;
        const icePeak = Math.exp(-Math.pow((x - 1.5) / 6.5, 2)) * 6.2;
        const wave = Math.sin(x * 0.16 + phase2) * 1.9;
        h = (16.6 + shelfL + shelfR + icePeak + wave) * edgeFalloff;
        h = Math.max(12.2, Math.min(27.2, h));
      } else if (conceptId === 'sky_bridge') {
        // High Left & Right Fortress Bastions connected by a suspended 3D Arch Bridge over open ocean!
        if (Math.abs(x) <= 16.5) {
          const bridgeT = x / 16.5;
          // Gentle arched bridge deck at ~17.5m..19.2m, with hollow open air underneath (archFloor = 11.5..14.0m)!
          h = 19.2 - bridgeT * bridgeT * 1.8;
          archFloor = 13.8 - bridgeT * bridgeT * 5.2;
        } else {
          const sideDist = Math.abs(x) - 16.5;
          h =
            18.4 +
            Math.min(4.2, sideDist * 0.25) +
            Math.sin(x * 0.18 + phase1) * 1.4;
          h = Math.max(13.5, Math.min(25.5, h * edgeFalloff));
        }
      }

      // Outer island sea cliff drop only at extreme edges (|x| > 46)
      if (Math.abs(x) > 46.0) {
        const t = (Math.abs(x) - 46.0) / 4.0;
        h = h * (1 - t) - 1.6 * t;
        archFloor = BEDROCK_BOTTOM;
      }

      this.initialHeights[i] = h;
      this.heights[i] = h;
      this.underArchBottom[i] = archFloor;
      this.scorch[i] = 0;
    }

    this.updateMountainPalette(conceptId);
    this.applyConceptWaterStyle();

    for (let c = 0; c < CHUNK_COUNT; c++) {
      this.rebuildChunk(c);
    }

    this.populateConceptProps();
  }

  private lavaCrustTex: THREE.CanvasTexture | null = null;

  private getLavaCrustTexture(): THREE.CanvasTexture {
    if (this.lavaCrustTex) return this.lavaCrustTex;
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;

    // Dark cooled basalt crust base
    ctx.fillStyle = '#240b09';
    ctx.fillRect(0, 0, 256, 256);

    // Glowing molten magma rivers & cracks
    for (let i = 0; i < 36; i++) {
      // Repeated one tile over in every direction so the pattern wraps without a seam
      for (const ox of [-256, 0, 256]) {
        for (const oy of [-256, 0, 256]) {
          const x1 = ((i * 67) % 256) + ox;
          const y1 = ((i * 97) % 256) + oy;
          if (x1 < -46 || x1 > 302 || y1 < -46 || y1 > 302) continue;
          const grad = ctx.createRadialGradient(x1, y1, 2, x1, y1, 46);
          grad.addColorStop(0, 'rgba(253, 224, 71, 0.92)');
          grad.addColorStop(0.35, 'rgba(234, 88, 12, 0.78)');
          grad.addColorStop(0.75, 'rgba(153, 27, 27, 0.35)');
          grad.addColorStop(1, 'rgba(36, 11, 9, 0)');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(x1, y1, 46, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(12, 8);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.lavaCrustTex = tex;
    return tex;
  }

  private applyConceptWaterStyle(): void {
    const waterMat = this.waterMesh.material as THREE.MeshStandardMaterial;
    const bedMat = this.seaBedMesh.material as THREE.MeshBasicMaterial;

    if (this.currentConceptId === 'volcanic_caldera') {
      const lavaTex = this.getLavaCrustTexture();
      waterMat.map = lavaTex;
      waterMat.emissiveMap = lavaTex;
      waterMat.color.set('#3b0d0c');
      waterMat.emissive.set('#ff6b1a');
      waterMat.emissiveIntensity = 1.35;
      waterMat.roughness = 0.65;
      waterMat.metalness = 0.12;
      waterMat.envMapIntensity = 0.2;
      waterMat.opacity = 0.98;
      waterMat.needsUpdate = true;
      bedMat.color.set('#1c0505');
    } else {
      waterMat.map = null;
      waterMat.emissiveMap = null;
      waterMat.emissive.set('#000000');
      waterMat.emissiveIntensity = 0;
      waterMat.roughness = 0.12;
      waterMat.metalness = 0.78;
      waterMat.envMapIntensity = 1.35;
      waterMat.opacity = 0.9;
      waterMat.needsUpdate = true;
      if (this.currentConceptId === 'arctic_glacier') {
        waterMat.color.set('#0369a1');
        bedMat.color.set('#082f49');
      } else if (this.currentConceptId === 'red_canyon') {
        waterMat.color.set('#0d9488');
        bedMat.color.set('#042f2e');
      } else {
        waterMat.color.set(this.weatherWaterTint);
        bedMat.color.set('#061926');
      }
    }
  }

  private populateConceptProps(): void {
    while (this.propsGroup.children.length > 0) {
      disposeGeometries(this.propsGroup.children[0]);
      this.propsGroup.remove(this.propsGroup.children[0]);
    }
    while (this.seaPropsGroup.children.length > 0) {
      disposeGeometries(this.seaPropsGroup.children[0]);
      this.seaPropsGroup.remove(this.seaPropsGroup.children[0]);
    }
    this.props = [];

    const concept = this.currentConceptId;

    const rockMat = new THREE.MeshStandardMaterial({
      color:
        concept === 'red_canyon'
          ? '#b45309'
          : concept === 'volcanic_caldera'
          ? '#27272a'
          : concept === 'arctic_glacier'
          ? '#94a3b8'
          : '#64748b',
      roughness: 0.85,
      metalness: 0.12,
    });

    const woodMat = new THREE.MeshStandardMaterial({ color: '#5c3a21', roughness: 0.9 });
    const pineDarkMat = new THREE.MeshStandardMaterial({
      color: concept === 'arctic_glacier' ? '#cbd5e1' : '#1e5631',
      roughness: 0.82,
    });
    const pineLightMat = new THREE.MeshStandardMaterial({
      color: concept === 'arctic_glacier' ? '#e2e8f0' : '#2e7d32',
      roughness: 0.8,
    });
    const cactusMat = new THREE.MeshStandardMaterial({ color: '#2f6f3e', roughness: 0.78 });
    const magmaGlowMat = new THREE.MeshStandardMaterial({
      color: '#f97316',
      emissive: '#ea580c',
      emissiveIntensity: 1.3,
      roughness: 0.3,
    });
    const iceCrystalMat = new THREE.MeshStandardMaterial({
      color: '#7dd3fc',
      emissive: '#0284c7',
      emissiveIntensity: 0.35,
      roughness: 0.1,
      metalness: 0.45,
      transparent: true,
      opacity: 0.86,
    });
    const concreteMat = new THREE.MeshStandardMaterial({
      color: '#64748b',
      roughness: 0.75,
      metalness: 0.25,
    });
    const steelGirderMat = new THREE.MeshStandardMaterial({
      color: '#334155',
      roughness: 0.4,
      metalness: 0.78,
    });

    // Scatter 46 rich 3D biome props along foreground/background shoulders of the 100m island
    for (let i = 0; i < 46; i++) {
      const x = -44 + (i / 45) * 88 + (Math.random() - 0.5) * 1.2;
      // Leave immediate tank spawn zones (-33+-3 and +33+-3) clear on center lane
      const y = this.getHeightAt(x);
      if (y <= WATER_LEVEL + 1.0) continue;

      // Around the spawn points everything stands behind the tanks so nothing hides them
      const nearSpawn = Math.abs(Math.abs(x) - 33) < 7;
      const z = (i % 2 === 0 && !nearSpawn ? 1 : -1) * (2.1 + Math.random() * 3.3);
      let mesh: THREE.Object3D;
      let baseOffset = 0.2;

      if (concept === 'emerald_highlands') {
        if (i % 3 === 0) {
          // 3D Multi-tier Conifer Pine Tree
          const tree = new THREE.Group();
          const hScale = 0.85 + Math.random() * 0.55;
          const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.16, 0.9, 8), woodMat);
          trunk.position.y = 0.45;
          const tier1 = new THREE.Mesh(new THREE.ConeGeometry(0.75, 1.35, 9), pineDarkMat);
          tier1.position.y = 1.25;
          const tier2 = new THREE.Mesh(new THREE.ConeGeometry(0.58, 1.15, 9), pineLightMat);
          tier2.position.y = 1.95;
          const tier3 = new THREE.Mesh(new THREE.ConeGeometry(0.38, 0.85, 9), pineLightMat);
          tier3.position.y = 2.52;
          trunk.castShadow = tier1.castShadow = tier2.castShadow = tier3.castShadow = true;
          tree.add(trunk, tier1, tier2, tier3);
          tree.scale.setScalar(hScale);
          mesh = tree;
          baseOffset = 0;
        } else if (i % 3 === 1) {
          const s = 0.36 + Math.random() * 0.42;
          const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(s, 0), rockMat);
          rock.scale.set(1.25, 0.82, 0.95);
          rock.rotation.set(Math.random() * 3, Math.random() * 3, 0);
          rock.castShadow = true;
          mesh = rock;
          baseOffset = s * 0.48;
        } else {
          const bush = new THREE.Group();
          const s = 0.38 + Math.random() * 0.25;
          const b1 = new THREE.Mesh(new THREE.DodecahedronGeometry(s, 1), pineDarkMat);
          const b2 = new THREE.Mesh(new THREE.DodecahedronGeometry(s * 0.75, 1), pineLightMat);
          b2.position.set(s * 0.55, -0.05, 0.15);
          b1.castShadow = b2.castShadow = true;
          bush.add(b1, b2);
          mesh = bush;
          baseOffset = s * 0.42;
        }
      } else if (concept === 'red_canyon') {
        if (i % 3 === 0) {
          // 3D Multi-armed Saguaro Desert Cactus
          const cactus = new THREE.Group();
          const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 2.2, 10), cactusMat);
          stem.position.y = 1.1;
          const armL = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.14, 0.9, 8), cactusMat);
          armL.position.set(-0.34, 1.35, 0);
          armL.rotation.z = 0.35;
          const armR = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.14, 0.75, 8), cactusMat);
          armR.position.set(0.32, 1.05, 0);
          armR.rotation.z = -0.4;
          stem.castShadow = armL.castShadow = armR.castShadow = true;
          cactus.add(stem, armL, armR);
          mesh = cactus;
          baseOffset = 0;
        } else {
          // Stacked Sandstone Hoodoo Rock Pillar
          const hoodoo = new THREE.Group();
          const s = 0.42 + Math.random() * 0.35;
          const base = new THREE.Mesh(new THREE.CylinderGeometry(s * 0.85, s * 1.1, s * 1.5, 7), rockMat);
          base.position.y = s * 0.75;
          const cap = new THREE.Mesh(new THREE.CylinderGeometry(s * 1.1, s * 0.75, s * 0.55, 7), rockMat);
          cap.position.y = s * 1.65;
          base.castShadow = cap.castShadow = true;
          hoodoo.add(base, cap);
          mesh = hoodoo;
          baseOffset = 0;
        }
      } else if (concept === 'volcanic_caldera') {
        if (i % 3 === 0) {
          // Glowing Magma Crystal Outcrop
          const cluster = new THREE.Group();
          for (let c = 0; c < 3; c++) {
            const shard = new THREE.Mesh(
              new THREE.ConeGeometry(0.24, 1.2 + c * 0.35, 5),
              c === 1 ? magmaGlowMat : rockMat
            );
            shard.position.set((c - 1) * 0.25, 0.55, (c % 2) * 0.15);
            shard.rotation.z = (c - 1) * 0.24;
            shard.castShadow = true;
            cluster.add(shard);
          }
          mesh = cluster;
          baseOffset = 0;
        } else {
          const s = 0.45 + Math.random() * 0.4;
          const basalt = new THREE.Mesh(new THREE.CylinderGeometry(s * 0.65, s, s * 1.8, 6), rockMat);
          basalt.position.y = s * 0.7;
          basalt.castShadow = true;
          mesh = basalt;
          baseOffset = 0;
        }
      } else if (concept === 'arctic_glacier') {
        if (i % 2 === 0) {
          // Translucent 3D Ice Crystal Spire Cluster
          const crystals = new THREE.Group();
          for (let c = 0; c < 3; c++) {
            const h = 1.2 + Math.random() * 1.1;
            const spire = new THREE.Mesh(new THREE.ConeGeometry(0.26, h, 6), iceCrystalMat);
            spire.position.set((c - 1) * 0.28, h * 0.48, (c % 2) * 0.16);
            spire.rotation.z = (c - 1) * 0.22;
            spire.castShadow = true;
            crystals.add(spire);
          }
          mesh = crystals;
          baseOffset = 0;
        } else {
          // Snow-covered Pine Tree
          const tree = new THREE.Group();
          const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.15, 0.8, 8), woodMat);
          trunk.position.y = 0.4;
          const cone1 = new THREE.Mesh(new THREE.ConeGeometry(0.7, 1.4, 8), pineDarkMat);
          cone1.position.y = 1.2;
          const cone2 = new THREE.Mesh(new THREE.ConeGeometry(0.5, 1.1, 8), pineLightMat);
          cone2.position.y = 1.9;
          tree.add(trunk, cone1, cone2);
          mesh = tree;
          baseOffset = 0;
        }
      } else {
        // SKY BRIDGE FORTRESS: Steel Bridge Trusses along center span & Concrete Pillbox Bunkers on flanks!
        if (Math.abs(x) <= 16.5) {
          const truss = new THREE.Group();
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.28, 1.9, 0.28), steelGirderMat);
          post.position.y = 0.95;
          const rail = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.16, 0.18), steelGirderMat);
          rail.position.y = 1.75;
          post.castShadow = rail.castShadow = true;
          truss.add(post, rail);
          mesh = truss;
          baseOffset = 0;
        } else if (i % 3 === 0) {
          const bunker = new THREE.Group();
          const body = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.95, 1.2), concreteMat);
          body.position.y = 0.48;
          const roof = new THREE.Mesh(new THREE.BoxGeometry(1.68, 0.18, 1.36), steelGirderMat);
          roof.position.y = 1.02;
          const slit = new THREE.Mesh(
            new THREE.BoxGeometry(0.95, 0.16, 1.24),
            new THREE.MeshBasicMaterial({ color: '#0f172a' })
          );
          slit.position.y = 0.68;
          body.castShadow = roof.castShadow = true;
          bunker.add(body, roof, slit);
          mesh = bunker;
          baseOffset = 0;
        } else {
          const barrier = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.62, 0.42), concreteMat);
          barrier.castShadow = true;
          mesh = barrier;
          baseOffset = 0.3;
        }
      }

      const zCrown = this.getZProfileOffset(z);
      mesh.position.set(x, y + zCrown + baseOffset, z);
      this.propsGroup.add(mesh);

      this.props.push({
        mesh,
        x,
        y: y + zCrown,
        z,
        vx: 0,
        vy: 0,
        rotVel: new THREE.Vector3(
          (Math.random() - 0.5) * 4,
          (Math.random() - 0.5) * 4,
          (Math.random() - 0.5) * 4
        ),
        falling: false,
        splashed: false,
        baseOffset,
      });
    }

    // Extra Ocean/Lava atmospheric props (floating icebergs in Arctic, bridge support piers in Sky Bridge)
    if (concept === 'arctic_glacier') {
      const bergMat = new THREE.MeshStandardMaterial({
        color: '#e0f2fe',
        roughness: 0.35,
        metalness: 0.15,
      });
      for (let b = 0; b < 7; b++) {
        const berg = new THREE.Mesh(new THREE.DodecahedronGeometry(2.2 + (b % 3) * 1.3, 0), bergMat);
        berg.scale.set(1.6, 0.55, 1.2);
        berg.position.set(-55 + b * 19, WATER_LEVEL + 0.15, b % 2 === 0 ? -24 : 18);
        this.seaPropsGroup.add(berg);
      }
    } else if (concept === 'sky_bridge') {
      // Twin massive concrete bridge abutment piers rising from the sea at x = -16.8 and x = +16.8
      for (const px of [-17.2, 17.2]) {
        const pier = new THREE.Mesh(
          new THREE.BoxGeometry(2.6, 20, 11.8),
          new THREE.MeshStandardMaterial({ color: '#475569', roughness: 0.8, metalness: 0.25 })
        );
        pier.position.set(px, 8.0, 0);
        pier.castShadow = true;
        pier.receiveShadow = true;
        this.seaPropsGroup.add(pier);
      }
    }
  }

  private getZProfileOffset(z: number): number {
    const absZ = Math.abs(z);
    if (absZ <= 1.9) return 0;
    const t = (absZ - 1.9) / (HALF_DEPTH_Z - 1.9);
    return -t * t * 0.82;
  }

  /**
   * Concept-specific 4-stratum geological coloring + blast scorch
   */
  private writeStrataColor(
    out: number[],
    worldY: number,
    origSurfaceY: number,
    scorchAmount: number,
    isTopSurface: boolean
  ): void {
    const depth = Math.max(0, origSurfaceY - worldY);
    const concept = this.currentConceptId;

    let r = 0.34;
    let g = 0.56;
    let b = 0.26;

    if (concept === 'emerald_highlands') {
      if (depth < 0.65 && isTopSurface && worldY > WATER_LEVEL + 0.45) {
        const lush = Math.min(1, (worldY - WATER_LEVEL) / 24);
        r = 0.26 + lush * 0.1;
        g = 0.5 + lush * 0.15;
        b = 0.2 + lush * 0.05;
      } else if (depth < 3.4) {
        const t = Math.min(1, Math.max(0, depth - 0.5) / 2.9);
        r = 0.46 - t * 0.07;
        g = 0.32 - t * 0.05;
        b = 0.19 - t * 0.03;
      } else if (depth < 10.2) {
        const band = Math.sin(worldY * 3.1) * 0.05;
        r = 0.52 + band;
        g = 0.48 + band;
        b = 0.42 + band;
      } else {
        const sp = Math.sin(worldY * 7.0) * 0.03;
        r = 0.28 + sp;
        g = 0.31 + sp;
        b = 0.35 + sp;
      }
    } else if (concept === 'red_canyon') {
      const band = Math.sin(worldY * 2.6) * 0.065;
      if (depth < 0.7 && isTopSurface) {
        r = 0.78 + band * 0.4;
        g = 0.43 + band * 0.3;
        b = 0.22;
      } else if (depth < 4.5) {
        r = 0.72 + band;
        g = 0.34 + band * 0.6;
        b = 0.18;
      } else if (depth < 11.5) {
        r = 0.58 + band;
        g = 0.26 + band * 0.5;
        b = 0.16;
      } else {
        r = 0.36 + band * 0.4;
        g = 0.2 + band * 0.3;
        b = 0.16;
      }
    } else if (concept === 'volcanic_caldera') {
      if (depth < 0.65 && isTopSurface) {
        r = 0.22;
        g = 0.21;
        b = 0.23;
      } else if (depth < 4.2) {
        r = 0.16;
        g = 0.15;
        b = 0.17;
      } else if (depth < 11.0) {
        // Glowing magma vein strata inside deep volcanic rock!
        const vein = Math.max(0, Math.sin(worldY * 3.4));
        r = 0.2 + vein * 0.55;
        g = 0.14 + vein * 0.18;
        b = 0.14;
      } else {
        const lavaGlow = Math.max(0, 1 - Math.max(0, worldY) / 5.0);
        r = 0.18 + lavaGlow * 0.65;
        g = 0.12 + lavaGlow * 0.22;
        b = 0.12;
      }
    } else if (concept === 'arctic_glacier') {
      if (depth < 0.85 && isTopSurface) {
        r = 0.92;
        g = 0.96;
        b = 1.0;
      } else if (depth < 4.2) {
        r = 0.68;
        g = 0.84;
        b = 0.95;
      } else if (depth < 11.0) {
        const band = Math.sin(worldY * 3.0) * 0.04;
        r = 0.42 + band;
        g = 0.64 + band;
        b = 0.82 + band;
      } else {
        r = 0.26;
        g = 0.36;
        b = 0.48;
      }
    } else if (concept === 'sky_bridge') {
      if (depth < 0.7 && isTopSurface) {
        r = 0.42;
        g = 0.47;
        b = 0.53;
      } else if (depth < 3.6) {
        r = 0.34;
        g = 0.38;
        b = 0.44;
      } else if (depth < 10.0) {
        const stripe = Math.sin(worldY * 3.5) > 0.65 ? 0.08 : 0;
        r = 0.46 + stripe;
        g = 0.44 + stripe * 0.6;
        b = 0.38;
      } else {
        r = 0.25;
        g = 0.28;
        b = 0.33;
      }
    }

    if (scorchAmount > 0.01 && isTopSurface) {
      const charFactor = Math.min(0.78, scorchAmount * 0.8);
      const emberR = concept === 'volcanic_caldera' ? 0.32 : 0.09;
      r = r * (1 - charFactor) + emberR * charFactor;
      g = g * (1 - charFactor) + 0.07 * charFactor;
      b = b * (1 - charFactor) + 0.06 * charFactor;
    }

    // Vertex colours are linear: deepen the picked tones so grass and rock do not look washed out
    const e = concept === 'volcanic_caldera' ? 1 : 1.6;
    out.push(r ** e, g ** e, b ** e);
  }

  private rebuildChunk(chunkIdx: number): void {
    const startSample = chunkIdx * SAMPLES_PER_CHUNK;
    const endSample = Math.min(SAMPLE_COUNT - 1, startSample + SAMPLES_PER_CHUNK);
    const cols = endSample - startSample + 1;

    // 1. 3D Extruded Top Surface Ribbon
    const topPos: number[] = [];
    const topCol: number[] = [];
    const topUv: number[] = [];
    const topIndices: number[] = [];

    for (let i = 0; i < cols; i++) {
      const sIdx = startSample + i;
      const x = MIN_X + sIdx * STEP_X;
      const h = this.heights[sIdx];
      const origH = this.initialHeights[sIdx];
      const sc = this.scorch[sIdx];

      for (let kz = 0; kz <= Z_SLICES; kz++) {
        const zFrac = kz / Z_SLICES;
        let z = -HALF_DEPTH_Z + zFrac * (HALF_DEPTH_Z * 2);
        // Sculpted 3D cliff rim displacement at outer Z edges so top meets 3D rock cliff seamlessly!
        if (kz === 0 || kz === Z_SLICES) {
          const sign = kz === Z_SLICES ? 1 : -1;
          const rimNoise = (valueNoise2D(x * 0.28, sign * 3.1) - 0.5) * 0.9;
          z += sign * rimNoise;
        }
        const y = h + this.getZProfileOffset(z);

        topPos.push(x, y, z);
        topUv.push((x - MIN_X) * 0.16, zFrac * 2.4);
        this.writeStrataColor(topCol, h, origH, sc, true);
      }
    }

    const rowStride = Z_SLICES + 1;
    for (let i = 0; i < cols - 1; i++) {
      for (let kz = 0; kz < Z_SLICES; kz++) {
        const a = i * rowStride + kz;
        const b = (i + 1) * rowStride + kz;
        const c = (i + 1) * rowStride + (kz + 1);
        const d = i * rowStride + (kz + 1);

        topIndices.push(a, d, b);
        topIndices.push(b, d, c);
      }
    }

    const topGeo = new THREE.BufferGeometry();
    topGeo.setAttribute('position', new THREE.Float32BufferAttribute(topPos, 3));
    topGeo.setAttribute('color', new THREE.Float32BufferAttribute(topCol, 3));
    topGeo.setAttribute('uv', new THREE.Float32BufferAttribute(topUv, 2));
    topGeo.setIndex(topIndices);
    topGeo.computeVertexNormals();

    const oldTop = this.chunkTopMeshes[chunkIdx].geometry;
    this.chunkTopMeshes[chunkIdx].geometry = topGeo;
    oldTop.dispose();

    // 2. Sculpted 3D Rock Cliff Front/Back Faces + Underside Bridge Arch Closure
    const cliffPos: number[] = [];
    const cliffCol: number[] = [];
    const cliffUv: number[] = [];
    const cliffIdx: number[] = [];

    const verticalStops = [0, 0.7, 2.2, 4.4, 7.5, 11.5, 16.5, 23.0, 35.0];
    const vRows = verticalStops.length;

    const frontBottomZ: number[] = [];
    const backBottomZ: number[] = [];
    const bottomYArr: number[] = [];

    for (const zSide of [HALF_DEPTH_Z, -HALF_DEPTH_Z]) {
      const sign = zSide > 0 ? 1 : -1;
      const baseVertexOffset = cliffPos.length / 3;

      for (let i = 0; i < cols; i++) {
        const sIdx = startSample + i;
        const x = MIN_X + sIdx * STEP_X;
        const floorY = this.underArchBottom[sIdx];
        const rawSurfaceY = this.heights[sIdx] + this.getZProfileOffset(zSide);
        const origH = this.initialHeights[sIdx];
        const sc = this.scorch[sIdx];

        for (let r = 0; r < vRows; r++) {
          const y =
            rawSurfaceY <= floorY
              ? WATER_LEVEL - 4.0
              : Math.max(floorY, rawSurfaceY - verticalStops[r]);

          // 3D Rock Outcrop Z-Relief (matches rimNoise at r===0, bulges out along mid rock strata!)
          let zOutcrop = 0;
          if (r === 0) {
            zOutcrop = (valueNoise2D(x * 0.28, sign * 3.1) - 0.5) * 0.9;
          } else {
            const rockFacet = ridgedFbm(x * 0.22 + sign * 2.0, y * 0.24);
            zOutcrop = (rockFacet - 0.35) * 1.65;
          }
          const finalZ = zSide + sign * zOutcrop;

          if (r === vRows - 1) {
            if (sign > 0) {
              frontBottomZ.push(finalZ);
              bottomYArr.push(y);
            } else {
              backBottomZ.push(finalZ);
            }
          }

          cliffPos.push(x, y, finalZ);
          cliffUv.push((x - MIN_X) * 0.14, (rawSurfaceY - y) * 0.16);
          this.writeStrataColor(cliffCol, y + 0.05, origH, r === 0 ? sc : 0, r === 0);
        }
      }

      for (let i = 0; i < cols - 1; i++) {
        for (let r = 0; r < vRows - 1; r++) {
          const a = baseVertexOffset + i * vRows + r;
          const b = baseVertexOffset + (i + 1) * vRows + r;
          const c = baseVertexOffset + (i + 1) * vRows + (r + 1);
          const d = baseVertexOffset + i * vRows + (r + 1);

          if (zSide > 0) {
            cliffIdx.push(a, d, b, b, d, c);
          } else {
            cliffIdx.push(a, b, d, b, c, d);
          }
        }
      }
    }

    // Close underside of suspended Sky Bridge arch so 3D arch soffit is solid!
    const underBase = cliffPos.length / 3;
    for (let i = 0; i < cols; i++) {
      const sIdx = startSample + i;
      const x = MIN_X + sIdx * STEP_X;
      const by = bottomYArr[i];
      cliffPos.push(x, by, frontBottomZ[i]);
      cliffUv.push((x - MIN_X) * 0.14, 0);
      cliffCol.push(0.22, 0.25, 0.3);

      cliffPos.push(x, by, backBottomZ[i]);
      cliffUv.push((x - MIN_X) * 0.14, 1);
      cliffCol.push(0.22, 0.25, 0.3);
    }
    for (let i = 0; i < cols - 1; i++) {
      const a = underBase + i * 2;
      const b = underBase + (i + 1) * 2;
      const c = underBase + (i + 1) * 2 + 1;
      const d = underBase + i * 2 + 1;
      cliffIdx.push(a, b, d, b, c, d);
    }

    const cliffGeo = new THREE.BufferGeometry();
    cliffGeo.setAttribute('position', new THREE.Float32BufferAttribute(cliffPos, 3));
    cliffGeo.setAttribute('color', new THREE.Float32BufferAttribute(cliffCol, 3));
    cliffGeo.setAttribute('uv', new THREE.Float32BufferAttribute(cliffUv, 2));
    cliffGeo.setIndex(cliffIdx);
    cliffGeo.computeVertexNormals();

    const oldCliff = this.chunkCliffMeshes[chunkIdx].geometry;
    this.chunkCliffMeshes[chunkIdx].geometry = cliffGeo;
    oldCliff.dispose();
  }

  public deformCrater(centerX: number, radius: number, depthMultiplier: number = 1.0): void {
    const minSample = Math.max(0, Math.floor((centerX - radius * 1.25 - MIN_X) / STEP_X));
    const maxSample = Math.min(
      SAMPLE_COUNT - 1,
      Math.ceil((centerX + radius * 1.25 - MIN_X) / STEP_X)
    );

    if (minSample > maxSample) return;

    for (let i = minSample; i <= maxSample; i++) {
      const x = MIN_X + i * STEP_X;
      const dist = Math.abs(x - centerX);
      if (dist <= radius) {
        const norm = dist / radius;
        const carve = Math.sqrt(Math.max(0, 1 - norm * norm)) * radius * 0.44 * depthMultiplier;
        let nextH = Math.max(BEDROCK_BOTTOM + 0.5, this.heights[i] - carve);

        // If a suspended Sky Bridge span is carved thinner than its arch floor, the bridge collapses into the sea!
        if (this.underArchBottom[i] > WATER_LEVEL && nextH <= this.underArchBottom[i] + 0.65) {
          this.underArchBottom[i] = BEDROCK_BOTTOM;
          nextH = WATER_LEVEL - 2.5;
        }
        this.heights[i] = nextH;
        this.scorch[i] = Math.min(1.0, Math.max(this.scorch[i], (1 - norm * 0.65) * 0.95));
      } else if (dist <= radius * 1.22) {
        const rimFactor = 1 - (dist - radius) / (radius * 0.22);
        this.scorch[i] = Math.max(this.scorch[i], rimFactor * 0.55);
      }
    }

    const startChunk = Math.max(0, Math.floor(minSample / SAMPLES_PER_CHUNK));
    const endChunk = Math.min(CHUNK_COUNT - 1, Math.floor(maxSample / SAMPLES_PER_CHUNK));
    for (let c = startChunk; c <= endChunk; c++) {
      this.rebuildChunk(c);
    }

    for (const p of this.props) {
      if (!p.splashed && Math.abs(p.x - centerX) <= radius * 1.25) {
        const groundY = this.getHeightAt(p.x) + this.getZProfileOffset(p.z);
        if (p.y > groundY + 0.04) {
          p.falling = true;
        }
      }
    }
  }

  /** Uproots trees, rocks and barriers near a detonation and throws them clear, toppling as they fly. */
  public blastProps(centerX: number, radius: number): void {
    for (const p of this.props) {
      const dx = p.x - centerX;
      if (p.splashed || Math.abs(dx) > radius) continue;
      const dir = dx < 0 ? -1 : 1;
      const power = 1 - (Math.abs(dx) / radius) * 0.6;
      p.falling = true;
      p.vx = dir * (3 + Math.random() * 4) * power;
      p.vy = (6 + Math.random() * 5) * power;
      p.rotVel.z = -dir * (2 + Math.random() * 2.5);
    }
  }

  public getHeightAt(x: number): number {
    if (x <= MIN_X) return this.heights[0];
    if (x >= MAX_X) return this.heights[SAMPLE_COUNT - 1];
    const exact = (x - MIN_X) / STEP_X;
    const idx = Math.floor(exact);
    const frac = exact - idx;
    const h0 = this.heights[idx];
    const h1 = this.heights[Math.min(SAMPLE_COUNT - 1, idx + 1)];
    return h0 + (h1 - h0) * frac;
  }

  public getSlopeAngleAt(x: number): number {
    const hL = this.getHeightAt(x - 0.6);
    const hR = this.getHeightAt(x + 0.6);
    return Math.atan2(hR - hL, 1.2);
  }

  public getNormalAt(x: number): THREE.Vector2 {
    const hL = this.getHeightAt(x - 0.4);
    const hR = this.getHeightAt(x + 0.4);
    const tangent = new THREE.Vector2(0.8, hR - hL).normalize();
    return new THREE.Vector2(-tangent.y, tangent.x);
  }

  public spawnWaterSplash(x: number, z: number = 0, scale: number = 1.0): void {
    const isLava = this.currentConceptId === 'volcanic_caldera';
    const ringGeo = new THREE.RingGeometry(0.35 * scale, 0.75 * scale, 28);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: isLava ? '#fde047' : '#e0f2fe',
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(ringGeo, ringMat);
    mesh.position.set(x, WATER_LEVEL + 0.1, z);
    this.group.add(mesh);
    this.splashRings.push({ mesh, age: 0, maxAge: 1.05 });
  }

  public setWaterColor(hex: string): void {
    this.weatherWaterTint = hex;
    this.applyConceptWaterStyle();
  }

  public update(dt: number, elapsed: number): void {
    const pos = this.waterGeo.attributes.position as THREE.BufferAttribute;
    const arr = pos.array as Float32Array;
    const speed = this.currentConceptId === 'volcanic_caldera' ? 1.15 : 2.2;
    for (let i = 0; i < pos.count; i++) {
      const bx = this.waterBasePos[i * 3];
      const bz = this.waterBasePos[i * 3 + 2];
      arr[i * 3 + 1] =
        Math.sin(bx * 0.19 + elapsed * speed) * 0.12 +
        Math.cos(bz * 0.24 + elapsed * (speed * 0.8)) * 0.09;
    }
    pos.needsUpdate = true;

    for (const p of this.props) {
      if (!p.falling || p.splashed) continue;
      p.vy -= 22 * dt;
      p.y += p.vy * dt;
      p.x += p.vx * dt;
      p.mesh.position.x = p.x;
      p.mesh.rotation.x += p.rotVel.x * dt;
      p.mesh.rotation.y += p.rotVel.y * dt;
      p.mesh.rotation.z += p.rotVel.z * dt;

      const groundY = this.getHeightAt(p.x) + this.getZProfileOffset(p.z);
      if (p.y <= WATER_LEVEL) {
        p.splashed = true;
        p.falling = false;
        p.mesh.visible = false;
        this.spawnWaterSplash(p.x, p.z, 0.9);
      } else if (p.y <= groundY) {
        p.y = groundY;
        p.vx = 0;
        p.vy = 0;
        p.falling = false;
      }
      p.mesh.position.y = p.y + p.baseOffset;
    }

    for (let i = this.splashRings.length - 1; i >= 0; i--) {
      const r = this.splashRings[i];
      r.age += dt;
      const t = r.age / r.maxAge;
      if (t >= 1) {
        this.group.remove(r.mesh);
        r.mesh.geometry.dispose();
        (r.mesh.material as THREE.Material).dispose();
        this.splashRings.splice(i, 1);
      } else {
        const s = 1 + t * 4.5;
        r.mesh.scale.set(s, 1, s);
        (r.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.85;
      }
    }
  }
}
