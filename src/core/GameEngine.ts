import { disposeGeometries } from './dispose';
import * as THREE from 'three';
import { CameraController } from './CameraController';
import { fxSettings } from './fxSettings';
import { AimUpdatePayload, InputManager } from './InputManager';
import { SoundManager } from './SoundManager';
import {
  buildDetailedTank,
  buildRealisticPMREMEnvironment,
} from '../entities/TankModelBuilder';
import { ProjectileManager } from '../entities/Projectile';
import {
  TANK_SPECS,
  TERRAIN_CONCEPTS,
  TankId,
  TerrainConceptId,
  TrailOption,
  WeaponSpec,
  getTankSpecById,
} from '../entities/TankSpecs';
import { DropInManager } from '../network/DropInManager';
import { BattleHUD, MatchSummaryData } from '../ui/BattleHUD';
import { HangarDeployConfig } from '../ui/HangarUI';
import { BattleTankEntity, GRAVITY, PhysicsSystem } from '../world/PhysicsSystem';
import { TerrainSystem } from '../world/TerrainSystem';
import { WeatherSystem, WeatherType } from '../world/WeatherSystem';

type TurnPhase =
  | 'IDLE'
  | 'AIM'
  | 'AI_THINK'
  | 'PROJECTILE_FLIGHT'
  | 'IMPACT_HOLD'
  | 'KILLCAM'
  | 'ENDED';

interface RecordedShotRecord {
  shooterIdx: 0 | 1;
  shooterX: number;
  shooterY: number;
  targetIdx: 0 | 1;
  targetX: number;
  targetY: number;
  weapon: WeaponSpec;
  worldAngleRad: number;
  localElevationRad: number;
  angleDeg: number;
  facing: 1 | -1;
  power01: number;
  powerPct: number;
}

const TURN_TIME_LIMIT_SEC = 15.0;
const SLOW_MOTION_SEC = 1.1;

export class GameEngine {
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private weatherEnvMaps: Record<WeatherType, THREE.Texture>;
  private cameraCtrl: CameraController;
  private sound: SoundManager;
  private terrain: TerrainSystem;
  private weather: WeatherSystem;
  private projectiles: ProjectileManager;
  private physics: PhysicsSystem;
  private dropIn: DropInManager;
  private hud: BattleHUD;
  private input: InputManager;

  private tanks: [BattleTankEntity, BattleTankEntity] | null = null;
  private tanksRootGroup = new THREE.Group();

  private activeTurnIdx: 0 | 1 = 0;
  private turnCount = 1;
  private turnTimeLeft = TURN_TIME_LIMIT_SEC;
  private lastTickSecond = 15;
  private phase: TurnPhase = 'IDLE';
  private phaseTimer = 0;
  /** Real seconds left of the hit freeze and of the kill slow motion. */
  private hitStop = 0;
  private hitStopCooldown = 0;
  private slowMotion = 0;
  private freeFireMode = false;

  // Firing Telemetry State
  private prevShots: [
    { angleDeg: number; powerPct: number } | null,
    { angleDeg: number; powerPct: number } | null,
  ] = [null, null];
  private liveAimDragging = false;
  private liveAimAngleDeg = 26;
  private liveAimPowerPct = 0;
  private liveAimFacing: 1 | -1 = 1;

  private currentConfig: HangarDeployConfig = {
    playerTankId: 'titan_k9',
    terrainConcept: 'emerald_highlands',
    mode: 'solo_dropin',
    playMode: 'real',
    skinId: 'default',
    trailId: 'standard',
    testInitialWeather: 'clear',
    testFreeFire: false,
  };

  private lastShotRecord: RecordedShotRecord | null = null;
  private lastFinishWeaponName = '철갑 포탄';
  private totalPlayerDamage = 0;
  private lastMatchSummary: MatchSummaryData | null = null;

  private onReturnHangar: () => void;
  private onAwardCoins: (coins: number) => void;
  private onOpenShare: (highlightSummary?: string) => void;
  private clock = new THREE.Clock();

