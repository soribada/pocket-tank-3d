import * as THREE from 'three';

export type WeatherType = 'clear' | 'sunset' | 'rainstorm' | 'blizzard';

export interface WeatherMeta {
  id: WeatherType;
  icon: string;
  name: string;
  windMinLevel: number;
  windMaxLevel: number;
  teslaSynergy: boolean;
}

export const WEATHER_ORDER: WeatherType[] = ['clear', 'sunset', 'rainstorm', 'blizzard'];

export const WEATHER_META: Record<WeatherType, WeatherMeta> = {
  clear: {
    id: 'clear',
    icon: '☀️',
    name: '맑음',
    windMinLevel: 1,
    windMaxLevel: 2,
    teslaSynergy: false,
  },
  sunset: {
    id: 'sunset',
    icon: '🌅',
    name: '노을',
    windMinLevel: 1,
    windMaxLevel: 3,
    teslaSynergy: false,
  },
  rainstorm: {
    id: 'rainstorm',
    icon: '🌧️',
    name: '폭우',
    windMinLevel: 2,
    windMaxLevel: 3,
    teslaSynergy: true,
  },
  blizzard: {
    id: 'blizzard',
    icon: '❄️',
    name: '눈보라',
    windMinLevel: 2,
    windMaxLevel: 3,
    teslaSynergy: true,
  },
};

interface CloudClusterItem {
  group: THREE.Group;
  speedFactor: number;
  sprites: THREE.Sprite[];
}

export class WeatherSystem {
  public currentWeather: WeatherType = 'clear';
  public windLevel: number = 1; // -3 .. +3
  public windAccelX: number = 1.8;

  private scene: THREE.Scene;
  private hemiLight: THREE.HemisphereLight;
  private sunLight: THREE.DirectionalLight;
  private rimLight: THREE.DirectionalLight;
  private baseHemiIntensity = 1.28;
  private baseSunIntensity = 2.5;

  private skyDome: THREE.Mesh;
  private skyMat: THREE.ShaderMaterial;
  private sunOrb: THREE.Mesh;
  private sunHaloSprite: THREE.Sprite;

  private cloudsGroup = new THREE.Group();
  private cloudClusters: CloudClusterItem[] = [];
  private mistGroup = new THREE.Group();
  private mistSprites: THREE.Sprite[] = [];

  private rainLines: THREE.LineSegments;
  private rainPositions: Float32Array;
  private rainSpeeds: Float32Array;

  private rainSplashPoints: THREE.Points;
  private rainSplashPositions: Float32Array;
  private rainSplashPhases: Float32Array;

  private snowNearPoints: THREE.Points;
  private snowNearPositions: Float32Array;
  private snowFarPoints: THREE.Points;
  private snowFarPositions: Float32Array;

  private lightningGroup = new THREE.Group();
  private lightningTrunk: THREE.Line;
  private lightningGlowTrunk: THREE.Line;
  private lightningBranches: THREE.Line[] = [];
  private lightningTimer = 3.6;
  private lightningFlashLeft = 0;

  private elapsed = 0;
  private onThunderCallback?: () => void;
  private onWaterTintCallback?: (hex: string) => void;
  private onWeatherChangedCallback?: (type: WeatherType) => void;
  private getGroundHeightAt?: (x: number) => number;

