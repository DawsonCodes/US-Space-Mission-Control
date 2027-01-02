// Turning and zooming the globe with a mouse, a finger or two, or the keyboard.
//
// `move` is told what to do: { grab, drag, release, zoom, lean, hover, pick, key }.
// This file only reads the events.

const TAP_MS = 450;
const TAP_MOVE = 7;

export function setupControls(canvas, move) {
  const fingers = new Map();
  let start = null;
  let last = null;
  let speed = [0, 0];
  let pinch = null;

  const at = (event) => {
    const box = canvas.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top, time: event.timeStamp };
  };
  const spread = () => {
    const [a, b] = [...fingers.values()];
    return { gap: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  };

  canvas.addEventListener("pointerdown", (event) => {
    if (event.pointerType === "mouse" && event.button > 2) return;
    canvas.setPointerCapture?.(event.pointerId);
    const p = at(event);
    fingers.set(event.pointerId, p);
    move.grab();
    if (fingers.size === 1) {
      start = { ...p, moved: false, leaning: event.button === 2 || event.shiftKey };
      last = p;
      speed = [0, 0];
    } else if (fingers.size === 2) {
      pinch = spread();
      if (start) start.moved = true;
    }
  });

  canvas.addEventListener("pointermove", (event) => {
    const p = at(event);
    if (!fingers.has(event.pointerId)) {
      if (event.pointerType === "mouse") move.hover(p);
      return;
    }
    fingers.set(event.pointerId, p);
    if (fingers.size === 2 && pinch) {
      const now = spread();
      if (now.gap > 0 && pinch.gap > 0) move.zoom(pinch.gap / now.gap, now, true);
      move.drag(now.x - pinch.x, now.y - pinch.y);
      pinch = now;
      return;
    }
    if (fingers.size !== 1 || !start) return;
    if (!start.moved && Math.hypot(p.x - start.x, p.y - start.y) < TAP_MOVE) return;
    if (!start.moved) {
      start.moved = true;
      canvas.classList.add("is-grabbing");
      last = p;
      move.hover(null);
      return;
    }
    const dx = p.x - last.x;
    const dy = p.y - last.y;
    const ms = Math.max(1, p.time - last.time);
    speed = [speed[0] * 0.6 + (dx / ms) * 0.4, speed[1] * 0.6 + (dy / ms) * 0.4];
    last = p;
    if (start.leaning) move.lean(dx, dy);
    else move.drag(dx, dy);
  });

  const finish = (event) => {
    if (!fingers.delete(event.pointerId)) return;
    pinch = null;
    if (fingers.size) {
      // One finger left from a pinch carries on as a drag from where it is.
      last = [...fingers.values()][0];
      speed = [0, 0];
      return;
    }
    canvas.classList.remove("is-grabbing");
    if (start && event.type === "pointerup") {
      const p = at(event);
      if (!start.moved && p.time - start.time < TAP_MS) move.pick(p, event.pointerType);
      // A pause before letting go means it should stay where it is.
      else if (start.moved && !start.leaning && last && p.time - last.time < 60) move.release(speed[0], speed[1]);
    }
    start = null;
  };
  canvas.addEventListener("pointerup", finish);
  canvas.addEventListener("pointercancel", finish);
  canvas.addEventListener("pointerleave", () => move.hover(null));
  canvas.addEventListener("contextmenu", (event) => event.preventDefault());

  canvas.addEventListener("wheel", (event) => {
    event.preventDefault();
    const lines = event.deltaMode === 1 ? 32 : event.deltaMode === 2 ? 400 : 1;
    const step = Math.max(-240, Math.min(240, event.deltaY * lines));
    move.zoom(Math.exp(step * (event.ctrlKey ? 0.01 : 0.0016)), at(event));
  }, { passive: false });
  canvas.addEventListener("dblclick", (event) => move.zoom(0.55, at(event)));

  const KEYS = {
    ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1]
  };
  canvas.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (KEYS[event.key]) move.key(...KEYS[event.key]);
    else if (event.key === "+" || event.key === "=") move.zoom(0.75, null);
    else if (event.key === "-" || event.key === "_") move.zoom(1.33, null);
    else if (event.key === "Home" || event.key === "0") move.home();
    else return;
    event.preventDefault();
  });
}