  constructor(
    canvas: HTMLCanvasElement,
    svgOverlay: SVGSVGElement,
    hudRoot: HTMLElement,
    worldLabelsLayer: HTMLElement,
    edgeIndicatorBtn: HTMLButtonElement,
    edgeIndicatorText: HTMLElement,
    toastContainer: HTMLElement,
    resultModal: HTMLElement,
    callbacks: {
      onReturnHangar: () => void;
      onAwardCoins: (coins: number) => void;
      onOpenShare: (highlightSummary?: string) => void;
    }
  ) {
    this.onReturnHangar = callbacks.onReturnHangar;
    this.onAwardCoins = callbacks.onAwardCoins;
    this.onOpenShare = callbacks.onOpenShare;

    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: pixelRatio <= 2,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;

    this.scene = new THREE.Scene();
    this.weatherEnvMaps = {
      clear: buildRealisticPMREMEnvironment(this.renderer, '#7dd3fc', '#fffbeb', '#1e293b'),
      sunset: buildRealisticPMREMEnvironment(this.renderer, '#c2410c', '#fde047', '#27171a'),
      rainstorm: buildRealisticPMREMEnvironment(this.renderer, '#1e293b', '#38bdf8', '#090d16'),
      blizzard: buildRealisticPMREMEnvironment(this.renderer, '#cbd5e1', '#f8fafc', '#334155'),
    };
    this.scene.environment = this.weatherEnvMaps.clear;
    this.scene.add(this.tanksRootGroup);

    this.cameraCtrl = new CameraController(window.innerWidth / window.innerHeight);
    this.sound = new SoundManager();

    this.terrain = new TerrainSystem(this.scene);
    this.weather = new WeatherSystem(this.scene, {
      onThunder: () => this.sound.playThunder(),
      onWaterTint: (hex) => this.terrain.setWaterColor(hex),
      onWeatherChanged: (wType) => this.applyWeatherToSceneAndTanks(wType),
      getGroundHeightAt: (x) => this.terrain.getHeightAt(x),
    });

    this.projectiles = new ProjectileManager(this.scene);

    this.physics = new PhysicsSystem(
      this.scene,
      this.terrain,
      this.weather,
      this.projectiles,
      {
        onExplosionSound: (heavy) => this.sound.playExplosion(heavy),
        onBounceSound: () => this.sound.playBounce(),
        onLaserSound: () => this.sound.playLaser(),
        onElectricSound: () => this.sound.playElectric(),
        onBungeeSplash: () => {
          this.sound.playBungeeSplash();
          const isLava = this.terrain.currentConceptId === 'volcanic_caldera';
          this.hud.showToast(
            isLava
              ? '🌋 용암 바다 번지 KO!! 한 방 역전!'
              : '🌊 지형 붕괴 번지 KO!! 한 방 역전!',
            true
          );
        },
        onFloatingText: (pos, text, col) => {
          this.hud.spawnFloatingWorldText(pos, text, col, this.cameraCtrl);
        },
        onImpactFocus: (pos) => {
          // Shake / gentle pan ONLY — never zooms in!
          this.cameraCtrl.focusImpact(pos, true);
        },
        onFire: (w) => {
          this.sound.playFire(w.slot === 3);
          this.cameraCtrl.triggerShake(w.slot === 3 ? 0.6 : 0.22);
        },
        onUltimateCharge: (tank, w) => {
          this.sound.playCharge();
          this.hud.showUltimateCutIn(tank, w);
        },
        onUltimateBlast: (w) => {
          this.cameraCtrl.triggerShake(1.25);
          this.hud.flashScreen(w.color);
        },
        onDamage: (tank, amount, color) => {
          this.hud.spawnFloatingWorldText(
            new THREE.Vector3(tank.x, tank.y + 3.4, 0), `-${amount}`, color, this.cameraCtrl, amount
          );
          this.syncHUD();
          this.buzz(tank.index === 0 ? Math.min(90, 25 + amount) : 25);
          if (amount >= 15) this.freezeFrame(Math.min(0.1, 0.045 + amount * 0.0008));
        },
        onKill: () => {
          this.sound.playKill();
          this.cameraCtrl.triggerShake(1.5);
          this.hud.flashScreen('#ffd9a0');
          this.buzz([60, 50, 120]);
          if (!fxSettings.low) this.slowMotion = SLOW_MOTION_SEC;
        },
      }
    );

    this.dropIn = new DropInManager({
      onToast: (msg) => this.hud.showToast(msg),
      onRemoteStamp: (stamp) => {
        if (!this.tanks) return;
        const opp = this.tanks[1];
        this.sound.playStampChime();
        this.hud.spawnFloatingWorldText(
          new THREE.Vector3(opp.x, opp.y + 3.2, 0),
          `${opp.name} ${stamp}`,
          '#fde047',
          this.cameraCtrl
        );
      },
    });

    this.hud = new BattleHUD(
      hudRoot,
      worldLabelsLayer,
      edgeIndicatorBtn,
      edgeIndicatorText,
      toastContainer,
      resultModal,
      {
        onBackToHangar: () => this.exitToHangar(),
        onZoomIn: () => {
          this.cameraCtrl.adjustZoom(0.2);
          this.syncHUD();
        },
        onZoomOut: () => {
          this.cameraCtrl.adjustZoom(-0.15);
          this.syncHUD();
        },
        onFocusMyTank: () => {
          if (!this.tanks) return;
          const me = this.tanks[!this.tanks[this.activeTurnIdx].isAI ? this.activeTurnIdx : 0];
          this.cameraCtrl.focusTank(me.x, me.y, false, true);
          this.syncHUD();
        },
        onOverviewMap: () => {
          this.cameraCtrl.showFullOverview();
          this.syncHUD();
        },
        onCycleWeather: () => {
          const meta = this.weather.cycleNextWeather();
          this.hud.showToast(`${meta.icon} 날씨 변경: [${meta.name}]`);
          this.syncHUD();
        },
        onSetWeather: (w: WeatherType) => {
          this.weather.setWeather(w, true);
          const meta = this.weather.getMeta();
          this.hud.showToast(`${meta.icon} 날씨 변경: [${meta.name}]`);
          this.syncHUD();
        },
        onCycleTerrain: () => {
          const next = this.terrain.cycleNextConcept();
          this.repositionTanksOnNewTerrain();
          this.hud.showToast(`${next.icon} 전장 지형 변경: [${next.name}]`);
          this.syncHUD();
        },
        onSelectTerrainConcept: (conceptId: TerrainConceptId) => {
          this.terrain.generateNewBattlefield(conceptId);
          this.repositionTanksOnNewTerrain();
          const spec = this.terrain.getConceptSpec();
          this.hud.showToast(`${spec.icon} 전장 지형 변경: [${spec.name}]`);
          this.syncHUD();
        },
        onHotSwapPlayerTank: (tankId: TankId) => {
          this.hotSwapPlayerTank(tankId);
        },
        onToggleFreeFireMode: () => {
          this.freeFireMode = !this.freeFireMode;
          if (this.freeFireMode && this.tanks && this.phase === 'AI_THINK') {
            this.beginTurn(0, false);
          }
          this.hud.showToast(
            this.freeFireMode
              ? '🎯 자유 사격 모드 ON: 타이머 없이 연속 발사 테스트가 가능합니다!'
              : '🎯 자유 사격 모드 OFF: 정상 턴 교대로 진행합니다.'
          );
          this.syncHUD();
          return this.freeFireMode;
        },
        onRefillAmmoAndHp: () => {
          if (!this.tanks) return;
          for (const t of this.tanks) {
            t.hp = t.maxHp;
            t.alive = true;
            t.bungeeEliminated = false;
            t.frozenTurns = 0;
            t.empTurns = 0;
            t.ammo = [
              t.spec.weapons[0].maxAmmo,
              t.spec.weapons[1].maxAmmo,
              t.spec.weapons[2].maxAmmo,
            ];
          }
          this.hud.showToast('🔋 모든 특수 무기 탄약과 전차 내구도가 100% 충전되었습니다!');
          this.syncHUD();
        },
        onTriggerMidAirAction: () => {
          this.tryTriggerMidAirAction();
        },
        onTriggerNearbyJoin: () => {
          if (!this.tanks) return;
          if (this.currentConfig.mode === 'local_2p') {
            this.hud.showToast('현재 2인 교대 배틀 모드입니다.');
            return;
          }
          const joined = this.dropIn.triggerNearbyDropIn(this.tanks[1], '용감한감자');
          if (!joined) {
            this.hud.showToast(
              `📡 이미 주변 유저 [${this.dropIn.nearbyNickname}]님이 대결 중입니다!`
            );
          }
          this.syncHUD();
        },
        onToggleSound: () => this.sound.toggleMute(),
        onSelectWeaponSlot: (slot) => this.selectWeaponSlot(slot),
        onSendStamp: (stamp) => this.sendPlayerStamp(stamp),
        onOpenShare: (highlightSummary) => this.onOpenShare(highlightSummary),
        onReplayKillcam: () => this.startKillcamReplay(),
        onClaimDoubleCoins: (extra) => {
          this.onAwardCoins(extra);
          this.hud.showToast(`🪙 보상 코인 +${extra} 추가 획득!`);
        },
        onRematchImmediate: () => this.startBattle(this.currentConfig),
      }
    );

    this.input = new InputManager(canvas, svgOverlay, this.cameraCtrl, {
      canPlayerAim: () => {
        if (this.phase !== 'AIM' || !this.tanks) return false;
        return !this.tanks[this.activeTurnIdx].isAI;
      },
      isActiveTankFrozen: () => {
        if (!this.tanks) return false;
        return this.tanks[this.activeTurnIdx].frozenTurns > 0;
      },
      getActiveTankScreenPos: () => {
        if (!this.tanks) return { x: window.innerWidth / 2, y: window.innerHeight / 2 };
        const t = this.tanks[this.activeTurnIdx];
        return this.cameraCtrl.projectToScreen(
          new THREE.Vector3(t.x, t.y + 1.2, 0),
          window.innerWidth,
          window.innerHeight
        );
      },
      getPreviousShotInfo: () => {
        return this.prevShots[this.activeTurnIdx];
      },
      onAimStart: () => {
        this.liveAimDragging = true;
      },
      onAimChange: (payload) => this.handleAimPreview(payload),
      onAimCancel: () => {
        this.liveAimDragging = false;
        this.projectiles.hideAimPreview();
        this.syncFiringTelemetry();
      },
      onAimFire: (payload) => {
        this.liveAimDragging = false;
        this.executeShot(payload);
      },
      onMidAirActionKey: () => {
        this.tryTriggerMidAirAction();
      },
    });

    // Phones report the old size for a moment while rotating, so follow the stage element itself
    new ResizeObserver(() => this.handleResize()).observe(canvas.parentElement!);
    window.addEventListener('resize', () => this.handleResize());
    this.startRenderLoop();
  }

