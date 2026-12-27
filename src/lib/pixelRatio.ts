/** Moving between displays can change density without resizing the CSS box. */
export function watchPixelRatio(update: (ratio: number) => void) {
  let query: MediaQueryList;
  function sync() {
    const ratio = window.devicePixelRatio;
    query = window.matchMedia(`(resolution: ${ratio}dppx)`);
    query.addEventListener('change', sync, { once: true });
    update(Math.min(ratio, 2));
  }
  sync();
  return () => query.removeEventListener('change', sync);
}
