/**
 * Fullscreen + landscape lock where the browser allows it (Android Chrome). iOS Safari has no
 * orientation lock, so there the player is told to rotate the phone; the layout follows by itself.
 */
export async function enterLandscapeFullscreen(toast: (msg: string) => void): Promise<void> {
  if (document.fullscreenElement) {
    await document.exitFullscreen().catch(() => undefined);
    return;
  }
  const orientation = screen.orientation as ScreenOrientation & {
    lock?: (o: string) => Promise<void>;
  };
  try {
    await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
  } catch {
    toast('휴대폰을 가로로 돌리면 가로 화면으로 바뀝니다 (화면 회전 잠금은 꺼 주세요)');
    return;
  }
  try {
    if (!orientation.lock) throw new Error('unsupported');
    await orientation.lock('landscape');
  } catch {
    if (window.innerHeight > window.innerWidth) toast('휴대폰을 가로로 돌려 주세요');
  }
}
