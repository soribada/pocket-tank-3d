export interface ShareContextInfo {
  roomCode: string;
  selectedTankName: string;
  highlightSummary?: string;
}

export class ShareModal {
  private container: HTMLElement;
  private onToast?: (msg: string) => void;

  constructor(container: HTMLElement, onToast?: (msg: string) => void) {
    this.container = container;
    this.onToast = onToast;
  }

  private buildShareUrl(targetMode: 'real' | 'test', roomCode: string): string {
    try {
      const url = new URL(window.location.href);
      if (url.protocol === 'http:' || url.protocol === 'https:') {
        url.searchParams.set('mode', targetMode);
        url.searchParams.set('room', roomCode);
        return url.toString();
      }
    } catch {
      // fallback below
    }
    return window.location.href;
  }

  public open(ctx: ShareContextInfo): void {
    this.container.classList.remove('hidden');

    const isLocalOrFile =
      window.location.protocol === 'file:' ||
      window.location.hostname === 'localhost' ||
      window.location.hostname === '127.0.0.1';

    const realUrl = this.buildShareUrl('real', ctx.roomCode);
    const testUrl = this.buildShareUrl('test', ctx.roomCode);

    const headlineLine = ctx.highlightSummary
      ? `💥 ${ctx.highlightSummary}\n`
      : `🛡️ 주력 전차 [${ctx.selectedTankName}] 출격 대기 중!\n`;

    const inviteMessage =
      `🎯 《포켓 탱크 3D: 리얼 배틀》 한 판 붙자!\n` +
      headlineLine +
      `한 손으로 당겨 쏘는 리얼 3D 지형 파괴 & 번지 낙사 배틀 (턴 제한 15초)\n` +
      `👑 우리 반 · 가족 미니 리그 코드: #${ctx.roomCode}\n` +
      (isLocalOrFile ? '' : `▶ 바로 플레이: ${realUrl}`);

    this.container.innerHTML = `
      <div class="overlay-shell" style="max-width:640px;">
        <header class="overlay-header">
          <div class="modal-header-bar">
            <div>
              <div class="brand-kicker">SHARE &amp; INVITE FRIENDS</div>
              <h2 style="margin:2px 0 0;font-size:19px;font-weight:900;">📤 다른 사람에게 게임 공유하기</h2>
            </div>
            <button id="close-share-modal-btn" class="modal-close-btn" type="button" aria-label="공유 창 닫기">✕</button>
          </div>
        </header>

        <div class="overlay-scroll">
          <div class="share-status-banner ${isLocalOrFile ? 'local-mode' : 'live-mode'}">
            <div class="share-status-title">
              ${
                isLocalOrFile
                  ? '📦 현재 프로토타입 미리보기 / 단일 HTML 실행 환경입니다'
                  : '🌐 실시간 웹 링크 공유 준비 완료 (클릭 시 실전 유저 모드로 바로 시작)'
              }
            </div>
            <p class="share-status-desc">
              ${
                isLocalOrFile
                  ? '다른 사람에게 플레이하게 하려면 ① 함께 제공된 [단일 실행 HTML 파일]을 카카오톡·메신저·이메일로 그대로 전달하거나, ② 클라우드 웹 배포(공개 https 링크) 후 아래 초대 링크를 보내면 설치 없이 모바일·PC에서 즉시 실행됩니다.'
                  : '친구에게 아래 초대장을 보내면 테스트 메뉴가 숨겨진 깔끔한 [🎮 실전 유저 모드] 화면으로 즉시 접속됩니다.'
              }
            </p>
          </div>

          <div class="share-invite-card">
            <div class="share-card-header">
              <span>💬 카카오톡 · 메신저 초대장 미리보기</span>
              <span class="share-room-pill">방 코드 #${ctx.roomCode}</span>
            </div>
            <pre id="share-invite-preview" class="share-invite-pre">${inviteMessage}</pre>
            <div class="share-primary-actions" style="flex-wrap:wrap;">
              <button id="share-system-btn" class="primary-deploy-btn" style="flex:1;min-width:210px;" type="button">
                <span>📲 초대장 공유 / 복사하기</span>
              </button>
              <a
                id="share-download-html-btn"
                href="./Pocket_Tank_3D_Real_Battle.html"
                download="포켓탱크3D_리얼배틀.html"
                class="secondary-action-btn share-highlight-btn"
                style="flex:1;min-width:210px;text-decoration:none;"
              >
                💾 단일 게임 파일(.html) 다운로드
              </a>
            </div>
            <div style="font-size:11.5px;color:var(--text-secondary);line-height:1.45;">
              💡 <strong>가장 빠른 공유 팁:</strong> 위 <strong>[💾 단일 게임 파일(.html) 다운로드]</strong>를 눌러 받은 파일 1개를 카카오톡·슬랙·이메일로 상대방에게 보내면, 서버 없이도 브라우저에서 <strong>[실전 유저 모드]</strong>로 즉시 실행됩니다!
            </div>
          </div>

          <div class="share-links-grid">
            <div class="share-link-box">
              <div class="share-link-top">
                <span class="share-mode-tag real">🎮 일반 유저 플레이용 링크</span>
                <span style="font-size:11px;color:var(--text-secondary);">테스트 UI 없이 순수 게임 화면 실행</span>
              </div>
              <div class="share-url-row">
                <input type="text" readonly value="${realUrl}" class="share-url-input" aria-label="실전 유저 모드 링크" />
                <button id="copy-real-url-btn" class="ghost-pill-btn" type="button">🔗 링크 복사</button>
              </div>
            </div>

            <div class="share-link-box">
              <div class="share-link-top">
                <span class="share-mode-tag test">🧪 테스터 · QA 검증용 링크</span>
                <span style="font-size:11px;color:var(--text-secondary);">8종 전차·5종 지형·날씨 즉시 변경 패널 포함</span>
              </div>
              <div class="share-url-row">
                <input type="text" readonly value="${testUrl}" class="share-url-input" aria-label="테스트 모드 링크" />
                <button id="copy-test-url-btn" class="ghost-pill-btn" type="button">🧪 QA 링크 복사</button>
              </div>
            </div>
          </div>
        </div>

        <footer class="overlay-footer">
          <button id="share-done-btn" class="secondary-action-btn" style="width:100%;" type="button">
            닫기
          </button>
        </footer>
      </div>
    `;

    const close = () => this.container.classList.add('hidden');
    this.container.querySelector('#close-share-modal-btn')?.addEventListener('click', close);
    this.container.querySelector('#share-done-btn')?.addEventListener('click', close);

    const copyWithFeedback = async (text: string, btn: HTMLButtonElement | null, toastMsg: string) => {
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(text);
        } else {
          const ta = document.createElement('textarea');
          ta.value = text;
          document.body.appendChild(ta);
          ta.select();
          document.execCommand('copy');
          ta.remove();
        }
      } catch {
        // ignore clipboard permission errors in restricted webviews
      }
      if (btn) {
        const prev = btn.innerHTML;
        btn.innerHTML = '<span>✓ 복사 완료!</span>';
        setTimeout(() => {
          btn.innerHTML = prev;
        }, 1800);
      }
      this.onToast?.(toastMsg);
    };

    const sysBtn = this.container.querySelector('#share-system-btn') as HTMLButtonElement | null;
    sysBtn?.addEventListener('click', async () => {
      if (typeof navigator.share === 'function' && !isLocalOrFile) {
        try {
          await navigator.share({
            title: '포켓 탱크 3D: 리얼 배틀',
            text: inviteMessage,
            url: realUrl,
          });
          this.onToast?.('📤 공유 시트를 열었습니다!');
          return;
        } catch {
          // User cancelled or share failed; fall back to clipboard copy
        }
      }
      await copyWithFeedback(
        inviteMessage,
        sysBtn,
        '📤 게임 초대장이 클립보드에 복사되었습니다! 카카오톡·메신저에 붙여넣기 하세요.'
      );
    });

    const copyRealBtn = this.container.querySelector('#copy-real-url-btn') as HTMLButtonElement | null;
    copyRealBtn?.addEventListener('click', () => {
      copyWithFeedback(
        realUrl,
        copyRealBtn,
        '🎮 실제 유저용 플레이 링크(?mode=real)가 복사되었습니다!'
      );
    });

    const copyTestBtn = this.container.querySelector('#copy-test-url-btn') as HTMLButtonElement | null;
    copyTestBtn?.addEventListener('click', () => {
      copyWithFeedback(
        testUrl,
        copyTestBtn,
        '🧪 QA 테스트 모드 링크(?mode=test)가 복사되었습니다!'
      );
    });
  }
}
