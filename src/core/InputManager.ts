import { CameraController } from './CameraController';

export interface AimUpdatePayload {
  worldAngleRad: number;
  localElevationRad: number;
  angleDeg: number;
  facing: 1 | -1;
  power01: number;
  powerPct: number;
  isOverCancelZone: boolean;
}

export interface InputCallbacks {
  canPlayerAim: () => boolean;
  isActiveTankFrozen: () => boolean;
  getActiveTankScreenPos: () => { x: number; y: number };
  getPreviousShotInfo: () => { angleDeg: number; powerPct: number } | null;
  onAimStart: () => void;
  onAimChange: (payload: AimUpdatePayload) => void;
  onAimCancel: () => void;
  onAimFire: (payload: AimUpdatePayload) => void;
  onMidAirActionKey: () => void;
}

export class InputManager {
  private canvas: HTMLCanvasElement;
  private svgOverlay: SVGSVGElement;
  private floatingReadoutEl: HTMLElement;
  private cameraCtrl: CameraController;
  private callbacks: InputCallbacks;

  private activePointers = new Map<number, { x: number; y: number }>();

  private isAiming = false;
  private aimPointerId: number | null = null;
  private dragStart = { x: 0, y: 0 };
  private dragCurrent = { x: 0, y: 0 };
  private lastAimPayload: AimUpdatePayload | null = null;

  private isPanning = false;
  private panLastX = 0;

  private isPinching = false;
  private pinchStartDist = 0;
  private pinchStartZoom = 1.0;
  private pinchLastCenterX = 0;

  private jitterTime = 0;

  constructor(
    canvas: HTMLCanvasElement,
    svgOverlay: SVGSVGElement,
    cameraCtrl: CameraController,
    callbacks: InputCallbacks
  ) {
    this.canvas = canvas;
    this.svgOverlay = svgOverlay;
    this.cameraCtrl = cameraCtrl;
    this.callbacks = callbacks;

    // Pure CSS screen-pixel readout badge so Angle & Power text size NEVER shrinks when zoomed out!
    this.floatingReadoutEl = document.createElement('div');
    this.floatingReadoutEl.id = 'drag-aim-readout';
    this.floatingReadoutEl.className = 'drag-aim-readout hidden';
    document.getElementById('battle-stage')?.appendChild(this.floatingReadoutEl);

    this.syncSvgViewport();
    window.addEventListener('resize', () => this.syncSvgViewport());
    this.bindEvents();
  }

  private syncSvgViewport(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.svgOverlay.setAttribute('width', String(w));
    this.svgOverlay.setAttribute('height', String(h));
    this.svgOverlay.setAttribute('viewBox', `0 0 ${w} ${h}`);
  }

  public forceCancelAim(): void {
    if (this.isAiming) {
      this.isAiming = false;
      this.aimPointerId = null;
      this.lastAimPayload = null;
      this.clearAimVisuals();
      this.setCancelZoneVisual(false, false);
      this.callbacks.onAimCancel();
    }
  }

  public updateJitter(dt: number): void {
    if (!this.isAiming) return;
    this.jitterTime += dt;
    if (this.callbacks.isActiveTankFrozen()) {
      this.recomputeAim();
    }
  }