  constructor(
    scene: THREE.Scene,
    callbacks?: {
      onThunder?: () => void;
      onWaterTint?: (hex: string) => void;
      onWeatherChanged?: (type: WeatherType) => void;
      getGroundHeightAt?: (x: number) => number;
    }
  ) {
    this.scene = scene;
    this.onThunderCallback = callbacks?.onThunder;
    this.onWaterTintCallback = callbacks?.onWaterTint;
    this.onWeatherChangedCallback = callbacks?.onWeatherChanged;
    this.getGroundHeightAt = callbacks?.getGroundHeightAt;

    this.hemiLight = new THREE.HemisphereLight('#dbeafe', '#1e293b', 1.28);
    this.sunLight = new THREE.DirectionalLight('#fffbeb', 2.5);
    this.sunLight.position.set(34, 62, 32);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.left = -66;
    this.sunLight.shadow.camera.right = 66;
    this.sunLight.shadow.camera.top = 58;
    this.sunLight.shadow.camera.bottom = -14;
    this.sunLight.shadow.camera.near = 5;
    this.sunLight.shadow.camera.far = 210;
    this.sunLight.shadow.bias = -0.0006;

    this.rimLight = new THREE.DirectionalLight('#60a5fa', 0.95);
    this.rimLight.position.set(-42, 30, -28);

    scene.add(this.hemiLight, this.sunLight, this.rimLight);

    // Realistic Atmospheric Sky Dome with Dynamic FBM Cloud Deck, Mie Sun Corona & Storm Flash
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        topColor: { value: new THREE.Color('#0c2a66') },
        midColor: { value: new THREE.Color('#2563eb') },
        horizonColor: { value: new THREE.Color('#bae6fd') },
        cloudDeckColor: { value: new THREE.Color('#ffffff') },
        sunDir: { value: new THREE.Vector3(0.45, 0.42, -0.78).normalize() },
        sunGlowColor: { value: new THREE.Color('#fef3c7') },
        overcast: { value: 0.18 },
        uTime: { value: 0 },
        flash: { value: 0 },
      },
      vertexShader: `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 topColor;
        uniform vec3 midColor;
        uniform vec3 horizonColor;
        uniform vec3 cloudDeckColor;
        uniform vec3 sunDir;
        uniform vec3 sunGlowColor;
        uniform float overcast;
        uniform float uTime;
        uniform float flash;
        varying vec3 vWorldPos;

        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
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
        float fbm(vec2 p) {
          float v = 0.0;
          float a = 0.5;
          for (int i = 0; i < 4; i++) {
            v += a * noise(p);
            p *= 2.05;
            a *= 0.5;
          }
          return v;
        }

        void main() {
          vec3 dir = normalize(vWorldPos);
          float h = clamp((vWorldPos.y + 18.0) / 165.0, 0.0, 1.0);
          vec3 col = mix(horizonColor, midColor, smoothstep(0.0, 0.42, h));
          col = mix(col, topColor, smoothstep(0.36, 1.0, h));

          // Procedural drifting sky cloud veil
          if (dir.y > -0.05) {
            vec2 skyUv = dir.xz / (max(0.16, dir.y + 0.18)) * 1.45;
            skyUv.x += uTime * 0.018;
            float cNoise = fbm(skyUv);
            float cMask = smoothstep(0.46 - overcast * 0.25, 0.86, cNoise) * smoothstep(-0.04, 0.28, dir.y);
            col = mix(col, cloudDeckColor, cMask * (0.28 + overcast * 0.55));
          }

          float sunAmt = max(dot(dir, sunDir), 0.0);
          float sunVis = 1.0 - overcast * 0.78;
          col += sunGlowColor * pow(sunAmt, 10.0) * 0.38 * sunVis;
          col += sunGlowColor * pow(sunAmt, 95.0) * 0.72 * sunVis;

          // Internal storm cloud illumination during lightning flash
          col = mix(col, vec3(0.86, 0.94, 1.0), clamp(flash, 0.0, 0.92));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    this.skyDome = new THREE.Mesh(new THREE.SphereGeometry(360, 32, 22), this.skyMat);
    scene.add(this.skyDome);

    this.sunOrb = new THREE.Mesh(
      new THREE.SphereGeometry(6.2, 20, 20),
      new THREE.MeshBasicMaterial({ color: '#fef9c3', transparent: true, opacity: 0.92 })
    );
    this.sunOrb.position.set(88, 70, -158);
    scene.add(this.sunOrb);

    this.sunHaloSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: this.createSunCoronaTexture(),
        color: '#fde68a',
        transparent: true,
        opacity: 0.72,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.sunHaloSprite.scale.set(54, 54, 1);
    this.sunHaloSprite.position.copy(this.sunOrb.position);
    scene.add(this.sunHaloSprite);

    // Soft Feathered Volumetric Cloud Sprites & Valley Mist
    this.buildRealisticSoftClouds();
    scene.add(this.cloudsGroup);

    this.buildAtmosphericMist();
    scene.add(this.mistGroup);

    // Multi-Depth Driving Rain Streaks (1,250 streaks)
    const rainCount = 1250;
    this.rainPositions = new Float32Array(rainCount * 6);
    this.rainSpeeds = new Float32Array(rainCount);
    for (let i = 0; i < rainCount; i++) {
      this.rainSpeeds[i] = 36 + Math.random() * 18;
      this.resetRainDrop(i, true);
    }
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute('position', new THREE.BufferAttribute(this.rainPositions, 3));
    this.rainLines = new THREE.LineSegments(
      rainGeo,
      new THREE.LineBasicMaterial({
        color: '#bae6fd',
        transparent: true,
        opacity: 0.54,
        depthWrite: false,
      })
    );
    this.rainLines.visible = false;
    scene.add(this.rainLines);

    // Ground & Ocean Raindrop Impact Splash Ripples!
    const splashCount = 260;
    this.rainSplashPositions = new Float32Array(splashCount * 3);
    this.rainSplashPhases = new Float32Array(splashCount);
    for (let i = 0; i < splashCount; i++) {
      this.rainSplashPhases[i] = Math.random();
      this.respawnRainSplash(i);
    }
    const splashGeo = new THREE.BufferGeometry();
    splashGeo.setAttribute('position', new THREE.BufferAttribute(this.rainSplashPositions, 3));
    this.rainSplashPoints = new THREE.Points(
      splashGeo,
      new THREE.PointsMaterial({
        map: this.createSoftFlakeTexture(true),
        color: '#e0f2fe',
        size: 0.62,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    this.rainSplashPoints.visible = false;
    scene.add(this.rainSplashPoints);

    // Dual-Layer Soft Crystalline Blizzard Snowflakes (Foreground Swirling Flakes + Fine Blowing Snow)
    const flakeTex = this.createSoftFlakeTexture(false);
    const nearCount = 650;
    this.snowNearPositions = new Float32Array(nearCount * 3);
    for (let i = 0; i < nearCount; i++) {
      this.snowNearPositions[i * 3] = (Math.random() - 0.5) * 165;
      this.snowNearPositions[i * 3 + 1] = Math.random() * 62;
      this.snowNearPositions[i * 3 + 2] = (Math.random() - 0.5) * 34;
    }
    const snowNearGeo = new THREE.BufferGeometry();
    snowNearGeo.setAttribute('position', new THREE.BufferAttribute(this.snowNearPositions, 3));
    this.snowNearPoints = new THREE.Points(
      snowNearGeo,
      new THREE.PointsMaterial({
        map: flakeTex,
        color: '#ffffff',
        size: 0.78,
        transparent: true,
        opacity: 0.92,
        depthWrite: false,
      })
    );
    this.snowNearPoints.visible = false;

    const farCount = 850;
    this.snowFarPositions = new Float32Array(farCount * 3);
    for (let i = 0; i < farCount; i++) {
      this.snowFarPositions[i * 3] = (Math.random() - 0.5) * 180;
      this.snowFarPositions[i * 3 + 1] = Math.random() * 68;
      this.snowFarPositions[i * 3 + 2] = -8 - Math.random() * 38;
    }
    const snowFarGeo = new THREE.BufferGeometry();
    snowFarGeo.setAttribute('position', new THREE.BufferAttribute(this.snowFarPositions, 3));
    this.snowFarPoints = new THREE.Points(
      snowFarGeo,
      new THREE.PointsMaterial({
        map: flakeTex,
        color: '#e2e8f0',
        size: 0.44,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
      })
    );
    this.snowFarPoints.visible = false;
    scene.add(this.snowNearPoints, this.snowFarPoints);

    // Forked Multi-Branch 3D Lightning System
    const trunkPts = Array.from({ length: 18 }, (_, idx) => new THREE.Vector3(0, 68 - idx * 4, -18));
    this.lightningTrunk = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(trunkPts),
      new THREE.LineBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.98 })
    );
    this.lightningGlowTrunk = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(trunkPts.map((p) => p.clone())),
      new THREE.LineBasicMaterial({ color: '#7dd3fc', transparent: true, opacity: 0.75 })
    );
    this.lightningGroup.add(this.lightningTrunk, this.lightningGlowTrunk);

    for (let b = 0; b < 4; b++) {
      const bPts = Array.from({ length: 7 }, () => new THREE.Vector3());
      const branch = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(bPts),
        new THREE.LineBasicMaterial({ color: '#bae6fd', transparent: true, opacity: 0.85 })
      );
      this.lightningBranches.push(branch);
      this.lightningGroup.add(branch);
    }
    this.lightningGroup.visible = false;
    scene.add(this.lightningGroup);

    this.setWeather('clear', true);
  }

  private createSunCoronaTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d')!;
    const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
    g.addColorStop(0, 'rgba(255, 253, 232, 0.95)');
    g.addColorStop(0.28, 'rgba(253, 224, 71, 0.45)');
    g.addColorStop(0.65, 'rgba(251, 146, 60, 0.12)');
    g.addColorStop(1, 'rgba(251, 146, 60, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private createSoftCloudPuffTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 160;
    const ctx = c.getContext('2d')!;

    // Multi-lobe soft feathered cumulus cloud puff with bright top crown & subtly shaded base
    const lobes = [
      { x: 128, y: 74, r: 62, a: 0.68 },
      { x: 82, y: 86, r: 52, a: 0.58 },
      { x: 174, y: 84, r: 54, a: 0.58 },
      { x: 52, y: 98, r: 38, a: 0.44 },
      { x: 204, y: 98, r: 38, a: 0.44 },
      { x: 112, y: 56, r: 44, a: 0.52 },
      { x: 152, y: 60, r: 42, a: 0.5 },
    ];
    for (const lb of lobes) {
      const g = ctx.createRadialGradient(lb.x, lb.y - lb.r * 0.18, lb.r * 0.08, lb.x, lb.y, lb.r);
      g.addColorStop(0, `rgba(255, 255, 255, ${lb.a})`);
      g.addColorStop(0.55, `rgba(241, 245, 249, ${lb.a * 0.58})`);
      g.addColorStop(1, 'rgba(203, 213, 225, 0.0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(lb.x, lb.y, lb.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Subtle underside cloud self-shadow for realistic 3D volume
    ctx.globalCompositeOperation = 'source-atop';
    const baseShade = ctx.createLinearGradient(0, 35, 0, 145);
    baseShade.addColorStop(0, 'rgba(255, 255, 255, 0.0)');
    baseShade.addColorStop(0.68, 'rgba(203, 213, 225, 0.12)');
    baseShade.addColorStop(1, 'rgba(100, 116, 139, 0.36)');
    ctx.fillStyle = baseShade;
    ctx.fillRect(0, 0, 256, 160);
    ctx.globalCompositeOperation = 'source-over';

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private createSoftFlakeTexture(isRingSplash: boolean): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    const ctx = c.getContext('2d')!;
    if (isRingSplash) {
      // Tiny water crown / splash droplet ring
      ctx.strokeStyle = 'rgba(224, 242, 254, 0.85)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.ellipse(32, 36, 20, 9, 0, 0, Math.PI * 2);
      ctx.stroke();
      const g = ctx.createRadialGradient(32, 26, 1, 32, 30, 16);
      g.addColorStop(0, 'rgba(255, 255, 255, 0.9)');
      g.addColorStop(1, 'rgba(186, 230, 253, 0.0)');
      ctx.fillStyle = g;
      ctx.fillRect(12, 10, 40, 34);
    } else {
      const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 28);
      g.addColorStop(0, 'rgba(255, 255, 255, 0.98)');
      g.addColorStop(0.45, 'rgba(241, 245, 249, 0.65)');
      g.addColorStop(1, 'rgba(226, 232, 240, 0.0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 64, 64);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private buildRealisticSoftClouds(): void {
    const puffTex = this.createSoftCloudPuffTexture();

    for (let c = 0; c < 14; c++) {
      const group = new THREE.Group();
      const isFarLayer = c >= 8;
      const sprites: THREE.Sprite[] = [];

      for (let p = 0; p < 3; p++) {
        const mat = new THREE.SpriteMaterial({
          map: puffTex,
          color: '#ffffff',
          transparent: true,
          opacity: isFarLayer ? 0.58 : 0.82,
          depthWrite: false,
        });
        const sp = new THREE.Sprite(mat);
        const w = (isFarLayer ? 36 : 26) + ((c + p) % 4) * 6;
        const h = w * 0.56;
        sp.scale.set(w, h, 1);
        sp.position.set((p - 1) * 7.5, (p === 1 ? 1.8 : -0.6), p * 0.8);
        group.add(sp);
        sprites.push(sp);
      }

      const x = -125 + c * 19.5;
      const y = isFarLayer ? 54 + (c % 3) * 6 : 41 + (c % 3) * 4.5;
      const z = isFarLayer ? -88 - (c % 2) * 24 : -46 - (c % 2) * 18;
      group.position.set(x, y, z);

      this.cloudsGroup.add(group);
      this.cloudClusters.push({
        group,
        speedFactor: isFarLayer ? 0.45 : 1.0,
        sprites,
      });
    }
  }

  private buildAtmosphericMist(): void {
    const puffTex = this.createSoftCloudPuffTexture();
    for (let m = 0; m < 10; m++) {
      const mat = new THREE.SpriteMaterial({
        map: puffTex,
        color: '#cbd5e1',
        transparent: true,
        opacity: 0.22,
        depthWrite: false,
      });
      const sp = new THREE.Sprite(mat);
      sp.scale.set(34 + (m % 3) * 10, 11, 1);
      sp.position.set(-100 + m * 22, 4.5 + (m % 3) * 3.5, (m % 2 === 0 ? -10 : 5));
      this.mistGroup.add(sp);
      this.mistSprites.push(sp);
    }
    this.mistGroup.visible = false;
  }

  private resetRainDrop(i: number, randomY: boolean): void {
    const x = (Math.random() - 0.5) * 172;
    const y = randomY ? Math.random() * 64 : 58 + Math.random() * 8;
    const z = (Math.random() - 0.5) * 42;
    const streakLen = i % 3 === 0 ? 2.75 : 1.95;
    const slant = this.windAccelX * 0.26 * (streakLen / 2.0);
    const idx = i * 6;
    this.rainPositions[idx] = x;
    this.rainPositions[idx + 1] = y;
    this.rainPositions[idx + 2] = z;
    this.rainPositions[idx + 3] = x + slant;
    this.rainPositions[idx + 4] = y - streakLen;
    this.rainPositions[idx + 5] = z;
  }

  private respawnRainSplash(i: number): void {
    const x = (Math.random() - 0.5) * 108;
    const z = (Math.random() - 0.5) * 11;
    let y = 0.12;
    if (this.getGroundHeightAt && Math.abs(x) <= 49.5 && Math.abs(z) <= 5.8) {
      const gh = this.getGroundHeightAt(x);
      y = Math.max(0.12, gh + 0.12);
    }
    this.rainSplashPositions[i * 3] = x;
    this.rainSplashPositions[i * 3 + 1] = y;
    this.rainSplashPositions[i * 3 + 2] = z;
  }

  public setWeather(type: WeatherType, rerollWind: boolean = true): void {
    this.currentWeather = type;
    this.rainLines.visible = type === 'rainstorm';
    this.rainSplashPoints.visible = type === 'rainstorm';
    this.snowNearPoints.visible = type === 'blizzard';
    this.snowFarPoints.visible = type === 'blizzard';
    this.mistGroup.visible = type === 'rainstorm' || type === 'blizzard';
    this.lightningGroup.visible = false;
    this.lightningFlashLeft = 0;

    const cloudColor =
      type === 'clear'
        ? '#ffffff'
        : type === 'sunset'
        ? '#fdba74'
        : type === 'rainstorm'
        ? '#334155'
        : '#cbd5e1';

    const cloudOpacityScale =
      type === 'clear' ? 0.78 : type === 'sunset' ? 0.88 : type === 'rainstorm' ? 0.96 : 0.9;

    for (const cl of this.cloudClusters) {
      for (const sp of cl.sprites) {
        sp.material.color.set(cloudColor);
        sp.material.opacity = (cl.speedFactor < 0.7 ? 0.56 : 0.84) * cloudOpacityScale;
      }
    }

    for (const ms of this.mistSprites) {
      ms.material.color.set(type === 'blizzard' ? '#e2e8f0' : '#64748b');
      ms.material.opacity = type === 'blizzard' ? 0.28 : 0.19;
    }

    if (type === 'clear') {
      // The sky shader writes display values directly, so undo the sRGB->linear parse
      this.skyMat.uniforms.topColor.value.set('#2c6396').convertLinearToSRGB();
      this.skyMat.uniforms.midColor.value.set('#72a9cf').convertLinearToSRGB();
      this.skyMat.uniforms.horizonColor.value.set('#c4dbe6').convertLinearToSRGB();
      this.skyMat.uniforms.cloudDeckColor.value.set('#f8fafc');
      this.skyMat.uniforms.overcast.value = 0.16;
      this.skyMat.uniforms.sunGlowColor.value.set('#fef3c7');
      this.skyMat.uniforms.sunDir.value.set(0.45, 0.36, -0.81).normalize();

      // The sky glow already shows the midday sun; the solid disc would look dark against it
      this.sunOrb.visible = false;
      this.sunOrb.position.set(88, 70, -158);
      this.sunHaloSprite.visible = true;
      this.sunHaloSprite.material.color.set('#fef08a');
      this.sunHaloSprite.material.opacity = 0.68;
      this.sunHaloSprite.position.copy(this.sunOrb.position);

      this.hemiLight.color.set('#e0f2fe');
      this.hemiLight.groundColor.set('#1e293b');
      this.baseHemiIntensity = 1.28;
      this.sunLight.color.set('#fffbeb');
      this.baseSunIntensity = 2.52;
      this.sunLight.position.set(34, 62, 32);
      this.rimLight.color.set('#60a5fa');
      this.rimLight.intensity = 0.95;
      this.scene.fog = new THREE.FogExp2('#93c5fd', 0.00085);
      this.onWaterTintCallback?.('#0e5a8a');
    } else if (type === 'sunset') {
      this.skyMat.uniforms.topColor.value.set('#141638');
      this.skyMat.uniforms.midColor.value.set('#9a3412');
      this.skyMat.uniforms.horizonColor.value.set('#fb923c');
      this.skyMat.uniforms.cloudDeckColor.value.set('#fdba74');
      this.skyMat.uniforms.overcast.value = 0.38;
      this.skyMat.uniforms.sunGlowColor.value.set('#fde047');
      this.skyMat.uniforms.sunDir.value.set(-0.42, 0.16, -0.89).normalize();

      this.sunOrb.visible = true;
      (this.sunOrb.material as THREE.MeshBasicMaterial).color.set('#fb923c');
      this.sunOrb.position.set(-78, 30, -162);
      this.sunHaloSprite.visible = true;
      this.sunHaloSprite.material.color.set('#fb923c');
      this.sunHaloSprite.material.opacity = 0.88;
      this.sunHaloSprite.position.copy(this.sunOrb.position);

      this.hemiLight.color.set('#fed7aa');
      this.hemiLight.groundColor.set('#1c1917');
      this.baseHemiIntensity = 1.12;
      this.sunLight.color.set('#fb923c');
      this.baseSunIntensity = 2.7;
      this.sunLight.position.set(-54, 26, 22);
      this.rimLight.color.set('#f43f5e');
      this.rimLight.intensity = 1.95;
      this.scene.fog = new THREE.FogExp2('#9a3412', 0.00135);
      this.onWaterTintCallback?.('#4c2638');
    } else if (type === 'rainstorm') {
      this.skyMat.uniforms.topColor.value.set('#05080f');
      this.skyMat.uniforms.midColor.value.set('#131d2e');
      this.skyMat.uniforms.horizonColor.value.set('#2b3b4e');
      this.skyMat.uniforms.cloudDeckColor.value.set('#1e293b');
      this.skyMat.uniforms.overcast.value = 0.92;
      this.skyMat.uniforms.sunGlowColor.value.set('#38bdf8');

      this.sunOrb.visible = false;
      this.sunHaloSprite.visible = false;

      this.hemiLight.color.set('#94a3b8');
      this.hemiLight.groundColor.set('#1a2433');
      this.baseHemiIntensity = 1.5;
      this.sunLight.color.set('#b6c3d3');
      this.baseSunIntensity = 2.1;
      this.sunLight.position.set(16, 56, 26);
      this.rimLight.color.set('#38bdf8');
      this.rimLight.intensity = 1.45;
      this.scene.fog = new THREE.FogExp2('#172130', 0.0021);
      this.lightningTimer = 1.6;
      this.onWaterTintCallback?.('#092338');
    } else if (type === 'blizzard') {
      this.skyMat.uniforms.topColor.value.set('#243246');
      this.skyMat.uniforms.midColor.value.set('#64748b');
      this.skyMat.uniforms.horizonColor.value.set('#e2e8f0');
      this.skyMat.uniforms.cloudDeckColor.value.set('#f1f5f9');
      this.skyMat.uniforms.overcast.value = 0.85;
      this.skyMat.uniforms.sunGlowColor.value.set('#f8fafc');

      this.sunOrb.visible = false;
      this.sunHaloSprite.visible = false;

      this.hemiLight.color.set('#e2e8f0');
      this.hemiLight.groundColor.set('#334155');
      this.baseHemiIntensity = 1.32;
      this.sunLight.color.set('#e0f2fe');
      this.baseSunIntensity = 1.88;
      this.sunLight.position.set(22, 52, 28);
      this.rimLight.color.set('#bae6fd');
      this.rimLight.intensity = 1.4;
      this.scene.fog = new THREE.FogExp2('#94a3b8', 0.0028);
      this.onWaterTintCallback?.('#164e63');
    }

    this.hemiLight.intensity = this.baseHemiIntensity;
    this.sunLight.intensity = this.baseSunIntensity;

    if (rerollWind) {
      this.rollTurnWind(true);
    }
    this.onWeatherChangedCallback?.(type);
  }

  public cycleNextWeather(): WeatherMeta {
    const idx = WEATHER_ORDER.indexOf(this.currentWeather);
    const next = WEATHER_ORDER[(idx + 1) % WEATHER_ORDER.length];
    this.setWeather(next, true);
    return WEATHER_META[next];
  }

  public rollTurnWind(forceDirectionChange: boolean = false): void {
    const meta = WEATHER_META[this.currentWeather];
    const mag =
      meta.windMinLevel +
      Math.floor(Math.random() * (meta.windMaxLevel - meta.windMinLevel + 1));

    let dir: 1 | -1;
    if (this.currentWeather === 'blizzard' || forceDirectionChange) {
      dir = Math.random() < 0.72 ? (this.windLevel >= 0 ? -1 : 1) : Math.random() < 0.5 ? 1 : -1;
    } else {
      dir = Math.random() < 0.35 ? (this.windLevel >= 0 ? -1 : 1) : this.windLevel >= 0 ? 1 : -1;
    }

    this.windLevel = dir * mag;
    this.windAccelX = this.windLevel * 2.15 + (Math.random() - 0.5) * 0.45;
  }

  public getMeta(): WeatherMeta {
    return WEATHER_META[this.currentWeather];
  }

  public triggerSkyLightningAt(targetX?: number): void {
    const bx = targetX ?? (Math.random() - 0.5) * 86;
    const zPlane = targetX !== undefined ? 0 : -20;
    const trunkPos = this.lightningTrunk.geometry.attributes.position as THREE.BufferAttribute;
    const glowPos = this.lightningGlowTrunk.geometry.attributes.position as THREE.BufferAttribute;

    const spine: THREE.Vector3[] = [];
    let curX = bx + (Math.random() - 0.5) * 8;
    for (let i = 0; i < trunkPos.count; i++) {
      const t = i / (trunkPos.count - 1);
      if (i > 0 && i < trunkPos.count - 1) {
        curX += (Math.random() - 0.5) * 4.8;
      } else if (i === trunkPos.count - 1 && targetX !== undefined) {
        curX = targetX;
      }
      const py = 68 * (1 - t);
      trunkPos.setXYZ(i, curX, py, zPlane);
      glowPos.setXYZ(i, curX + 0.18, py, zPlane - 0.1);
      spine.push(new THREE.Vector3(curX, py, zPlane));
    }
    trunkPos.needsUpdate = true;
    glowPos.needsUpdate = true;

    // Generate 4 realistic forked side-branches splitting off the main trunk!
    this.lightningBranches.forEach((branch, bIdx) => {
      const startNode = spine[3 + bIdx * 3] ?? spine[4];
      const bPos = branch.geometry.attributes.position as THREE.BufferAttribute;
      let fx = startNode.x;
      let fy = startNode.y;
      const sideDir = bIdx % 2 === 0 ? 1 : -1;
      for (let j = 0; j < bPos.count; j++) {
        bPos.setXYZ(j, fx, fy, zPlane);
        fx += sideDir * (1.4 + Math.random() * 2.2);
        fy -= 2.6 + Math.random() * 2.2;
      }
      bPos.needsUpdate = true;
    });

    this.lightningGroup.visible = true;
    this.lightningFlashLeft = 0.34;
    this.onThunderCallback?.();
  }

  public update(dt: number): void {
    this.elapsed += dt;
    this.skyMat.uniforms.uTime.value = this.elapsed;

    for (const cl of this.cloudClusters) {
      cl.group.position.x += (0.5 + this.windAccelX * 0.3) * cl.speedFactor * dt;
      if (cl.group.position.x > 136) cl.group.position.x = -136;
      if (cl.group.position.x < -136) cl.group.position.x = 136;
    }

    if (this.mistGroup.visible) {
      for (const ms of this.mistSprites) {
        ms.position.x += (0.7 + this.windAccelX * 0.55) * dt;
        if (ms.position.x > 112) ms.position.x = -112;
        if (ms.position.x < -112) ms.position.x = 112;
      }
    }

    if (this.currentWeather === 'rainstorm') {
      const count = this.rainPositions.length / 6;
      for (let i = 0; i < count; i++) {
        const idx = i * 6;
        const speed = this.rainSpeeds[i];
        const streakLen = i % 3 === 0 ? 2.75 : 1.95;
        const slant = this.windAccelX * 0.28 * (streakLen / 2.0);
        const vy = -speed * dt;
        const vx = this.windAccelX * 2.5 * dt;

        this.rainPositions[idx] += vx;
        this.rainPositions[idx + 1] += vy;
        this.rainPositions[idx + 3] = this.rainPositions[idx] + slant;
        this.rainPositions[idx + 4] = this.rainPositions[idx + 1] - streakLen;
        if (this.rainPositions[idx + 1] < -1) {
          this.resetRainDrop(i, false);
        }
      }
      (this.rainLines.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;

      // Animate twinkling ground & water raindrop impact splashes
      const spCount = this.rainSplashPhases.length;
      for (let i = 0; i < spCount; i++) {
        this.rainSplashPhases[i] += dt * (4.2 + (i % 4) * 0.8);
        if (this.rainSplashPhases[i] >= 1.0) {
          this.rainSplashPhases[i] = 0;
          this.respawnRainSplash(i);
        } else {
          this.rainSplashPositions[i * 3 + 1] += dt * 0.45;
        }
      }
      (this.rainSplashPoints.geometry.attributes.position as THREE.BufferAttribute).needsUpdate =
        true;

      this.lightningTimer -= dt;
      if (this.lightningTimer <= 0) {
        this.lightningTimer = 3.6 + Math.random() * 4.5;
        this.triggerSkyLightningAt();
      }
    }

    if (this.currentWeather === 'blizzard') {
      const gust = Math.sin(this.elapsed * 2.3) * 1.8;
      const nearCount = this.snowNearPositions.length / 3;
      for (let i = 0; i < nearCount; i++) {
        const idx = i * 3;
        const eddy = Math.sin(this.elapsed * 3.1 + i * 0.7) * 2.1;
        this.snowNearPositions[idx] += (this.windAccelX * 2.9 + gust + eddy) * dt;
        this.snowNearPositions[idx + 1] -= (7.2 + (i % 3) * 1.4) * dt;
        if (this.snowNearPositions[idx + 1] < -1) {
          this.snowNearPositions[idx + 1] = 62;
          this.snowNearPositions[idx] = (Math.random() - 0.5) * 165;
        }
        if (this.snowNearPositions[idx] > 86) this.snowNearPositions[idx] = -86;
        if (this.snowNearPositions[idx] < -86) this.snowNearPositions[idx] = 86;
      }
      (this.snowNearPoints.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;

      const farCount = this.snowFarPositions.length / 3;
      for (let i = 0; i < farCount; i++) {
        const idx = i * 3;
        this.snowFarPositions[idx] += (this.windAccelX * 3.6 + gust * 1.2) * dt;
        this.snowFarPositions[idx + 1] -= 9.5 * dt;
        if (this.snowFarPositions[idx + 1] < -1) {
          this.snowFarPositions[idx + 1] = 66;
          this.snowFarPositions[idx] = (Math.random() - 0.5) * 180;
        }
        if (this.snowFarPositions[idx] > 92) this.snowFarPositions[idx] = -92;
        if (this.snowFarPositions[idx] < -92) this.snowFarPositions[idx] = 92;
      }
      (this.snowFarPoints.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    }

    // Realistic Double-Flicker Lightning Scene & Shadow Illumination!
    if (this.lightningFlashLeft > 0) {
      this.lightningFlashLeft = Math.max(0, this.lightningFlashLeft - dt);
      // Double-pulse lightning flicker profile
      const norm = this.lightningFlashLeft / 0.34;
      const flicker =
        norm > 0.65
          ? (norm - 0.65) / 0.35
          : norm > 0.45
          ? 0.2
          : norm / 0.45;
      this.skyMat.uniforms.flash.value = flicker * 0.85;
      this.hemiLight.intensity = this.baseHemiIntensity + flicker * 2.1;
      this.sunLight.intensity = this.baseSunIntensity + flicker * 3.4;

      if (this.lightningFlashLeft <= 0.05) {
        this.lightningGroup.visible = false;
      }
    } else {
      this.skyMat.uniforms.flash.value = 0;
      this.hemiLight.intensity = this.baseHemiIntensity;
      this.sunLight.intensity = this.baseSunIntensity;
    }
  }
}
