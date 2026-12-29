import * as THREE from 'three';
import { BuiltTankRig } from '../entities/TankModelBuilder';
import { ActiveProjectile, launchGrowth, ProjectileManager, TRAIL_POINTS } from '../entities/Projectile';
import { TankSpec, TrailOption, WeaponSpec } from '../entities/TankSpecs';
import { elementOf } from '../entities/WeaponStyle';
import { disposeGeometries } from '../core/dispose';
import { ExplosionFX } from './ExplosionFX';
import { MAX_X, MIN_X, TerrainSystem, WATER_LEVEL } from './TerrainSystem';
import { WeatherSystem } from './WeatherSystem';

export const GRAVITY = -24.0;
/** Seconds an ultimate weapon charges before it leaves the barrel. */
const ULTIMATE_CHARGE = 0.6;

export interface BattleTankEntity {
  index: number; // 0 or 1
  name: string;
  isAI: boolean;
  isNearbyHuman: boolean;
  spec: TankSpec;
  rig: BuiltTankRig;
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: 1 | -1;
  aimAngleRad: number;
  hp: number;
  maxHp: number;
  ammo: [number, number, number];
  selectedSlot: 0 | 1 | 2;
  frozenTurns: number;
  empTurns: number;
  chilledVisual: number;
  bungeeEliminated: boolean;
  alive: boolean;
}

interface VisualEffectItem {
  mesh: THREE.Object3D;
  age: number;
  maxAge: number;
  update: (dt: number, t: number) => void;
}

interface PendingTimedSpawn {
  delay: number;
  action: () => void;
}

export interface PhysicsCallbacks {
  onExplosionSound: (heavy: boolean) => void;
  onBounceSound: () => void;
  onLaserSound: () => void;
  onElectricSound: () => void;
  onBungeeSplash: (tank: BattleTankEntity) => void;
  onFloatingText: (worldPos: THREE.Vector3, text: string, color: string) => void;
  onImpactFocus: (worldPos: THREE.Vector3) => void;
  onFire: (weapon: WeaponSpec) => void;
  onUltimateCharge: (shooter: BattleTankEntity, weapon: WeaponSpec) => void;
  onUltimateBlast: (weapon: WeaponSpec) => void;
  onDamage: (tank: BattleTankEntity, amount: number, color: string) => void;
  onKill: (tank: BattleTankEntity) => void;
}

export class PhysicsSystem {
  public readonly fxGroup = new THREE.Group();

  private terrain: TerrainSystem;
  private weather: WeatherSystem;
  private projectiles: ProjectileManager;
  private callbacks: PhysicsCallbacks;

  private effects: VisualEffectItem[] = [];
  private scheduledSpawns: PendingTimedSpawn[] = [];
  private exhaustTimer = 0;
  public readonly fx: ExplosionFX;
  private wrecks = new WeakMap<BuiltTankRig, boolean>();

  constructor(
    scene: THREE.Scene,
    terrain: TerrainSystem,
    weather: WeatherSystem,
    projectiles: ProjectileManager,
    callbacks: PhysicsCallbacks
  ) {
    this.terrain = terrain;
    this.weather = weather;
    this.projectiles = projectiles;
    this.callbacks = callbacks;
    scene.add(this.fxGroup);
    this.fx = new ExplosionFX(scene);
  }

  public clearEffects(): void {
    for (const fx of this.effects) this.removeEffect(fx);
    this.effects = [];
    this.scheduledSpawns = [];
    this.fx.clear();
  }

  private removeEffect(fx: VisualEffectItem): void {
    this.fxGroup.remove(fx.mesh);
    disposeGeometries(fx.mesh);
  }

  public hasPendingActions(): boolean {
    return this.projectiles.activeProjectiles.length > 0 || this.scheduledSpawns.length > 0;
  }

  /**
   * Returns the active primary projectile if it supports a player-triggerable mid-air action right now
   */
  public getActionableProjectile(ownerIdx: number): ActiveProjectile | null {
    for (const p of this.projectiles.activeProjectiles) {
      if (
        p.alive &&
        p.ownerIndex === ownerIdx &&
        !p.isSubMunition &&
        !p.isVerticalStrike &&
        !p.actionTriggered &&
        p.weapon.actionLabel
      ) {
        return p;
      }
    }
    return null;
  }

  /**
   * Player-triggered Mid-Air Concept Action ([SPACE] or HUD Action Button!)
   */
  public triggerActiveMissileAction(
    ownerIdx: number,
    tanks: BattleTankEntity[],
    trailId: TrailOption['id']
  ): boolean {
    const p = this.getActionableProjectile(ownerIdx);
    if (!p) return false;

    p.actionTriggered = true;
    const b = p.weapon.behavior;

    if (b === 'meteor_split_5') {
      this.performMeteorSplit(p, trailId);
      this.removeSingleProjectile(p);
      return true;
    }

    if (b === 'carpet_cluster_6') {
      this.activateCarpetDropMode(p);
      return true;
    }

    if (b === 'laser_dive') {
      this.activateLaserLockDive(p, tanks);
      return true;
    }

    if (b === 'drill_dig') {
      // Mid-air vertical power-slam dive!
      p.velocity.set(p.velocity.x * 0.15, -36, 0);
      this.spawnShockRing(p.position, 2.2, '#facc15');
      this.callbacks.onFloatingText(p.position.clone(), '🔩 수직 급강하 굴착!', '#facc15');
      this.callbacks.onBounceSound();
      return true;
    }

    if (b === 'orbital_laser' || b === 'icicle_rain_3' || b === 'valkyrie_airstrike') {
      const groundY = this.terrain.getHeightAt(p.position.x);
      const targetPos = new THREE.Vector3(p.position.x, groundY, 0);
      this.resolveWeaponImpact(p, targetPos, tanks, trailId);
      this.removeSingleProjectile(p);
      return true;
    }

    if (b === 'thunder_synergy') {
      const groundY = this.terrain.getHeightAt(p.position.x);
      const targetPos = new THREE.Vector3(p.position.x, groundY, 0);
      this.resolveWeaponImpact(p, targetPos, tanks, trailId);
      this.removeSingleProjectile(p);
      return true;
    }

    if (b === 'mega_he') {
      // Thermobaric Airburst detonation right in mid-air!
      this.resolveWeaponImpact(p, p.position.clone(), tanks, trailId);
      this.removeSingleProjectile(p);
      return true;
    }

    return false;
  }

  private removeSingleProjectile(target: ActiveProjectile): void {
    const idx = this.projectiles.activeProjectiles.indexOf(target);
    this.projectiles.removeProjectile(target);
    if (idx >= 0) {
      this.projectiles.activeProjectiles.splice(idx, 1);
    }
  }

