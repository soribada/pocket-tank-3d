import {
  CAMO_SKINS,
  TANK_SPECS,
  TERRAIN_CONCEPTS,
  TRAIL_OPTIONS,
  TankId,
  TerrainConceptId,
  TrailOption,
  getTankSpecById,
} from '../entities/TankSpecs';
import { TankStudioThumbnailGenerator } from '../entities/TankModelBuilder';
import { WEATHER_META, WEATHER_ORDER, WeatherType } from '../world/WeatherSystem';
import { ShareContextInfo } from './ShareModal';
import { PlayMode, TankDetailModal } from './TankDetailModal';

export type MatchMode = 'solo_dropin' | 'local_2p';
export type { PlayMode };

export interface HangarDeployConfig {
  playerTankId: TankId;
  terrainConcept: TerrainConceptId | 'random';
  mode: MatchMode;
  playMode: PlayMode;
  skinId: string;
  trailId: TrailOption['id'];
  testInitialWeather: WeatherType;
  testFreeFire: boolean;
}

export class HangarUI {
  private container: HTMLElement;
  private leagueModalEl: HTMLElement;
  private detailModal: TankDetailModal;
  private thumbGenerator = new TankStudioThumbnailGenerator();

  private selectedTankId: TankId;
  private selectedTerrain: TerrainConceptId | 'random' = 'emerald_highlands';
  private matchMode: MatchMode = 'solo_dropin';
  private playMode: PlayMode = 'real';
  private testInitialWeather: WeatherType = 'clear';
  private testFreeFire = false;

  private selectedSkinId = 'default';
  private selectedTrailId: TrailOption['id'] = 'standard';
  private coins: number;
  private roomCode = '4829';

  private onDeployCallback: (cfg: HangarDeployConfig) => void;
  private onOpenShareCallback: (ctx: ShareContextInfo) => void;

  constructor(
    container: HTMLElement,
    detailContainer: HTMLElement,
    leagueModalEl: HTMLElement,
    onDeploy: (cfg: HangarDeployConfig) => void,
    onOpenShare: (ctx: ShareContextInfo) => void
  ) {
    this.container = container;
    this.leagueModalEl = leagueModalEl;
    this.onDeployCallback = onDeploy;
    this.onOpenShareCallback = onOpenShare;

    const savedTank = localStorage.getItem('pt3d_last_tank') as TankId | null;
    this.selectedTankId =
      savedTank && TANK_SPECS.some((t) => t.id === savedTank) ? savedTank : 'titan_k9';

    // URL query param (?mode=real or ?mode=test) takes precedence so shared links always open in Real mode!
    const params = new URLSearchParams(window.location.search);
    const urlMode = params.get('mode');
    const urlRoom = params.get('room');
    if (urlRoom && /^\d{4}$/.test(urlRoom)) {
      this.roomCode = urlRoom;
    }

    if (urlMode === 'test' || urlMode === 'real') {
      this.playMode = urlMode;
    } else {
      const savedMode = localStorage.getItem('pt3d_play_mode');
      this.playMode = savedMode === 'test' ? 'test' : 'real';
    }

    const savedCoins = Number(localStorage.getItem('pt3d_coins') ?? '650');
    this.coins = Number.isFinite(savedCoins) ? savedCoins : 650;

    this.detailModal = new TankDetailModal(detailContainer, {
      onSelectOnly: (tankId, chosenMode) => {
        this.setPlayMode(chosenMode, false);
        this.selectTank(tankId);
      },
      onSelectAndDeploy: (tankId, chosenMode) => {
        this.setPlayMode(chosenMode, false);
        this.selectedTankId = tankId;
        localStorage.setItem('pt3d_last_tank', tankId);
        this.deployNow();
      },
    });
  }

  public getRoomCode(): string {
    return this.roomCode;
  }

  public setPlayMode(mode: PlayMode, rerender: boolean = true): void {
    this.playMode = mode;
    localStorage.setItem('pt3d_play_mode', mode);
    if (rerender) {
      this.render();
    }
  }

  public show(): void {
    this.container.classList.remove('hidden');
    this.render();
  }

  public hide(): void {
    this.container.classList.add('hidden');
  }

