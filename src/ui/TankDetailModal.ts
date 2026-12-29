import * as THREE from 'three';
import { TankId, TankSpec, getTankSpecById } from '../entities/TankSpecs';
import {
  BuiltTankRig,
  buildDetailedTank,
  buildRealisticPMREMEnvironment,
} from '../entities/TankModelBuilder';

export type PlayMode = 'real' | 'test';

export interface TankDetailCallbacks {
  onSelectOnly: (tankId: TankId, playMode: PlayMode) => void;
  onSelectAndDeploy: (tankId: TankId, playMode: PlayMode) => void;
}

export class TankDetailModal {
  private container: HTMLElement;
  private callbacks: TankDetailCallbacks;

  private renderer: THREE.WebGLRenderer | null = null;
  private envTex: THREE.Texture | null = null;
  private scene: THREE.Scene | null = null;
  private camera: THREE.PerspectiveCamera | null = null;
  private turntable: THREE.Group | null = null;
  private activeRig: BuiltTankRig | null = null;
  private animFrameId: number | null = null;
  private isOpen = false;
  private selectedPlayMode: PlayMode = 'real';

  private isDragging = false;
  private prevPointerX = 0;
  private prevPointerY = 0;
  private targetPitch = 0.12;
  private clock = new THREE.Clock();

  constructor(container: HTMLElement, callbacks: TankDetailCallbacks) {
    this.container = container;
    this.callbacks = callbacks;
  }

  public open(
    tankId: TankId,
    skinId: string = 'default',
    currentPlayMode: PlayMode = 'real'
  ): void {
    const spec = getTankSpecById(tankId);
    this.selectedPlayMode = currentPlayMode;
    this.isOpen = true;
    this.container.classList.remove('hidden');
    this.renderDOM(spec);
    this.init360Viewer(tankId, skinId);
  }

  public close(): void {
    this.isOpen = false;
    this.container.classList.add('hidden');
    this.disposeViewer();
  }

  private syncPlayModeUI(): void {
    const isTest = this.selectedPlayMode === 'test';
    const realBtn = this.container.querySelector('#detail-mode-real-btn');
    const testBtn = this.container.querySelector('#detail-mode-test-btn');
    const descEl = this.container.querySelector('#detail-mode-desc');
    const deployBtn = this.container.querySelector('#detail-deploy-btn');
    const deployLabel = this.container.querySelector('#detail-deploy-label');

    realBtn?.classList.toggle('active-real', !isTest);
    testBtn?.classList.toggle('active-test', isTest);

    if (descEl) {
      descEl.innerHTML = isTest
        ? `<strong style="color:#8bf0b8;">🧪 QA 테스트 화면:</strong> 우측 상단 <strong>[🧪 테스트 패널]</strong>, 자유 사격(타이머 무제한), 8종 전차·5종 지형·4종 날씨 즉시 변경 및 체크리스트 UI가 표시됩니다.`
        : `<strong style="color:var(--accent-amber);">🎮 실제 유저 화면:</strong> 테스트 버튼이 완전히 제거된 <strong>순수 정식 게임 HUD</strong>(15초 턴 타이머 · 3턴 자동 기상 변화 · 친구 공유)로 플레이합니다.`;
    }

    if (deployBtn && deployLabel) {
      deployBtn.classList.toggle('test-mode-cta', isTest);
      deployLabel.textContent = isTest
        ? '🧪 이 탱크로 테스트 모드 출격'
        : '🎮 이 탱크로 실전 배틀 출격';
    }
  }