  private applyWeatherToSceneAndTanks(wType: WeatherType): void {
    if (this.weatherEnvMaps && this.weatherEnvMaps[wType]) {
      this.scene.environment = this.weatherEnvMaps[wType];
    }
    this.renderer.toneMappingExposure =
      wType === 'rainstorm' ? 1.3 : wType === 'sunset' ? 1.2 : wType === 'blizzard' ? 1.18 : 1.16;

    this.physics?.fx.particles.setAmbient(
      wType === 'rainstorm' ? '#66758a' : wType === 'sunset' ? '#e8bb98' : wType === 'blizzard' ? '#dde5ee' : '#ffffff'
    );

    if (this.tanks) {
      for (const t of this.tanks) {
        t.rig.setWeatherSurface?.(wType);
      }
    }
  }

  private buzz(pattern: number | number[]): void {
    if (!fxSettings.low && !this.sound.muted) navigator.vibrate?.(pattern);
  }

  private freezeFrame(sec: number): void {
    // Multi-hit weapons freeze once, not on every hit
    if (fxSettings.low || this.hitStopCooldown > 0) return;
    this.hitStop = sec;
    this.hitStopCooldown = 0.5;
  }

  /** Battle time for this frame: frozen on a hit, slowed on a kill, otherwise real time. */
  private scaleBattleTime(dt: number): number {
    this.hitStopCooldown = Math.max(0, this.hitStopCooldown - dt);
    if (this.hitStop > 0) {
      this.hitStop -= dt;
      return dt * 0.04;
    }
    if (this.slowMotion > 0) {
      this.slowMotion -= dt;
      const easeOut = Math.max(0, 1 - this.slowMotion / 0.3);
      return dt * (0.28 + 0.72 * easeOut);
    }
    return dt;
  }