  /** Ultimates charge at the muzzle first; everything else fires at once. */
  public fireWeapon(
    shooter: BattleTankEntity,
    weapon: WeaponSpec,
    worldLaunchAngleRad: number,
    power01: number,
    trailId: TrailOption['id']
  ): void {
    if (weapon.slot !== 3) {
      this.launch(shooter, weapon, worldLaunchAngleRad, power01, trailId);
      return;
    }
    this.callbacks.onUltimateCharge(shooter, weapon);
    const muzzle = new THREE.Vector3();
    this.effects.push({
      mesh: new THREE.Object3D(),
      age: 0,
      maxAge: ULTIMATE_CHARGE,
      update: (_dt, t) => {
        shooter.rig.muzzlePoint.getWorldPosition(muzzle);
        this.fx.charge(muzzle, weapon.color, t);
      },
    });
    this.scheduledSpawns.push({
      delay: ULTIMATE_CHARGE,
      action: () => this.launch(shooter, weapon, worldLaunchAngleRad, power01, trailId),
    });
  }

  private launch(
    shooter: BattleTankEntity,
    weapon: WeaponSpec,
    worldLaunchAngleRad: number,
    power01: number,
    trailId: TrailOption['id']
  ): void {
    const muzzleWorld = new THREE.Vector3();
    shooter.rig.muzzlePoint.getWorldPosition(muzzleWorld);
    muzzleWorld.z = 0;

    const baseSpeed = (12 + power01 * 38) * weapon.speedScale;
    const vx = Math.cos(worldLaunchAngleRad) * baseSpeed;
    const vy = Math.sin(worldLaunchAngleRad) * baseSpeed;

    this.callbacks.onFire(weapon);
    shooter.rig.triggerRecoil(weapon.slot === 3 ? 1.7 : 1);
    this.fx.groundDust(shooter.x, shooter.y, weapon.slot === 3);
    const muzzleDir = new THREE.Vector3(vx, vy, 0).normalize();
    this.fx.muzzleBlast(muzzleWorld, muzzleDir, weapon.color, weapon.slot === 3);

    if (weapon.behavior === 'spread_3') {
      const offsets = [-0.058, 0, 0.058];
      offsets.forEach((off, idx) => {
        const ang = worldLaunchAngleRad + off;
        const vel = new THREE.Vector3(Math.cos(ang) * baseSpeed, Math.sin(ang) * baseSpeed, 0);
        this.projectiles.spawnProjectile(shooter.index, weapon, muzzleWorld, vel, trailId, {
          isSubMunition: idx !== 1,
          recordForHistory: idx === 1,
        });
      });
    } else if (weapon.behavior === 'twin_rocket') {
      const vel1 = new THREE.Vector3(vx, vy, 0);
      this.projectiles.spawnProjectile(shooter.index, weapon, muzzleWorld, vel1, trailId, {
        recordForHistory: true,
      });

      this.scheduledSpawns.push({
        delay: 0.19,
        action: () => {
          if (!shooter.alive) return;
          this.callbacks.onFire(weapon);
          shooter.rig.triggerRecoil();
          const m2 = new THREE.Vector3();
          shooter.rig.muzzlePoint.getWorldPosition(m2);
          m2.z = 0;
          const vel2 = new THREE.Vector3(vx * 1.018, vy * 0.99, 0);
          this.fx.muzzleBlast(m2, muzzleDir, weapon.color, false);
          this.projectiles.spawnProjectile(shooter.index, weapon, m2, vel2, trailId, {
            isSubMunition: true,
          });
        },
      });
    } else {
      const vel = new THREE.Vector3(vx, vy, 0);
      this.projectiles.spawnProjectile(shooter.index, weapon, muzzleWorld, vel, trailId, {
        recordForHistory: true,
      });
    }
  }

  private performMeteorSplit(p: ActiveProjectile, trailId: TrailOption['id']): void {
    p.hasSplit = true;
    p.actionTriggered = true;
    this.spawnExplosionSphere(p.position, 1.6, '#fb923c');
    this.callbacks.onBounceSound();
    this.callbacks.onFloatingText(p.position.clone(), '☄️ 5연발 유성우 분열!', '#fb923c');
    const spreadVx = [-7.6, -3.8, 0, 3.8, 7.6];
    spreadVx.forEach((dvx) => {
      const subVel = new THREE.Vector3(p.velocity.x + dvx, Math.min(-3, p.velocity.y - 1.5), 0);
      this.projectiles.spawnProjectile(p.ownerIndex, p.weapon, p.position.clone(), subVel, trailId, {
        isSubMunition: true,
      });
    });
  }

  private activateCarpetDropMode(p: ActiveProjectile): void {
    p.hasSplit = true;
    p.actionTriggered = true;
    p.carpetDropsLeft = 6;
    p.carpetTimer = 0;
    // Level out carrier slightly for horizontal carpet-bombing run!
    const dir = p.velocity.x >= 0 ? 1 : -1;
    p.velocity.set(dir * Math.max(18, Math.abs(p.velocity.x)), Math.max(-2.5, p.velocity.y * 0.25), 0);
    this.callbacks.onBounceSound();
    this.callbacks.onFloatingText(p.position.clone(), '💣 6연속 융단폭격 개시!', '#f59e0b');
  }

  private activateLaserLockDive(p: ActiveProjectile, tanks: BattleTankEntity[]): void {
    p.actionTriggered = true;
    p.laserLocked = true;
    const enemy = tanks.find((t) => t.alive && t.index !== p.ownerIndex);
    if (enemy) {
      const targetPos = new THREE.Vector3(enemy.x, enemy.y + 0.9, 0);
      const dir = targetPos.clone().sub(p.position);
      // Only lock if within reasonable sector (within 42m) or steer strongly toward target
      if (dir.length() < 48) {
        dir.normalize();
        p.velocity.copy(dir.multiplyScalar(42));
        this.spawnLaserLockLine(p.position, targetPos, '#10b981');
        this.callbacks.onLaserSound();
        this.callbacks.onFloatingText(p.position.clone(), '🎯 레이저 락온 급강하!', '#34d399');
        return;
      }
    }
    // Fallback steep dive boost
    p.velocity.multiplyScalar(1.45);
    p.velocity.y -= 14;
    this.callbacks.onLaserSound();
    this.callbacks.onFloatingText(p.position.clone(), '🎯 부스터 급강하!', '#34d399');
  }

