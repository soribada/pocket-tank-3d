import * as THREE from 'three';
import { TRAIL_OPTIONS, TrailOption, WeaponSpec } from './TankSpecs';

export interface ActiveProjectile {
  id: number;
  ownerIndex: number; // 0 = Player 1, 1 = Opponent
  weapon: WeaponSpec;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  mesh: THREE.Group;
  spinPart?: THREE.Object3D;
  ringPart?: THREE.Object3D;
  trailPositions: THREE.Vector3[];
  trailLine: THREE.Line;
  bouncesLeft: number;
  hopsLeft: number;
  hasSplit: boolean;
  actionTriggered: boolean;
  carpetDropsLeft: number;
  carpetTimer: number;
  laserLocked: boolean;
  isSubMunition: boolean;
  isVerticalStrike: boolean;
  age: number;
  alive: boolean;
  recordForHistory: boolean;
  recordedPath: THREE.Vector3[];
}

export class ProjectileManager {
  public readonly group = new THREE.Group();
  public activeProjectiles: ActiveProjectile[] = [];

  private nextId = 1;

  // Aiming 40% high-contrast trajectory preview (connecting curve + haloed dots)
  private aimPreviewNodes: THREE.Group[] = [];
  private aimPreviewLine: THREE.Line;
  private aimPreviewGroup = new THREE.Group();

  // Previous turn 50% semi-transparent golden dotted trajectory per player (0, 1)
  private historyPaths: [THREE.Vector3[], THREE.Vector3[]] = [[], []];
  private historyNodes: THREE.Group[] = [];
  private historyGroup = new THREE.Group();

  constructor(scene: THREE.Scene) {
    scene.add(this.group);
    this.group.add(this.aimPreviewGroup, this.historyGroup);

    const aimCount = 24;
    const initPts = Array.from({ length: aimCount + 1 }, () => new THREE.Vector3());
    const aimLineGeo = new THREE.BufferGeometry().setFromPoints(initPts);
    const aimLineMat = new THREE.LineBasicMaterial({
      color: '#fde047',
      transparent: true,
      opacity: 0.62,
      depthTest: false,
    });
    this.aimPreviewLine = new THREE.Line(aimLineGeo, aimLineMat);
    this.aimPreviewLine.renderOrder = 948;
    this.aimPreviewLine.visible = false;
    this.aimPreviewGroup.add(this.aimPreviewLine);

    const aimHaloGeo = new THREE.SphereGeometry(0.35, 10, 10);
    const aimCoreGeo = new THREE.SphereGeometry(0.23, 10, 10);
    for (let i = 0; i < aimCount; i++) {
      const fade = Math.max(0.34, 1.0 - (i / aimCount) * 0.64);
      const node = new THREE.Group();

      const haloMat = new THREE.MeshBasicMaterial({
        color: '#070e17',
        transparent: true,
        opacity: 0.72 * fade,
        depthTest: false,
      });
      const halo = new THREE.Mesh(aimHaloGeo, haloMat);
      halo.renderOrder = 949;

      const isAccentTick = (i + 1) % 4 === 0;
      const coreMat = new THREE.MeshBasicMaterial({
        color: isAccentTick ? '#fbbf24' : '#fffef5',
        transparent: true,
        opacity: 0.96 * fade,
        depthTest: false,
      });
      const core = new THREE.Mesh(aimCoreGeo, coreMat);
      core.scale.setScalar(isAccentTick ? 1.16 : 1.0);
      core.renderOrder = 950;

      node.add(halo, core);
      node.visible = false;
      this.aimPreviewGroup.add(node);
      this.aimPreviewNodes.push(node);
    }

    const goldHaloGeo = new THREE.SphereGeometry(0.28, 8, 8);
    const goldCoreGeo = new THREE.SphereGeometry(0.19, 8, 8);
    for (let i = 0; i < 28; i++) {
      const fade = 1 - (i / 28) * 0.45;
      const node = new THREE.Group();

      const halo = new THREE.Mesh(
        goldHaloGeo,
        new THREE.MeshBasicMaterial({
          color: '#08101a',
          transparent: true,
          opacity: 0.36 * fade,
          depthTest: false,
        })
      );
      halo.renderOrder = 940;

      const core = new THREE.Mesh(
        goldCoreGeo,
        new THREE.MeshBasicMaterial({
          color: '#f59e0b',
          transparent: true,
          opacity: 0.66 * fade,
          depthTest: false,
        })
      );
      core.renderOrder = 941;

      node.add(halo, core);
      node.visible = false;
      this.historyGroup.add(node);
      this.historyNodes.push(node);
    }
  }

