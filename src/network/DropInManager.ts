import { BattleTankEntity, GRAVITY } from '../world/PhysicsSystem';
import { TerrainSystem } from '../world/TerrainSystem';
import { WeatherSystem } from '../world/WeatherSystem';

const KID_SAFE_NICKNAMES = [
  '용감한감자',
  '무적다람쥐',
  '번개호랑이',
  '강철두더지',
  '은하수거북이',
  '불꽃떡볶이',
];

const KID_SAFE_STAMPS = ['🔥', '😱', '👍', '🎯', '🌊', '😂'];

export interface AIDecision {
  slot: 0 | 1 | 2;
  worldAngleRad: number;
  localElevationRad: number;
  facing: 1 | -1;
  power01: number;
}

export class DropInManager {
  public hasNearbyJoined = false;
  public nearbyNickname = '용감한감자';

  private channel: BroadcastChannel | null = null;
  private onToast: (msg: string) => void;
  private onRemoteStamp: (stamp: string) => void;

  constructor(callbacks: {
    onToast: (msg: string) => void;
    onRemoteStamp: (stamp: string) => void;
  }) {
    this.onToast = callbacks.onToast;
    this.onRemoteStamp = callbacks.onRemoteStamp;

    if (typeof BroadcastChannel !== 'undefined') {
      this.channel = new BroadcastChannel('pocket_tank_3d_nearby_100m');
      this.channel.onmessage = (ev) => {
        const data = ev.data;
        if (data?.type === 'STAMP' && typeof data.stamp === 'string') {
          this.onRemoteStamp(data.stamp);
        } else if (data?.type === 'HELLO' && !this.hasNearbyJoined) {
          this.nearbyNickname = data.nickname || '용감한감자';
        }
      };
      this.channel.postMessage({
        type: 'HELLO',
        nickname: KID_SAFE_NICKNAMES[Math.floor(Math.random() * KID_SAFE_NICKNAMES.length)],
      });
    }
  }

  public resetForNewMatch(): void {
    this.hasNearbyJoined = false;
    this.nearbyNickname = KID_SAFE_NICKNAMES[Math.floor(Math.random() * KID_SAFE_NICKNAMES.length)];
  }

  /**
   * Simulates seamless <100m nearby player drop-in takeover of the AI tank (GDD 5.1)
   */
  public triggerNearbyDropIn(opponentTank: BattleTankEntity, customNickname?: string): boolean {
    if (this.hasNearbyJoined) return false;
    this.hasNearbyJoined = true;
    this.nearbyNickname = customNickname ?? '용감한감자';

    opponentTank.isNearbyHuman = true;
    opponentTank.name = this.nearbyNickname;

    this.onToast(`📡 주변 유저 [${this.nearbyNickname}] 합류! AI 탱크를 이어받았습니다`);
    setTimeout(() => {
      this.onRemoteStamp('👍');
    }, 650);
    return true;
  }

  public broadcastStamp(stamp: string): void {
    this.channel?.postMessage({ type: 'STAMP', stamp });
  }

  public pickReactionStamp(wasBigHitOrBungee: boolean): string {
    if (wasBigHitOrBungee) {
      return Math.random() < 0.5 ? '😱' : '🌊';
    }
    return KID_SAFE_STAMPS[Math.floor(Math.random() * KID_SAFE_STAMPS.length)];
  }

  /**
   * Computes a human-like ballistic solution (accounting for 3D terrain ridge clearance, wind & weapon traits)
   */
  public computeOpponentShot(
    shooter: BattleTankEntity,
    target: BattleTankEntity,
    terrain: TerrainSystem,
    weather: WeatherSystem
  ): AIDecision {
    // 1. Choose tactical weapon slot (respecting ammo & EMP seal!)
    let chosenSlot: 0 | 1 | 2 = 0;
    const canUseSpecial = shooter.empTurns <= 0;

    if (canUseSpecial) {
      const w3Ammo = shooter.ammo[2];
      const w2Ammo = shooter.ammo[1];

      // Smart synergy awareness (e.g., Volt Tesla uses Thunderbolt during Rainstorm/Blizzard)
      const wantUltimate =
        w3Ammo > 0 &&
        ((shooter.spec.id === 'volt_tesla' && weather.getMeta().teslaSynergy) ||
          target.hp <= 95 ||
          Math.random() < 0.36);

      if (wantUltimate) {
        chosenSlot = 2;
      } else if (w2Ammo > 0 && Math.random() < 0.52) {
        chosenSlot = 1;
      }
    }

    const weapon = shooter.spec.weapons[chosenSlot];
    const facing: 1 | -1 = target.x >= shooter.x ? 1 : -1;

    // 2. Simulate candidate trajectories to clear central hills & account for wind
    const originX = shooter.x + facing * 1.8;
    const originY = shooter.y + 1.45;

    let bestAngle = 0.72;
    let bestPower = 0.62;
    let bestMiss = Infinity;

    const candidateAngles = [0.48, 0.58, 0.68, 0.78, 0.88, 0.98, 1.08];
    for (const elev of candidateAngles) {
      const worldAng = facing === 1 ? elev : Math.PI - elev;
      for (let p = 0.24; p <= 0.98; p += 0.035) {
        const speed = (12 + p * 38) * weapon.speedScale;
        let vx = Math.cos(worldAng) * speed;
        let vy = Math.sin(worldAng) * speed;
        let sx = originX;
        let sy = originY;
        let blockedEarly = false;

        for (let step = 0; step < 85; step++) {
          const simDt = 0.045;
          vx += weather.windAccelX * weapon.windFactor * simDt;
          vy += GRAVITY * simDt;
          sx += vx * simDt;
          sy += vy * simDt;

          const gh = terrain.getHeightAt(sx);
          if (sy <= gh) {
            const distToTarget = Math.hypot(sx - target.x, sy - target.y);
            if (Math.abs(sx - shooter.x) < 5.5) {
              blockedEarly = true;
            }
            if (!blockedEarly && distToTarget < bestMiss) {
              bestMiss = distToTarget;
              bestAngle = elev;
              bestPower = p;
            }
            break;
          }
          if (sy < -2 || Math.abs(sx) > 60) break;
        }
      }
    }

    // Add natural human-like dispersion (Nearby human player is slightly sharper than rookie AI bot;
    // Frost Warden '빙결 장판탄' adds realistic jitter error!)
    const baseSpread = shooter.isNearbyHuman ? 0.032 : 0.052;
    const freezePenalty = shooter.frozenTurns > 0 ? 0.065 : 0;
    const totalSpread = baseSpread + freezePenalty;

    const finalElev = Math.max(
      0.22,
      Math.min(1.32, bestAngle + (Math.random() - 0.5) * totalSpread)
    );
    const finalPower = Math.max(
      0.2,
      Math.min(0.99, bestPower + (Math.random() - 0.5) * totalSpread * 1.1)
    );
    const worldAngleRad = facing === 1 ? finalElev : Math.PI - finalElev;

    return {
      slot: chosenSlot,
      worldAngleRad,
      localElevationRad: finalElev,
      facing,
      power01: finalPower,
    };
  }
}