  public addCoins(amount: number): number {
    this.coins += amount;
    localStorage.setItem('pt3d_coins', String(this.coins));
    return this.coins;
  }

  public getCoins(): number {
    return this.coins;
  }

  public getCurrentConfig(): HangarDeployConfig {
    return {
      playerTankId: this.selectedTankId,
      terrainConcept: this.selectedTerrain,
      mode: this.matchMode,
      playMode: this.playMode,
      skinId: this.selectedSkinId,
      trailId: this.selectedTrailId,
      testInitialWeather: this.testInitialWeather,
      testFreeFire: this.playMode === 'test' ? this.testFreeFire : false,
    };
  }

  private selectTank(tankId: TankId): void {
    this.selectedTankId = tankId;
    localStorage.setItem('pt3d_last_tank', tankId);
    this.render();
  }

  private deployNow(): void {
    localStorage.setItem('pt3d_last_tank', this.selectedTankId);
    localStorage.setItem('pt3d_play_mode', this.playMode);
    this.hide();
    this.onDeployCallback(this.getCurrentConfig());
  }

  public render(): void {
    const thumbs = this.thumbGenerator.generateAll(this.selectedSkinId);
    const activeSpec = getTankSpecById(this.selectedTankId);
    const isTest = this.playMode === 'test';

    const cardsHtml = TANK_SPECS.map((tank) => {
      const isSelected = tank.id === this.selectedTankId;
      const thumbUrl = thumbs.get(tank.id) ?? '';

      return `
        <article
          class="tank-card ${isSelected ? 'selected' : ''} ${isSelected && isTest ? 'selected-test' : ''}"
          data-tank-card="${tank.id}"
          id="hangar-card-${tank.id}"
        >
          <div class="tank-thumb-stage">
            <span class="tank-class-tag">${tank.code} · ${tank.classTitle}</span>
            ${
              isSelected
                ? `<span class="tank-selected-badge ${isTest ? 'test-badge' : ''}">${
                    isTest ? '🧪 테스트 대기' : '출격 대기'
                  }</span>`
                : ''
            }
            <img class="tank-thumb-img" src="${thumbUrl}" alt="${tank.name} 3D 전차 썸네일" />
            <button
              type="button"
              class="tank-detail-trigger"
              data-open-detail="${tank.id}"
            >
              360° 상세 · 모드 선택
            </button>
          </div>

          <div class="tank-card-body">
            <div class="tank-title-row">
              <h3 class="tank-name">${tank.index}. ${tank.name}</h3>
              <span class="tank-code">${tank.maxHp} HP</span>
            </div>
            <p class="tank-summary">${tank.concept}</p>

            <div class="stat-bars-compact">
              <div class="stat-row">
                <div class="stat-label-line"><span>화력</span><strong>${tank.stats.firepower}</strong></div>
                <div class="stat-track"><div class="stat-fill crimson" style="width:${tank.stats.firepower}%"></div></div>
              </div>
              <div class="stat-row">
                <div class="stat-label-line"><span>파괴</span><strong>${tank.stats.destruction}</strong></div>
                <div class="stat-track"><div class="stat-fill" style="width:${tank.stats.destruction}%"></div></div>
              </div>
              <div class="stat-row">
                <div class="stat-label-line"><span>체력</span><strong>${tank.stats.health}</strong></div>
                <div class="stat-track"><div class="stat-fill olive" style="width:${tank.stats.health}%"></div></div>
              </div>
              <div class="stat-row">
                <div class="stat-label-line"><span>정밀</span><strong>${tank.stats.precision}</strong></div>
                <div class="stat-track"><div class="stat-fill cyan" style="width:${tank.stats.precision}%"></div></div>
              </div>
            </div>

            <div class="weapon-tags-mini">
              ${tank.weapons
                .map((w) => `<span class="weapon-chip-mini">${w.slot}. ${w.name}</span>`)
                .join('')}
            </div>
          </div>
        </article>
      `;
    }).join('');

    const terrainChipsHtml = [
      { id: 'random', icon: '🎲', name: '랜덤 전장' },
      ...TERRAIN_CONCEPTS.map((c) => ({ id: c.id, icon: c.icon, name: c.name })),
    ]
      .map(
        (item) => `
        <button
          type="button"
          class="terrain-pick-chip ${this.selectedTerrain === item.id ? 'active' : ''}"
          data-terrain-pick="${item.id}"
          id="hangar-terrain-${item.id}"
        >
          <span>${item.icon}</span>
          <span>${item.name}</span>
        </button>
      `
      )
      .join('');

    const skinOptionsHtml = CAMO_SKINS.map(
      (s) => `<option value="${s.id}" ${s.id === this.selectedSkinId ? 'selected' : ''}>${s.name}</option>`
    ).join('');

    const trailOptionsHtml = TRAIL_OPTIONS.map(
      (t) => `<option value="${t.id}" ${t.id === this.selectedTrailId ? 'selected' : ''}>${t.name}</option>`
    ).join('');

    const testWeatherChipsHtml = WEATHER_ORDER.map((w) => {
      const m = WEATHER_META[w];
      return `
        <button
          type="button"
          class="test-weather-chip ${this.testInitialWeather === w ? 'active' : ''}"
          data-test-weather="${w}"
        >
          ${m.icon} ${m.name}
        </button>
      `;
    }).join('');

    const testConfigBarHtml = isTest
      ? `
        <div id="hangar-test-config-bar" class="hangar-test-config-bar" role="region" aria-label="QA 테스트 전용 설정">
          <div class="test-bar-left">
            <span class="test-mode-pill-badge">🧪 QA 테스트 전용 UI 활성</span>
            <span class="test-bar-explain">전투 화면에 [🧪 테스트 패널] · 전차/지형/날씨 즉시 변경 · 검증 체크리스트가 표시됩니다.</span>
          </div>
          <div class="test-bar-controls">
            <button
              type="button"
              id="hangar-test-freefire-btn"
              class="test-config-toggle ${this.testFreeFire ? 'on' : ''}"
            >
              🎯 시작 시 자유 사격: ${this.testFreeFire ? 'ON (연속 내 턴)' : 'OFF (15초 교대)'}
            </button>
            <div class="test-weather-strip">
              <span style="font-size:11px;color:#8bf0b8;font-weight:700;">시작 날씨:</span>
              ${testWeatherChipsHtml}
            </div>
          </div>
        </div>
      `
      : '';

    this.container.innerHTML = `
      <div class="overlay-shell">
        <header class="overlay-header">
          <div class="hangar-topbar">
            <div class="brand-lockup">
              <div class="brand-emblem">PT</div>
              <div class="brand-titles">
                <span class="brand-kicker">POCKET TANK 3D : REAL BATTLE</span>
                <span class="brand-name">전술 3D 전차 격납고</span>
              </div>
            </div>

            <!-- EXPLICIT REAL USER UI vs QA TEST UI ENVIRONMENT SWITCH -->
            <div class="hangar-env-switch-wrap" role="group" aria-label="실제 유저 화면 또는 테스트 모드 선택">
              <button
                type="button"
                id="play-mode-real-btn"
                class="env-mode-btn ${!isTest ? 'active-real' : ''}"
              >
                <span>🎮 실전 유저 모드</span>
                <small>실제 플레이 화면</small>
              </button>
              <button
                type="button"
                id="play-mode-test-btn"
                class="env-mode-btn ${isTest ? 'active-test' : ''}"
              >
                <span>🧪 QA 테스트 모드</span>
                <small>검증·샌드박스 UI</small>
              </button>
            </div>

            <div class="hangar-meta-actions">
              <div class="resource-chip" title="보유 전투 코인">
                <span>🪙</span>
                <span id="hangar-coin-count">${this.coins.toLocaleString()}</span>
              </div>
              <button id="open-league-btn" class="ghost-pill-btn" type="button">
                <span>👑</span>
                <span>미니 리그</span>
              </button>
              <button id="open-share-btn" class="ghost-pill-btn share-highlight-btn" type="button">
                <span>📤</span>
                <span>친구에게 공유</span>
              </button>
            </div>
          </div>

          <div class="hangar-subbar">
            <div class="mode-switch-group" role="group" aria-label="전투 매칭 방식 선택">
              <button
                type="button"
                id="mode-solo-btn"
                class="mode-switch-btn ${this.matchMode === 'solo_dropin' ? 'active' : ''}"
              >
                📡 즉시 시작 (AI + 근거리 합류)
              </button>
              <button
                type="button"
                id="mode-2p-btn"
                class="mode-switch-btn ${this.matchMode === 'local_2p' ? 'active' : ''}"
              >
                👥 2인 교대 배틀
              </button>
            </div>

            <div class="cosmetic-strip">
              <label class="cosmetic-select-wrap">
                <span>위장:</span>
                <select id="skin-select" aria-label="전차 위장 스킨 선택">
                  ${skinOptionsHtml}
                </select>
              </label>
              <label class="cosmetic-select-wrap">
                <span>궤적:</span>
                <select id="trail-select" aria-label="포탄 궤적 이펙트 선택">
                  ${trailOptionsHtml}
                </select>
              </label>
            </div>
          </div>

          <div class="terrain-picker-bar" role="group" aria-label="전장 지형 컨셉 선택">
            <span class="terrain-picker-label">전장 지형:</span>
            <div class="terrain-picker-scroll">
              ${terrainChipsHtml}
            </div>
          </div>

          ${testConfigBarHtml}
        </header>

        <div class="overlay-scroll">
          <div class="tank-grid">
            ${cardsHtml}
          </div>
        </div>

        <footer class="overlay-footer">
          <div class="hangar-footer-inner">
            <div class="selected-preview-text">
              <span class="selected-preview-label">
                ${
                  isTest
                    ? '🧪 [QA 테스트 모드] 전투 중 전차·지형·날씨 실시간 전환 및 체크리스트 UI가 함께 제공됩니다'
                    : '🎮 [실전 유저 모드] 테스트 메뉴가 없는 실제 출시용 게임 화면 (턴 제한 15초 · 3턴 자동 기상 변화)'
                }
              </span>
              <span class="selected-preview-name">${activeSpec.index}. ${activeSpec.name} — ${activeSpec.weapons
                .map((w) => w.name)
                .join(' / ')}</span>
            </div>
            <button
              id="hangar-deploy-btn"
              class="primary-deploy-btn ${isTest ? 'test-mode-cta' : ''}"
              type="button"
            >
              <span>${isTest ? '🧪 테스트 모드로 출격하기' : '🎮 실전 배틀 출격하기'}</span>
              <span>▶</span>
            </button>
          </div>
        </footer>
      </div>
    `;

    this.container.querySelector('#play-mode-real-btn')?.addEventListener('click', () => {
      this.setPlayMode('real');
    });
    this.container.querySelector('#play-mode-test-btn')?.addEventListener('click', () => {
      this.setPlayMode('test');
    });

    this.container.querySelector('#hangar-test-freefire-btn')?.addEventListener('click', () => {
      this.testFreeFire = !this.testFreeFire;
      this.render();
    });

    this.container.querySelectorAll<HTMLButtonElement>('[data-test-weather]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.testInitialWeather = btn.dataset.testWeather as WeatherType;
        this.render();
      });
    });

    this.container.querySelector('#mode-solo-btn')?.addEventListener('click', () => {
      this.matchMode = 'solo_dropin';
      this.render();
    });
    this.container.querySelector('#mode-2p-btn')?.addEventListener('click', () => {
      this.matchMode = 'local_2p';
      this.render();
    });

    const skinSelect = this.container.querySelector('#skin-select') as HTMLSelectElement | null;
    skinSelect?.addEventListener('change', () => {
      this.selectedSkinId = skinSelect.value;
      this.render();
    });

    const trailSelect = this.container.querySelector('#trail-select') as HTMLSelectElement | null;
    trailSelect?.addEventListener('change', () => {
      this.selectedTrailId = trailSelect.value as TrailOption['id'];
    });

    this.container.querySelectorAll<HTMLButtonElement>('[data-terrain-pick]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.selectedTerrain = btn.dataset.terrainPick as TerrainConceptId | 'random';
        this.render();
      });
    });

    this.container.querySelectorAll<HTMLElement>('[data-tank-card]').forEach((card) => {
      card.addEventListener('click', () => {
        const tankId = card.dataset.tankCard as TankId;
        this.selectedTankId = tankId;
        localStorage.setItem('pt3d_last_tank', tankId);
        this.render();
        this.detailModal.open(tankId, this.selectedSkinId, this.playMode);
      });
    });

    this.container.querySelector('#open-league-btn')?.addEventListener('click', () => {
      this.openLeagueModal();
    });

    this.container.querySelector('#open-share-btn')?.addEventListener('click', () => {
      this.onOpenShareCallback({
        roomCode: this.roomCode,
        selectedTankName: activeSpec.name,
      });
    });

    this.container.querySelector('#hangar-deploy-btn')?.addEventListener('click', () => {
      this.deployNow();
    });
  }

  private openLeagueModal(): void {
    this.leagueModalEl.classList.remove('hidden');
    this.leagueModalEl.innerHTML = `
      <div class="overlay-shell" style="max-width:620px;">
        <header class="overlay-header">
          <div class="modal-header-bar">
            <div>
              <div class="brand-kicker">MINI LEAGUE · 4-DIGIT ROOM</div>
              <h2 style="margin:2px 0 0;font-size:19px;font-weight:900;">우리 반 · 가족 미니 리그</h2>
            </div>
            <button id="close-league-btn" class="modal-close-btn" type="button">✕</button>
          </div>
        </header>
        <div class="overlay-scroll">
          <div class="league-code-box">
            <div>
              <div style="font-size:12px;color:var(--text-secondary);">현재 활성 리그 4자리 방 코드 (최대 8명)</div>
              <div class="room-digits">#${this.roomCode}</div>
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              <button id="regen-code-btn" class="ghost-pill-btn" type="button">🔄 새 방 코드</button>
              <button id="share-room-btn" class="ghost-pill-btn share-highlight-btn" type="button">📤 이 방 코드로 초대</button>
            </div>
          </div>
          <p style="margin:0 0 12px;font-size:12.5px;color:var(--text-secondary);">
            실명·지도 위치 노출 없이 안전한 랜덤 닉네임으로 우리 반 친구나 가족과 주간 번지 랭킹을 겨룹니다.
          </p>
          <div class="league-list">
            <div class="league-row">
              <span>👑 1위 · <strong>강철두더지</strong> (골리앗 시즈)</span>
              <span style="font-family:var(--font-mono);color:var(--accent-amber);">14승 · 번지 8회</span>
            </div>
            <div class="league-row me">
              <span>🥈 2위 · <strong>나 (지휘관)</strong> (${getTankSpecById(this.selectedTankId).name})</span>
              <span style="font-family:var(--font-mono);color:#8bf0b8;">10승 · 번지 5회</span>
            </div>
            <div class="league-row">
              <span>🥉 3위 · <strong>용감한감자</strong> (발키리 호버)</span>
              <span style="font-family:var(--font-mono);color:var(--text-secondary);">8승 · 번지 4회</span>
            </div>
            <div class="league-row">
              <span>4위 · <strong>번개호랑이</strong> (팬텀 스텔스)</span>
              <span style="font-family:var(--font-mono);color:var(--text-secondary);">6승 · 번지 2회</span>
            </div>
          </div>
        </div>
        <footer class="overlay-footer">
          <button id="league-ok-btn" class="primary-deploy-btn" style="width:100%;" type="button">
            확인 및 격납고로 돌아가기
          </button>
        </footer>
      </div>
    `;

    const close = () => this.leagueModalEl.classList.add('hidden');
    this.leagueModalEl.querySelector('#close-league-btn')?.addEventListener('click', close);
    this.leagueModalEl.querySelector('#league-ok-btn')?.addEventListener('click', close);
    this.leagueModalEl.querySelector('#regen-code-btn')?.addEventListener('click', () => {
      this.roomCode = String(Math.floor(1000 + Math.random() * 9000));
      this.openLeagueModal();
    });
    this.leagueModalEl.querySelector('#share-room-btn')?.addEventListener('click', () => {
      close();
      this.onOpenShareCallback({
        roomCode: this.roomCode,
        selectedTankName: getTankSpecById(this.selectedTankId).name,
      });
    });
  }
}
