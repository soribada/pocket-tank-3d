import * as THREE from 'three';
import { CameraController } from '../core/CameraController';
import {
  TANK_SPECS,
  TERRAIN_CONCEPTS,
  TankId,
  TerrainConceptId,
  TerrainConceptSpec,
} from '../entities/TankSpecs';
import { BattleTankEntity } from '../world/PhysicsSystem';
import { WEATHER_META, WEATHER_ORDER, WeatherMeta, WeatherType } from '../world/WeatherSystem';
import { PlayMode } from './TankDetailModal';

export interface MatchSummaryData {
  playerWon: boolean;
  bungeeFinish: boolean;
  winnerName: string;
  finishWeaponName: string;
  turnsPlayed: number;
  totalPlayerDamage: number;
  baseCoins: number;
  bungeeBonusCoins: number;
  hasKillcam: boolean;
}

export interface FiringTelemetryState {
  liveAngleDeg: number;
  livePowerPct: number;
  facing: 1 | -1;
  isAiming: boolean;
  prevAngleDeg: number | null;
  prevPowerPct: number | null;
  distanceMeters: number;
  windLevel: number;
  windNote: string;
  conceptActionText: string;
  canTriggerMidAirAction: boolean;
  midAirActionLabel: string | null;
}

export interface BattleHUDCallbacks {
  onBackToHangar: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFocusMyTank: () => void;
  onOverviewMap: () => void;
  onCycleWeather: () => void;
  onSetWeather: (w: WeatherType) => void;
  onCycleTerrain: () => void;
  onSelectTerrainConcept: (c: TerrainConceptId) => void;
  onHotSwapPlayerTank: (tankId: TankId) => void;
  onToggleFreeFireMode: () => boolean;
  onRefillAmmoAndHp: () => void;
  onTriggerMidAirAction: () => void;
  onTriggerNearbyJoin: () => void;
  onToggleSound: () => boolean;
  onSelectWeaponSlot: (slot: 0 | 1 | 2) => void;
  onSendStamp: (stamp: string) => void;
  onOpenShare: (highlightSummary?: string) => void;
  onReplayKillcam: () => void;
  onClaimDoubleCoins: (extraCoins: number) => void;
  onRematchImmediate: () => void;
}

interface QACheckItem {
  id: string;
  title: string;
  howToVerify: string;
}

const QA_CHECKLIST_ITEMS: QACheckItem[] = [
  {
    id: 'qa_mode_separation',
    title: '1. 실전 유저 모드 vs QA 테스트 모드 완전 분리',
    howToVerify: '격납고/전차 선택 시 [실전 유저 모드]로 출격하면 테스트 UI가 완전히 숨겨지고, [QA 테스트 모드]에서만 본 패널이 노출됨',
  },
  {
    id: 'qa_15s_and_aim_line',
    title: '2. 턴 제한 15초 & 선명한 고대비 발사선(탄도선)',
    howToVerify: '턴 시작 시 15초 타이머 작동, 드래그 시 외곽선 처리된 당김선과 탄도 궤적 점선이 밝은 하늘/설원에서도 뚜렷하게 보임',
  },
  {
    id: 'qa_fire_telemetry',
    title: '3. 상·하단 정돈 UI & 사격 제원 전용 계기판',
    howToVerify: '무기 바 상단 계기판에서 발사 각도, 파워 바, 직전 발사 마커, 표적 거리, 바람 보정을 한눈에 확인',
  },
  {
    id: 'qa_zoom_and_font',
    title: '4. 기본 줌 전체 전차 표시 · 발사 시 줌 고정 · 글자 유지',
    howToVerify: '출격 시 100% 전체 뷰로 양쪽 탱크 표시, 발사 시 확대 없음, 70% 줌아웃 드래그 시에도 각도·파워 글자 크기 고정',
  },
  {
    id: 'qa_bottom_left_cancel',
    title: '5. 왼쪽 하단 전용 [✕ 발사 취소] 영역',
    howToVerify: '드래그 중 좌측 하단 모서리 취소 존 위로 손가락/마우스를 옮겨 떼면 오발 없이 안전 취소됨',
  },
  {
    id: 'qa_8_realistic_tanks',
    title: '6. 8종 리얼 밀리터리 전차 (웨더링·접지 그림자·구동 파츠)',
    howToVerify: '실전 금속 웨더링/진흙 질감, 하부 접지 그림자, 상부 지지륜·스프로킷·광학렌즈·배기연 등 리얼 전차 디테일 확인',
  },
  {
    id: 'qa_24_action_weapons',
    title: '7. 24종 컨셉 미사일 & 비행 중 액션 [SPACE]',
    howToVerify: '3단 굴착 드릴, 도약탄, 6연발 융단폭격, 레이저 급강하, 오비탈 레이저, 중력자 블랙홀, 스텔스기 공습 검증',
  },
  {
    id: 'qa_5_terrain_concepts',
    title: '8. 5종 컨셉별 3D 파괴 지형 & 번지 KO',
    howToVerify: '고원·붉은 협곡·화산 용암·북극 빙하·스카이 브릿지 아치 붕괴 및 수면/용암 낙사 연출 확인',
  },
  {
    id: 'qa_realistic_weather',
    title: '9. 실감 나는 4종 날씨 (부드러운 구름·폭우 파문·갈래 번개·눈보라)',
    howToVerify: '날씨 전환 시 전차 금속 환경반사 변화, 폭우 지면 물보라·갈래 번개 섬광, 눈보라 눈송이 와류·서리 연출 확인',
  },
  {
    id: 'qa_share_and_dropin',
    title: '10. 친구에게 게임 공유 (📤) & 근거리 자동 합류',
    howToVerify: '상단 [📤] 공유 모달에서 실전 유저용 링크/초대장 복사 및 [📡 주변 유저 합류] 스탬프 상호작용 확인',
  },
];

