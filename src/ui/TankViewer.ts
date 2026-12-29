import * as THREE from 'three';
import { BuiltTankRig, buildDetailedTank, buildRealisticPMREMEnvironment } from '../entities/TankModelBuilder';
import { disposeGeometries } from '../core/dispose';
import { TankId } from '../entities/TankSpecs';

/** Studio-lit, drag-to-rotate tank turntable shared by the hangar and the detail popup. */
export class TankViewer {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(30, 1, 0.1, 60);
  private turntable = new THREE.Group();
  private rig: BuiltTankRig | null = null;
  private env: THREE.Texture;
  private observer: ResizeObserver;
  private timer = new THREE.Clock();
  private frame = 0;
  private dragging = false;
  private lastX = 0;
  /** Heading the player left the tank at; it sways gently around this, never showing only its back. */
  private heading = -0.7;
  private canvas: HTMLCanvasElement;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.2;
    this.env = buildRealisticPMREMEnvironment(this.renderer, '#9fb8cc', '#fff4e0', '#12181f');
    this.scene.environment = this.env;

    const key = new THREE.DirectionalLight('#fff1db', 3.4);
    key.position.set(4.5, 8, 5.5);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.left = key.shadow.camera.bottom = -4.5;
    key.shadow.camera.right = key.shadow.camera.top = 4.5;
    key.shadow.bias = -0.0008;
    key.shadow.normalBias = 0.02;
    const rim = new THREE.DirectionalLight('#8fc6ff', 2.6);
    rim.position.set(-6, 4.5, -5);
    this.scene.add(key, rim, new THREE.HemisphereLight('#dce8f2', '#1a2028', 0.7), this.turntable);

    const floor = new THREE.Mesh(
      new THREE.CylinderGeometry(3.05, 3.2, 0.16, 72),
      new THREE.MeshStandardMaterial({ color: '#1b2229', metalness: 0.55, roughness: 0.42 })
    );
    floor.position.y = -0.08;
    floor.receiveShadow = true;
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(2.92, 2.96, 96),
      new THREE.MeshBasicMaterial({ color: '#f4a62a' })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.006;
    this.turntable.add(floor, ring);

    canvas.addEventListener('pointerdown', (e) => {
      this.dragging = true;
      this.lastX = e.clientX;
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      const dx = e.clientX - this.lastX;
      this.lastX = e.clientX;
      this.heading += dx * 0.012;
    });
    const end = () => (this.dragging = false);
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);

    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(canvas.parentElement!);
    this.resize();
  }

  private resize(): void {
    const { clientWidth: w, clientHeight: h } = this.canvas.parentElement!;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // Fit a 7.2m x 3.5m box around the turntable whatever the shape of the stage
    const half = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const dist = Math.max(7.2 / (2 * half * this.camera.aspect), 3.5 / (2 * half)) + 1.2;
    this.camera.position.set(0, 0.95 + dist * 0.27, dist * 0.96);
    this.camera.lookAt(0, 0.95, 0);
    this.camera.updateProjectionMatrix();
  }

  private dropRig(): void {
    if (!this.rig) return;
    this.turntable.remove(this.rig.root);
    disposeGeometries(this.rig.root);
    this.rig.trackTexture.dispose();
    this.rig = null;
  }

  public setTank(tankId: TankId, skinId: string): void {
    this.dropRig();
    this.rig = buildDetailedTank(tankId, skinId);
    this.turntable.add(this.rig.root);
  }

  public start(): void {
    if (this.frame) return;
    this.timer.start();
    const loop = () => {
      this.frame = requestAnimationFrame(loop);
      const dt = Math.min(0.05, this.timer.getDelta());
      const t = this.timer.elapsedTime;
      this.turntable.rotation.y = this.heading + Math.sin(t * 0.45) * 0.32;
      this.rig?.setBarrelElevation(0.2 + Math.sin(t * 0.9) * 0.05);
      this.rig?.updateAnimation(dt, t, 0.6);
      this.renderer.render(this.scene, this.camera);
    };
    loop();
  }

  public stop(): void {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
  }

  public dispose(): void {
    this.stop();
    this.observer.disconnect();
    this.dropRig();
    this.env.dispose();
    this.renderer.dispose();
  }
}
