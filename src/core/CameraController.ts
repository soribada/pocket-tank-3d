import * as THREE from 'three';
import { fxSettings } from './fxSettings';

export type CameraMode = 'full_stage' | 'tank_pan' | 'projectile_pan' | 'impact_hold' | 'manual_pan';

export class CameraController {
  public readonly camera: THREE.PerspectiveCamera;
  public mode: CameraMode = 'full_stage';

  private targetLook = new THREE.Vector3(0, 14.5, 0);
  private currentLook = new THREE.Vector3(0, 14.5, 0);

  // 1.0 = 100% Full-Battlefield Framing where ALL tanks fit comfortably on one screen!
  // Range: 0.70 (extra wide) .. 2.20 (manual tactical close-up)
  // IMPORTANT: Firing, projectile flight, impact, and turn switches NEVER alter targetZoom!
  private targetZoom = 1.0;
  private currentZoom = 1.0;

  private shakeIntensity = 0;

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(42, Math.max(0.4, aspect), 0.5, 650);
    this.updateCameraTransform();
  }

  /** Farthest tank from the centre; widens the 100% view when one gets pushed outward. */
  private reach = 0;

  public setTankReach(x: number, dt: number): void {
    this.reach += (x - this.reach) * (1 - Math.exp(-3 * dt));
  }

  /** Share of the viewport height left free between the top bar and the bottom dock. */
  private freeHeight = 1;

  public resize(width: number, height: number, insets = { top: 0, bottom: 0 }): void {
    const h = Math.max(1, height);
    this.camera.aspect = Math.max(0.4, width / h);
    this.freeHeight = Math.max(0.45, (h - insets.top - insets.bottom) / h);
    // Shift the picture so its centre sits in the middle of the free area, not under the dock
    // (upright phones sit a little lower still: sky for the arc instead of empty sea)
    const lower = width < h ? h * 0.09 : 0;
    this.camera.setViewOffset(width, h, 0, (insets.bottom - insets.top) / 2 - lower, width, h);
    this.camera.updateProjectionMatrix();
  }

  public getZoom(): number {
    return this.targetZoom;
  }

  public getZoomPercent(): number {
    return Math.round(this.targetZoom * 100);
  }

  /**
   * Only called by explicit user zoom actions (+ / - / Overview / Wheel / Pinch).
   */
  public setZoom(zoom: number): void {
    this.targetZoom = Math.max(0.7, Math.min(2.2, zoom));
    if (this.targetZoom <= 1.02 && this.mode !== 'manual_pan') {
      this.targetLook.set(0, 14.5, 0);
    }
  }

  public adjustZoom(delta: number): void {
    this.setZoom(this.targetZoom + delta);
  }

  public panHorizontal(deltaWorldX: number): void {
    this.mode = 'manual_pan';
    this.targetLook.x = Math.max(-52, Math.min(52, this.targetLook.x + deltaWorldX));
  }

  /**
   * Focuses on a tank WITHOUT changing zoom.
   * When at default full-screen zoom (<= 1.05), keeps both tanks framed on one screen.
   */
  public focusTank(x: number, y: number, immediate: boolean = false, forcePan: boolean = false): void {
    if (this.targetZoom <= 1.05 && !forcePan) {
      this.mode = 'full_stage';
      this.targetLook.set(0, 14.5, 0);
    } else {
      this.mode = 'tank_pan';
      this.targetLook.set(
        Math.max(-44, Math.min(44, x)),
        Math.max(9.0, y * 0.85 + 2.2),
        0
      );
    }

    if (immediate) {
      this.currentLook.copy(this.targetLook);
      this.currentZoom = this.targetZoom;
      this.updateCameraTransform();
    }
  }

  /**
   * Follows projectile ONLY via gentle panning when manually zoomed in.
   * NEVER zooms in on fire!
   */
  public trackProjectile(pos: THREE.Vector3): void {
    if (this.targetZoom <= 1.05) {
      // At default full-battlefield view, only gently lift Y if shell flies very high; keep X steady so all tanks stay visible!
      this.mode = 'full_stage';
      const extraHigh = pos.y > 32 ? Math.min(8, (pos.y - 32) * 0.35) : 0;
      this.targetLook.set(0, 14.5 + extraHigh, 0);
    } else {
      this.mode = 'projectile_pan';
      this.targetLook.set(
        Math.max(-52, Math.min(52, pos.x)),
        Math.max(6.0, Math.min(48, pos.y * 0.85 + 2.0)),
        0
      );
    }
  }

  /**
   * Impact reaction WITHOUT changing zoom! Only applies explosion camera shake (and pans if manually zoomed in).
   */
  public focusImpact(pos: THREE.Vector3, heavyShake: boolean = false): void {
    this.mode = 'impact_hold';
    if (this.targetZoom > 1.05) {
      this.targetLook.set(
        Math.max(-50, Math.min(50, pos.x)),
        Math.max(5.0, pos.y * 0.85 + 1.8),
        0
      );
    } else {
      this.targetLook.set(0, 14.5, 0);
    }
    this.triggerShake(heavyShake ? 0.85 : 0.42);
  }

  /**
   * Resets to 100% Full-Battlefield view showing all tanks together on one screen.
   */
  public showFullOverview(immediate: boolean = false): void {
    this.mode = 'full_stage';
    this.targetZoom = 1.0;
    this.targetLook.set(0, 14.5, 0);
    if (immediate) {
      this.currentZoom = 1.0;
      this.currentLook.copy(this.targetLook);
      this.updateCameraTransform();
    }
  }

  public triggerShake(amount: number): void {
    if (!fxSettings.low) this.shakeIntensity = Math.max(this.shakeIntensity, amount);
  }

  private computeFullStageDistance(): number {
    const halfFovRad = THREE.MathUtils.degToRad(this.camera.fov * 0.5);
    const tanHalfFov = Math.tan(halfFovRad);
    // Both tanks (+-35m) plus the cliffs always fit; tall phones trim the empty sea at the sides
    const span = Math.max(this.camera.aspect < 0.8 ? 84 : 104, (this.reach + 5) * 2);
    const distForWidth = span / (2 * tanHalfFov * this.camera.aspect);
    const distForHeight = 45 / (2 * tanHalfFov * this.freeHeight);
    return Math.max(66, distForWidth, distForHeight);
  }

  public update(dt: number): void {
    const lerpSpeed = this.mode === 'projectile_pan' ? 7.5 : 5.5;
    const alpha = 1 - Math.exp(-lerpSpeed * dt);

    this.currentLook.lerp(this.targetLook, alpha);
    this.currentZoom += (this.targetZoom - this.currentZoom) * alpha;

    if (this.shakeIntensity > 0.005) {
      this.shakeIntensity *= Math.exp(-7.8 * dt);
    } else {
      this.shakeIntensity = 0;
    }

    this.updateCameraTransform();
  }

  private updateCameraTransform(): void {
    const fullDist = this.computeFullStageDistance();
    const dist = fullDist / Math.max(0.5, this.currentZoom);

    const shakeX = (Math.random() - 0.5) * this.shakeIntensity * 1.1;
    const shakeY = (Math.random() - 0.5) * this.shakeIntensity * 1.1;

    // Elevated 3D diorama camera angle showing top grass, 3D tank roofs/turrets, rock cliff relief & water depth
    this.camera.position.set(
      this.currentLook.x + shakeX,
      this.currentLook.y + dist * 0.21 + shakeY,
      dist
    );
    this.camera.lookAt(this.currentLook.x + shakeX * 0.5, this.currentLook.y + shakeY * 0.5, 0);
  }

  public projectToScreen(
    worldPos: THREE.Vector3,
    viewportW: number,
    viewportH: number
  ): { x: number; y: number; inView: boolean } {
    const v = worldPos.clone().project(this.camera);
    const x = (v.x * 0.5 + 0.5) * viewportW;
    const y = (-v.y * 0.5 + 0.5) * viewportH;
    const inView = v.z < 1 && v.x >= -0.95 && v.x <= 0.95 && v.y >= -0.92 && v.y <= 0.92;
    return { x, y, inView };
  }
}