  public update(
    dt: number,
    elapsed: number,
    tanks: BattleTankEntity[],
    trailId: TrailOption['id']
  ): void {
    for (let i = this.scheduledSpawns.length - 1; i >= 0; i--) {
      const item = this.scheduledSpawns[i];
      item.delay -= dt;
      if (item.delay <= 0) {
        this.scheduledSpawns.splice(i, 1);
        item.action();
      }
    }

    this.exhaustTimer -= dt;
    const emitExhaust = this.exhaustTimer <= 0;
    if (emitExhaust) this.exhaustTimer = 0.18;

    const isLava = this.terrain.currentConceptId === 'volcanic_caldera';
    this.fx.setSoil(this.terrain.currentConceptId);

    for (const tank of tanks) {
      const wrecked = !tank.alive && !tank.bungeeEliminated;
      if (wrecked !== (this.wrecks.get(tank.rig) ?? false)) {
        this.wrecks.set(tank.rig, wrecked);
        tank.rig.setDestroyed(wrecked);
      }
      if (wrecked) tank.rig.updateWreck(dt, (x) => this.terrain.getHeightAt(x));
      // A wreck keeps falling and settling like a live tank until it has sunk
      const sunk = tank.y <= WATER_LEVEL - 0.5;
      if (!tank.alive && (!wrecked || sunk)) continue;
      if (wrecked && Math.random() < dt * 26) this.fx.wreckSmoke(tank.x, tank.y);

      if (Math.abs(tank.vx) > 0.02) {
        tank.x += tank.vx * dt;
        tank.vx *= Math.exp(-3.5 * dt);
        tank.rig.trackTexture.offset.y += tank.vx * dt * 0.5;
        for (const w of tank.rig.wheels) {
          w.rotation.z -= tank.vx * dt * 1.2;
        }
      } else {
        tank.vx = 0;
      }

      tank.x = Math.max(MIN_X - 3, Math.min(MAX_X + 3, tank.x));
      const groundY = this.terrain.getHeightAt(tank.x);

      if (tank.y > groundY + 0.04 || tank.vy > 0) {
        tank.vy += GRAVITY * dt;
        tank.y += tank.vy * dt;
        if (tank.y <= groundY && tank.y > WATER_LEVEL) {
          tank.y = groundY;
          tank.vy = 0;
        }
      } else {
        tank.y = groundY;
        tank.vy = 0;
      }

      if (wrecked && tank.y <= WATER_LEVEL + 0.08) {
        // Already counted as a kill: sink it without scoring a bungee KO
        tank.y = WATER_LEVEL - 0.6;
        tank.rig.root.position.set(tank.x, tank.y, 0);
        this.spawnWaterPlume(new THREE.Vector3(tank.x, WATER_LEVEL, 0), isLava);
        continue;
      }
      if (tank.y <= WATER_LEVEL + 0.08) {
        tank.alive = false;
        tank.bungeeEliminated = true;
        tank.hp = 0;
        tank.rig.root.position.set(tank.x, WATER_LEVEL - 0.6, 0);
        this.terrain.spawnWaterSplash(tank.x, 0, 3.4);
        this.spawnWaterPlume(new THREE.Vector3(tank.x, WATER_LEVEL, 0), isLava);
        this.callbacks.onBungeeSplash(tank);
        this.callbacks.onFloatingText(
          new THREE.Vector3(tank.x, WATER_LEVEL + 2.8, 0),
          isLava ? '🌋 용암 번지 KO!!' : '🌊 번지 KO!!',
          isLava ? '#fb923c' : '#38bdf8'
        );
        continue;
      }

      const targetSlope = this.terrain.getSlopeAngleAt(tank.x);
      tank.rig.root.position.set(tank.x, tank.y, 0);
      tank.rig.root.rotation.z += (targetSlope - tank.rig.root.rotation.z) * Math.min(1, dt * 12);
      if (wrecked) continue;

      tank.rig.setFacing(tank.facing);
      tank.rig.setBarrelElevation(tank.aimAngleRad);
      tank.rig.updateAnimation(dt, elapsed, this.weather.windLevel);

      if (emitExhaust) {
        for (const ep of tank.rig.exhaustPoints) {
          const wp = new THREE.Vector3();
          ep.getWorldPosition(wp);
          this.spawnDieselPuff(wp);
        }
      }
    }

    // Update Active Projectiles & In-Flight Concept Animations/Actions
    for (let i = this.projectiles.activeProjectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles.activeProjectiles[i];
      if (!p.alive) continue;

      p.age += dt;
      const prevVy = p.velocity.y;

      if (p.spinPart) {
        if (p.spinAxis === 'z') p.spinPart.rotation.z -= dt * 18;
        else p.spinPart.rotation.x += dt * 16;
      }
      p.mesh.scale.setScalar(p.modelScale * launchGrowth(p.age));

      // Plasma Bolt periodic electromagnetic wake rings
      if (p.weapon.behavior === 'plasma_low_wind' && Math.random() < 0.35) {
        this.spawnMiniFlightRing(p.position, p.weapon.color);
      }

      if (!p.isVerticalStrike && !p.laserLocked) {
        p.velocity.x += this.weather.windAccelX * p.weapon.windFactor * dt;
      }
      if (!p.laserLocked) {
        // Reduced gravity while carpet-bomb carrier is gliding
        const gScale = p.carpetDropsLeft > 0 ? 0.22 : 1.0;
        p.velocity.y += GRAVITY * gScale * dt;
      }

      // 1. VOLT TESLA W1: 아크 번개탄 (Proximity electric chain homing)
      if (p.weapon.behavior === 'arc_homing') {
        const enemy = tanks.find((t) => t.alive && t.index !== p.ownerIndex);
        if (enemy) {
          const enemyCenter = new THREE.Vector3(enemy.x, enemy.y + 1.0, 0);
          const toEnemy = enemyCenter.clone().sub(p.position);
          const dist = toEnemy.length();
          if (dist < 7.4 && dist > 0.2) {
            toEnemy.normalize();
            p.velocity.addScaledVector(toEnemy, 48 * dt);
            if (Math.random() < 0.5) {
              this.spawnElectricArc(p.position, enemyCenter);
            }
          }
        }
      }

      // 2. HYDRA W2: 유성우 분열탄 (Auto-splits at apex if not already triggered!)
      if (
        p.weapon.behavior === 'meteor_split_5' &&
        !p.hasSplit &&
        !p.isSubMunition &&
        prevVy >= 0 &&
        p.velocity.y < 0
      ) {
        this.performMeteorSplit(p, trailId);
        this.projectiles.removeProjectile(p);
        this.projectiles.activeProjectiles.splice(i, 1);
        continue;
      }

      // 3. GOLIATH W2: 집속 융단폭탄 (Auto-starts 6-bomblet carpet drop at apex + drops bomblets)
      if (
        p.weapon.behavior === 'carpet_cluster_6' &&
        !p.hasSplit &&
        !p.isSubMunition &&
        prevVy >= 0 &&
        p.velocity.y < 0
      ) {
        this.activateCarpetDropMode(p);
      }
      if (p.carpetDropsLeft > 0) {
        p.carpetTimer -= dt;
        if (p.carpetTimer <= 0) {
          p.carpetTimer = 0.085;
          p.carpetDropsLeft--;
          const bombVel = new THREE.Vector3(p.velocity.x * 0.25, -14, 0);
          this.projectiles.spawnProjectile(
            p.ownerIndex,
            p.weapon,
            p.position.clone().add(new THREE.Vector3(0, -0.4, 0)),
            bombVel,
            trailId,
            { isSubMunition: true }
          );
          if (p.carpetDropsLeft === 0) {
            this.spawnExplosionSphere(p.position, 1.2, '#f59e0b');
            this.projectiles.removeProjectile(p);
            this.projectiles.activeProjectiles.splice(i, 1);
            continue;
          }
        }
      }

      // 4. VALKYRIE W1: 레이저 유도탄 (Auto-locks onto target shortly after apex if within 26m horizontal range)
      if (
        p.weapon.behavior === 'laser_dive' &&
        !p.actionTriggered &&
        !p.isSubMunition &&
        p.velocity.y < -2.2
      ) {
        const enemy = tanks.find((t) => t.alive && t.index !== p.ownerIndex);
        if (enemy && Math.abs(enemy.x - p.position.x) < 24) {
          this.activateLaserLockDive(p, tanks);
        }
      }

      const speed = Math.max(0.01, p.velocity.length());
      const tailFrom = p.position.clone().addScaledVector(p.velocity, p.tailOffset / speed);
      p.position.addScaledVector(p.velocity, dt);
      p.mesh.position.copy(p.position);

      const heading = Math.atan2(p.velocity.y, p.velocity.x);
      p.mesh.rotation.z = heading;
      this.fx.trail(
        tailFrom,
        p.position.clone().addScaledVector(p.velocity, p.tailOffset / speed),
        elementOf(p.weapon.behavior),
        p.isRocket,
        p.exhaustColor,
        p.modelScale / 2.1,
        p.customTrail
      );

      p.trailPositions.push(p.position.clone());
      if (p.trailPositions.length > TRAIL_POINTS) p.trailPositions.shift();
      p.trailLine.geometry.setFromPoints(p.trailPositions);
      p.trailLine.geometry.setDrawRange(0, p.trailPositions.length);

      if (p.recordForHistory) {
        p.recordedPath.push(p.position.clone());
      }

      if (p.position.y <= WATER_LEVEL || Math.abs(p.position.x) > 82) {
        if (p.position.y <= WATER_LEVEL) {
          this.terrain.spawnWaterSplash(p.position.x, 0, 1.6);
          this.spawnWaterPlume(new THREE.Vector3(p.position.x, WATER_LEVEL, 0), isLava);
        }
        this.projectiles.removeProjectile(p);
        this.projectiles.activeProjectiles.splice(i, 1);
        continue;
      }

      let hitTank: BattleTankEntity | null = null;
      for (const tank of tanks) {
        if (!tank.alive) continue;
        if (tank.index === p.ownerIndex && p.age < 0.22) continue;
        const dx = p.position.x - tank.x;
        const dy = p.position.y - (tank.y + 1.0);
        if (Math.abs(dx) < 2.3 && Math.abs(dy) < 1.55) {
          hitTank = tank;
          break;
        }
      }

      const groundH = this.terrain.getHeightAt(p.position.x);
      const hitTerrain = p.position.y <= groundH;

      if (hitTank || hitTerrain) {
        const impactPos = new THREE.Vector3(
          p.position.x,
          hitTank ? p.position.y : groundH,
          0
        );

        // PHANTOM W2: 바운스탄 (2 terrain ricochets)
        if (!hitTank && hitTerrain && p.bouncesLeft > 0) {
          p.bouncesLeft--;
          p.position.y = groundH + 0.2;
          const normal = this.terrain.getNormalAt(p.position.x);
          const vel2 = new THREE.Vector2(p.velocity.x, p.velocity.y);
          const dot = vel2.dot(normal);
          if (dot < 0) {
            vel2.sub(normal.multiplyScalar(2 * dot));
          }
          vel2.multiplyScalar(0.78);
          p.velocity.set(vel2.x, Math.max(6.2, Math.abs(vel2.y)), 0);
          this.spawnExplosionSphere(impactPos, 1.0, '#22d3ee');
          this.callbacks.onBounceSound();
          this.callbacks.onFloatingText(impactPos, `💿 도탄! (${2 - p.bouncesLeft}/2)`, '#22d3ee');
          continue;
        }

        this.resolveWeaponImpact(p, impactPos, tanks, trailId);
        this.projectiles.removeProjectile(p);
        this.projectiles.activeProjectiles.splice(i, 1);
      }
    }

    for (let i = this.effects.length - 1; i >= 0; i--) {
      const fx = this.effects[i];
      fx.age += dt;
      const t = Math.min(1, fx.age / fx.maxAge);
      fx.update(dt, t);
      if (fx.age >= fx.maxAge) {
        this.removeEffect(fx);
        this.effects.splice(i, 1);
      }
    }
    this.fx.update(dt, this.weather.windLevel);
  }

