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
import { TankViewer } from './TankViewer';
import { enterLandscapeFullscreen } from './fullscreen';
import { ICON } from './icons';
import { weaponIcon } from './missileThumbs';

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
  private viewer: TankViewer | null = null;
  private shownTank = '';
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
  private onToastCallback: (msg: string) => void;

  constructor(
    container: HTMLElement,
    detailContainer: HTMLElement,
    leagueModalEl: HTMLElement,
    onDeploy: (cfg: HangarDeployConfig) => void,
    onOpenShare: (ctx: ShareContextInfo) => void,
    onToast: (msg: string) => void
  ) {
    this.container = container;
    this.leagueModalEl = leagueModalEl;
    this.onDeployCallback = onDeploy;
    this.onOpenShareCallback = onOpenShare;
    this.onToastCallback = onToast;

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
    this.viewer?.stop();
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

  /** Builds the static frame once; the 3D canvas has to survive every later update. */
  private buildShell(): void {
    this.container.innerHTML = `
      <div class="hangar">
        <header class="hangar-top">
          <div class="brand-emblem" aria-hidden="true">PT</div>
          <span class="hangar-title">포켓 탱크 3D</span>
          <span id="hangar-test-badge" class="hud-test-mode-badge">TEST</span>
          <div class="hangar-top-actions">
            <span class="resource-chip" title="보유 전투 코인">🪙 <span id="hangar-coin-count"></span></span>
            <button id="open-league-btn" class="icon-btn" type="button" aria-label="미니 리그">${ICON.trophy}</button>
            <button id="open-share-btn" class="icon-btn" type="button" aria-label="친구에게 공유">${ICON.share}</button>
            <button id="hangar-landscape-btn" class="icon-btn touch-only" type="button" aria-label="가로 전체화면">${ICON.rotate}</button>
          </div>
        </header>

        <section class="hangar-stage" aria-label="선택한 전차">
          <canvas id="hangar-3d-canvas" class="hangar-canvas" aria-label="전차 3D 모델, 좌우로 끌어서 회전"></canvas>
          <div class="hangar-stage-label" id="hangar-stage-label" aria-live="polite"></div>
          <button id="hangar-prev-btn" class="stage-arrow prev" type="button" aria-label="이전 전차">${ICON.prev}</button>
          <button id="hangar-next-btn" class="stage-arrow next" type="button" aria-label="다음 전차">${ICON.next}</button>
          <button id="hangar-detail-btn" class="stage-detail" type="button">무기 상세</button>
        </section>

        <div id="hangar-strip" class="hangar-strip" role="group" aria-label="전차 목록"></div>
        <div id="hangar-info" class="hangar-info overlay-scroll"></div>

        <footer class="hangar-foot">
          <button id="hangar-settings-btn" class="setup-btn" type="button"></button>
          <button id="hangar-deploy-btn" class="primary-deploy-btn" type="button">출격</button>
        </footer>
      </div>
      <div id="hangar-sheet" class="sheet-backdrop hidden">
        <div class="sheet" role="dialog" aria-label="출격 설정">
          <header class="sheet-head">
            <h2>출격 설정</h2>
            <button id="hangar-sheet-close" class="icon-btn" type="button" aria-label="설정 닫기">${ICON.close}</button>
          </header>
          <div id="hangar-sheet-body" class="overlay-scroll sheet-body"></div>
          <footer class="sheet-foot">
            <button id="hangar-sheet-done" class="primary-deploy-btn" type="button">완료</button>
          </footer>
        </div>
      </div>
    `;
    const on = (sel: string, fn: () => void) =>
      this.container.querySelector(sel)!.addEventListener('click', fn);

    on('#open-league-btn', () => this.openLeagueModal());
    on('#open-share-btn', () =>
      this.onOpenShareCallback({
        roomCode: this.roomCode,
        selectedTankName: getTankSpecById(this.selectedTankId).name,
      })
    );
    on('#hangar-landscape-btn', () => void enterLandscapeFullscreen(this.onToastCallback));
    on('#hangar-prev-btn', () => this.stepTank(-1));
    on('#hangar-next-btn', () => this.stepTank(1));
    on('#hangar-detail-btn', () =>
      this.detailModal.open(this.selectedTankId, this.selectedSkinId, this.playMode)
    );
    on('#hangar-deploy-btn', () => this.deployNow());

    const sheet = this.container.querySelector('#hangar-sheet') as HTMLElement;
    on('#hangar-settings-btn', () => sheet.classList.remove('hidden'));
    on('#hangar-sheet-close', () => sheet.classList.add('hidden'));
    on('#hangar-sheet-done', () => sheet.classList.add('hidden'));
    sheet.addEventListener('click', (e) => {
      if (e.target === sheet) sheet.classList.add('hidden');
    });
    sheet.querySelector('#hangar-sheet-body')!.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-set]');
      if (btn) this.applySetting(btn.dataset.set!, btn.dataset.value ?? '');
    });
    this.container.querySelector('#hangar-strip')!.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-tank-card]');
      if (btn) this.selectTank(btn.dataset.tankCard as TankId);
    });

    this.viewer = new TankViewer(
      this.container.querySelector('#hangar-3d-canvas') as HTMLCanvasElement
    );
  }

  private stepTank(delta: number): void {
    const i = TANK_SPECS.findIndex((t) => t.id === this.selectedTankId);
    this.selectTank(TANK_SPECS[(i + delta + TANK_SPECS.length) % TANK_SPECS.length].id);
  }

  private applySetting(key: string, value: string): void {
    if (key === 'terrain') this.selectedTerrain = value as TerrainConceptId | 'random';
    else if (key === 'match') this.matchMode = value as MatchMode;
    else if (key === 'skin') this.selectedSkinId = value;
    else if (key === 'trail') this.selectedTrailId = value as TrailOption['id'];
    else if (key === 'mode') this.setPlayMode(value as PlayMode, false);
    else if (key === 'freefire') this.testFreeFire = !this.testFreeFire;
    else if (key === 'weather') this.testInitialWeather = value as WeatherType;
    this.render();
  }

  public render(): void {
    if (!this.viewer) this.buildShell();
    const $ = (sel: string) => this.container.querySelector(sel) as HTMLElement;
    const spec = getTankSpecById(this.selectedTankId);
    const isTest = this.playMode === 'test';

    const shown = `${this.selectedTankId}_${this.selectedSkinId}`;
    if (shown !== this.shownTank) {
      this.shownTank = shown;
      this.viewer!.setTank(this.selectedTankId, this.selectedSkinId);
    }
    if (!this.container.classList.contains('hidden')) this.viewer!.start();

    $('#hangar-coin-count').textContent = this.coins.toLocaleString();
    $('#hangar-test-badge').classList.toggle('hidden', !isTest);
    $('#hangar-stage-label').innerHTML = `
      <span class="stage-class">${spec.classTitle}</span>
      <strong class="stage-name">${spec.name}</strong>
      <span class="stage-hp">내구도 ${spec.maxHp}</span>
    `;

    const strip = $('#hangar-strip');
    if (strip.dataset.skin !== this.selectedSkinId) {
      const thumbs = this.thumbGenerator.generateAll(this.selectedSkinId);
      strip.dataset.skin = this.selectedSkinId;
      strip.innerHTML = TANK_SPECS.map(
        (t) => `
        <button type="button" class="strip-card" data-tank-card="${t.id}" id="hangar-card-${t.id}">
          <img src="${thumbs.get(t.id) ?? ''}" alt="" />
          <span>${t.name}</span>
        </button>`
      ).join('');
    }
    strip.querySelectorAll<HTMLElement>('[data-tank-card]').forEach((el) => {
      const active = el.dataset.tankCard === this.selectedTankId;
      el.classList.toggle('active', active);
      el.setAttribute('aria-pressed', String(active));
      if (active) {
        strip.scrollTo({
          left: el.offsetLeft - (strip.clientWidth - el.clientWidth) / 2,
          behavior: 'smooth',
        });
      }
    });

    const stat = (label: string, v: number, cls: string) => `
      <div class="stat-row">
        <span>${label}</span>
        <div class="stat-track"><div class="stat-fill ${cls}" style="width:${v}%"></div></div>
        <strong>${v}</strong>
      </div>`;
    $('#hangar-info').innerHTML = `
      <div class="info-stats">
        ${stat('화력', spec.stats.firepower, 'crimson')}
        ${stat('파괴', spec.stats.destruction, '')}
        ${stat('체력', spec.stats.health, 'olive')}
        ${stat('정밀', spec.stats.precision, 'cyan')}
      </div>
      <ul class="info-weapons">
        ${spec.weapons
          .map(
            (w) => `
          <li>
            <span class="info-weapon-icon">${weaponIcon(w)}</span>
            <span class="info-weapon-text"><strong>${w.name}</strong><small>${w.shortTag}</small></span>
          </li>`
          )
          .join('')}
      </ul>`;

    const terrain = TERRAIN_CONCEPTS.find((c) => c.id === this.selectedTerrain);
    $('#hangar-settings-btn').innerHTML = `
      ${ICON.settings}
      <span class="setup-text">
        <strong>${terrain ? `${terrain.icon} ${terrain.name}` : '🎲 랜덤 전장'}</strong>
        <small>${this.matchMode === 'solo_dropin' ? 'AI 대전' : '2인 교대'}${isTest ? ' · 테스트 모드' : ''}</small>
      </span>`;
    const deploy = $('#hangar-deploy-btn');
    deploy.textContent = isTest ? '테스트 출격' : '출격';
    deploy.classList.toggle('test-mode-cta', isTest);

    this.renderSheet($('#hangar-sheet-body'));
  }

  private renderSheet(body: HTMLElement): void {
    const isTest = this.playMode === 'test';
    const opt = (key: string, value: string, active: boolean, html: string) => `
      <button type="button" class="opt ${active ? 'active' : ''}" aria-pressed="${active}"
        data-set="${key}" data-value="${value}">${html}</button>`;
    const swatch = (color: string) => `<i class="swatch" style="background:${color}"></i>`;
    const spec = getTankSpecById(this.selectedTankId);

    body.innerHTML = `
      <h3>전장</h3>
      <div class="opt-grid three">
        ${opt('terrain', 'random', this.selectedTerrain === 'random', '<b>🎲</b>랜덤 전장')}
        ${TERRAIN_CONCEPTS.map((c) =>
          opt('terrain', c.id, this.selectedTerrain === c.id, `<b>${c.icon}</b>${c.name}`)
        ).join('')}
      </div>
      <h3>대전 방식</h3>
      <div class="opt-grid">
        ${opt('match', 'solo_dropin', this.matchMode === 'solo_dropin', '<b>🤖</b>AI 대전')}
        ${opt('match', 'local_2p', this.matchMode === 'local_2p', '<b>👥</b>2인 교대')}
      </div>
      <h3>위장 도색</h3>
      <div class="opt-list">
        ${CAMO_SKINS.map((k) =>
          opt(
            'skin',
            k.id,
            k.id === this.selectedSkinId,
            `${swatch(k.tintPrimary ?? spec.primaryColor)}${swatch(k.tintSecondary ?? spec.secondaryColor)}${k.name}`
          )
        ).join('')}
      </div>
      <h3>포탄 궤적 색</h3>
      <div class="opt-list">
        ${TRAIL_OPTIONS.map((t) =>
          opt('trail', t.id, t.id === this.selectedTrailId, `${swatch(t.colorHex)}${t.name}`)
        ).join('')}
      </div>
      <h3>화면 모드</h3>
      <div class="opt-grid">
        ${opt('mode', 'real', !isTest, '<b>🎮</b>실전')}
        ${opt('mode', 'test', isTest, '<b>🧪</b>QA 테스트')}
      </div>
      ${
        isTest
          ? `<h3>테스트 시작 조건</h3>
        <div class="opt-list">
          ${opt('freefire', '', this.testFreeFire, `자유 사격 ${this.testFreeFire ? '켜짐' : '꺼짐'}`)}
          ${WEATHER_ORDER.map((w) =>
            opt('weather', w, this.testInitialWeather === w, `${WEATHER_META[w].icon} ${WEATHER_META[w].name}`)
          ).join('')}
        </div>`
          : ''
      }`;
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