  private renderDOM(spec: TankSpec): void {
    const radarSvg = this.buildRadarChartSVG(spec);

    const weaponsHtml = spec.weapons
      .map((w) => {
        const badgeClass = w.slot === 2 ? 'special' : w.slot === 3 ? 'ultimate' : '';
        const actionBadge = w.actionLabel
          ? `<div style="font-size:11px;color:#34d399;font-weight:700;">⚡ 비행 액션 [SPACE]: ${w.actionLabel}</div>`
          : `<div style="font-size:11px;color:var(--text-muted);font-weight:600;">🎯 자동 발동 컨셉 탄종</div>`;
        return `
          <article class="weapon-detail-card">
            <div class="weapon-detail-top">
              <span class="weapon-slot-badge ${badgeClass}">SLOT ${w.slot} · ${w.slotLabel}</span>
              <span style="font-size:11.5px;color:var(--accent-amber);font-weight:700;">${w.shortTag}</span>
            </div>
            <h4 class="weapon-detail-name">${w.name}</h4>
            ${actionBadge}
            <p class="weapon-detail-desc">${w.description}</p>
            <div class="weapon-metrics-row">
              <span>화력 DMG ${w.damage}</span>
              <span>반경 ${Math.round(w.blastRadius * 10)}px</span>
              <span>파괴력 x${w.craterDepth.toFixed(2)}</span>
            </div>
          </article>
        `;
      })
      .join('');

    this.container.innerHTML = `
      <div class="overlay-shell">
        <header class="overlay-header">
          <div class="modal-header-bar">
            <div>
              <div class="brand-kicker">${spec.code} · ${spec.classTitle}</div>
              <h2 style="margin:2px 0 0;font-size:20px;font-weight:900;">${spec.index}. ${spec.name}</h2>
            </div>
            <button id="detail-close-btn" class="modal-close-btn" type="button" aria-label="상세 창 닫기">✕</button>
          </div>
        </header>

        <div class="overlay-scroll">
          <p style="margin:0 0 14px;font-size:13px;color:var(--text-secondary);line-height:1.5;">
            ${spec.concept}
          </p>

          <div class="detail-layout-grid">
            <div class="viewer-360-card">
              <canvas id="detail-3d-canvas" class="viewer-360-canvas" aria-label="360도 전차 3D 뷰어"></canvas>
              <div class="viewer-hint-pill">↔ 드래그하여 360° 회전 · 실전 웨더링 장갑 &amp; 구동 파츠</div>
            </div>

            <div class="radar-card">
              <h3 class="section-subtitle">4축 전투 성능 레이더 (TACTICAL RADAR)</h3>
              ${radarSvg}
              <div style="width:100%;display:flex;justify-content:space-between;font-size:12px;color:var(--text-secondary);padding-top:4px;border-top:1px solid var(--border-subtle);">
                <span>최대 내구도 (HP)</span>
                <strong style="font-family:var(--font-mono);color:var(--accent-olive);">${spec.maxHp} HP</strong>
              </div>
            </div>
          </div>

          <h3 class="section-subtitle" style="margin-top:20px;">전용 컨셉 액션 미사일 시스템 (3 WEAPON LOADOUT)</h3>
          <div class="weapons-detail-list">
            ${weaponsHtml}
          </div>
        </div>

        <footer class="overlay-footer">
          <div class="detail-mode-picker-box">
            <div class="detail-mode-picker-row" role="group" aria-label="실행 화면 모드 선택">
              <span class="detail-mode-label">출격 화면 선택:</span>
              <div class="env-mode-toggle">
                <button id="detail-mode-real-btn" type="button" class="env-mode-btn">
                  🎮 실전 유저 모드 (실제 게임 화면)
                </button>
                <button id="detail-mode-test-btn" type="button" class="env-mode-btn">
                  🧪 QA 테스트 모드 (검증 UI 표시)
                </button>
              </div>
            </div>
            <div id="detail-mode-desc" class="detail-mode-desc"></div>
          </div>

          <div class="hangar-footer-inner" style="margin-top:10px;">
            <button id="detail-select-only-btn" class="secondary-action-btn" type="button">
              격납고에 전차·모드 적용
            </button>
            <button id="detail-deploy-btn" class="primary-deploy-btn" type="button">
              <span id="detail-deploy-label">🎮 이 탱크로 실전 배틀 출격</span>
              <span>▶</span>
            </button>
          </div>
        </footer>
      </div>
    `;

    this.syncPlayModeUI();

    this.container.querySelector('#detail-mode-real-btn')?.addEventListener('click', () => {
      this.selectedPlayMode = 'real';
      this.syncPlayModeUI();
    });

    this.container.querySelector('#detail-mode-test-btn')?.addEventListener('click', () => {
      this.selectedPlayMode = 'test';
      this.syncPlayModeUI();
    });

    this.container.querySelector('#detail-close-btn')?.addEventListener('click', () => this.close());
    this.container.querySelector('#detail-select-only-btn')?.addEventListener('click', () => {
      this.callbacks.onSelectOnly(spec.id, this.selectedPlayMode);
      this.close();
    });
    this.container.querySelector('#detail-deploy-btn')?.addEventListener('click', () => {
      this.callbacks.onSelectAndDeploy(spec.id, this.selectedPlayMode);
      this.close();
    });
  }

