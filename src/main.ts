import { GameEngine } from './core/GameEngine';
import { getTankSpecById } from './entities/TankSpecs';
import { HangarUI } from './ui/HangarUI';
import { ShareModal } from './ui/ShareModal';

function bootstrap(): void {
  const battleCanvas = document.getElementById('battle-canvas') as HTMLCanvasElement;
  const slingshotSvg = document.getElementById('slingshot-overlay') as unknown as SVGSVGElement;
  const battleHudEl = document.getElementById('battle-hud') as HTMLElement;
  const worldLabelsEl = document.getElementById('world-labels-layer') as HTMLElement;
  const enemyEdgeBtn = document.getElementById('enemy-edge-indicator') as HTMLButtonElement;
  const enemyEdgeText = document.getElementById('enemy-edge-text') as HTMLElement;
  const toastContainer = document.getElementById('toast-container') as HTMLElement;

  const hangarOverlay = document.getElementById('hangar-overlay') as HTMLElement;
  const detailModalEl = document.getElementById('tank-detail-modal') as HTMLElement;
  const leagueModalEl = document.getElementById('league-modal') as HTMLElement;
  const resultModalEl = document.getElementById('result-modal') as HTMLElement;
  const shareModalEl = document.getElementById('share-modal') as HTMLElement;

  let engine: GameEngine;

  const showGlobalToast = (msg: string) => {
    const toast = document.createElement('div');
    toast.className = 'game-toast';
    toast.textContent = msg;
    toastContainer.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transition = 'opacity 0.25s ease';
      setTimeout(() => toast.remove(), 260);
    }, 2600);
  };

  const shareModal = new ShareModal(shareModalEl, showGlobalToast);

  const hangar = new HangarUI(
    hangarOverlay,
    detailModalEl,
    leagueModalEl,
    (deployConfig) => {
      engine.startBattle(deployConfig);
    },
    (shareCtx) => {
      shareModal.open(shareCtx);
    },
    showGlobalToast
  );

  engine = new GameEngine(
    battleCanvas,
    slingshotSvg,
    battleHudEl,
    worldLabelsEl,
    enemyEdgeBtn,
    enemyEdgeText,
    toastContainer,
    resultModalEl,
    {
      onReturnHangar: () => {
        hangar.show();
      },
      onAwardCoins: (coins) => {
        hangar.addCoins(coins);
      },
      onOpenShare: (highlightSummary) => {
        const cfg = hangar.getCurrentConfig();
        shareModal.open({
          roomCode: hangar.getRoomCode(),
          selectedTankName: getTankSpecById(cfg.playerTankId).name,
          highlightSummary,
        });
      },
    }
  );

  // Start at Hangar (1-tap immediate deploy ready with last tank & play mode remembered!)
  hangar.show();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootstrap);
} else {
  bootstrap();
}