export class BattleHUD {
  private hudRoot: HTMLElement;
  private worldLabelsLayer: HTMLElement;
  private edgeIndicatorBtn: HTMLButtonElement;
  private edgeIndicatorText: HTMLElement;
  private toastContainer: HTMLElement;
  private resultModal: HTMLElement;
  private callbacks: BattleHUDCallbacks;

  private playMode: PlayMode = 'real';
  private tankTagEls: [HTMLElement | null, HTMLElement | null] = [null, null];
  private doubleClaimed = false;
  private qaDrawerOpen = false;
  private freeFireActive = false;
  private checkedQaIds = new Set<string>();

  constructor(
    hudRoot: HTMLElement,
    worldLabelsLayer: HTMLElement,
    edgeIndicatorBtn: HTMLButtonElement,
    edgeIndicatorText: HTMLElement,
    toastContainer: HTMLElement,
    resultModal: HTMLElement,
    callbacks: BattleHUDCallbacks
  ) {
    this.hudRoot = hudRoot;
    this.worldLabelsLayer = worldLabelsLayer;
    this.edgeIndicatorBtn = edgeIndicatorBtn;
    this.edgeIndicatorText = edgeIndicatorText;
    this.toastContainer = toastContainer;
    this.resultModal = resultModal;
    this.callbacks = callbacks;

    try {
      const saved = JSON.parse(localStorage.getItem('pt3d_qa_checked') ?? '[]');
      if (Array.isArray(saved)) {
        saved.forEach((id) => this.checkedQaIds.add(String(id)));
      }
    } catch {
      // ignore
    }

    this.buildStaticHUD();
    this.setPlayMode('real');
  }

  public show(): void {
    this.hudRoot.classList.remove('hidden');
  }

  public hide(): void {
    this.hudRoot.classList.add('hidden');
    this.edgeIndicatorBtn.classList.add('hidden');
    this.worldLabelsLayer.innerHTML = '';
    this.tankTagEls = [null, null];
    this.setQaDrawerOpen(false);
  }

  public closeResultModal(): void {
    this.resultModal.classList.add('hidden');
  }

  /**
   * Cleanly separates Real User HUD from QA Test Sandbox HUD!
   */
  public setPlayMode(mode: PlayMode): void {
    this.playMode = mode;
    const isTest = mode === 'test';

    const qaBtn = this.hudRoot.querySelector('#hud-qa-btn') as HTMLElement | null;
    const testBadge = this.hudRoot.querySelector('#hud-test-mode-badge') as HTMLElement | null;
    const terrainBtn = this.hudRoot.querySelector('#hud-terrain-btn') as HTMLButtonElement | null;
    const weatherBtn = this.hudRoot.querySelector('#hud-weather-btn') as HTMLButtonElement | null;
    const terrainCycleIco = this.hudRoot.querySelector('#hud-terrain-cycle-ico') as HTMLElement | null;
    const weatherCycleIco = this.hudRoot.querySelector('#hud-weather-cycle-ico') as HTMLElement | null;

    qaBtn?.classList.toggle('hidden', !isTest);
    testBadge?.classList.toggle('hidden', !isTest);

    if (!isTest) {
      this.setQaDrawerOpen(false);
      this.setFreeFireState(false);
    }

    if (terrainBtn) {
      terrainBtn.classList.toggle('readonly-env-chip', !isTest);
      terrainBtn.title = isTest
        ? '테스트 모드: 클릭하여 5종 전장 지형 즉시 전환'
        : '현재 전장 지형';
    }
    if (weatherBtn) {
      weatherBtn.classList.toggle('readonly-env-chip', !isTest);
      weatherBtn.title = isTest
        ? '테스트 모드: 클릭하여 4종 날씨 즉시 전환'
        : '현재 기상 상태 (3턴마다 실시간 변화)';
    }
    terrainCycleIco?.classList.toggle('hidden', !isTest);
    weatherCycleIco?.classList.toggle('hidden', !isTest);
  }

  public setFreeFireState(active: boolean): void {
    this.freeFireActive = active;
    const btn = this.hudRoot.querySelector('#qa-freefire-btn');
    if (btn) {
      btn.classList.toggle('active', active);
      btn.textContent = active
        ? '🎯 자유 사격 모드: 켜짐 (연속 내 턴)'
        : '🎯 자유 사격 모드: 꺼짐 (15초 정상 교대)';
    }
  }

  private setQaDrawerOpen(open: boolean): void {
    if (open && this.playMode !== 'test') return;
    this.qaDrawerOpen = open;
    const drawer = this.hudRoot.querySelector('#qa-test-drawer');
    const toggleBtn = this.hudRoot.querySelector('#hud-qa-btn');
    drawer?.classList.toggle('hidden', !open);
    toggleBtn?.classList.toggle('active-cam', open);
  }