  private resolveWeaponImpact(
    proj: ActiveProjectile,
    impactPos: THREE.Vector3,
    tanks: BattleTankEntity[],
    trailId: TrailOption['id']
  ): void {
    const w = proj.weapon;
    this.callbacks.onImpactFocus(impactPos);

    // 1. PHANTOM W3: 오비탈 레이저 (Vertical Satellite Beam)
    if (w.behavior === 'orbital_laser' && !proj.isVerticalStrike) {
      this.callbacks.onLaserSound();
      const groundY = this.terrain.getHeightAt(impactPos.x);
      this.spawnOrbitalLaserBeam(impactPos.x, groundY);
      this.callbacks.onFloatingText(
        new THREE.Vector3(impactPos.x, groundY + 3.5, 0),
        '🛰️ 오비탈 위성 레이저!',
        '#7dd3fc'
      );
      this.scheduledSpawns.push({
        delay: 0.24,
        action: () => {
          const gy = this.terrain.getHeightAt(impactPos.x);
          const strikePos = new THREE.Vector3(impactPos.x, gy, 0);
          this.applyBlastAndCrater(strikePos, w, tanks, 1.0);
          this.spawnExplosionSphere(strikePos, w.blastRadius * 0.95, '#38bdf8');
        },
      });
      return;
    }

    // 2. FROST W3: 고드름 폭격 (3 sequential vertical 3D ice spears)
    if (w.behavior === 'icicle_rain_3' && !proj.isVerticalStrike) {
      this.spawnExplosionSphere(impactPos, 1.6, '#bae6fd');
      this.callbacks.onFloatingText(
        impactPos.clone().add(new THREE.Vector3(0, 3.4, 0)),
        '❄️ 극저온 고드름 3연격!',
        '#67e8f9'
      );
      const offsets = [-2.8, 0, 2.8];
      offsets.forEach((dx, idx) => {
        this.scheduledSpawns.push({
          delay: 0.1 + idx * 0.18,
          action: () => {
            const skyOrigin = new THREE.Vector3(impactPos.x + dx, impactPos.y + 22, 0);
            const downVel = new THREE.Vector3(0, -30, 0);
            this.projectiles.spawnProjectile(proj.ownerIndex, w, skyOrigin, downVel, trailId, {
              isSubMunition: true,
              isVerticalStrike: true,
            });
          },
        });
      });
      return;
    }

    // 3. VALKYRIE W3: 발키리 편대 공습 (3D Valkyrie Stealth Jet Flyover + 4 Guided Bombs!)
    if (w.behavior === 'valkyrie_airstrike' && !proj.isVerticalStrike) {
      const dir: 1 | -1 = proj.velocity.x >= 0 ? 1 : -1;
      this.spawnValkyrieFighterFlyover(impactPos.x, impactPos.y + 22, dir);
      this.callbacks.onLaserSound();
      this.callbacks.onFloatingText(
        impactPos.clone().add(new THREE.Vector3(0, 3.6, 0)),
        '✈️ 발키리 스텔스기 공습 호출!',
        '#6ee7b7'
      );
      const dropOffsets = [-4.2, -1.4, 1.4, 4.2];
      dropOffsets.forEach((dx, idx) => {
        this.scheduledSpawns.push({
          delay: 0.16 + idx * 0.14,
          action: () => {
            const bx = impactPos.x + dx * dir;
            const skyOrigin = new THREE.Vector3(bx, impactPos.y + 21, 0);
            const downVel = new THREE.Vector3(dir * 3.5, -32, 0);
            this.projectiles.spawnProjectile(proj.ownerIndex, w, skyOrigin, downVel, trailId, {
              isSubMunition: true,
              isVerticalStrike: true,
            });
          },
        });
      });
      return;
    }

    // 4. MOLE W1: 미니 드릴탄 (3-stage Multi-Tick Rotary Drilling Action!)
    if (w.behavior === 'drill_dig') {
      this.spawnSpinningGroundDrillFX(impactPos);
      this.callbacks.onFloatingText(
        impactPos.clone().add(new THREE.Vector3(0, 2.4, 0)),
        '🔩 3단 연속 드릴 굴착!',
        '#facc15'
      );
      // 1st tick immediate + 2 rapid subterranean drill ticks
      this.applyBlastAndCrater(impactPos, w, tanks, 0.5);
      for (let tick = 1; tick <= 2; tick++) {
        this.scheduledSpawns.push({
          delay: tick * 0.14,
          action: () => {
            const gy = this.terrain.getHeightAt(impactPos.x);
            const drillPos = new THREE.Vector3(impactPos.x, gy, 0);
            this.terrain.deformCrater(impactPos.x, w.blastRadius * 0.72, w.craterDepth * 0.65);
            this.spawnDebrisBurst(drillPos, '#facc15');
            this.applyBlastDamageOnly(drillPos, w, tanks, 0.3);
            this.callbacks.onExplosionSound(false);
          },
        });
      }
      return;
    }

    // 5. GOLIATH W3: 벙커버스터 핵구탄 (Deep Penetration + Delayed Colossal Mushroom Cloud!)
    if (w.behavior === 'bunker_buster') {
      this.terrain.deformCrater(impactPos.x, 2.2, 1.4);
      this.spawnDebrisBurst(impactPos, '#f97316');
      this.callbacks.onBounceSound();
      this.callbacks.onFloatingText(
        impactPos.clone().add(new THREE.Vector3(0, 2.6, 0)),
        '🕳️ 암반 심부 관통 중...',
        '#fb923c'
      );
      this.scheduledSpawns.push({
        delay: 0.38,
        action: () => {
          const gy = this.terrain.getHeightAt(impactPos.x);
          const corePos = new THREE.Vector3(impactPos.x, gy, 0);
          this.applyBlastAndCrater(corePos, w, tanks, 1.0);
          this.spawnMushroomCloudFX(corePos);
          this.callbacks.onFloatingText(
            corePos.clone().add(new THREE.Vector3(0, 5.0, 0)),
            '🍄 벙커버스터 대폭발!!',
            '#ef4444'
          );
        },
      });
      return;
    }

    // 6. VALKYRIE W2: 블랙홀 인력탄 (Graviton Singularity Vortex Pull -> Implosion!)
    if (w.behavior === 'blackhole_pull') {
      const vortexPos = impactPos.clone().add(new THREE.Vector3(0, 1.2, 0));
      this.spawnBlackHoleVortexFX(vortexPos, w.blastRadius);
      this.callbacks.onElectricSound();
      this.callbacks.onFloatingText(
        vortexPos.clone().add(new THREE.Vector3(0, 2.6, 0)),
        '🌀 중력 특이점 흡인!',
        '#34d399'
      );
      // Pull nearby tanks strongly toward singularity over 2 ticks, then detonate!
      for (let step = 0; step < 2; step++) {
        this.scheduledSpawns.push({
          delay: step * 0.16,
          action: () => {
            for (const t of tanks) {
              if (!t.alive) continue;
              const dx = vortexPos.x - t.x;
              if (Math.abs(dx) <= w.blastRadius * 1.35) {
                t.vx += Math.sign(dx) * 11.5;
                t.vy = Math.max(t.vy, 3.2);
              }
            }
          },
        });
      }
      this.scheduledSpawns.push({
        delay: 0.42,
        action: () => {
          const gy = this.terrain.getHeightAt(impactPos.x);
          const collapsePos = new THREE.Vector3(impactPos.x, gy, 0);
          this.applyBlastAndCrater(collapsePos, w, tanks, 1.0);
          this.spawnExplosionSphere(collapsePos, w.blastRadius * 0.85, '#10b981');
        },
      });
      return;
    }

    // 7. VOLT TESLA W3: 벼락 유도탄 (Sky Thunderbolt + 1.3x Bad-Weather Synergy)
    let damageMult = 1.0;
    if (w.behavior === 'thunder_synergy') {
      this.weather.triggerSkyLightningAt(impactPos.x);
      this.callbacks.onElectricSound();
      if (this.weather.getMeta().teslaSynergy) {
        damageMult = 1.3;
        this.callbacks.onFloatingText(
          impactPos.clone().add(new THREE.Vector3(0, 3.4, 0)),
          '⚡ 악천후 번개 시너지 x1.3!',
          '#fde047'
        );
      }
    }

    // Standard / Primary Blast + Crater
    this.applyBlastAndCrater(impactPos, w, tanks, damageMult);
    this.spawnExplosionSphere(impactPos, w.blastRadius * 0.78, w.color);
    this.spawnDebrisBurst(impactPos, w.color);

    // 8. GOLIATH W1: 중력 도약탄 (1st blast -> hops forward 7m for 2nd blast!)
    if (w.behavior === 'siege_hop' && proj.hopsLeft > 0) {
      const hopDir = proj.velocity.x >= 0 ? 1 : -1;
      const hopOrigin = impactPos.clone().add(new THREE.Vector3(hopDir * 0.6, 0.7, 0));
      const hopVel = new THREE.Vector3(hopDir * 11.5, 11.0, 0);
      this.callbacks.onBounceSound();
      this.callbacks.onFloatingText(hopOrigin, '⏫ 도약 2차 포격!', '#fb923c');
      this.projectiles.spawnProjectile(proj.ownerIndex, w, hopOrigin, hopVel, trailId, {
        isSubMunition: true,
        hopsLeft: 0,
      });
    }

    // 9. MOLE W2: 초대형 지진 폭탄 (3-stage seismic craters)
    if (w.behavior === 'quake_cascade') {
      for (let stage = 1; stage <= 2; stage++) {
        this.scheduledSpawns.push({
          delay: stage * 0.18,
          action: () => {
            const subX = impactPos.x + (stage === 1 ? -2.2 : 2.2);
            const subPos = new THREE.Vector3(subX, this.terrain.getHeightAt(subX), 0);
            this.terrain.deformCrater(subX, w.blastRadius * 0.65, w.craterDepth * 0.75);
            this.spawnExplosionSphere(subPos, w.blastRadius * 0.55, '#d97706');
            this.callbacks.onExplosionSound(true);
          },
        });
      }
    }

    // 10. HYDRA W3: 고폭 네이팜탄 (Persistent fire field)
    if (w.behavior === 'napalm_burn') {
      this.spawnNapalmFireField(impactPos, w.blastRadius * 0.85);
      for (let tick = 1; tick <= 2; tick++) {
        this.scheduledSpawns.push({
          delay: tick * 0.28,
          action: () => {
            for (const t of tanks) {
              if (!t.alive) continue;
              const dist = Math.abs(t.x - impactPos.x);
              if (dist <= w.blastRadius * 1.05) {
                const burnDmg = 12;
                this.damageTank(t, burnDmg, '#fb923c');
              }
            }
          },
        });
      }
    }

    // 11. FROST W2: 빙결 장판탄 (3D Ice Crystal Spike Ring)
    if (w.behavior === 'freeze_jitter') {
      this.spawnShockRing(impactPos, w.blastRadius, '#38bdf8');
      this.spawnIceSpikeRingFX(impactPos, w.blastRadius * 0.65);
    }

    if (w.behavior === 'emp_seal' || w.behavior === 'shockwave_push' || w.behavior === 'mega_he') {
      this.spawnShockRing(impactPos, w.blastRadius * 1.2, w.color);
      if (w.behavior === 'emp_seal') this.callbacks.onElectricSound();
    }
  }

