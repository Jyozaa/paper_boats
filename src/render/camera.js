export const MIN_ZOOM = 0.7;
export const MAX_ZOOM = 1.5;

export class OceanCamera {
  scale = 1;
  x = 0;
  y = 0;
  width = 0;
  height = 0;
  homeX = 0;
  homeY = 0;

  resize(width, height) {
    if (this.width) {
      this.homeX -= (width - this.width) / 2;
      this.homeY -= (height - this.height) / 2;
      this.x -= (width - this.width) / (2 * this.scale);
      this.y -= (height - this.height) / (2 * this.scale);
    }
    this.width = width;
    this.height = height;
  }

  project(x, y) {
    return { x: (x - this.x) * this.scale, y: (y - this.y) * this.scale };
  }

  unproject(x, y) {
    return { x: this.x + x / this.scale, y: this.y + y / this.scale };
  }

  zoom(scale, x = this.width / 2, y = this.height / 2, anchor) {
    const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, scale));
    if (Math.abs(this.scale - next) < 0.0001) return false;
    const world = anchor ?? this.unproject(x, y);
    this.scale = next;
    const limit = (value, home, span) => {
      const centre = home + span / 2 - span / (2 * next);
      return Math.min(
        centre + span * 0.46,
        Math.max(centre - span * 0.46, value),
      );
    };
    this.x = limit(world.x - x / next, this.homeX, this.width);
    this.y = limit(world.y - y / next, this.homeY, this.height);
    return true;
  }

  reset() {
    this.scale = 1;
    this.x = this.homeX;
    this.y = this.homeY;
  }
}

export function connectOceanInput(root, ocean, { enabled, ripple }) {
  const pointers = new Map();
  let pinch;
  let suppressClick = false;
  let lastWheel = -Infinity;
  const onWater = (target) => target.closest("#scene, .boat-target");
  const midpoint = (a, b) => ({
    x: (a.clientX + b.clientX) / 2,
    y: (a.clientY + b.clientY) / 2,
    span: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
  });

  root.addEventListener(
    "wheel",
    (event) => {
      if (
        !enabled() ||
        !onWater(event.target) ||
        event.ctrlKey ||
        event.metaKey ||
        Math.abs(event.deltaX) > Math.abs(event.deltaY) ||
        !event.deltaY
      )
        return;
      event.preventDefault();
      lastWheel = performance.now();
      const units =
        event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? ocean.height : 1;
      ocean.zoom(
        ocean.camera.scale * Math.exp(-event.deltaY * units * 0.00145),
        event.clientX,
        event.clientY,
      );
    },
    { passive: false },
  );

  root.addEventListener("pointerdown", (event) => {
    if (!enabled() || event.button !== 0 || !onWater(event.target)) return;
    if (!pointers.size) suppressClick = false;
    pointers.set(event.pointerId, { initial: event, current: event });
    if (event.pointerType === "touch" && pointers.size === 2) {
      const [a, b] = [...pointers.values()].map((point) => point.current);
      const start = midpoint(a, b);
      pinch = {
        span: start.span,
        scale: ocean.camera.scale,
        anchor: ocean.camera.unproject(start.x, start.y),
      };
      suppressClick = true;
    }
  });
  window.addEventListener("pointermove", (event) => {
    const point = pointers.get(event.pointerId);
    if (!point) return;
    point.current = event;
    if (!pinch || pointers.size !== 2 || !enabled()) return;
    const [a, b] = [...pointers.values()].map((pointer) => pointer.current);
    const now = midpoint(a, b);
    if (pinch.span < 12 || Math.abs(now.span - pinch.span) < 7) return;
    ocean.zoom(
      (pinch.scale * now.span) / pinch.span,
      now.x,
      now.y,
      pinch.anchor,
    );
  });
  function end(event) {
    const point = pointers.get(event.pointerId);
    if (!point) return;
    pointers.delete(event.pointerId);
    if (pointers.size < 2) pinch = null;
    if (
      event.type === "pointerup" &&
      !suppressClick &&
      enabled() &&
      point.initial.target.id === "scene" &&
      event.target.id === "scene" &&
      performance.now() - lastWheel > 170 &&
      Math.hypot(
        point.initial.clientX - event.clientX,
        point.initial.clientY - event.clientY,
      ) < 10
    ) {
      ripple(event.clientX, event.clientY);
    }
  }
  window.addEventListener("pointerup", end);
  window.addEventListener("pointercancel", end);
  window.addEventListener("blur", () => {
    pointers.clear();
    pinch = null;
  });
  root.addEventListener(
    "click",
    (event) => {
      if (event.detail && onWater(event.target) && suppressClick) {
        event.preventDefault();
        event.stopPropagation();
      }
    },
    true,
  );
}