  public spawnProjectile(
    ownerIndex: number,
    weapon: WeaponSpec,
    origin: THREE.Vector3,
    velocity: THREE.Vector3,
    trailId: TrailOption['id'] = 'standard',
    options?: {
      isSubMunition?: boolean;
      isVerticalStrike?: boolean;
      recordForHistory?: boolean;
      hopsLeft?: number;
    }
  ): ActiveProjectile {
    const trailOpt = TRAIL_OPTIONS.find((t) => t.id === trailId) ?? TRAIL_OPTIONS[0];
    const shellColor = trailId === 'standard' ? weapon.color : trailOpt.colorHex;

    const meshGroup = new THREE.Group();
    meshGroup.position.copy(origin);

    let spinPart: THREE.Object3D | undefined;
    let ringPart: THREE.Object3D | undefined;

    const steelMat = new THREE.MeshStandardMaterial({
      color: '#1e293b',
      metalness: 0.82,
      roughness: 0.24,
    });
    const chromeMat = new THREE.MeshStandardMaterial({
      color: '#e2e8f0',
      metalness: 0.9,
      roughness: 0.18,
    });
    const glowMat = new THREE.MeshStandardMaterial({
      color: shellColor,
      emissive: shellColor,
      emissiveIntensity: 1.15,
      roughness: 0.2,
    });

    // Concept-matched 3D Warhead Models!
    if (weapon.behavior === 'icicle_rain_3' && options?.isVerticalStrike) {
      const iceSpear = new THREE.Mesh(
        new THREE.ConeGeometry(0.42, 2.1, 6),
        new THREE.MeshStandardMaterial({
          color: '#bae6fd',
          emissive: '#38bdf8',
          emissiveIntensity: 0.75,
          roughness: 0.12,
          metalness: 0.3,
        })
      );
      iceSpear.rotation.z = -Math.PI / 2;
      meshGroup.add(iceSpear);
    } else if (weapon.warheadVisual === 'drill_head') {
      // Rotating 3D Tungsten Spiral Drill Warhead
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.22, 0.55, 12), steelMat);
      body.rotation.z = -Math.PI / 2;
      body.position.x = -0.22;