  private damageTank(tank: BattleTankEntity, amount: number, color: string): void {
    tank.hp = Math.max(0, tank.hp - amount);
    this.callbacks.onDamage(tank, amount, color);
    if (tank.hp > 0) return;

    tank.alive = false;
    const center = new THREE.Vector3(tank.x, tank.y + 0.9, 0);
    this.spawnExplosionSphere(center, 3.8, '#ef4444');
    this.spawnBlastWave(center, 7, '#ffb469');
    this.callbacks.onKill(tank);
    // The ammunition cooks off a moment later and throws the turret
    this.scheduledSpawns.push({
      delay: 0.42,
      action: () => {
        if (tank.alive || tank.y <= WATER_LEVEL) return;
        const pos = new THREE.Vector3(tank.x, tank.y + 1.2, 0);
        tank.rig.popTurret();
        this.spawnExplosionSphere(pos, 5, '#f97316');
        this.fx.signature('fire', pos, 5, '#f97316');
        this.fx.signature('kinetic', pos, 5, '#f97316');
        this.spawnDebrisBurst(pos, '#f97316');
        this.spawnBlastWave(pos, 10, '#ffd9a0');
        this.callbacks.onExplosionSound(true);
      },
    });
  }

  private applyBlastDamageOnly(
    impactPos: THREE.Vector3,
    w: WeaponSpec,
    tanks: BattleTankEntity[],
    damageMultiplier: number
  ): void {
    for (const tank of tanks) {
      if (!tank.alive) continue;
      const tankCenter = new THREE.Vector3(tank.x, tank.y + 0.9, 0);
      const dist = tankCenter.distanceTo(impactPos);
      const effectiveRadius = w.blastRadius + 1.5;
      if (dist <= effectiveRadius) {
        const falloff = Math.max(0.3, 1 - (dist / effectiveRadius) * 0.7);
        const rawDmg = Math.max(1, Math.round(w.damage * falloff * damageMultiplier));
        this.damageTank(tank, rawDmg, '#facc15');
      }
    }
  }