  private bindEvents(): void {
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    // Spacebar triggers Mid-Air Missile Concept Action during projectile flight!
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Space') {
        const tag = (document.activeElement?.tagName ?? '').toLowerCase();
        if (tag !== 'button' && tag !== 'select' && tag !== 'input') {
          e.preventDefault();
          this.callbacks.onMidAirActionKey();
        }
      }
    });

    this.canvas.addEventListener('pointerdown', (e) => {
      this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this.canvas.setPointerCapture(e.pointerId);

      // Two fingers -> immediately cancel aim and switch to pinch zoom
      if (this.activePointers.size >= 2) {
        if (this.isAiming) {
          this.forceCancelAim();
        }
        this.isPanning = false;
        this.startPinchGesture();
        return;
      }

      // If a missile is currently in flight, tapping the battle canvas triggers its mid-air action!
      if (!this.callbacks.canPlayerAim()) {
        this.callbacks.onMidAirActionKey();
      }

      const wantPan =
        e.button === 2 || e.button === 1 || e.shiftKey || !this.callbacks.canPlayerAim();
      if (wantPan) {
        this.isPanning = true;
        this.panLastX = e.clientX;
        return;
      }

      this.syncSvgViewport();
      this.isAiming = true;
      this.aimPointerId = e.pointerId;
      this.dragStart = { x: e.clientX, y: e.clientY };
      this.dragCurrent = { x: e.clientX, y: e.clientY };
      this.setCancelZoneVisual(true, false);
      this.callbacks.onAimStart();
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (!this.activePointers.has(e.pointerId)) return;
      this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (this.isPinching && this.activePointers.size >= 2) {
        this.updatePinchGesture();
        return;
      }

      if (this.isPanning) {
        const dx = e.clientX - this.panLastX;
        this.panLastX = e.clientX;
        const worldPerPx = 0.085 / this.cameraCtrl.getZoom();
        this.cameraCtrl.panHorizontal(-dx * worldPerPx);
        return;
      }

      if (this.isAiming && e.pointerId === this.aimPointerId) {
        this.dragCurrent = { x: e.clientX, y: e.clientY };
        this.recomputeAim();
      }
    });

    const handlePointerUp = (e: PointerEvent) => {
      this.activePointers.delete(e.pointerId);

      if (this.isPinching) {
        if (this.activePointers.size < 2) {
          this.isPinching = false;
        }
        return;
      }

      if (this.isPanning && this.activePointers.size === 0) {
        this.isPanning = false;
        return;
      }

      if (this.isAiming && e.pointerId === this.aimPointerId) {
        const payload = this.lastAimPayload;
        const pullDist = Math.hypot(
          this.dragCurrent.x - this.dragStart.x,
          this.dragCurrent.y - this.dragStart.y
        );

        this.isAiming = false;
        this.aimPointerId = null;
        this.lastAimPayload = null;
        this.clearAimVisuals();
        this.setCancelZoneVisual(false, false);

        if (
          !payload ||
          payload.isOverCancelZone ||
          pullDist < 16 ||
          !this.callbacks.canPlayerAim()
        ) {
          this.callbacks.onAimCancel();
        } else {
          this.callbacks.onAimFire(payload);
        }
      }
    };

    this.canvas.addEventListener('pointerup', handlePointerUp);
    this.canvas.addEventListener('pointercancel', (e) => {
      this.activePointers.delete(e.pointerId);
      this.isPinching = false;
      this.isPanning = false;
      this.forceCancelAim();
    });

    this.canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const delta = -Math.sign(e.deltaY) * 0.12;
        this.cameraCtrl.adjustZoom(delta);
      },
      { passive: false }
    );
  }

  private startPinchGesture(): void {
    const pts = Array.from(this.activePointers.values());
    if (pts.length < 2) return;
    this.isPinching = true;
    this.pinchStartDist = Math.max(20, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y));
    this.pinchStartZoom = this.cameraCtrl.getZoom();
    this.pinchLastCenterX = (pts[0].x + pts[1].x) * 0.5;
  }

  private updatePinchGesture(): void {
    const pts = Array.from(this.activePointers.values());
    if (pts.length < 2) return;
    const dist = Math.max(20, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y));
    const scale = dist / this.pinchStartDist;
    this.cameraCtrl.setZoom(this.pinchStartZoom * scale);

    const centerX = (pts[0].x + pts[1].x) * 0.5;
    const dx = centerX - this.pinchLastCenterX;
    this.pinchLastCenterX = centerX;
    const worldPerPx = 0.085 / this.cameraCtrl.getZoom();
    this.cameraCtrl.panHorizontal(-dx * worldPerPx);
  }

  private isPointInsideCancelZone(clientX: number, clientY: number): boolean {
    const zone = document.getElementById('cancel-shot-zone');
    if (!zone || zone.classList.contains('hidden')) return false;
    const rect = zone.getBoundingClientRect();
    return (
      clientX >= rect.left - 14 &&
      clientX <= rect.right + 14 &&
      clientY >= rect.top - 14 &&
      clientY <= rect.bottom + 14
    );
  }

  private setCancelZoneVisual(visible: boolean, armed: boolean): void {
    const zone = document.getElementById('cancel-shot-zone');
    if (!zone) return;
    zone.classList.toggle('hidden', !visible);
    zone.classList.toggle('armed', armed);
  }

  private recomputeAim(): void {
    const dx = this.dragCurrent.x - this.dragStart.x;
    const dy = this.dragCurrent.y - this.dragStart.y;
    const rawDist = Math.hypot(dx, dy);
    const maxPullPx = Math.min(215, Math.max(140, window.innerWidth * 0.22));

    let power01 = Math.min(1.0, Math.max(0.14, rawDist / maxPullPx));

    const launchX = -dx;
    const launchY = dy;

    const facing: 1 | -1 = launchX >= 0 ? 1 : -1;
    let localElev = Math.atan2(launchY, Math.max(0.001, Math.abs(launchX)));
    localElev = Math.max(-0.08, Math.min(1.42, localElev));

    if (this.callbacks.isActiveTankFrozen()) {
      power01 = Math.max(
        0.14,
        Math.min(1.0, power01 + Math.sin(this.jitterTime * 19) * 0.085)
      );
      localElev = Math.max(
        -0.05,
        Math.min(1.4, localElev + Math.cos(this.jitterTime * 15) * 0.05)
      );
    }

    const worldAngleRad = facing === 1 ? localElev : Math.PI - localElev;
    const overCancel = this.isPointInsideCancelZone(this.dragCurrent.x, this.dragCurrent.y);
    const angleDeg = Math.round((localElev * 180) / Math.PI);
    const powerPct = Math.round(power01 * 100);

    this.setCancelZoneVisual(true, overCancel);

    const payload: AimUpdatePayload = {
      worldAngleRad,
      localElevationRad: localElev,
      angleDeg,
      facing,
      power01,
      powerPct,
      isOverCancelZone: overCancel,
    };
    this.lastAimPayload = payload;

    this.renderAimVisuals(payload, rawDist);
    this.callbacks.onAimChange(payload);
  }

  private renderAimVisuals(payload: AimUpdatePayload, rawDist: number): void {
    const tankScreen = this.callbacks.getActiveTankScreenPos();
    const strokeCol = payload.isOverCancelZone ? '#ef4444' : '#fbbf24';
    const brightCol = payload.isOverCancelZone ? '#fecaca' : '#fef08a';
    const pullEndX = this.dragCurrent.x;
    const pullEndY = this.dragCurrent.y;

    // Forward firing vector on screen (opposite of pull direction)
    const fdx = this.dragStart.x - pullEndX;
    const fdy = this.dragStart.y - pullEndY;
    const fLen = Math.max(1, Math.hypot(fdx, fdy));
    const ux = fdx / fLen;
    const uy = fdy / fLen;
    const arrowLen = Math.min(88, 28 + payload.power01 * 56);
    const fwdX = this.dragStart.x + ux * arrowLen;
    const fwdY = this.dragStart.y + uy * arrowLen;
    const px = -uy;
    const py = ux;
    const headBaseX = fwdX - ux * 11;
    const headBaseY = fwdY - uy * 11;
    const arrowPoly = `${fwdX.toFixed(1)},${fwdY.toFixed(1)} ${(headBaseX + px * 6).toFixed(1)},${(
      headBaseY +
      py * 6
    ).toFixed(1)} ${(headBaseX - px * 6).toFixed(1)},${(headBaseY - py * 6).toFixed(1)}`;

    // 1. High-contrast outlined SVG slingshot vector + forward fire arrow + tank reticle
    this.svgOverlay.innerHTML = `
      <circle cx="${this.dragStart.x}" cy="${this.dragStart.y}" r="20" fill="rgba(9,14,22,0.38)" stroke="rgba(6,11,18,0.85)" stroke-width="4.2" />
      <circle cx="${this.dragStart.x}" cy="${this.dragStart.y}" r="20" fill="rgba(244,166,42,0.16)" stroke="${strokeCol}" stroke-width="2.2" stroke-dasharray="5 3" />

      <!-- Pull Line (Dark Outline + Bright Core) -->
      <line x1="${this.dragStart.x}" y1="${this.dragStart.y}" x2="${pullEndX}" y2="${pullEndY}" stroke="rgba(6,11,18,0.85)" stroke-width="7.5" stroke-linecap="round" />
      <line x1="${this.dragStart.x}" y1="${this.dragStart.y}" x2="${pullEndX}" y2="${pullEndY}" stroke="${strokeCol}" stroke-width="4.2" stroke-linecap="round" />

      ${
        rawDist >= 16 && !payload.isOverCancelZone
          ? `
        <!-- Forward Launch Direction Guide Arrow -->
        <line x1="${this.dragStart.x}" y1="${this.dragStart.y}" x2="${fwdX.toFixed(1)}" y2="${fwdY.toFixed(1)}" stroke="rgba(6,11,18,0.82)" stroke-width="6.2" stroke-linecap="round" />
        <line x1="${this.dragStart.x}" y1="${this.dragStart.y}" x2="${fwdX.toFixed(1)}" y2="${fwdY.toFixed(1)}" stroke="${brightCol}" stroke-width="3.2" stroke-dasharray="7 5" stroke-linecap="round" />
        <polygon points="${arrowPoly}" fill="${brightCol}" stroke="rgba(6,11,18,0.88)" stroke-width="1.8" />
        `
          : ''
      }

      <circle cx="${pullEndX}" cy="${pullEndY}" r="10.5" fill="${strokeCol}" stroke="rgba(6,11,18,0.9)" stroke-width="2.4" />
      <circle cx="${pullEndX}" cy="${pullEndY}" r="4" fill="#ffffff" />

      ${
        rawDist >= 16
          ? `
        <circle cx="${tankScreen.x}" cy="${tankScreen.y}" r="36" fill="none" stroke="rgba(6,11,18,0.72)" stroke-width="4.2" />
        <circle cx="${tankScreen.x}" cy="${tankScreen.y}" r="36" fill="none" stroke="${strokeCol}" stroke-width="2.2" stroke-dasharray="6 4" />
        `
          : ''
      }
    `;

    // 2. Fixed CSS Pixel HTML Readout Pill (100% zoom-invariant font size even at max zoom-out!)
    if (rawDist < 16) {
      this.floatingReadoutEl.classList.add('hidden');
      return;
    }

    this.floatingReadoutEl.classList.remove('hidden');
    this.floatingReadoutEl.classList.toggle('cancel-mode', payload.isOverCancelZone);

    const prev = this.callbacks.getPreviousShotInfo();
    const frozenBadge = this.callbacks.isActiveTankFrozen()
      ? `<span class="aim-frozen-tag">❄️흔들림</span>`
      : '';

    if (payload.isOverCancelZone) {
      this.floatingReadoutEl.innerHTML = `
        <span class="aim-cancel-alert">✕ 손을 떼면 발사 취소</span>
      `;
    } else {
      const dirArrow = payload.facing === 1 ? '↗' : '↖';
      const prevHint = prev
        ? `<div class="aim-prev-hint">이전 ${prev.angleDeg}° · ${prev.powerPct}%</div>`
        : '';
      this.floatingReadoutEl.innerHTML = `
        <div class="aim-main-metrics">
          <span class="aim-metric-block">각도 <strong>${payload.angleDeg}°</strong> ${dirArrow}</span>
          <span class="aim-metric-sep">|</span>
          <span class="aim-metric-block">파워 <strong>${payload.powerPct}%</strong></span>
          ${frozenBadge}
        </div>
        <div class="aim-mini-bar"><div class="aim-mini-fill" style="width:${payload.powerPct}%"></div></div>
        ${prevHint}
      `;
    }

    // Position cleanly above the drag anchor (or tank if visible), clamped inside viewport
    // Upright phones have open sky under the top bar; there it never covers the predicted arc
    const portrait = window.innerHeight > window.innerWidth;
    const anchorX = portrait
      ? (window.innerWidth - 56) / 2 // centred beside the right tool column
      : Math.max(120, Math.min(window.innerWidth - 120, this.dragStart.x));
    const anchorY = portrait
      ? Math.max(150, window.innerHeight * 0.2)
      : Math.max(96, Math.min(window.innerHeight - 180, this.dragStart.y - 68));
    this.floatingReadoutEl.style.left = `${anchorX}px`;
    this.floatingReadoutEl.style.top = `${anchorY}px`;
  }

  private clearAimVisuals(): void {
    this.svgOverlay.innerHTML = '';
    this.floatingReadoutEl.classList.add('hidden');
  }
}