  private handleResize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.projectiles.viewScale = w < h ? 1.4 : 1;
    this.input.forceCancelAim();
    this.cameraCtrl.resize(w, h, this.phase === 'IDLE' ? undefined : this.hud.getInsets());
  }

  private tryTriggerMidAirAction(): void {
    if (!this.tanks || this.phase !== 'PROJECTILE_FLIGHT') return;
    const shooter = this.tanks[this.activeTurnIdx];
    if (shooter.isAI) return;
    const trailToUse: TrailOption['id'] =
      shooter.index === 0 ? this.currentConfig.trailId : 'standard';
    const triggered = this.physics.triggerActiveMissileAction(
      shooter.index,
      this.tanks,
      trailToUse
    );
    if (triggered) {
      this.syncFiringTelemetry();
    }
  }

  private repositionTanksOnNewTerrain(): void {
    if (!this.tanks) return;
    this.projectiles.clearActiveProjectiles();
    this.projectiles.clearAllHistory();
    this.physics.clearEffects();

    const p1 = this.tanks[0];
    const p2 = this.tanks[1];
    p1.x = -33;
    p1.y = this.terrain.getHeightAt(p1.x);
    p1.vx = 0;
    p1.vy = 0;
    p1.rig.root.position.set(p1.x, p1.y, 0);

    p2.x = 33;
    p2.y = this.terrain.getHeightAt(p2.x);
    p2.vx = 0;
    p2.vy = 0;
    p2.rig.root.position.set(p2.x, p2.y, 0);
  }

  private freeTank(t: BattleTankEntity): void {
    disposeGeometries(t.rig.root);
    t.rig.trackTexture.dispose();
  }

  private hotSwapPlayerTank(tankId: TankId): void {
    if (!this.tanks) return;
    this.input.forceCancelAim();
    const old = this.tanks[0];
    this.tanksRootGroup.remove(old.rig.root);
    this.freeTank(old);

    this.currentConfig.playerTankId = tankId;
    localStorage.setItem('pt3d_last_tank', tankId);

    const nextP1 = this.spawnTankEntity(
      0,
      old.name,
      tankId,
      old.x,
      old.facing,
      false,
      this.currentConfig.skinId
    );
    this.tanks[0] = nextP1;
    this.hud.showToast(`🛡️ 내 전차가 [${nextP1.spec.name}] 전차로 즉시 교체되었습니다!`);

    if (this.phase === 'AI_THINK' && this.freeFireMode) {
      this.beginTurn(0, false);
    } else {
      this.syncHUD();
    }
  }

  public startBattle(config: HangarDeployConfig): void {
    this.currentConfig = config;
    const isTest = config.playMode === 'test';
    this.freeFireMode = isTest ? Boolean(config.testFreeFire) : false;

    this.hud.closeResultModal();
    this.input.forceCancelAim();
    this.projectiles.clearActiveProjectiles();
    this.projectiles.clearAllHistory();
    this.physics.clearEffects();
    this.hitStop = this.slowMotion = 0;
    this.dropIn.resetForNewMatch();

    while (this.tanksRootGroup.children.length > 0) {
      this.tanksRootGroup.remove(this.tanksRootGroup.children[0]);
    }
    this.tanks?.forEach((t) => this.freeTank(t));

    const chosenTerrain: TerrainConceptId =
      config.terrainConcept === 'random'
        ? TERRAIN_CONCEPTS[Math.floor(Math.random() * TERRAIN_CONCEPTS.length)].id
        : config.terrainConcept;

    const initialWeather: WeatherType = isTest ? config.testInitialWeather ?? 'clear' : 'clear';

    this.terrain.generateNewBattlefield(chosenTerrain);
    this.weather.setWeather(initialWeather, true);

    const candidateSpecs = TANK_SPECS.filter((s) => s.id !== config.playerTankId);
    const enemySpec = candidateSpecs[Math.floor(Math.random() * candidateSpecs.length)];

    const p1X = -33 + (Math.random() - 0.5) * 4;
    const p2X = 33 + (Math.random() - 0.5) * 4;

    const p1 = this.spawnTankEntity(
      0,
      '나 (지휘관)',
      config.playerTankId,
      p1X,
      1,
      false,
      config.skinId
    );
    const p2 = this.spawnTankEntity(
      1,
      config.mode === 'local_2p' ? '2P 도전자' : '강철봇 AI',
      enemySpec.id,
      p2X,
      -1,
      config.mode === 'solo_dropin',
      'default'
    );

    this.tanks = [p1, p2];
    this.applyWeatherToSceneAndTanks(this.weather.currentWeather);

    this.prevShots = [null, null];
    this.liveAimDragging = false;
    this.liveAimAngleDeg = 26;
    this.liveAimPowerPct = 0;
    this.liveAimFacing = 1;

    this.turnCount = 1;
    this.activeTurnIdx = 0;
    this.totalPlayerDamage = 0;
    this.lastShotRecord = null;
    this.lastMatchSummary = null;

    this.hud.show();
    this.hud.setPlayMode(config.playMode);
    this.hud.setFreeFireState(this.freeFireMode);
    this.hud.initWorldTankTags(this.tanks);

    if (isTest) {
      this.hud.showToast('🧪 QA 테스트 모드 진입: 오른쪽 🧪 버튼에서 모든 항목을 바꿀 수 있습니다');
    }

    // DEFAULT ZOOM: 100% Full-Battlefield framing where ALL tanks are visible on one screen!
    this.phase = 'AIM';
    this.syncHUD();
    this.handleResize();
    this.cameraCtrl.showFullOverview(true);
    this.beginTurn(0, true);
  }

  private spawnTankEntity(
    index: 0 | 1,
    name: string,
    tankId: TankId,
    x: number,
    facing: 1 | -1,
    isAI: boolean,
    skinId: string
  ): BattleTankEntity {
    const spec = getTankSpecById(tankId);
    const rig = buildDetailedTank(tankId, skinId);
    rig.root.scale.setScalar(1.45); // Prominent realistic 3D mechanical presence
    rig.setWeatherSurface?.(this.weather.currentWeather);
    const y = this.terrain.getHeightAt(x);

    rig.root.position.set(x, y, 0);
    rig.setFacing(facing);
    rig.setBarrelElevation(0.45);
    this.tanksRootGroup.add(rig.root);

    return {
      index,
      name,
      isAI,
      isNearbyHuman: false,
      spec,
      rig,
      x,
      y,
      vx: 0,
      vy: 0,
      facing,
      aimAngleRad: 0.45,
      hp: spec.maxHp,
      maxHp: spec.maxHp,
      ammo: [
        spec.weapons[0].maxAmmo,
        spec.weapons[1].maxAmmo,
        spec.weapons[2].maxAmmo,
      ],
      selectedSlot: 0,
      frozenTurns: 0,
      empTurns: 0,
      chilledVisual: 0,
      bungeeEliminated: false,
      alive: true,
    };
  }

  private exitToHangar(): void {
    this.phase = 'IDLE';
    this.input.forceCancelAim();
    this.projectiles.clearActiveProjectiles();
    this.hud.hide();
    this.onReturnHangar();
  }

  private beginTurn(turnIdx: 0 | 1, isFirstTurn: boolean = false): void {
    if (!this.tanks) return;

    if (!isFirstTurn) {
      this.turnCount++;
      if ((this.turnCount - 1) % 3 === 0) {
        const meta = this.weather.cycleNextWeather();
        this.hud.showToast(`${meta.icon} 기상 변화: [${meta.name}] 진입!`);
      } else {
        this.weather.rollTurnWind(false);
      }

      if (
        !this.freeFireMode &&
        this.currentConfig.mode === 'solo_dropin' &&
        !this.dropIn.hasNearbyJoined &&
        this.turnCount === 3
      ) {
        this.dropIn.triggerNearbyDropIn(this.tanks[1], '용감한감자');
      }
    }

    this.activeTurnIdx = turnIdx;
    const activeTank = this.tanks[turnIdx];

    if (activeTank.empTurns > 0 && activeTank.selectedSlot > 0) {
      activeTank.selectedSlot = 0;
    }
    if (activeTank.ammo[activeTank.selectedSlot] === 0) {
      activeTank.selectedSlot = 0;
    }

    this.turnTimeLeft = TURN_TIME_LIMIT_SEC;
    this.lastTickSecond = Math.ceil(TURN_TIME_LIMIT_SEC);
    this.liveAimAngleDeg = Math.round((activeTank.aimAngleRad * 180) / Math.PI);
    this.liveAimFacing = activeTank.facing;

    // Focus active tank WITHOUT altering current zoom!
    this.cameraCtrl.focusTank(activeTank.x, activeTank.y);

    if (!activeTank.isAI) {
      this.phase = 'AIM';
      this.projectiles.showPreviousTurnHalfGuide(turnIdx);
    } else {
      this.phase = 'AI_THINK';
      this.phaseTimer = activeTank.isNearbyHuman ? 1.05 : 0.85;
      this.projectiles.hideHistoryGuide();
    }

    this.syncHUD();
  }

  private selectWeaponSlot(slot: 0 | 1 | 2): void {
    if (!this.tanks || this.phase !== 'AIM') return;
    const active = this.tanks[this.activeTurnIdx];
    if (active.isAI) return;
    if (slot > 0 && active.empTurns > 0) {
      this.hud.showToast('⚡ EMP 교란으로 특수 무기가 이번 턴 봉인되었습니다!');
      return;
    }
    if (active.ammo[slot] === 0) return;

    active.selectedSlot = slot;
    this.syncHUD();
  }

  private sendPlayerStamp(stamp: string): void {
    if (!this.tanks) return;
    const me = this.tanks[0];
    this.sound.playStampChime();
    this.hud.spawnFloatingWorldText(
      new THREE.Vector3(me.x, me.y + 3.2, 0),
      `나 ${stamp}`,
      '#8bf0b8',
      this.cameraCtrl
    );
    this.dropIn.broadcastStamp(stamp);
  }

  private handleAimPreview(payload: AimUpdatePayload): void {
    if (!this.tanks || this.phase !== 'AIM') return;
    const shooter = this.tanks[this.activeTurnIdx];
    shooter.facing = payload.facing;
    shooter.aimAngleRad = payload.localElevationRad;
    shooter.rig.setFacing(payload.facing);
    shooter.rig.setBarrelElevation(payload.localElevationRad);
    shooter.rig.root.updateMatrixWorld(true);

    this.liveAimDragging = true;
    this.liveAimAngleDeg = payload.angleDeg;
    this.liveAimPowerPct = payload.powerPct;
    this.liveAimFacing = payload.facing;
    this.syncFiringTelemetry();

    if (payload.isOverCancelZone) {
      this.projectiles.hideAimPreview();
      return;
    }

    const weapon = shooter.spec.weapons[shooter.selectedSlot];
    const muzzle = new THREE.Vector3();
    shooter.rig.muzzlePoint.getWorldPosition(muzzle);
    muzzle.z = 0;

    const speed = (12 + payload.power01 * 38) * weapon.speedScale;
    const vel = new THREE.Vector3(
      Math.cos(payload.worldAngleRad) * speed,
      Math.sin(payload.worldAngleRad) * speed,
      0
    );

    this.projectiles.updateAimPreview(
      muzzle,
      vel,
      GRAVITY,
      this.weather.windAccelX,
      weapon.windFactor
    );
  }

  private executeShot(payload: AimUpdatePayload): void {
    if (!this.tanks) return;
    const shooter = this.tanks[this.activeTurnIdx];
    const target = this.tanks[this.activeTurnIdx === 0 ? 1 : 0];
    const slot = shooter.selectedSlot;
    const weapon = shooter.spec.weapons[slot];

    if (shooter.ammo[slot] > 0 && !this.freeFireMode) {
      shooter.ammo[slot]--;
    }

    shooter.facing = payload.facing;
    shooter.aimAngleRad = payload.localElevationRad;
    shooter.rig.setFacing(payload.facing);
    shooter.rig.setBarrelElevation(payload.localElevationRad);
    shooter.rig.root.updateMatrixWorld(true);

    this.prevShots[shooter.index as 0 | 1] = {
      angleDeg: payload.angleDeg,
      powerPct: payload.powerPct,
    };

    this.lastShotRecord = {
      shooterIdx: shooter.index as 0 | 1,
      shooterX: shooter.x,
      shooterY: shooter.y,
      targetIdx: target.index as 0 | 1,
      targetX: target.x,
      targetY: target.y,
      weapon,
      worldAngleRad: payload.worldAngleRad,
      localElevationRad: payload.localElevationRad,
      angleDeg: payload.angleDeg,
      facing: payload.facing,
      power01: payload.power01,
      powerPct: payload.powerPct,
    };
    this.lastFinishWeaponName = weapon.name;

    const oppHpBefore = target.hp;

    this.projectiles.hideAimPreview();
    this.projectiles.hideHistoryGuide();

    const trailToUse: TrailOption['id'] =
      shooter.index === 0 ? this.currentConfig.trailId : 'standard';

    this.physics.fireWeapon(
      shooter,
      weapon,
      payload.worldAngleRad,
      payload.power01,
      trailToUse
    );

    if (shooter.frozenTurns > 0) shooter.frozenTurns--;
    if (shooter.empTurns > 0) shooter.empTurns--;

    this.phase = 'PROJECTILE_FLIGHT';
    this.syncHUD();

    const checkDamageInterval = setInterval(() => {
      if (this.phase !== 'PROJECTILE_FLIGHT' && this.phase !== 'IMPACT_HOLD') {
        clearInterval(checkDamageInterval);
        if (shooter.index === 0 && this.tanks) {
          const dealt = Math.max(0, oppHpBefore - this.tanks[1].hp);
          this.totalPlayerDamage += dealt;
        }
      }
    }, 120);
  }

  private startKillcamReplay(): void {
    if (!this.lastShotRecord || !this.tanks || !this.lastMatchSummary) return;
    const rec = this.lastShotRecord;

    this.projectiles.clearActiveProjectiles();
    const shooter = this.tanks[rec.shooterIdx];
    const target = this.tanks[rec.targetIdx];

    shooter.alive = true;
    shooter.hp = Math.max(40, shooter.hp);
    shooter.x = rec.shooterX;
    shooter.y = Math.max(0.8, this.terrain.getHeightAt(rec.shooterX));
    shooter.vx = 0;
    shooter.vy = 0;
    shooter.facing = rec.facing;
    shooter.aimAngleRad = rec.localElevationRad;
    shooter.rig.root.position.set(shooter.x, shooter.y, 0);
    shooter.rig.setFacing(rec.facing);
    shooter.rig.setBarrelElevation(rec.localElevationRad);
    shooter.rig.root.updateMatrixWorld(true);

    target.alive = true;
    target.bungeeEliminated = false;
    target.hp = 45;
    target.x = rec.targetX;
    target.y = Math.max(0.6, Math.max(rec.targetY, this.terrain.getHeightAt(rec.targetX)));
    target.vx = 0;
    target.vy = 0;
    target.rig.root.position.set(target.x, target.y, 0);

    this.phase = 'KILLCAM';
    this.cameraCtrl.focusTank(shooter.x, shooter.y, true);
    this.hud.showToast('🎥 피니시 하이라이트 킬캠 재생! (현재 줌 유지)');
    this.syncHUD();

    setTimeout(() => {
      if (this.phase !== 'KILLCAM') return;
      this.physics.fireWeapon(
        shooter,
        rec.weapon,
        rec.worldAngleRad,
        rec.power01,
        this.currentConfig.trailId
      );
    }, 450);
  }

  private checkVictoryAndAdvanceTurn(): void {
    if (!this.tanks) return;

    // In Free-Fire sandbox mode, auto-revive dummy enemy if destroyed so user can keep testing!
    if (this.freeFireMode) {
      for (const t of this.tanks) {
        if (!t.alive || t.hp <= 0) {
          t.alive = true;
          t.bungeeEliminated = false;
          t.hp = t.maxHp;
          t.x = t.index === 0 ? -33 : 33;
          t.y = Math.max(2.0, this.terrain.getHeightAt(t.x));
          t.vx = 0;
          t.vy = 0;
          t.rig.root.position.set(t.x, t.y, 0);
          this.hud.showToast('🎯 자유 사격 모드: 표적 전차가 자동 복구되었습니다!');
        }
      }
      this.beginTurn(0, false);
      return;
    }

    const p1Alive = this.tanks[0].alive && this.tanks[0].hp > 0;
    const p2Alive = this.tanks[1].alive && this.tanks[1].hp > 0;

    if (!p1Alive || !p2Alive) {
      this.phase = 'ENDED';
      const playerWon = p1Alive || (!p1Alive && !p2Alive);
      const loser = playerWon ? this.tanks[1] : this.tanks[0];
      const winner = playerWon ? this.tanks[0] : this.tanks[1];
      const bungeeFinish = loser.bungeeEliminated;

      const baseCoins = playerWon ? 150 : 60;
      const bungeeBonusCoins = playerWon && bungeeFinish ? 100 : 0;
      this.onAwardCoins(baseCoins + bungeeBonusCoins);

      this.sound.playVictory(playerWon);

      this.lastMatchSummary = {
        playerWon,
        bungeeFinish,
        winnerName: winner.name,
        finishWeaponName: this.lastFinishWeaponName,
        turnsPlayed: this.turnCount,
        totalPlayerDamage: Math.max(this.totalPlayerDamage, playerWon ? loser.maxHp : 0),
        baseCoins,
        bungeeBonusCoins,
        hasKillcam: Boolean(this.lastShotRecord),
      };

      this.hud.showResultModal(this.lastMatchSummary);
      return;
    }

    if (this.dropIn.hasNearbyJoined && Math.random() < 0.42) {
      const opp = this.tanks[1];
      const st = this.dropIn.pickReactionStamp(opp.hp < opp.maxHp * 0.4);
      this.hud.spawnFloatingWorldText(
        new THREE.Vector3(opp.x, opp.y + 3.2, 0),
        `${opp.name} ${st}`,
        '#fde047',
        this.cameraCtrl
      );
    }

    const nextIdx: 0 | 1 = this.activeTurnIdx === 0 ? 1 : 0;
    this.beginTurn(nextIdx, false);
  }

  private syncFiringTelemetry(): void {
    if (!this.tanks) return;
    const subjectIdx: 0 | 1 = !this.tanks[this.activeTurnIdx].isAI ? this.activeTurnIdx : 0;
    const subject = this.tanks[subjectIdx];
    const enemy = this.tanks[subjectIdx === 0 ? 1 : 0];
    const w = subject.spec.weapons[subject.selectedSlot];
    const prev = this.prevShots[subjectIdx];
    const distMeters = Math.round(Math.abs(enemy.x - subject.x) * 5.2);

    let windNote = `바람 영향 ${Math.round(w.windFactor * 100)}%`;
    if (w.windFactor <= 0.25) {
      windNote = '⚡ 바람 80% 무시';
    } else if (w.behavior === 'thunder_synergy' && this.weather.getMeta().teslaSynergy) {
      windNote = '⚡ 악천후 화력 1.3배!';
    } else if (subject.frozenTurns > 0) {
      windNote = '❄️ 빙결 조준 흔들림';
    }

    const actionableProj =
      this.phase === 'PROJECTILE_FLIGHT' && !this.tanks[this.activeTurnIdx].isAI
        ? this.physics.getActionableProjectile(this.activeTurnIdx)
        : null;

    const conceptActionText = w.actionLabel
      ? `비행 중 [SPACE]: ${w.actionLabel}`
      : `자동 액션: ${w.shortTag}`;

    this.hud.updateFiringTelemetry({
      liveAngleDeg: this.liveAimDragging
        ? this.liveAimAngleDeg
        : Math.round((subject.aimAngleRad * 180) / Math.PI),
      livePowerPct: this.liveAimDragging ? this.liveAimPowerPct : 0,
      facing: this.liveAimDragging ? this.liveAimFacing : subject.facing,
      isAiming: this.liveAimDragging,
      prevAngleDeg: prev ? prev.angleDeg : null,
      prevPowerPct: prev ? prev.powerPct : null,
      distanceMeters: distMeters,
      windLevel: this.weather.windLevel,
      windNote,
      conceptActionText,
      canTriggerMidAirAction: Boolean(actionableProj),
      midAirActionLabel: actionableProj?.weapon.actionLabel ?? null,
    });
  }

  private syncHUD(): void {
    if (!this.tanks) return;
    this.hud.syncState(
      this.tanks,
      this.activeTurnIdx,
      this.turnTimeLeft,
      this.phase,
      this.terrain.getConceptSpec(),
      this.weather.getMeta(),
      this.weather.windLevel,
      this.cameraCtrl.getZoomPercent(),
      this.dropIn.hasNearbyJoined
    );
    this.syncFiringTelemetry();
  }

  private startRenderLoop(): void {
    this.clock.start();

    const loop = () => {
      const dt = Math.min(0.05, this.clock.getDelta());
      const elapsed = this.clock.elapsedTime;

      const battleDt = this.scaleBattleTime(dt);

      this.terrain.update(battleDt, elapsed);
      this.weather.update(dt);
      this.input.updateJitter(dt);

      if (this.tanks && this.phase !== 'IDLE') {
        this.physics.update(battleDt, elapsed, this.tanks, this.currentConfig.trailId);

        if (this.phase === 'AIM') {
          if (!this.freeFireMode) {
            this.turnTimeLeft -= dt;
            const wholeSec = Math.ceil(this.turnTimeLeft);
            if (wholeSec !== this.lastTickSecond) {
              this.lastTickSecond = wholeSec;
              if (wholeSec <= 4 && wholeSec > 0) {
                this.sound.playTickUrgent();
              }
              this.syncHUD();
            }

            if (this.turnTimeLeft <= 0) {
              this.input.forceCancelAim();
              this.hud.showToast('⏱️ 15초 제한시간 초과! 턴이 넘어갑니다.');
              const active = this.tanks[this.activeTurnIdx];
              if (active.frozenTurns > 0) active.frozenTurns--;
              if (active.empTurns > 0) active.empTurns--;
              this.beginTurn(this.activeTurnIdx === 0 ? 1 : 0, false);
            }
          }
        } else if (this.phase === 'AI_THINK' && this.tanks.every((t) => t.alive)) {
          this.phaseTimer -= dt;
          if (this.phaseTimer <= 0) {
            const shooter = this.tanks[this.activeTurnIdx];
            const target = this.tanks[this.activeTurnIdx === 0 ? 1 : 0];
            const decision = this.dropIn.computeOpponentShot(
              shooter,
              target,
              this.terrain,
              this.weather
            );
            shooter.selectedSlot = decision.slot;
            this.executeShot({
              worldAngleRad: decision.worldAngleRad,
              localElevationRad: decision.localElevationRad,
              angleDeg: Math.round((decision.localElevationRad * 180) / Math.PI),
              facing: decision.facing,
              power01: decision.power01,
              powerPct: Math.round(decision.power01 * 100),
              isOverCancelZone: false,
            });
          }
        } else if (this.phase === 'AI_THINK') {
          // Somebody fell off after the turn had already changed
          this.phase = 'IMPACT_HOLD';
          this.phaseTimer = 0.9;
        } else if (this.phase === 'PROJECTILE_FLIGHT') {
          if (this.projectiles.activeProjectiles.length > 0) {
            const lead = this.projectiles.activeProjectiles[0];
            // Follows ONLY by gentle pan if zoomed in — NEVER zooms in!
            this.cameraCtrl.trackProjectile(lead.position);
            this.syncFiringTelemetry();
          } else if (!this.physics.hasPendingActions()) {
            this.phase = 'IMPACT_HOLD';
            // A kill gets time to burn before the result screen covers it
            this.phaseTimer = this.tanks.every((t) => t.alive) ? 0.95 : 2.2;
            this.syncHUD();
          }
        } else if (this.phase === 'IMPACT_HOLD') {
          const fallingTank = this.tanks.find(
            (t) => t.alive && (Math.abs(t.vy) > 1.8 || Math.abs(t.vx) > 0.6)
          );
          if (fallingTank) {
            if (fallingTank.y < 3.5) {
              this.cameraCtrl.focusImpact(new THREE.Vector3(fallingTank.x, fallingTank.y, 0));
            }
            this.phaseTimer = Math.max(this.phaseTimer, 0.45);
          }

          this.phaseTimer -= dt;
          if (this.phaseTimer <= 0 && !this.physics.hasPendingActions()) {
            this.checkVictoryAndAdvanceTurn();
          }
        } else if (this.phase === 'KILLCAM') {
          if (this.projectiles.activeProjectiles.length > 0) {
            this.cameraCtrl.trackProjectile(this.projectiles.activeProjectiles[0].position);
          } else if (!this.physics.hasPendingActions()) {
            this.phaseTimer += dt;
            if (this.phaseTimer > 2.2 && this.lastMatchSummary) {
              this.phaseTimer = 0;
              this.phase = 'ENDED';
              this.hud.showResultModal(this.lastMatchSummary);
            }
          }
        }

        this.cameraCtrl.setTankReach(Math.max(...this.tanks.map((t) => Math.abs(t.x))), dt);
        this.cameraCtrl.update(dt);
        this.hud.updateScreenProjections(this.tanks, this.activeTurnIdx, this.cameraCtrl);
      } else {
        this.cameraCtrl.update(dt);
      }

      // The hangar covers the stage completely, so leave the GPU to its 3D viewer
      if (this.phase !== 'IDLE') this.renderer.render(this.scene, this.cameraCtrl.camera);
      requestAnimationFrame(loop);
    };

    requestAnimationFrame(loop);
  }
}
