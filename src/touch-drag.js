// Touch movement stays separate from native desktop drag and keyboard editing.
export function bindTouchDrag(root, { start, hover, finish }) {
  let gesture = null, suppressClick = false, clickTimer;
  const chipOf = el => el?.closest?.('button[data-item]');
  const cancelClick = () => {
    suppressClick = true;
    clearTimeout(clickTimer);
    clickTimer = setTimeout(() => { suppressClick = false; }, 600);
  };
  const targetAt = (x, y) => {
    const el = document.elementFromPoint(x, y);
    const zone = el?.closest('[data-bucket]');
    if (!zone || !root.contains(zone)) return null;
    const chip = chipOf(el);
    let before = chip?.dataset.item;
    if (chip && before !== gesture.id) {
      const rect = chip.getBoundingClientRect();
      if (x > rect.left + rect.width / 2) before = chip.nextElementSibling?.dataset.item;
    }
    return { bucket: zone.dataset.bucket, before };
  };
  const paint = () => {
    const g = gesture;
    if (!g?.active) return;
    const margin = Math.min(72, innerHeight / 6);
    const scroll = g.y < margin ? -Math.ceil((margin - g.y) / 5)
      : g.y > innerHeight - margin ? Math.ceil((g.y - innerHeight + margin) / 5) : 0;
    if (scroll && g.moved) window.scrollBy(0, Math.max(-18, Math.min(18, scroll)));
    g.ghost.style.transform = 'translate3d(' + (g.x - g.ox) + 'px,' + (g.y - g.oy) + 'px,0)';
    const target = targetAt(g.x, g.y);
    if (target?.bucket !== g.bucket) { g.bucket = target?.bucket; hover(g.bucket ?? null); }
    g.frame = requestAnimationFrame(paint);
  };
  const activate = () => {
    const g = gesture;
    if (!g || g.active) return;
    clearTimeout(g.timer);
    g.active = true;
    const rect = g.chip.getBoundingClientRect();
    g.ox = g.x0 - rect.left; g.oy = g.y0 - rect.top;
    const ghost = document.createElement('div');
    ghost.className = 'item-chip touch-ghost';
    ghost.setAttribute('aria-hidden', 'true');
    ghost.textContent = g.chip.textContent;
    ghost.style.width = rect.width + 'px';
    g.ghost = ghost; document.body.append(ghost);
    start(g.id); paint();
  };
  const end = (target = null) => {
    const g = gesture;
    if (!g) return;
    gesture = null; clearTimeout(g.timer);
    if (g.active) {
      cancelAnimationFrame(g.frame); g.ghost.remove(); cancelClick();
      finish(g.id, target);
    }
  };
  const down = e => {
    if (gesture) { end(); return; }
    suppressClick = false;
    const chip = chipOf(e.target);
    if (!chip || e.touches.length !== 1) return;
    const t = e.changedTouches[0];
    gesture = { id: chip.dataset.item, chip, finger: t.identifier, x0: t.clientX, y0: t.clientY,
      x: t.clientX, y: t.clientY, grip: !!e.target.closest('.item-grip'), moved: false, active: false };
    // A deliberate hold anywhere on the chip picks it up; a quick vertical
    // movement on its text scrolls the page. The grip works immediately.
    gesture.timer = setTimeout(activate, 240);
  };
  const track = e => {
    const g = gesture;
    if (!g || e.touches.length !== 1) { end(); return; }
    const t = Array.from(e.changedTouches).find(t => t.identifier === g.finger);
    if (!t) return;
    g.x = t.clientX; g.y = t.clientY;
    const dx = Math.abs(g.x - g.x0), dy = Math.abs(g.y - g.y0);
    if (Math.max(dx, dy) >= 5) g.moved = true;
    if (!g.active && g.moved) {
      if (!g.grip && dy >= dx) { end(); return; }
      activate();
    }
    if (g.active && e.cancelable) e.preventDefault();
  };
  const up = e => {
    const g = gesture;
    if (!g) return;
    const t = Array.from(e.changedTouches).find(t => t.identifier === g.finger);
    if (!t) return;
    if (g.active && e.cancelable) e.preventDefault();
    end(g.active && g.moved ? targetAt(t.clientX, t.clientY) : null);
  };
  const interrupt = () => end();
  const preventNative = e => { if (gesture && chipOf(e.target)) e.preventDefault(); };
  const preventMenu = e => { if (chipOf(e.target) && gesture) e.preventDefault(); };
  const click = e => { if (suppressClick && e.detail !== 0) { e.preventDefault(); e.stopPropagation(); } };
  const listeners = [
    [root, 'touchstart', down, {passive:true}], [root, 'touchmove', track, {passive:false}],
    [root, 'touchend', up, {passive:false}], [root, 'touchcancel', interrupt],
    [root, 'dragstart', preventNative, true], [root, 'contextmenu', preventMenu],
    [root, 'click', click, true], [window, 'blur', interrupt], [document, 'visibilitychange', interrupt],
  ];
  for (const [node, type, fn, options] of listeners) node.addEventListener(type, fn, options);
  return () => { interrupt(); clearTimeout(clickTimer); for (const [node,type,fn,options] of listeners) node.removeEventListener(type,fn,options); };
}