  private applyBlastAndCrater(
    impactPos: THREE.Vector3,
    w: WeaponSpec,
    tanks: BattleTankEntity[],
    damageMultiplier: number
  ): void {
    this.callbacks.onExplosionSound(w.blastRadius >= 5.4);

    const craterRadius = w.behavior === 'drill_dig' ? w.blastRadius * 0.78 : w.blastRadius;
    this.terrain.deformCrater(impactPos.x, craterRadius, w.craterDepth);

    const element = elementOf(w.behavior);
    this.terrain.blastProps(impactPos.x, w.blastRadius * 1.5);
    this.fx.signature(element, impactPos, w.blastRadius * (w.slot === 3 ? 0.95 : 0.75), w.color);
    this.spawnBlastWave(impactPos, w.blastRadius * (w.slot === 3 ? 2.1 : 1.5), w.color);
    if (element === 'electric') this.spawnArcStorm(impactPos, w.blastRadius);
    if (element !== 'ice' && element !== 'gravity') this.spawnEmbers(impactPos.x, w.blastRadius);
    if (w.slot === 3) this.callbacks.onUltimateBlast(w);

    for (const tank of tanks) {
      if (!tank.alive) continue;
      const tankCenter = new THREE.Vector3(tank.x, tank.y + 0.9, 0);
      const dist = tankCenter.distanceTo(impactPos);
      const effectiveRadius = w.blastRadius + 1.55;

      if (dist <= effectiveRadius) {
        const falloff = Math.max(0.28, 1 - (dist / effectiveRadius) * 0.72);
        const rawDmg = Math.round(w.damage * falloff * damageMultiplier);

        this.damageTank(tank, rawDmg, rawDmg >= 55 ? '#ff5a45' : '#ffc34d');

        const pushDir = tank.x >= impactPos.x ? 1 : -1;
        const pushStrength = w.knockback * falloff;
        if (pushStrength >= 0) {
          tank.vx += pushDir * pushStrength * 2.1;
          tank.vy = Math.max(tank.vy, pushStrength * 0.95 + 2.2);
        } else {
          // Negative knockback (Black Hole pull inward!)
          tank.vx -= pushDir * Math.abs(pushStrength) * 1.4;
          tank.vy = Math.max(tank.vy, 2.5);
        }

        if (w.behavior === 'freeze_jitter') {
          tank.frozenTurns = 1;
          this.callbacks.onFloatingText(
            new THREE.Vector3(tank.x, tank.y + 3.3, 0),
            '❄️ 빙결! (조준 흔들림)',
            '#67e8f9'
          );
        } else if (w.behavior === 'cryo_slow') {
          tank.chilledVisual = 1;
          tank.vx *= 0.45;
        } else if (w.behavior === 'emp_seal') {
          tank.empTurns = 1;
          this.callbacks.onFloatingText(
            new THREE.Vector3(tank.x, tank.y + 3.3, 0),
            '⚡ EMP! 특수무기 봉인',
            '#f59e0b'
          );
        }
      }
    }
  }