      const drillSpinner = new THREE.Group();
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.25, 0.78, 12), chromeMat);
      cone.rotation.z = -Math.PI / 2;
      cone.position.x = 0.38;
      drillSpinner.add(cone);
      for (let r = 0; r < 2; r++) {
        const spiral = new THREE.Mesh(new THREE.TorusGeometry(0.2 - r * 0.06, 0.032, 6, 14), glowMat);
        spiral.rotation.y = Math.PI / 2;
        spiral.rotation.x = 0.4;
        spiral.position.x = 0.14 + r * 0.22;
        drillSpinner.add(spiral);
      }
      meshGroup.add(body, drillSpinner);
      spinPart = drillSpinner;
    } else if (weapon.warheadVisual === 'rocket_pod' || weapon.warheadVisual === 'guided_fin') {
      // Fin-Stabilized Tactical Rocket / Laser-Guided Canard Missile + Exhaust Flame
      const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.16, 0.92, 12), chromeMat);
      tube.rotation.z = -Math.PI / 2;
      const warhead = new THREE.Mesh(new THREE.ConeGeometry(0.155, 0.42, 12), glowMat);
      warhead.rotation.z = -Math.PI / 2;
      warhead.position.x = 0.66;

      const finGroup = new THREE.Group();
      for (let f = 0; f < 4; f++) {
        const fin = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.03, 0.24), steelMat);
        fin.position.x = -0.34;
        fin.rotation.x = (f * Math.PI) / 2;
        fin.translateZ(0.16);
        finGroup.add(fin);
      }
      if (weapon.warheadVisual === 'guided_fin') {
        for (let c = 0; c < 4; c++) {
          const canard = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.025, 0.18), glowMat);
          canard.position.x = 0.25;
          canard.rotation.x = (c * Math.PI) / 2 + Math.PI / 4;
          canard.translateZ(0.14);
          finGroup.add(canard);
        }
      }
      const flame = new THREE.Mesh(
        new THREE.ConeGeometry(0.14, 0.55, 10),
        new THREE.MeshBasicMaterial({ color: shellColor, transparent: true, opacity: 0.9 })
      );
      flame.rotation.z = Math.PI / 2;
      flame.position.x = -0.72;

      meshGroup.add(tube, warhead, finGroup, flame);
      spinPart = finGroup;
    } else if (weapon.warheadVisual === 'plasma_bolt') {
      // High-velocity Railgun Plasma Lance + Counter-rotating EM Rings
      const core = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.14, 1.05, 12), glowMat);
      core.rotation.z = -Math.PI / 2;
      const rings = new THREE.Group();
      const r1 = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.03, 8, 16), glowMat);
      r1.rotation.y = Math.PI / 2;
      const r2 = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.025, 8, 16), chromeMat);
      r2.position.x = -0.25;
      rings.add(r1, r2);
      meshGroup.add(core, rings);
      ringPart = rings;
    } else if (weapon.warheadVisual === 'bounce_disc') {
      // Gyroscopic Ricochet Energy Disc
      const discGroup = new THREE.Group();
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.12, 18), steelMat);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.055, 8, 20), glowMat);
      rim.rotation.x = Math.PI / 2;
      discGroup.add(disc, rim);
      meshGroup.add(discGroup);
      spinPart = discGroup;
    } else if (weapon.warheadVisual === 'cryo_crystal') {
      // Faceted Cryo Ice Crystal Warhead
      const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.34, 0), glowMat);
      crystal.scale.set(1.5, 0.85, 0.85);
      const halo = new THREE.Mesh(
        new THREE.TorusGeometry(0.32, 0.028, 6, 14),
        new THREE.MeshBasicMaterial({ color: '#e0f2fe', transparent: true, opacity: 0.7 })
      );
      meshGroup.add(crystal, halo);
      ringPart = halo;
    } else if (weapon.warheadVisual === 'tesla_orb' || weapon.warheadVisual === 'graviton_core') {
      // Ball-Lightning Tesla Orb OR Dark Singularity Graviton Core
      const isGraviton = weapon.warheadVisual === 'graviton_core';
      const sphere = new THREE.Mesh(
        new THREE.SphereGeometry(0.28, 16, 16),
        isGraviton
          ? new THREE.MeshBasicMaterial({ color: '#090d16' })
          : glowMat
      );
      const orbitGroup = new THREE.Group();
      const ringA = new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.036, 8, 20), glowMat);
      const ringB = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.028, 8, 20), chromeMat);
      ringB.rotation.x = Math.PI / 2;
      orbitGroup.add(ringA, ringB);
      meshGroup.add(sphere, orbitGroup);
      ringPart = orbitGroup;
    } else if (weapon.warheadVisual === 'heavy_siege') {
      // Massive 240mm Siege Artillery Warhead
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.24, 0.88, 16), steelMat);
      body.rotation.z = -Math.PI / 2;
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.235, 0.235, 0.18, 16), glowMat);
      band.rotation.z = -Math.PI / 2;
      band.position.x = 0.12;
      const nose = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.44, 16), glowMat);
      nose.rotation.z = -Math.PI / 2;
      nose.position.x = 0.65;
      meshGroup.add(body, band, nose);
    } else {
      // Standard AP Sabot Shell with 4 Tail Fins
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.18, 0.74, 14), steelMat);
      body.rotation.z = -Math.PI / 2;
      const nose = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.38, 14), glowMat);
      nose.rotation.z = -Math.PI / 2;
      nose.position.x = 0.55;
      const fins = new THREE.Group();
      for (let f = 0; f < 4; f++) {
        const fin = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.025, 0.2), chromeMat);
        fin.position.x = -0.3;
        fin.rotation.x = (f * Math.PI) / 2;
        fin.translateZ(0.14);
        fins.add(fin);
      }
      meshGroup.add(body, nose, fins);
      spinPart = fins;
    }

    if (options?.isSubMunition) {
      meshGroup.scale.setScalar(0.8);
    } else {
      meshGroup.scale.setScalar(1.12);
    }

    this.group.add(meshGroup);

    const trailGeo = new THREE.BufferGeometry().setFromPoints([origin.clone(), origin.clone()]);
    const trailMat = new THREE.LineBasicMaterial({
      color: shellColor,
      transparent: true,
      opacity: 0.9,
    });
    const trailLine = new THREE.Line(trailGeo, trailMat);
    this.group.add(trailLine);

    const proj: ActiveProjectile = {
      id: this.nextId++,
      ownerIndex,
      weapon,
      position: origin.clone(),
      velocity: velocity.clone(),
      mesh: meshGroup,
      spinPart,
      ringPart,
      trailPositions: [origin.clone()],
      trailLine,
      bouncesLeft: weapon.behavior === 'ricochet_2' ? 2 : 0,
      hopsLeft: options?.hopsLeft ?? (weapon.behavior === 'siege_hop' ? 1 : 0),
      hasSplit: false,
      actionTriggered: false,
      carpetDropsLeft: 0,
      carpetTimer: 0,
      laserLocked: false,
      isSubMunition: Boolean(options?.isSubMunition),
      isVerticalStrike: Boolean(options?.isVerticalStrike),
      age: 0,
      alive: true,
      recordForHistory: Boolean(options?.recordForHistory),
      recordedPath: [origin.clone()],
    };

    this.activeProjectiles.push(proj);
    return proj;
  }

  public updateAimPreview(
    origin: THREE.Vector3,
    velocity: THREE.Vector3,
    gravity: number,
    windAccelX: number,
    windFactor: number
  ): void {
    const estFullFlight = Math.max(
      1.1,
      Math.min(3.5, (2.1 * Math.abs(velocity.y) + 12) / Math.abs(gravity))
    );
    const previewDuration = estFullFlight * 0.4;

    const linePos = this.aimPreviewLine.geometry.attributes.position as THREE.BufferAttribute;
    linePos.setXYZ(0, origin.x, origin.y, 0.35);

    for (let i = 0; i < this.aimPreviewNodes.length; i++) {
      const t = ((i + 1) / this.aimPreviewNodes.length) * previewDuration;
      const px = origin.x + velocity.x * t + 0.5 * windAccelX * windFactor * t * t;
      const py = origin.y + velocity.y * t + 0.5 * gravity * t * t;
      const node = this.aimPreviewNodes[i];
      node.position.set(px, py, 0.36);
      node.visible = true;
      linePos.setXYZ(i + 1, px, py, 0.35);
    }
    linePos.needsUpdate = true;
    this.aimPreviewLine.visible = true;
  }

  public hideAimPreview(): void {
    this.aimPreviewLine.visible = false;
    for (const node of this.aimPreviewNodes) {
      node.visible = false;
    }
  }

  public commitHistoryPath(ownerIndex: number, path: THREE.Vector3[]): void {
    if (path.length < 4) return;
    this.historyPaths[ownerIndex] = path.map((p) => p.clone());
  }

  public showPreviousTurnHalfGuide(ownerIndex: number): void {
    const path = this.historyPaths[ownerIndex];
    if (!path || path.length < 4) {
      this.hideHistoryGuide();
      return;
    }
    const halfLen = Math.max(2, Math.floor(path.length * 0.5));
    for (let i = 0; i < this.historyNodes.length; i++) {
      const frac = i / (this.historyNodes.length - 1);
      const exactIdx = frac * (halfLen - 1);
      const i0 = Math.floor(exactIdx);
      const i1 = Math.min(halfLen - 1, i0 + 1);
      const p = new THREE.Vector3().lerpVectors(path[i0], path[i1], exactIdx - i0);
      this.historyNodes[i].position.set(p.x, p.y, -0.15);
      this.historyNodes[i].visible = true;
    }
  }

  public hideHistoryGuide(): void {
    for (const node of this.historyNodes) {
      node.visible = false;
    }
  }

  public clearAllHistory(): void {
    this.historyPaths = [[], []];
    this.hideHistoryGuide();
  }

  public removeProjectile(proj: ActiveProjectile): void {
    proj.alive = false;
    if (proj.recordForHistory && proj.recordedPath.length >= 4) {
      this.commitHistoryPath(proj.ownerIndex, proj.recordedPath);
    }
    this.group.remove(proj.mesh);
    this.group.remove(proj.trailLine);
    proj.trailLine.geometry.dispose();
    (proj.trailLine.material as THREE.Material).dispose();
  }

  public clearActiveProjectiles(): void {
    for (const p of this.activeProjectiles) {
      this.group.remove(p.mesh);
      this.group.remove(p.trailLine);
      p.trailLine.geometry.dispose();
      (p.trailLine.material as THREE.Material).dispose();
    }
    this.activeProjectiles = [];
  }
}
