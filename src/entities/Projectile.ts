import * as THREE from 'three';
import { buildMissileModel } from './MissileModelBuilder';
import { TRAIL_OPTIONS, TrailOption, WeaponSpec } from './TankSpecs';
import { missileLook } from './WeaponStyle';

export interface ActiveProjectile {
  id: number;
  ownerIndex: number; // 0 = Player 1, 1 = Opponent
  weapon: WeaponSpec;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  mesh: THREE.Group;
  spinPart?: THREE.Object3D;
  spinAxis: 'x' | 'z';
  tailOffset: number;
  isRocket: boolean;
  modelScale: number;
  exhaustColor: string;
  customTrail: boolean;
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

/** Longest tracer line; its buffer is allocated once at this size. */
export const TRAIL_POINTS = 28;

/** Rounds leave the muzzle at barrel size and swell to full size right after. */
export const launchGrowth = (age: number): number => 0.4 + 0.6 * Math.min(1, age / 0.18);

export class ProjectileManager {
  public readonly group = new THREE.Group();
  public activeProjectiles: ActiveProjectile[] = [];

  /** Portrait phones show the whole field very small, so rounds are drawn larger there. */
  public viewScale = 1;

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

    const look = missileLook(weapon, Boolean(options?.isSubMunition), Boolean(options?.isVerticalStrike));
    const model = buildMissileModel(weapon.behavior, shellColor, look.sub);
    const meshGroup = model.group;
    meshGroup.position.copy(origin);
    const modelScale = look.scale * this.viewScale;
    meshGroup.scale.setScalar(modelScale * launchGrowth(0));
    meshGroup.rotation.z = Math.atan2(velocity.y, velocity.x);

    this.group.add(meshGroup);

    const trailGeo = new THREE.BufferGeometry().setFromPoints(
      Array.from({ length: TRAIL_POINTS }, () => origin)
    );
    const trailMat = new THREE.LineBasicMaterial({
      color: shellColor,
      transparent: true,
      opacity: 0.3,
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
      spinPart: model.spin,
      spinAxis: model.spinAxis ?? 'x',
      tailOffset: model.tailX * modelScale,
      isRocket: model.nozzleX !== undefined,
      modelScale,
      exhaustColor: shellColor,
      customTrail: trailId !== 'standard',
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
    this.disposeVisuals(proj);
  }

  private disposeVisuals(proj: ActiveProjectile): void {
    this.group.remove(proj.mesh);
    this.group.remove(proj.trailLine);
    proj.mesh.traverse((o) => {
      if (o instanceof THREE.Mesh) o.geometry.dispose();
    });
    proj.trailLine.geometry.dispose();
    (proj.trailLine.material as THREE.Material).dispose();
  }

  public clearActiveProjectiles(): void {
    for (const p of this.activeProjectiles) {
      this.disposeVisuals(p);
    }
    this.activeProjectiles = [];
  }
}