  private buildStaticHUD(): void {
    const qaChecksHtml = QA_CHECKLIST_ITEMS.map((item) => {
      const checked = this.checkedQaIds.has(item.id);
      return `
        <label class="qa-check-card ${checked ? 'checked' : ''}" data-qa-card="${item.id}">
          <input type="checkbox" data-qa-check="${item.id}" ${checked ? 'checked' : ''} />
          <div class="qa-check-body">
            <div class="qa-check-title">${item.title}</div>
            <div class="qa-check-desc">${item.howToVerify}</div>
          </div>
        </label>
      `;
    }).join('');

    const tankQuickButtons = TANK_SPECS.map(
      (t) =>
        `<button type="button" class="qa-chip-btn" data-qa-tank="${t.id}" id="qa-tank-${t.id}">${t.index}. ${t.name}</button>`
    ).join('');

    const terrainQuickButtons = TERRAIN_CONCEPTS.map(
      (c) =>
        `<button type="button" class="qa-chip-btn" data-qa-terrain="${c.id}" id="qa-terrain-${c.id}">${c.icon} ${c.name}</button>`
    ).join('');

    const weatherQuickButtons = WEATHER_ORDER.map((w) => {
      const m = WEATHER_META[w];
      return `<button type="button" class="qa-chip-btn" data-qa-weather="${w}" id="qa-weather-${w}">${m.icon} ${m.name}</button>`;
    }).join('');

    this.hudRoot.innerHTML = `
      <!-- CLEAN UNIFIED TOP BAR -->
      <header class="hud-top-unified">
        <div class="hud-top-left">
          <button id="hud-back-btn" class="hud-icon-btn" type="button" title="격납고로 복귀">
            ← 격납고
          </button>
          <div id="hud-p1-card" class="combatant-compact-card"></div>
        </div>

        <div class="hud-center-console">
          <span id="hud-test-mode-badge" class="hud-test-mode-badge hidden">🧪 TEST</span>
          <div class="turn-timer-ring">
            <span id="hud-timer-num" class="timer-number">15</span>
            <div class="turn-owner-pill">
              <span id="hud-turn-title" class="turn-owner-name">내 턴</span>
              <span id="hud-turn-sub" class="turn-sub-status">드래그 조준</span>
            </div>
          </div>

          <div class="hud-divider"></div>

          <div class="env-readout">
            <button
              id="hud-terrain-btn"
              class="weather-cycle-btn readonly-env-chip"
              type="button"
              title="현재 전장 지형"
            >
              <span id="hud-terrain-icon">🌿</span>
              <span id="hud-terrain-name">에메랄드 고원</span>
              <span id="hud-terrain-cycle-ico" class="env-cycle-ico hidden">↻</span>
            </button>

            <button
              id="hud-weather-btn"
              class="weather-cycle-btn readonly-env-chip"
              type="button"
              title="현재 기상 상태 (3턴마다 실시간 변화)"
            >
              <span id="hud-weather-icon">☀️</span>
              <span id="hud-weather-name">맑음</span>
              <span id="hud-weather-cycle-ico" class="env-cycle-ico hidden">↻</span>
            </button>

            <div class="wind-gauge">
              <div class="wind-label-row">
                <span style="color:var(--text-secondary);">바람</span>
                <span id="hud-wind-text" style="color:var(--accent-cyan);">▶ 1단계</span>
              </div>
              <div id="hud-wind-bars" class="wind-bars">
                <span class="wind-seg on"></span>
                <span class="wind-seg"></span>
                <span class="wind-seg"></span>
              </div>
            </div>
          </div>
        </div>

        <div class="hud-top-right">
          <div id="hud-p2-card" class="combatant-compact-card enemy"></div>

          <div class="hud-zoom-cluster">
            <button id="hud-zoom-out-btn" class="hud-icon-btn" type="button" title="카메라 축소">－</button>
            <button id="hud-overview-btn" class="hud-icon-btn zoom-readout-btn" type="button" title="전체 탱크 한 화면 기본 뷰(100%) 복귀">
              <span id="hud-zoom-pct">100%</span>
            </button>
            <button id="hud-zoom-in-btn" class="hud-icon-btn" type="button" title="카메라 확대">＋</button>
            <button id="hud-my-tank-btn" class="hud-icon-btn" type="button" title="내 탱크 위치 포커스">🎯</button>
            <button id="hud-share-btn" class="hud-icon-btn" type="button" title="친구에게 이 게임 공유하기">📤</button>
            <button id="hud-qa-btn" class="hud-icon-btn qa-trigger-btn hidden" type="button" title="QA 테스트 컨트롤 및 체크리스트 열기">
              🧪 테스트
            </button>
          </div>
        </div>
      </header>

      <!-- INTERACTIVE QA & SANDBOX TEST DRAWER (ONLY accessible in Test Mode!) -->
      <aside id="qa-test-drawer" class="qa-test-drawer hidden" aria-label="테스트 컨트롤 및 검증 체크리스트">
        <div class="qa-drawer-header">
          <div>
            <div class="brand-kicker">QA &amp; SANDBOX CONSOLE (TEST MODE ONLY)</div>
            <strong style="font-size:14.5px;">🧪 실시간 테스트 &amp; 체크리스트</strong>
          </div>
          <button id="qa-close-btn" class="modal-close-btn" style="width:30px;height:30px;font-size:14px;" type="button">✕</button>
        </div>

        <div class="qa-drawer-scroll">
          <div class="qa-mode-notice">
            일반 유저가 플레이하는 <strong>[🎮 실전 유저 모드]</strong>에서는 이 패널과 상단 <strong>[🧪 테스트]</strong> 버튼이 완전히 숨겨집니다. (좌측 상단 <strong>[← 격납고]</strong>에서 전환 가능)
          </div>

          <div class="qa-section">
            <div class="qa-section-title">⚡ 원클릭 편의 제어 (즉시 테스트)</div>
            <div class="qa-action-stack">
              <button id="qa-freefire-btn" type="button" class="qa-wide-btn">
                🎯 자유 사격 모드: 꺼짐 (15초 정상 교대)
              </button>
              <div class="qa-two-col">
                <button id="qa-refill-btn" type="button" class="qa-wide-btn">🔋 탄약·HP 풀충전</button>
                <button id="hud-dropin-btn" type="button" class="qa-wide-btn">📡 주변 유저 합류</button>
              </div>
            </div>
          </div>

          <div class="qa-section">
            <div class="qa-section-title">🛡️ 8종 전차 즉시 교체 (24종 무기 테스트)</div>
            <div class="qa-chip-grid">${tankQuickButtons}</div>
          </div>

          <div class="qa-section">
            <div class="qa-section-title">🗺️ 5종 지형 컨셉 즉시 변경</div>
            <div class="qa-chip-grid">${terrainQuickButtons}</div>
          </div>

          <div class="qa-section">
            <div class="qa-section-title">🌦️ 4종 실시간 날씨 변경</div>
            <div class="qa-chip-grid">${weatherQuickButtons}</div>
          </div>

          <div class="qa-section">
            <div style="display:flex;align-items:center;justify-content:space-between;">
              <div class="qa-section-title" style="margin:0;">✅ 테스트 항목 리스트 (<span id="qa-progress-count">0</span>/${QA_CHECKLIST_ITEMS.length})</div>
              <button id="qa-reset-checks-btn" type="button" style="font-size:11px;color:var(--accent-amber);font-weight:700;">초기화</button>
            </div>
            <div class="qa-checklist-wrap">${qaChecksHtml}</div>
          </div>
        </div>
      </aside>

      <!-- LEFT-BOTTOM DEDICATED CANCEL ZONE -->
      <div id="cancel-shot-zone" class="cancel-shot-zone hidden" aria-label="발사 취소 영역">
        <span class="cancel-zone-icon">✕</span>
        <span class="cancel-zone-title">발사 취소</span>
        <span class="cancel-zone-hint">왼쪽 하단으로 드래그</span>
      </div>

      <!-- CLEAN UNIFIED BOTTOM DOCK (Dedicated Firing Telemetry + Weapons + Reactions) -->
      <footer class="hud-bottom-stack">
        <!-- SEPARATE DEDICATED FIRING TELEMETRY PANEL -->
        <div id="fire-telemetry-panel" class="fire-telemetry-panel" aria-label="사격 통제 제원 계기판">
          <div class="telemetry-cell angle-cell">
            <span class="telemetry-label">발사 각도 (ANGLE)</span>
            <div class="telemetry-value-row">
              <strong id="tel-angle-val" class="telemetry-big-num">26° ↗</strong>
              <span id="tel-prev-angle" class="telemetry-prev-tag">이전 --°</span>
            </div>
          </div>

          <div class="telemetry-cell power-cell">
            <div class="telemetry-power-header">
              <span class="telemetry-label">발사 파워 (POWER)</span>
              <div class="telemetry-power-nums">
                <strong id="tel-power-val" class="telemetry-big-num">0%</strong>
                <span id="tel-prev-power" class="telemetry-prev-tag">이전 --%</span>
              </div>
            </div>
            <div class="telemetry-gauge-track">
              <div id="tel-power-fill" class="telemetry-gauge-fill" style="width:0%"></div>
              <div id="tel-prev-marker" class="telemetry-prev-marker hidden" title="직전 발사 파워"></div>
            </div>
          </div>

          <div class="telemetry-cell range-cell">
            <span class="telemetry-label">표적 거리 · 탄도 보정</span>
            <div class="telemetry-range-row">
              <strong id="tel-dist-val" class="telemetry-mid-num">적 거리 340m</strong>
              <span id="tel-wind-note" class="telemetry-note-chip">표준 탄도</span>
            </div>
          </div>

          <div class="telemetry-cell action-cell">
            <button
              id="tel-action-btn"
              type="button"
              class="telemetry-action-btn"
              disabled
            >
              <span class="telemetry-label" style="color:inherit;">미사일 컨셉 액션</span>
              <strong id="tel-action-text" style="font-size:12px;">드래그하여 사격</strong>
            </button>
          </div>
        </div>

        <!-- WEAPON SLOTS & REACTIONS BAR -->
        <div class="hud-bottom-bar">
          <div id="hud-weapon-bar" class="weapon-bar" role="group" aria-label="전용 무기 슬롯"></div>
          <div class="stamp-bar" role="group" aria-label="스탬프 리액션 및 사운드">
            ${['🔥', '😱', '👍', '🎯', '🌊']
              .map(
                (st) =>
                  `<button type="button" class="stamp-btn" data-stamp="${st}" title="리액션 보내기">${st}</button>`
              )
              .join('')}
            <button id="hud-sound-btn" class="stamp-btn" type="button" title="효과음 켜기/끄기">🔊</button>
          </div>
        </div>
      </footer>
    `;

    this.updateQaProgressCount();

    // Top bar bindings
    this.hudRoot.querySelector('#hud-back-btn')?.addEventListener('click', () => {
      this.callbacks.onBackToHangar();
    });
    this.hudRoot.querySelector('#hud-zoom-in-btn')?.addEventListener('click', () => {
      this.callbacks.onZoomIn();
    });
    this.hudRoot.querySelector('#hud-zoom-out-btn')?.addEventListener('click', () => {
      this.callbacks.onZoomOut();
    });
    this.hudRoot.querySelector('#hud-my-tank-btn')?.addEventListener('click', () => {
      this.callbacks.onFocusMyTank();
    });
    this.hudRoot.querySelector('#hud-overview-btn')?.addEventListener('click', () => {
      this.callbacks.onOverviewMap();
    });
    this.hudRoot.querySelector('#hud-share-btn')?.addEventListener('click', () => {
      this.callbacks.onOpenShare();
    });
    this.hudRoot.querySelector('#hud-terrain-btn')?.addEventListener('click', () => {
      if (this.playMode !== 'test') return;
      this.callbacks.onCycleTerrain();
    });
    this.hudRoot.querySelector('#hud-weather-btn')?.addEventListener('click', () => {
      if (this.playMode !== 'test') return;
      this.callbacks.onCycleWeather();
    });
    this.hudRoot.querySelector('#hud-qa-btn')?.addEventListener('click', () => {
      if (this.playMode !== 'test') return;
      this.setQaDrawerOpen(!this.qaDrawerOpen);
    });
    this.hudRoot.querySelector('#qa-close-btn')?.addEventListener('click', () => {
      this.setQaDrawerOpen(false);
    });

    // QA Sandbox quick actions (only usable in Test mode)
    this.hudRoot.querySelector('#qa-freefire-btn')?.addEventListener('click', () => {
      if (this.playMode !== 'test') return;
      const active = this.callbacks.onToggleFreeFireMode();
      this.setFreeFireState(active);
    });
    this.hudRoot.querySelector('#qa-refill-btn')?.addEventListener('click', () => {
      if (this.playMode !== 'test') return;
      this.callbacks.onRefillAmmoAndHp();
    });
    this.hudRoot.querySelector('#hud-dropin-btn')?.addEventListener('click', () => {
      if (this.playMode !== 'test') return;
      this.callbacks.onTriggerNearbyJoin();
    });

    this.hudRoot.querySelectorAll<HTMLButtonElement>('[data-qa-tank]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (this.playMode !== 'test') return;
        this.callbacks.onHotSwapPlayerTank(btn.dataset.qaTank as TankId);
      });
    });

    this.hudRoot.querySelectorAll<HTMLButtonElement>('[data-qa-terrain]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (this.playMode !== 'test') return;
        this.callbacks.onSelectTerrainConcept(btn.dataset.qaTerrain as TerrainConceptId);
      });
    });

    this.hudRoot.querySelectorAll<HTMLButtonElement>('[data-qa-weather]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (this.playMode !== 'test') return;
        this.callbacks.onSetWeather(btn.dataset.qaWeather as WeatherType);
      });
    });

    this.hudRoot.querySelectorAll<HTMLInputElement>('[data-qa-check]').forEach((chk) => {
      chk.addEventListener('change', () => {
        const id = chk.dataset.qaCheck!;
        if (chk.checked) {
          this.checkedQaIds.add(id);
        } else {
          this.checkedQaIds.delete(id);
        }
        const card = this.hudRoot.querySelector(`[data-qa-card="${id}"]`);
        card?.classList.toggle('checked', chk.checked);
        localStorage.setItem('pt3d_qa_checked', JSON.stringify(Array.from(this.checkedQaIds)));
        this.updateQaProgressCount();
      });
    });

    this.hudRoot.querySelector('#qa-reset-checks-btn')?.addEventListener('click', () => {
      this.checkedQaIds.clear();
      localStorage.removeItem('pt3d_qa_checked');
      this.hudRoot.querySelectorAll<HTMLInputElement>('[data-qa-check]').forEach((chk) => {
        chk.checked = false;
      });
      this.hudRoot.querySelectorAll<HTMLElement>('[data-qa-card]').forEach((card) => {
        card.classList.remove('checked');
      });
      this.updateQaProgressCount();
    });

    // Mid-air action trigger button
    this.hudRoot.querySelector('#tel-action-btn')?.addEventListener('click', () => {
      this.callbacks.onTriggerMidAirAction();
    });

    this.hudRoot.querySelector('#hud-sound-btn')?.addEventListener('click', (e) => {
      const muted = this.callbacks.onToggleSound();
      (e.currentTarget as HTMLButtonElement).textContent = muted ? '🔇' : '🔊';
    });

    this.hudRoot.querySelectorAll<HTMLButtonElement>('[data-stamp]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const st = btn.dataset.stamp;
        if (st) this.callbacks.onSendStamp(st);
      });
    });

    this.edgeIndicatorBtn.addEventListener('click', () => {
      this.callbacks.onOverviewMap();
    });

    window.addEventListener('keydown', (e) => {
      if (this.hudRoot.classList.contains('hidden')) return;
      if (e.key === '1') this.callbacks.onSelectWeaponSlot(0);
      if (e.key === '2') this.callbacks.onSelectWeaponSlot(1);
      if (e.key === '3') this.callbacks.onSelectWeaponSlot(2);
    });
  }

  private updateQaProgressCount(): void {
    const el = this.hudRoot.querySelector('#qa-progress-count');
    if (el) el.textContent = String(this.checkedQaIds.size);
  }

  public initWorldTankTags(tanks: [BattleTankEntity, BattleTankEntity]): void {
    this.worldLabelsLayer.innerHTML = '';
    tanks.forEach((t, idx) => {
      const el = document.createElement('div');
      el.className = 'world-tank-tag';
      el.innerHTML = `
        <span class="world-tag-name" id="wtag-name-${idx}">${t.name}</span>
        <div class="world-hp-mini">
          <div class="world-hp-fill ${idx === 1 ? 'enemy' : ''}" id="wtag-hp-${idx}" style="width:100%"></div>
        </div>
      `;
      this.worldLabelsLayer.appendChild(el);
      this.tankTagEls[idx as 0 | 1] = el;
    });
  }

  public updateFiringTelemetry(state: FiringTelemetryState): void {
    const angleEl = this.hudRoot.querySelector('#tel-angle-val') as HTMLElement | null;
    const prevAngleEl = this.hudRoot.querySelector('#tel-prev-angle') as HTMLElement | null;
    const powerEl = this.hudRoot.querySelector('#tel-power-val') as HTMLElement | null;
    const prevPowerEl = this.hudRoot.querySelector('#tel-prev-power') as HTMLElement | null;
    const fillEl = this.hudRoot.querySelector('#tel-power-fill') as HTMLElement | null;
    const markerEl = this.hudRoot.querySelector('#tel-prev-marker') as HTMLElement | null;
    const distEl = this.hudRoot.querySelector('#tel-dist-val') as HTMLElement | null;
    const windNoteEl = this.hudRoot.querySelector('#tel-wind-note') as HTMLElement | null;
    const actionBtn = this.hudRoot.querySelector('#tel-action-btn') as HTMLButtonElement | null;
    const actionText = this.hudRoot.querySelector('#tel-action-text') as HTMLElement | null;

    if (!angleEl || !powerEl || !fillEl) return;

    const dirArrow = state.facing === 1 ? '↗' : '↖';
    angleEl.textContent = `${state.liveAngleDeg}° ${dirArrow}`;
    if (prevAngleEl) {
      prevAngleEl.textContent =
        state.prevAngleDeg !== null ? `이전 ${state.prevAngleDeg}°` : '이전 --°';
    }

    const displayPower = state.isAiming
      ? state.livePowerPct
      : state.prevPowerPct !== null
      ? state.prevPowerPct
      : 0;
    powerEl.textContent = state.isAiming
      ? `${state.livePowerPct}%`
      : state.prevPowerPct !== null
      ? `${state.prevPowerPct}%`
      : '대기';
    powerEl.style.color = state.isAiming ? 'var(--accent-amber)' : 'var(--text-primary)';

    if (prevPowerEl) {
      prevPowerEl.textContent =
        state.prevPowerPct !== null ? `이전 ${state.prevPowerPct}%` : '첫 사격';
    }

    fillEl.style.width = `${displayPower}%`;
    fillEl.classList.toggle('live-aim', state.isAiming);

    if (markerEl) {
      if (state.prevPowerPct !== null) {
        markerEl.classList.remove('hidden');
        markerEl.style.left = `${state.prevPowerPct}%`;
      } else {
        markerEl.classList.add('hidden');
      }
    }

    if (distEl) distEl.textContent = `적 거리 ${state.distanceMeters}m`;
    if (windNoteEl) windNoteEl.textContent = state.windNote;

    if (actionBtn && actionText) {
      if (state.canTriggerMidAirAction && state.midAirActionLabel) {
        actionBtn.disabled = false;
        actionBtn.classList.add('ready-pulse');
        actionText.textContent = `⚡ ${state.midAirActionLabel} [SPACE]`;
      } else {
        actionBtn.disabled = true;
        actionBtn.classList.remove('ready-pulse');
        actionText.textContent = state.conceptActionText;
      }
    }
  }

  public syncState(
    tanks: [BattleTankEntity, BattleTankEntity],
    activeTurnIdx: 0 | 1,
    turnTimeLeft: number,
    phaseLabel: string,
    terrainConcept: TerrainConceptSpec,
    weatherMeta: WeatherMeta,
    windLevel: number,
    zoomPercent: number,
    dropInJoined: boolean
  ): void {
    const timerEl = this.hudRoot.querySelector('#hud-timer-num') as HTMLElement;
    if (this.freeFireActive && this.playMode === 'test') {
      timerEl.textContent = '∞';
      timerEl.classList.remove('urgent');
    } else {
      const sec = Math.max(0, Math.ceil(turnTimeLeft));
      timerEl.textContent = String(sec);
      timerEl.classList.toggle('urgent', sec <= 4 && phaseLabel === 'AIM');
    }

    const activeTank = tanks[activeTurnIdx];
    const titleEl = this.hudRoot.querySelector('#hud-turn-title') as HTMLElement;
    const subEl = this.hudRoot.querySelector('#hud-turn-sub') as HTMLElement;

    if (phaseLabel === 'KILLCAM') {
      titleEl.textContent = '🎥 킬캠 리플레이';
      subEl.textContent = '결정타 포격 재생 중';
    } else if (activeTurnIdx === 0) {
      titleEl.textContent =
        this.freeFireActive && this.playMode === 'test'
          ? `🎯 자유 사격 (${activeTank.spec.name})`
          : `내 턴 (${activeTank.spec.name})`;
      subEl.textContent =
        phaseLabel === 'AIM' ? '드래그 조준 · 황금점선=이전50%' : '포탄 비행 중 (줌 유지)';
    } else {
      titleEl.textContent = `${activeTank.name} 턴`;
      subEl.textContent =
        activeTank.isAI && !activeTank.isNearbyHuman ? '탄도 계산 중...' : '포격 진행 중...';
    }

    // Terrain, Weather & Zoom Percent
    (this.hudRoot.querySelector('#hud-terrain-icon') as HTMLElement).textContent =
      terrainConcept.icon;
    (this.hudRoot.querySelector('#hud-terrain-name') as HTMLElement).textContent =
      terrainConcept.name;

    (this.hudRoot.querySelector('#hud-weather-icon') as HTMLElement).textContent = weatherMeta.icon;
    (this.hudRoot.querySelector('#hud-weather-name') as HTMLElement).textContent = weatherMeta.name;

    const zoomPctEl = this.hudRoot.querySelector('#hud-zoom-pct');
    if (zoomPctEl) zoomPctEl.textContent = `${zoomPercent}%`;

    const absWind = Math.abs(windLevel);
    const arrow = windLevel >= 0 ? '▶'.repeat(absWind || 1) : '◀'.repeat(absWind || 1);
    const windText = this.hudRoot.querySelector('#hud-wind-text') as HTMLElement;
    windText.textContent = `${arrow} ${absWind}단계`;
    windText.style.color = absWind >= 3 ? 'var(--accent-amber)' : 'var(--accent-cyan)';

    const barsEl = this.hudRoot.querySelector('#hud-wind-bars') as HTMLElement;
    barsEl.innerHTML = [1, 2, 3]
      .map(
        (lvl) =>
          `<span class="wind-seg ${lvl <= absWind ? (absWind >= 3 ? 'on strong' : 'on') : ''}"></span>`
      )
      .join('');

    if (this.playMode === 'test') {
      this.hudRoot.querySelectorAll<HTMLButtonElement>('[data-qa-tank]').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.qaTank === tanks[0].spec.id);
      });
      this.hudRoot.querySelectorAll<HTMLButtonElement>('[data-qa-terrain]').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.qaTerrain === terrainConcept.id);
      });
      this.hudRoot.querySelectorAll<HTMLButtonElement>('[data-qa-weather]').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.qaWeather === weatherMeta.id);
      });

      const dropBtn = this.hudRoot.querySelector('#hud-dropin-btn') as HTMLButtonElement | null;
      if (dropBtn) {
        dropBtn.textContent = dropInJoined ? '📡 주변 유저 합류중' : '📡 주변 유저 합류';
        dropBtn.classList.toggle('active', dropInJoined);
      }
    }

    // Compact Left & Right Combatant Cards inside Top Bar
    this.renderCompactCombatantCard(
      this.hudRoot.querySelector('#hud-p1-card') as HTMLElement,
      tanks[0],
      0,
      activeTurnIdx === 0,
      weatherMeta
    );
    this.renderCompactCombatantCard(
      this.hudRoot.querySelector('#hud-p2-card') as HTMLElement,
      tanks[1],
      1,
      activeTurnIdx === 1,
      weatherMeta
    );

    const weaponSubject = !activeTank.isAI ? activeTank : tanks[0];
    this.renderWeaponBar(weaponSubject, weatherMeta);
  }

  private renderCompactCombatantCard(
    el: HTMLElement | null,
    t: BattleTankEntity,
    idx: 0 | 1,
    isTurn: boolean,
    weatherMeta: WeatherMeta
  ): void {
    if (!el) return;
    const pct = Math.max(0, Math.round((t.hp / t.maxHp) * 100));
    const badgeType = idx === 0 ? '' : t.isNearbyHuman ? 'nearby' : t.isAI ? 'ai' : 'nearby';
    const badgeLabel =
      idx === 0 ? 'ME' : t.isNearbyHuman ? '📡 주변' : t.isAI ? '🤖 AI' : '👥 2P';

    const debuffs: string[] = [];
    if (t.frozenTurns > 0) debuffs.push(`<span class="debuff-chip">❄️빙결</span>`);
    if (t.empTurns > 0) debuffs.push(`<span class="debuff-chip emp">⚡EMP</span>`);
    if (t.spec.id === 'volt_tesla' && weatherMeta.teslaSynergy) {
      debuffs.push(`<span class="debuff-chip emp">⚡1.3x</span>`);
    }

    el.classList.toggle('active-turn', isTurn);
    el.innerHTML = `
      <div class="combatant-top">
        <span class="combatant-name-trunc">${t.name} · <strong>${t.spec.name}</strong></span>
        <span class="player-badge-tag ${badgeType}">${badgeLabel}</span>
      </div>
      <div class="combatant-bar-line">
        <div class="hp-bar-outer" style="flex:1;">
          <div class="hp-bar-inner ${idx === 1 ? 'enemy' : ''}" style="width:${pct}%"></div>
        </div>
        <span class="combatant-hp-num">${debuffs.join('')} ${t.hp}</span>
      </div>
    `;
  }

  private renderWeaponBar(tank: BattleTankEntity, weatherMeta: WeatherMeta): void {
    const bar = this.hudRoot.querySelector('#hud-weapon-bar') as HTMLElement;
    bar.innerHTML = tank.spec.weapons
      .map((w, idx) => {
        const slot = idx as 0 | 1 | 2;
        const ammo = tank.ammo[slot];
        const isSealed = slot > 0 && tank.empTurns > 0;
        const outOfAmmo = ammo === 0;
        const disabled = isSealed || outOfAmmo;
        const isSelected = tank.selectedSlot === slot;

        const ammoText = isSealed ? '⚡EMP봉인' : ammo < 0 ? '∞ 무제한' : `${ammo}발`;
        const synergyNote =
          w.behavior === 'thunder_synergy' && weatherMeta.teslaSynergy
            ? '⚡시너지 1.3x!'
            : w.actionLabel
            ? `⚡${w.shortTag}`
            : w.shortTag;

        return `
          <button
            type="button"
            id="weapon-slot-btn-${slot + 1}"
            class="weapon-btn ${isSelected ? 'selected' : ''} ${isSealed ? 'sealed' : ''}"
            data-wslot="${slot}"
            ${disabled ? 'disabled' : ''}
          >
            <div class="weapon-btn-top">
              <span class="weapon-key-num">SLOT ${slot + 1}</span>
              <span class="weapon-ammo-pill">${ammoText}</span>
            </div>
            <span class="weapon-btn-title">${w.name}</span>
            <span class="weapon-btn-sub">${synergyNote}</span>
          </button>
        `;
      })
      .join('');

    bar.querySelectorAll<HTMLButtonElement>('[data-wslot]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const slot = Number(btn.dataset.wslot) as 0 | 1 | 2;
        this.callbacks.onSelectWeaponSlot(slot);
      });
    });
  }

  public updateScreenProjections(
    tanks: [BattleTankEntity, BattleTankEntity],
    activeIdx: 0 | 1,
    cameraCtrl: CameraController
  ): void {
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    tanks.forEach((t, idx) => {
      const el = this.tankTagEls[idx as 0 | 1];
      if (!el) return;
      if (!t.alive) {
        el.style.display = 'none';
        return;
      }
      const proj = cameraCtrl.projectToScreen(new THREE.Vector3(t.x, t.y + 2.75, 0), vw, vh);
      if (!proj.inView) {
        el.style.display = 'none';
      } else {
        el.style.display = 'flex';
        el.style.left = `${proj.x}px`;
        el.style.top = `${proj.y}px`;
        const nameSpan = el.querySelector(`#wtag-name-${idx}`);
        if (nameSpan) nameSpan.textContent = `${t.spec.name}`;
        const hpFill = el.querySelector(`#wtag-hp-${idx}`) as HTMLElement | null;
        if (hpFill) hpFill.style.width = `${Math.max(0, (t.hp / t.maxHp) * 100)}%`;
      }
    });

    const myTank = tanks[activeIdx];
    const enemyTank = tanks[activeIdx === 0 ? 1 : 0];
    if (!enemyTank.alive) {
      this.edgeIndicatorBtn.classList.add('hidden');
      return;
    }

    const enemyProj = cameraCtrl.projectToScreen(
      new THREE.Vector3(enemyTank.x, enemyTank.y + 1.2, 0),
      vw,
      vh
    );

    if (enemyProj.inView) {
      this.edgeIndicatorBtn.classList.add('hidden');
    } else {
      this.edgeIndicatorBtn.classList.remove('hidden');
      const distMeters = Math.round(Math.abs(enemyTank.x - myTank.x) * 5.2);
      const isRight = enemyTank.x >= myTank.x;
      const clampedY = Math.max(110, Math.min(vh - 165, enemyProj.y));

      this.edgeIndicatorBtn.style.top = `${clampedY}px`;
      if (isRight) {
        this.edgeIndicatorBtn.style.right = '14px';
        this.edgeIndicatorBtn.style.left = 'auto';
        this.edgeIndicatorText.textContent = `적 탱크 ▶ ${distMeters}m`;
      } else {
        this.edgeIndicatorBtn.style.left = '14px';
        this.edgeIndicatorBtn.style.right = 'auto';
        this.edgeIndicatorText.textContent = `◀ ${distMeters}m 적 탱크`;
      }
    }
  }

  public spawnFloatingWorldText(
    worldPos: THREE.Vector3,
    text: string,
    color: string,
    cameraCtrl: CameraController
  ): void {
    const proj = cameraCtrl.projectToScreen(worldPos, window.innerWidth, window.innerHeight);
    const el = document.createElement('div');
    el.className = 'floating-combat-text';
    el.textContent = text;
    el.style.color = color;
    el.style.left = `${Math.max(48, Math.min(window.innerWidth - 48, proj.x))}px`;
    el.style.top = `${Math.max(70, Math.min(window.innerHeight - 130, proj.y))}px`;
    this.worldLabelsLayer.appendChild(el);
    setTimeout(() => el.remove(), 1280);
  }

  public showToast(message: string, isBungee: boolean = false): void {
    const toast = document.createElement('div');
    toast.className = `game-toast ${isBungee ? 'bungee' : ''}`;
    toast.textContent = message;
    this.toastContainer.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transition = 'opacity 0.25s ease';
      setTimeout(() => toast.remove(), 260);
    }, 2600);
  }

  public showResultModal(summary: MatchSummaryData): void {
    this.doubleClaimed = false;
    this.resultModal.classList.remove('hidden');

    const totalEarned = summary.baseCoins + summary.bungeeBonusCoins;
    const headline = summary.bungeeFinish
      ? summary.playerWon
        ? '🌊 번지(낙사) 한 방 역전승!'
        : '🌊 번지(낙사) 패배!'
      : summary.playerWon
      ? '🏆 전투 승리 (VICTORY)!'
      : '💥 전투 종료 (DEFEAT)';

    this.resultModal.innerHTML = `
      <div class="overlay-shell" style="max-width:680px;">
        <header class="overlay-header">
          <div class="modal-header-bar">
            <div>
              <div class="brand-kicker">BATTLE REPORT &amp; 15s KILLCAM HIGHLIGHT</div>
              <h2 style="margin:2px 0 0;font-size:19px;font-weight:900;">전투 결과 리포트</h2>
            </div>
          </div>
        </header>

        <div class="overlay-scroll">
          <div class="result-hero-banner">
            <span class="result-kicker">${summary.winnerName} 최종 승리</span>
            <h3 class="result-headline ${summary.playerWon ? 'win' : 'lose'}">${headline}</h3>
            <p style="margin:0;font-size:13px;color:var(--text-secondary);">
              결정타 무기: <strong style="color:var(--text-primary);">${summary.finishWeaponName}</strong>
              ${summary.bungeeFinish ? ' · 지형 붕괴 낙사 달성!' : ''}
            </p>
          </div>

          <div class="killcam-summary-grid">
            <div class="metric-tile">
              <span class="metric-tile-label">진행 턴 수</span>
              <span class="metric-tile-value">${summary.turnsPlayed} TURN</span>
            </div>
            <div class="metric-tile">
              <span class="metric-tile-label">누적 포격 피해량</span>
              <span class="metric-tile-value">${summary.totalPlayerDamage} DMG</span>
            </div>
            <div class="metric-tile">
              <span class="metric-tile-label">기본 전투 보상</span>
              <span class="metric-tile-value" style="color:var(--accent-amber);">+${summary.baseCoins} 🪙</span>
            </div>
            <div class="metric-tile">
              <span class="metric-tile-label">번지 KO 보너스</span>
              <span class="metric-tile-value" style="color:var(--accent-cyan);">+${summary.bungeeBonusCoins} 🪙</span>
            </div>
          </div>

          <div class="action-row-wrap">
            ${
              summary.hasKillcam
                ? `<button id="res-replay-killcam-btn" class="secondary-action-btn" type="button">
                    🎥 피니시 킬캠 리플레이 재생
                  </button>`
                : ''
            }
            <button id="res-double-coin-btn" class="secondary-action-btn" type="button" style="border-color:var(--border-amber);color:var(--accent-amber);">
              🎬 코인 2배 보너스 받기 (+${totalEarned} 🪙)
            </button>
            <button id="res-share-clip-btn" class="secondary-action-btn share-highlight-btn" type="button">
              📤 친구에게 게임 &amp; 하이라이트 공유
            </button>
          </div>
        </div>

        <footer class="overlay-footer">
          <div class="hangar-footer-inner">
            <button id="res-hangar-btn" class="secondary-action-btn" type="button">
              격납고에서 전차·모드 변경
            </button>
            <button id="res-rematch-btn" class="primary-deploy-btn" type="button">
              <span>같은 설정으로 1탭 즉시 재출격</span>
              <span>▶</span>
            </button>
          </div>
        </footer>
      </div>
    `;

    this.resultModal.querySelector('#res-replay-killcam-btn')?.addEventListener('click', () => {
      this.closeResultModal();
      this.callbacks.onReplayKillcam();
    });

    const doubleBtn = this.resultModal.querySelector('#res-double-coin-btn') as HTMLButtonElement | null;
    doubleBtn?.addEventListener('click', () => {
      if (this.doubleClaimed) return;
      this.doubleClaimed = true;
      doubleBtn.disabled = true;
      doubleBtn.textContent = `✓ 코인 2배 지급 완료 (+${totalEarned} 🪙)`;
      this.callbacks.onClaimDoubleCoins(totalEarned);
    });

    this.resultModal.querySelector('#res-share-clip-btn')?.addEventListener('click', () => {
      const highlightText = `${summary.winnerName}님의 [${summary.finishWeaponName}] ${
        summary.bungeeFinish ? '번지 KO 역전승' : '격파'
      } 하이라이트 달성!`;
      this.callbacks.onOpenShare(highlightText);
    });

    this.resultModal.querySelector('#res-hangar-btn')?.addEventListener('click', () => {
      this.closeResultModal();
      this.callbacks.onBackToHangar();
    });

    this.resultModal.querySelector('#res-rematch-btn')?.addEventListener('click', () => {
      this.closeResultModal();
      this.callbacks.onRematchImmediate();
    });
  }
}
