# Pocket Tank 3D: Real Battle — Engineering Constraints (RULES.md)

1. **레이아웃 분리 (Fixed Viewport & Scroll Isolation)**
   - 격납고(`HangarUI`)와 상세 레이어 팝업(`TankDetailModal`)은 `position: fixed; inset: 0; display: flex; flex-direction: column;`으로 구성한다.
   - 내부 콘텐츠 영역만 `flex: 1; min-height: 0; overflow-y: auto;`로 스크롤되며, 상단 헤더와 하단 확정/출격 버튼은 `flex: 0 0 auto;`로 항상 화면에 고정한다.

2. **터치 이벤트 격리 (Touch Action Isolation)**
   - `touch-action: none`은 오직 전투 3D 캔버스(`#battle-canvas`)와 360° 프리뷰 캔버스에만 적용하여 모달 및 격납고 카드 리스트의 스크롤을 절대 가로막지 않는다.

3. **3D 품질 게이트 (12+ Parts & Procedural PBR)**
   - 단순 육면체/원뿔 조합 금지.
   - 모든 전차 모델은 최소 12개 이상의 파츠(경사 장갑 차체, 좌우 6개 보기륜 + 스프로킷, 무한궤도 벨트, ERA 사이드 스커트, 포탑 돔/장갑, 포신 배연기, 머즐 브레이크, 흔들리는 안테나, 배기구, 전차별 고유 특수 파츠)와 절차적 PBR 캔버스 텍스처(`map`, `bumpMap`, `roughnessMap`)로 조립한다.

4. **다크 글래스모피즘 밀리터리 HUD**
   - 원색 버튼이나 보라색 다크 테마를 배제하고, 전술 밀리터리 슬레이트/올리브/앰버 골드 포인트 기반의 다크 글래스모피즘(`backdrop-filter: blur(...)`) UI를 사용한다.