  private spawnMiniFlightRing(pos: THREE.Vector3, colorHex: string): void {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.28, 0.03, 6, 14),
      new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.7 })
    );
    ring.position.copy(pos);
    ring.rotation.y = Math.PI / 2;
    this.fxGroup.add(ring);
    this.effects.push({
      mesh: ring,
      age: 0,
      maxAge: 0.25,
      update: (_dt, t) => {
        ring.scale.setScalar(1 + t * 2.2);
        (ring.material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.7;
      },
    });
  }

  private spawnLaserLockLine(from: THREE.Vector3, to: THREE.Vector3, colorHex: string): void {
    const line = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([from.clone(), to.clone()]),
      new THREE.LineBasicMaterial({ color: colorHex, transparent: true, opacity: 0.95 })
    );
    this.fxGroup.add(line);
    this.effects.push({
      mesh: line,
      age: 0,
      maxAge: 0.42,
      update: (_dt, t) => {
        (line.material as THREE.LineBasicMaterial).opacity = 1 - t;
      },
    });
  }

  private spawnSpinningGroundDrillFX(pos: THREE.Vector3): void {
    const drill = new THREE.Group();
    drill.position.copy(pos);
    const cone = new THREE.Mesh(
      new THREE.ConeGeometry(0.55, 1.8, 12),
      new THREE.MeshStandardMaterial({ color: '#facc15', metalness: 0.85, roughness: 0.2 })
    );
    cone.rotation.x = Math.PI;
    cone.position.y = 0.6;
    drill.add(cone);
    this.fxGroup.add(drill);

    this.effects.push({
      mesh: drill,
      age: 0,
      maxAge: 0.42,
      update: (dt, t) => {
        drill.rotation.y += dt * 32;
        drill.position.y = pos.y - t * 2.2;
      },
    });
  }

  private spawnMushroomCloudFX(pos: THREE.Vector3): void {
    this.fx.mushroomCloud(pos);
  }

  private spawnBlackHoleVortexFX(pos: THREE.Vector3, radius: number): void {
    const group = new THREE.Group();
    group.position.copy(pos);

    const core = new THREE.Mesh(
      new THREE.SphereGeometry(1.15, 18, 18),
      new THREE.MeshBasicMaterial({ color: '#05080f' })
    );
    const ring1 = new THREE.Mesh(
      new THREE.TorusGeometry(1.9, 0.14, 10, 28),
      new THREE.MeshBasicMaterial({ color: '#10b981', transparent: true, opacity: 0.92 })
    );
    const ring2 = new THREE.Mesh(
      new THREE.TorusGeometry(2.9, 0.09, 10, 28),
      new THREE.MeshBasicMaterial({ color: '#6ee7b7', transparent: true, opacity: 0.72 })
    );
    ring2.rotation.x = Math.PI / 3;
    group.add(core, ring1, ring2);
    this.fxGroup.add(group);

    this.effects.push({
      mesh: group,
      age: 0,
      maxAge: 0.52,
      update: (dt, t) => {
        ring1.rotation.z += dt * 14;
        ring2.rotation.y += dt * 18;
        const pulse = t < 0.78 ? 1 + Math.sin(t * 12) * 0.12 : Math.max(0.05, (1 - t) / 0.22);
        group.scale.setScalar(pulse * (radius / 6.5));
      },
    });
  }

  private spawnValkyrieFighterFlyover(targetX: number, altitudeY: number, dir: 1 | -1): void {
    const jet = new THREE.Group();
    const fuselageMat = new THREE.MeshStandardMaterial({
      color: '#1e293b',
      metalness: 0.85,
      roughness: 0.25,
    });
    const wingMat = new THREE.MeshStandardMaterial({
      color: '#334155',
      metalness: 0.75,
      roughness: 0.3,
    });
    const glowMat = new THREE.MeshBasicMaterial({ color: '#10b981' });

    const body = new THREE.Mesh(new THREE.ConeGeometry(0.65, 5.2, 6), fuselageMat);
    body.rotation.z = -Math.PI / 2;
    const deltaWing = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.1, 4.4), wingMat);
    deltaWing.position.x = -0.6;
    const thruster = new THREE.Mesh(new THREE.ConeGeometry(0.42, 1.6, 10), glowMat);
    thruster.rotation.z = Math.PI / 2;
    thruster.position.x = -3.2;

    jet.add(body, deltaWing, thruster);
    jet.scale.x = dir;
    const startX = targetX - dir * 34;
    jet.position.set(startX, altitudeY, -1.5);
    this.fxGroup.add(jet);

    this.effects.push({
      mesh: jet,
      age: 0,
      maxAge: 0.95,
      update: (dt) => {
        jet.position.x += dir * 74 * dt;
      },
    });
  }

  private spawnIceSpikeRingFX(pos: THREE.Vector3, radius: number): void {
    const group = new THREE.Group();
    const iceMat = new THREE.MeshStandardMaterial({
      color: '#bae6fd',
      emissive: '#38bdf8',
      emissiveIntensity: 0.45,
      roughness: 0.15,
      transparent: true,
      opacity: 0.88,
    });
    for (let i = 0; i < 7; i++) {
      const sx = pos.x + ((i / 6) - 0.5) * radius * 2;
      const sy = this.terrain.getHeightAt(sx);
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.28, 1.45, 5), iceMat);
      spike.position.set(sx, sy + 0.55, (i % 2 === 0 ? 1 : -1) * 0.45);
      spike.rotation.z = ((i / 6) - 0.5) * -0.45;
      group.add(spike);
    }
    this.fxGroup.add(group);
    this.effects.push({
      mesh: group,
      age: 0,
      maxAge: 1.2,
      update: (_dt, t) => {
        iceMat.opacity = (1 - t) * 0.88;
      },
    });
  }

  private spawnExplosionSphere(pos: THREE.Vector3, maxRadius: number, colorHex: string): void {
    const onGround = pos.y - this.terrain.getHeightAt(pos.x) < 2.2;
    this.fx.explosion(pos, Math.max(1.2, maxRadius), colorHex, onGround);
  }

  private waveTex: THREE.CanvasTexture | null = null;

  /** Pressure front facing the camera: a soft-edged ring that races outwards. */
  private spawnBlastWave(pos: THREE.Vector3, radius: number, colorHex: string): void {
    if (!this.waveTex) {
      const c = document.createElement('canvas');
      c.width = c.height = 256;
      const ctx = c.getContext('2d')!;
      const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 127);
      g.addColorStop(0, 'rgba(255,255,255,0)');
      g.addColorStop(0.62, 'rgba(255,255,255,0.03)');
      g.addColorStop(0.9, 'rgba(255,255,255,0.8)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 256, 256);
      this.waveTex = new THREE.CanvasTexture(c);
    }
    const mat = new THREE.MeshBasicMaterial({
      map: this.waveTex, color: colorHex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const wave = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
    wave.position.set(pos.x, pos.y + 0.4, 2.5);
    wave.scale.setScalar(0.1);
    wave.renderOrder = 19;
    this.fxGroup.add(wave);
    this.effects.push({
      mesh: wave,
      age: 0,
      maxAge: 0.42,
      update: (_dt, t) => {
        wave.scale.setScalar(radius * (1 - (1 - t) ** 3));
        mat.opacity = (1 - t) * 0.85;
      },
    });
  }

  /** Lightning crawling over the ground after an electric hit. */
  private spawnArcStorm(pos: THREE.Vector3, radius: number): void {
    let next = 0;
    this.effects.push({
      mesh: new THREE.Object3D(),
      age: 0,
      maxAge: 0.7,
      update: (dt) => {
        next -= dt;
        if (next > 0) return;
        next = 0.045;
        const x = pos.x + (Math.random() - 0.5) * radius * 2.2;
        this.spawnElectricArc(
          new THREE.Vector3(pos.x, pos.y + 1 + Math.random() * 2, 1.2),
          new THREE.Vector3(x, this.terrain.getHeightAt(x) + 0.2, 1.2)
        );
      },
    });
  }

  /** The crater keeps glowing and smoking for a while. */
  private spawnEmbers(x: number, radius: number): void {
    let budget = 0;
    this.effects.push({
      mesh: new THREE.Object3D(),
      age: 0,
      maxAge: 2.6,
      update: (dt, t) => {
        budget += dt * 16 * (1 - t);
        for (; budget > 1; budget--) {
          const ex = x + (Math.random() - 0.5) * radius;
          const ey = this.terrain.getHeightAt(ex);
          if (ey > WATER_LEVEL) this.fx.flame(ex, ey, 0.5);
        }
      },
    });
  }

  private spawnShockRing(pos: THREE.Vector3, radius: number, colorHex: string): void {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.84, 0.92, 48),
      new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
      })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(pos.x, pos.y + 0.2, 0);
    this.fxGroup.add(ring);

    this.effects.push({
      mesh: ring,
      age: 0,
      maxAge: 0.6,
      update: (_dt, t) => {
        ring.scale.setScalar(1 + t * radius * 1.3);
        (ring.material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.9;
      },
    });
  }

  private spawnOrbitalLaserBeam(x: number, groundY: number): void {
    const height = 62;
    const group = new THREE.Group();
    const inner = new THREE.Mesh(
      new THREE.CylinderGeometry(0.46, 0.46, height, 16),
      new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.98 })
    );
    const outer = new THREE.Mesh(
      new THREE.CylinderGeometry(1.45, 1.8, height, 16),
      new THREE.MeshBasicMaterial({ color: '#38bdf8', transparent: true, opacity: 0.54 })
    );
    group.position.set(x, groundY + height / 2 - 1, 0);
    group.add(inner, outer);
    this.fxGroup.add(group);

    this.effects.push({
      mesh: group,
      age: 0,
      maxAge: 0.75,
      update: (_dt, t) => {
        const pulse = t < 0.35 ? t / 0.35 : 1 - (t - 0.35) / 0.65;
        group.scale.set(Math.max(0.05, pulse), 1, Math.max(0.05, pulse));
        (outer.material as THREE.MeshBasicMaterial).opacity = pulse * 0.58;
      },
    });
  }

  private spawnNapalmFireField(pos: THREE.Vector3, radius: number): void {
    const anchor = new THREE.Object3D();
    this.fxGroup.add(anchor);
    let budget = 0;
    this.effects.push({
      mesh: anchor,
      age: 0,
      maxAge: 2.2,
      update: (dt, t) => {
        budget += dt * 95 * (1 - t * 0.7);
        for (; budget > 1; budget--) {
          const x = pos.x + (Math.random() - 0.5) * radius * 1.8;
          this.fx.flame(x, this.terrain.getHeightAt(x), 1.25);
        }
      },
    });
  }

  private spawnElectricArc(from: THREE.Vector3, to: THREE.Vector3): void {
    const pts: THREE.Vector3[] = [];
    const steps = 6;
    for (let i = 0; i <= steps; i++) {
      const p = new THREE.Vector3().lerpVectors(from, to, i / steps);
      if (i > 0 && i < steps) {
        p.x += (Math.random() - 0.5) * 0.75;
        p.y += (Math.random() - 0.5) * 0.75;
      }
      pts.push(p);
    }
    const line = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(pts),
      new THREE.LineBasicMaterial({ color: '#7dd3fc', transparent: true, opacity: 0.92 })
    );
    this.fxGroup.add(line);
    this.effects.push({
      mesh: line,
      age: 0,
      maxAge: 0.12,
      update: (_dt, t) => {
        (line.material as THREE.LineBasicMaterial).opacity = 1 - t;
      },
    });
  }

  private spawnDebrisBurst(pos: THREE.Vector3, colorHex: string): void {
    const group = new THREE.Group();
    const chunks: { mesh: THREE.Mesh; vel: THREE.Vector3 }[] = [];
    const geo = new THREE.DodecahedronGeometry(0.2, 0);
    const mat = new THREE.MeshStandardMaterial({ color: '#4a4039', roughness: 0.95 });
    const hotMat = new THREE.MeshStandardMaterial({
      color: '#2b2622',
      emissive: colorHex,
      emissiveIntensity: 0.9,
    });

    for (let i = 0; i < 20; i++) {
      const m = new THREE.Mesh(geo, i % 4 === 0 ? hotMat : mat);
      m.position.copy(pos);
      m.scale.set(0.6 + Math.random(), 0.5 + Math.random() * 0.8, 0.6 + Math.random());
      group.add(m);
      chunks.push({
        mesh: m,
        vel: new THREE.Vector3(
          (Math.random() - 0.5) * 16,
          5 + Math.random() * 13,
          (Math.random() - 0.5) * 8
        ),
      });
    }
    this.fxGroup.add(group);

    this.effects.push({
      mesh: group,
      age: 0,
      maxAge: 1.2,
      update: (dt, t) => {
        for (const c of chunks) {
          c.vel.y += GRAVITY * dt;
          c.mesh.position.addScaledVector(c.vel, dt);
          c.mesh.rotation.x += 6 * dt;
          if (t > 0.7) c.mesh.scale.multiplyScalar(0.9);
        }
      },
    });
  }

  private spawnWaterPlume(pos: THREE.Vector3, isLava: boolean = false): void {
    this.fx.splash(pos, isLava);
  }

  private dieselSmokeTex: THREE.CanvasTexture | null = null;

  private getDieselSmokeTexture(): THREE.CanvasTexture {
    if (this.dieselSmokeTex) return this.dieselSmokeTex;
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    const ctx = c.getContext('2d')!;
    const g = ctx.createRadialGradient(32, 32, 3, 32, 32, 30);
    g.addColorStop(0, 'rgba(148, 163, 184, 0.75)');
    g.addColorStop(0.45, 'rgba(100, 116, 139, 0.42)');
    g.addColorStop(1, 'rgba(51, 65, 85, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    this.dieselSmokeTex = new THREE.CanvasTexture(c);
    return this.dieselSmokeTex;
  }

  private spawnDieselPuff(pos: THREE.Vector3): void {
    const mat = new THREE.SpriteMaterial({
      map: this.getDieselSmokeTexture(),
      color: this.weather.currentWeather === 'blizzard' ? '#e2e8f0' : '#94a3b8',
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    const puff = new THREE.Sprite(mat);
    puff.position.set(
      pos.x + (Math.random() - 0.5) * 0.14,
      pos.y,
      pos.z + (Math.random() - 0.5) * 0.14
    );
    puff.scale.setScalar(0.42);
    this.fxGroup.add(puff);

    const driftSeed = (Math.random() - 0.5) * 0.6;
    this.effects.push({
      mesh: puff,
      age: 0,
      maxAge: 1.05,
      update: (dt, t) => {
        puff.position.y += (1.35 - t * 0.4) * dt;
        puff.position.x += (this.weather.windLevel * 0.65 + driftSeed) * dt;
        puff.scale.setScalar(0.42 + t * 1.45);
        mat.opacity = (1 - t) * (1 - t) * 0.42;
      },
    });
  }
}