  private buildRadarChartSVG(spec: TankSpec): string {
    const cx = 125;
    const cy = 115;
    const maxR = 72;

    const axes = [
      { label: `화력 ${spec.stats.firepower}`, val: spec.stats.firepower / 100, angle: -Math.PI / 2, lx: 125, ly: 22 },
      { label: `파괴 ${spec.stats.destruction}`, val: spec.stats.destruction / 100, angle: 0, lx: 222, ly: 119 },
      { label: `체력 ${spec.stats.health}`, val: spec.stats.health / 100, angle: Math.PI / 2, lx: 125, ly: 212 },
      { label: `정밀 ${spec.stats.precision}`, val: spec.stats.precision / 100, angle: Math.PI, lx: 28, ly: 119 },
    ];

    const gridPolys = [0.33, 0.66, 1.0]
      .map((scale) => {
        const pts = axes
          .map((a) => `${(cx + Math.cos(a.angle) * maxR * scale).toFixed(1)},${(cy + Math.sin(a.angle) * maxR * scale).toFixed(1)}`)
          .join(' ');
        return `<polygon points="${pts}" fill="none" stroke="rgba(175,198,218,0.18)" stroke-width="1" />`;
      })
      .join('');

    const axisLines = axes
      .map(
        (a) =>
          `<line x1="${cx}" y1="${cy}" x2="${(cx + Math.cos(a.angle) * maxR).toFixed(1)}" y2="${(
            cy +
            Math.sin(a.angle) * maxR
          ).toFixed(1)}" stroke="rgba(175,198,218,0.2)" stroke-width="1" />`
      )
      .join('');

    const valuePts = axes
      .map((a) => `${(cx + Math.cos(a.angle) * maxR * a.val).toFixed(1)},${(cy + Math.sin(a.angle) * maxR * a.val).toFixed(1)}`)
      .join(' ');

    const dots = axes
      .map((a) => {
        const px = (cx + Math.cos(a.angle) * maxR * a.val).toFixed(1);
        const py = (cy + Math.sin(a.angle) * maxR * a.val).toFixed(1);
        return `<circle cx="${px}" cy="${py}" r="4" fill="#f4a62a" stroke="#0b1017" stroke-width="1.5" />`;
      })
      .join('');

    const labels = axes
      .map(
        (a) =>
          `<text x="${a.lx}" y="${a.ly}" text-anchor="middle" fill="#eef3f7" font-size="12" font-weight="700" font-family="JetBrains Mono, Noto Sans KR, sans-serif">${a.label}</text>`
      )
      .join('');

    return `
      <svg viewBox="0 0 250 226" width="246" height="222" aria-label="4축 전차 스탯 레이더 차트">
        ${gridPolys}
        ${axisLines}
        <polygon points="${valuePts}" fill="rgba(244, 166, 42, 0.26)" stroke="#f4a62a" stroke-width="2.2" />
        ${dots}
        ${labels}
      </svg>
    `;
  }

  private init360Viewer(tankId: TankId, skinId: string): void {
    this.disposeViewer();
    const canvas = this.container.querySelector('#detail-3d-canvas') as HTMLCanvasElement | null;
    if (!canvas) return;

    const rect = canvas.parentElement!.getBoundingClientRect();
    const width = Math.max(280, rect.width);
    const height = Math.max(240, rect.height);

    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height, false);
    renderer.shadowMap.enabled = true;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.24;

    const scene = new THREE.Scene();
    this.envTex = buildRealisticPMREMEnvironment(renderer, '#93c5fd', '#fffbeb', '#0f172a');
    scene.environment = this.envTex;

    const camera = new THREE.PerspectiveCamera(34, width / height, 0.1, 60);
    camera.position.set(0, 2.55, 7.1);
    camera.lookAt(0, 0.88, 0);

    const hemi = new THREE.HemisphereLight('#e2e8f0', '#1e293b', 1.3);
    const dirLight = new THREE.DirectionalLight('#fff7ed', 2.5);
    dirLight.position.set(5, 9, 6);
    dirLight.castShadow = true;

    const rim = new THREE.DirectionalLight('#38bdf8', 1.6);
    rim.position.set(-6, 4, -5);
    scene.add(hemi, dirLight, rim);

    const turntable = new THREE.Group();
    scene.add(turntable);

    const platform = new THREE.Mesh(
      new THREE.CylinderGeometry(2.7, 2.95, 0.18, 48),
      new THREE.MeshStandardMaterial({ color: '#16212e', metalness: 0.7, roughness: 0.28 })
    );
    platform.position.y = -0.09;
    platform.receiveShadow = true;

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(2.52, 2.6, 48),
      new THREE.MeshBasicMaterial({ color: '#f4a62a', side: THREE.DoubleSide })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.01;
    turntable.add(platform, ring);

    const rig = buildDetailedTank(tankId, skinId);
    rig.setBarrelElevation(0.26);
    turntable.add(rig.root);
    turntable.rotation.y = 0.55;

    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.turntable = turntable;
    this.activeRig = rig;
    this.targetPitch = 0.12;

    canvas.addEventListener('pointerdown', (e) => {
      this.isDragging = true;
      this.prevPointerX = e.clientX;
      this.prevPointerY = e.clientY;
      canvas.setPointerCapture(e.pointerId);
    });

    canvas.addEventListener('pointermove', (e) => {
      if (!this.isDragging || !this.turntable) return;
      const dx = e.clientX - this.prevPointerX;
      const dy = e.clientY - this.prevPointerY;
      this.prevPointerX = e.clientX;
      this.prevPointerY = e.clientY;
      this.turntable.rotation.y += dx * 0.012;
      this.targetPitch = Math.max(-0.08, Math.min(0.45, this.targetPitch + dy * 0.006));
    });

    const endDrag = () => {
      this.isDragging = false;
    };
    canvas.addEventListener('pointerup', endDrag);
    canvas.addEventListener('pointercancel', endDrag);

    this.clock.start();
    const animate = () => {
      if (!this.isOpen || !this.renderer || !this.scene || !this.camera || !this.turntable) return;
      const dt = Math.min(0.05, this.clock.getDelta());
      const elapsed = this.clock.elapsedTime;

      if (!this.isDragging) {
        this.turntable.rotation.y += dt * 0.42;
      }
      this.turntable.rotation.x += (this.targetPitch - this.turntable.rotation.x) * 0.12;

      if (this.activeRig) {
        this.activeRig.setBarrelElevation(0.24 + Math.sin(elapsed * 1.4) * 0.08);
        this.activeRig.updateAnimation(dt, elapsed, 0.8);
      }

      this.renderer.render(this.scene, this.camera);
      this.animFrameId = requestAnimationFrame(animate);
    };
    animate();
  }

  private disposeViewer(): void {
    if (this.animFrameId !== null) {
      cancelAnimationFrame(this.animFrameId);
      this.animFrameId = null;
    }
    if (this.envTex) {
      this.envTex.dispose();
      this.envTex = null;
    }
    if (this.renderer) {
      this.renderer.dispose();
      this.renderer = null;
    }
    this.scene = null;
    this.camera = null;
    this.turntable = null;
    this.activeRig = null;
  }
}
