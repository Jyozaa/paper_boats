import { createWater } from "./water.js";
import { OceanCamera } from "./camera.js";
import {
  drawHull,
  drawPaper,
  foldAngle,
  foldPoseAt,
  foldProgress,
  foldSteps,
  FOLD_SECONDS,
  HULL_CONTACT,
  hullPoint,
  PLAIN_PAPER,
  poseBounds,
  quantizedHull,
} from "./paper.js";
const ease = (n) => n * n * (3 - 2 * n);
const lerp = (a, b, t) => a + (b - a) * t;
const rand = (low, high) => low + Math.random() * (high - low);
const desktopPositions = [
  [0.25, 0.3, 1.0],
  [0.74, 0.25, 0.95],
  [0.51, 0.5, 1.08],
  [0.17, 0.65, 1.05],
  [0.82, 0.68, 0.89],
  [0.65, 0.79, 0.76],
];
const portraitPositions = [
  [0.27, 0.28, 0.84],
  [0.72, 0.4, 0.95],
  [0.29, 0.59, 1.03],
  [0.68, 0.74, 0.91],
  [0.68, 0.17, 0.68],
];

function brokenRing(ctx, x, y, rx, ry, phase, alpha, salt) {
  if (alpha < 0.015) return;
  ctx.fillStyle = `rgba(214,232,226,${alpha})`;
  const points = Math.max(26, Math.round(rx * 2.5));
  for (let i = 0; i < points; i++) {
    const angle = (i / points) * Math.PI * 2;
    const gap =
      Math.sin(angle * 5 + phase + salt) +
      0.52 * Math.cos(angle * 13 - salt * 4);
    if (gap < -0.36 || (i + salt) % 17 === 0) continue;
    const swell = 1 + 0.08 * Math.sin(angle * 3 + phase);
    const px = Math.round(x + Math.cos(angle) * rx * swell);
    const py = Math.round(y + Math.sin(angle) * ry * swell);
    ctx.fillRect(px, py, 1 + (gap > 0.65 ? 1 : 0), 1);
  }
}

function contact(ctx, pose, boat, time, pixel, alpha) {
  const keel = HULL_CONTACT.map((point) => hullPoint(pose, point));
  ctx.globalAlpha = alpha;
  for (let side = 0; side < 2; side++) {
    const a = keel[side],
      b = keel[side + 1];
    const span = Math.ceil(Math.abs(b.x - a.x) / pixel);
    for (let i = 0; i < span; i++) {
      const t = i / span;
      const x = Math.round(lerp(a.x, b.x, t) / pixel);
      const y = Math.floor(lerp(a.y, b.y, t) / pixel - 0.18);
      ctx.fillStyle = "rgba(51,89,105,.36)";
      ctx.fillRect(x, y, 1, 1);
      if ((i + side * 3) % 6 < 3) {
        ctx.fillStyle = "rgba(65,107,122,.20)";
        ctx.fillRect(x, y + 1, 1, 1);
      }
    }
  }
  const velocity = Math.hypot(boat.vx, boat.vy);
  if (velocity > 0.35) {
    const k = pose.size / pixel;
    const dx = boat.vx / velocity,
      dy = boat.vy / velocity;
    for (let i = 0; i < 9; i++) {
      const pulse = 0.8 + Math.sin(time * 1.7 + i * 4 + boat.seed) * 0.19;
      const distance = (0.33 + i * 0.035) * k;
      const cross = ((i % 3) - 1) * (0.047 + i * 0.002) * k;
      const x = Math.round(pose.x / pixel - dx * distance - dy * cross);
      const y = Math.round(
        pose.y / pixel - dy * distance * 0.63 + dx * cross + 1,
      );
      ctx.fillStyle = `rgba(212,230,225,${(0.2 - i * 0.017) * pulse})`;
      ctx.fillRect(x, y, 1 + (i % 3 === 0), 1);
    }
  }
  ctx.globalAlpha = 1;
}

export class Ocean {
  constructor(canvas, targets, options) {
    this.canvas = canvas;
    this.targets = targets;
    this.options = options;
    this.water = createWater(document.querySelector("#water"));
    this.paperCanvas = document.querySelector("#paper-motion");
    this.paperContext = this.paperCanvas.getContext("2d");
    this.camera = new OceanCamera();
    this.context = canvas.getContext("2d");
    this.reduced = matchMedia("(prefers-reduced-motion: reduce)");
    this.visible = !document.hidden;
    this.boats = [];
    this.pool = [];
    this.ripples = [];
    this.clock = 0;
    this.width = 0;
    this.height = 0;
    this.pixel = 2;
    this.samples = [];
    this.qualityTime = 0;
    this.mode = "day";
    this.resetObserver = new ResizeObserver(() => this.resize());
    this.resetObserver.observe(canvas);
    this.changeVisibility = () => {
      this.visible = !document.hidden;
      this.last = 0;
      cancelAnimationFrame(this.frame);
      if (this.visible) this.frame = requestAnimationFrame(this.tick);
    };
    this.reducedListener = () => {
      if (this.reduced.matches && this.transition) this.finish();
      this.options.motion?.(this.reduced.matches);
    };
    document.addEventListener("visibilitychange", this.changeVisibility);
    this.reduced.addEventListener("change", this.reducedListener);
    this.resize();
    if (this.visible) this.frame = requestAnimationFrame(this.tick);
  }

  resize() {
    const width = this.canvas.clientWidth;
    const height = this.canvas.clientHeight;
    if (!width || !height) return;
    if (width === this.width && height === this.height) return;
    this.width = width;
    this.height = height;
    this.camera.resize(width, height);
    this.pixel = Math.max(2, Math.ceil(Math.sqrt((width * height) / 600000)));
    this.resizeBuffers();
    for (const boat of this.boats) boat.size = this.boatSize(boat.factor);
    this.options.layout?.();
    if (this.visible) this.paint();
  }

  resizeBuffers() {
    const w = Math.ceil(this.width / this.pixel);
    const h = Math.ceil(this.height / this.pixel);
    this.canvas.width = w;
    this.canvas.height = h;
    this.water.resize(w, h);
    // Keep letter linework at a stable pitch even if the ocean adapts.
    this.paperCanvas.width = Math.ceil(this.width / 2);
    this.paperCanvas.height = Math.ceil(this.height / 2);
    this.context.imageSmoothingEnabled = false;
    this.paperContext.imageSmoothingEnabled = false;
  }

  zoom(scale, x, y, anchor) {
    if (scale === undefined) this.camera.reset();
    else if (!this.camera.zoom(scale, x, y, anchor)) return;
    this.options.zoom?.(this.camera.scale);
    this.paint();
  }

  boatSize(factor = 1) {
    return (
      Math.max(
        46,
        Math.min(106, this.width * (this.width < this.height ? 0.147 : 0.072)),
      ) * factor
    );
  }

  get density() {
    return this.width <= 360
      ? 3
      : this.width < this.height
        ? 4
        : 5 + Number(this.width > 1920);
  }

  setPool(pool, reset = false) {
    this.pool = pool;
    if (reset) {
      for (const boat of this.boats) boat.button?.remove();
      this.boats = [];
      this.nextArrival = 0;
    }
    const available = new Set(pool.map((item) => item.id));
    for (const boat of this.boats) {
      if (!boat.personal && !available.has(boat.id)) boat.departing = true;
    }
    const positions =
      this.width < this.height ? portraitPositions : desktopPositions;
    if (!this.boats.length) {
      for (const [index, entry] of pool.slice(0, this.density).entries()) {
        const [x, y, factor] = positions[index];
        const world = this.camera.unproject(x * this.width, y * this.height);
        this.add(entry, world.x, world.y, factor);
      }
      this.nextArrival = this.clock + 8;
    }
    if (this.visible) this.paint();
  }

  add(letter, x, y, factor = 1, options = {}) {
    const boat = {
      ...letter,
      x,
      y,
      factor,
      size: this.boatSize(factor),
      seed: rand(0.4, 14),
      heading: options.heading ?? rand(-0.1, 0.07),
      vx: rand(2.6, 4.5),
      vy: rand(-1.4, 1.6),
      alpha: 1,
      hover: 0,
      kick: 0,
      lift: 0,
      paper: PLAIN_PAPER,
      ...options,
    };
    if (!boat.personal) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "boat-target";
      button.setAttribute("aria-label", "Open paper boat");
      button.dataset.boatId = boat.id;
      button.addEventListener("click", (event) => {
        const selected = event.detail
          ? this.nearestTarget(event.clientX, event.clientY)
          : boat;
        if (selected) this.options.open(selected);
      });
      const highlight = () => {
        boat.highlight = true;
      };
      button.addEventListener("pointerenter", (event) => {
        if (event.pointerType === "mouse") highlight();
      });
      button.addEventListener("pointerleave", () => {
        boat.highlight = false;
      });
      button.addEventListener("focus", highlight);
      button.addEventListener("blur", () => {
        boat.highlight = false;
      });
      this.targets.append(button);
      boat.button = button;
    }
    this.boats.push(boat);
    return boat;
  }

  remove(boat) {
    boat.button?.remove();
    this.boats = this.boats.filter((item) => item !== boat);
  }

  nearestTarget(x, y) {
    let candidate;
    let nearest = Infinity;
    for (const boat of this.boats) {
      if (!boat.hit || boat.button.tabIndex < 0) continue;
      const { cx, cy, w, h } = boat.hit;
      if (Math.abs(cx - x) > w / 2 || Math.abs(cy - y) > h / 2) continue;
      const distance = Math.hypot((x - cx) / w, (y - cy) / h);
      if (distance < nearest) {
        nearest = distance;
        candidate = boat;
      }
    }
    return candidate;
  }

  ripple(x, y, strength = 1, disturb = true) {
    this.ripples.push({
      x,
      y,
      strength,
      since: this.clock,
      seed: Math.round(rand(0, 14)),
    });
    if (this.ripples.length > 26) this.ripples.shift();
    if (disturb && !this.reduced.matches) {
      for (const boat of this.boats) {
        const dx = boat.x - x,
          dy = boat.y - y;
        const d = Math.hypot(dx, dy);
        if (d < 135 && d > 0) {
          const force = (1 - d / 135) * strength;
          boat.vx += (dx / d) * force * 3.1;
          boat.vy += (dy / d) * force * 1.8;
          boat.kick = Math.max(boat.kick, force);
        }
      }
    }
  }

  environment(mode) {
    this.mode = mode;
  }

  sheet() {
    return this.options.sheet();
  }

  // Between crease actions the same closed mesh is anchored through its keel.
  animate(
    type,
    { boat, startAngle = 0, landing, factor = 1, heading = 0 } = {},
  ) {
    const timings = {
      fold: FOLD_SECONDS,
      unfold: FOLD_SECONDS * 0.87,
      pickup: 0.86,
      place: 0.82,
    };
    const duration = timings[type];
    if (type === "pickup") {
      this.ripple(boat.x, boat.y, 0.78, false);
      this.remove(boat);
    }
    return new Promise((resolve) => {
      this.transition = {
        type,
        boat,
        landing,
        startAngle,
        factor,
        heading,
        duration,
        from: boat?.rendered,
        view: [this.width, this.height],
        start: this.clock,
        resolve,
        lastStep: -1,
      };
      if (this.reduced.matches) this.finish();
      else this.paintForeground();
    });
  }

  landingPose(tr) {
    const { x, y } = tr.landing();
    return quantizedHull(
      x,
      y,
      this.boatSize(tr.factor) * this.camera.scale,
      tr.heading,
      this.pixel,
    );
  }

  showPose(phase, bounds) {
    this.paperCanvas.dataset.pose = phase;
    if (bounds) this.paperCanvas.dataset.bounds = JSON.stringify(bounds);
  }

  finish() {
    const tr = this.transition;
    if (!tr) return;
    this.transition = null;
    if (tr.type === "unfold") {
      this.foreground = "open";
      this.paintForeground();
      tr.resolve();
    } else if (tr.type === "place") {
      const pose = this.landingPose(tr);
      this.foreground = pose;
      this.paintForeground();
      tr.resolve({
        ...this.camera.unproject(pose.x, pose.y),
        heading: pose.angle,
        rendered: pose,
      });
    } else {
      this.foreground = "folded";
      this.paintForeground();
      tr.resolve();
    }
  }

  clearForeground() {
    this.foreground = null;
    this.lastHeldPose = null;
    this.paperContext.clearRect(
      0,
      0,
      this.paperCanvas.width,
      this.paperCanvas.height,
    );
  }

  advance(dt) {
    const boats = this.boats;
    for (let a = 0; a < boats.length; a++) {
      for (let b = a + 1; b < boats.length; b++) {
        const first = boats[a],
          second = boats[b];
        const dx = second.x - first.x;
        const dy = (second.y - first.y) * 1.9;
        const distance = Math.hypot(dx, dy);
        const safe = (first.size + second.size) * 0.61;
        if (distance && distance < safe) {
          const pressure = (1 - distance / safe) ** 2 * 26 * dt;
          first.vx -= (dx / distance) * pressure;
          second.vx += (dx / distance) * pressure;
          first.vy -= (dy / distance) * pressure * 0.55;
          second.vy += (dy / distance) * pressure * 0.55;
        }
      }
    }

    for (const boat of boats) {
      if (this.reserved === boat) continue;
      const field =
        Math.sin(boat.x * 0.006 + boat.y * 0.009 + this.clock * 0.09) +
        0.48 * Math.cos(boat.y * 0.025 - this.clock * 0.13 + boat.seed);
      const vx =
        4.1 + field * 2.5 + Math.sin(boat.seed + this.clock * 0.074) * 1.9;
      const vy =
        1.3 * Math.cos(boat.x * 0.012 + this.clock * 0.17 + boat.seed) +
        field * 0.94;
      boat.vx += (vx - boat.vx) * dt * 0.32;
      boat.vy += (vy - boat.vy) * dt * 0.34;
      boat.x += boat.vx * dt;
      boat.y += boat.vy * dt;
      boat.kick *= Math.exp(-dt * 1.45);
      boat.hover +=
        ((boat.highlight ? 1 : 0) - boat.hover) * Math.min(1, dt * 4);
      if (boat.departing) boat.alpha = Math.max(0, boat.alpha - dt * 0.32);
      const margin = boat.size * 1.05 + this.width * 0.44;
      // Retain vessels outside the current camera until they leave the
      // shared drift area. Camera commands alone never reroll the pool.
      this.driftEdge = Math.max(
        this.driftEdge ?? this.width,
        this.camera.x + this.width / this.camera.scale,
      );
      if (boat.alpha === 0 || boat.x > this.driftEdge + margin)
        this.remove(boat);
    }
    if (
      this.clock > this.nextArrival &&
      this.boats.filter((boat) => !boat.personal).length < this.density
    ) {
      const present = new Set(this.boats.map((boat) => boat.id));
      const candidates = this.pool.filter(
        (letter) => !present.has(letter.id) && this.reserved?.id !== letter.id,
      );
      if (candidates.length) {
        const item = this.options.choose(candidates);
        const point = this.camera.unproject(
          -this.boatSize() * 0.7,
          this.height * rand(0.22, 0.8),
        );
        this.add(item, point.x, point.y, rand(0.82, 1.05));
      }
      this.nextArrival = this.clock + rand(3, 7);
    }
  }

  paintBoats(time) {
    const p = this.pixel;
    const ctx = this.context;
    for (const boat of this.boats) {
      const phase = time * 1.04 + boat.seed;
      const roll = this.reduced.matches
        ? 0
        : Math.sin(phase * 0.85) *
          (0.026 + boat.hover * 0.008 + boat.kick * 0.065);
      const world = this.camera.project(boat.x, boat.y);
      const pose =
        boat.rendered && this.reserved === boat && !this.transition
          ? quantizedHull(
              world.x,
              world.y,
              boat.size * this.camera.scale,
              boat.rendered.angle,
              p,
            )
          : (boat.landedPose ??
            quantizedHull(
              world.x,
              world.y,
              boat.size * this.camera.scale,
              boat.heading + roll,
              p,
            ));
      const exact = Boolean(boat.landedPose);
      boat.landedPose = null;
      if (exact) boat.heading = pose.angle - roll;
      boat.rendered = pose;
      if (
        world.x + pose.size >= 0 &&
        world.x - pose.size <= this.width &&
        world.y + pose.size >= 0 &&
        world.y - pose.size <= this.height
      ) {
        // Foreground paper can cross another vessel on the way down. Blend
        // back its silhouette while they occupy the same part of the view.
        const held = this.lastHeldPose;
        const distance = held
          ? Math.hypot(pose.x - held.x, (pose.y - held.y) * 1.72)
          : Infinity;
        const alpha =
          boat.alpha *
          (1 -
            0.57 *
              Math.max(
                0,
                1 - distance / Math.max(80, (held?.size ?? 0) * 0.53),
              ));
        contact(ctx, pose, boat, time, p, alpha);
        drawHull(ctx, pose, p, alpha);
      }
      if (!boat.button) continue;
      const w = Math.max(44, pose.size + 8);
      const h = Math.max(44, pose.size * 0.46 + 11);
      const cx = pose.x,
        cy = pose.y - pose.size * 0.21;
      const visible =
        cx + pose.size * 0.5 > 0 &&
        cx - pose.size * 0.5 < this.width &&
        pose.y + 4 > 0 &&
        pose.y - pose.size * 0.49 < this.height &&
        !boat.departing;
      boat.hit = { cx, cy, w, h };
      boat.button.tabIndex = visible ? 0 : -1;
      boat.button.hidden = !visible;
      boat.button.style.width = w + "px";
      boat.button.style.height = h + "px";
      boat.button.style.transform = `translate(${cx - w / 2}px,${cy - h / 2}px)`;
    }
  }

  paintRipples() {
    const ctx = this.context;
    const p = this.pixel;
    this.ripples = this.ripples.filter((wave) => this.clock - wave.since < 2);
    for (const wave of this.ripples) {
      const t = (this.clock - wave.since) / 2;
      const fade = Math.sin(Math.PI * Math.min(1, t * 1.05)) * (1 - t);
      const point = this.camera.project(wave.x, wave.y);
      const radius =
        ((5 + 40 * (1 - Math.exp(-t * 2.1)) * wave.strength) *
          this.camera.scale) /
        p;
      brokenRing(
        ctx,
        point.x / p,
        point.y / p,
        radius,
        radius * 0.41,
        t * 2,
        fade * wave.strength * 0.76,
        wave.seed,
      );
      if (t > 0.14)
        brokenRing(
          ctx,
          point.x / p,
          point.y / p,
          radius * 0.75,
          radius * 0.24,
          t * 2,
          fade * wave.strength * 0.29,
          wave.seed + 2,
        );
    }
  }

  paintForeground() {
    const ctx = this.paperContext;
    ctx.clearRect(0, 0, this.paperCanvas.width, this.paperCanvas.height);
    const tr = this.transition;
    this.lastHeldPose = null;
    if (!tr && !this.foreground) return;
    const flat = this.sheet();
    // Use the same padded panel geometry and centre as the real letter.
    const held = foldPoseAt(flat);
    if (!tr) {
      if (this.foreground === "open") {
        drawPaper(ctx, 0, flat, 2);
        this.showPose("open", poseBounds(flat));
      } else {
        const pose = this.foreground === "folded" ? held : this.foreground;
        this.paintFloatingPose(pose);
        this.showPose(this.foreground === "folded" ? "folded" : "landed", pose);
      }
      return;
    }

    const t = Math.min(1, Math.max(0, (this.clock - tr.start) / tr.duration));
    const easeTime = ease(t);
    if (tr.type === "pickup" || tr.type === "place") {
      let from = held,
        to;
      if (tr.type === "pickup") {
        const start = this.camera.project(tr.boat.x, tr.boat.y);
        from =
          tr.view[0] === this.width && tr.view[1] === this.height && tr.from
            ? tr.from
            : quantizedHull(
                start.x,
                start.y,
                this.boatSize(tr.boat.factor) * this.camera.scale,
                tr.boat.heading,
                this.pixel,
              );
        to = held;
      } else to = this.landingPose(tr);
      const lift =
        Math.sin(t * Math.PI) *
        (tr.type === "place"
          ? Math.min(34, this.height * 0.095)
          : Math.min(11, this.height * 0.03));
      const pose = {
        x: lerp(from.x, to.x, easeTime),
        y: lerp(from.y, to.y, easeTime) - lift,
        size: lerp(from.size, to.size, easeTime),
        angle: lerp(from.angle, to.angle, easeTime),
      };
      this.paintFloatingPose(pose);
      if (t === 0) this.showPose(tr.type, from);
    } else {
      const progress = foldProgress(
        (tr.type === "unfold" ? 1 - t : t) * FOLD_SECONDS,
      );
      const angle = foldAngle(tr.startAngle, progress);
      if (progress === 7) this.paintFloatingPose(held);
      else drawPaper(ctx, progress, { ...flat, angle }, 2);
      if (t === 0)
        this.showPose(
          tr.type,
          progress === 0 ? poseBounds({ ...flat, angle }) : held,
        );
      const step = Math.min(6, Math.floor(progress));
      if (step !== tr.lastStep) {
        tr.lastStep = step;
        this.options.crease(foldSteps[step], tr.type);
      }
    }
    if (t === 1) this.finish();
  }

  paintFloatingPose(pose) {
    this.lastHeldPose = pose;
    // Native ocean texels are retained through pickup and splashdown.
    const pixel = this.pixel;
    if (pixel === 2) {
      const quantized = quantizedHull(
        pose.x,
        pose.y,
        pose.size,
        pose.angle,
        pixel,
      );
      drawHull(this.paperContext, quantized, pixel);
    } else {
      drawHull(
        this.context,
        quantizedHull(pose.x, pose.y, pose.size, pose.angle, pixel),
        pixel,
      );
    }
  }

  paint() {
    const restricted = this.reduced.matches;
    const time = restricted ? 0 : this.clock;
    const light =
      this.mode === "evening"
        ? 1
        : this.mode === "day"
          ? 0
          : this.mode === "rain"
            ? 0.37
            : (1 - Math.cos(time / 96)) * 0.27;
    this.water.draw(time, light, this.mode === "rain" ? 1 : 0, this.camera);
    this.context.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.paintRipples();
    this.paintBoats(time);
    this.paintForeground();
  }

  tick = (timestamp) => {
    if (!this.visible) return;
    this.frame = requestAnimationFrame(this.tick);
    const restricted = this.reduced.matches;
    const elapsed = this.last
      ? (timestamp - this.last) / 1000
      : restricted
        ? 0.084
        : 0.016;
    if (restricted && elapsed < 0.083) return;
    this.last = timestamp;
    const dt = Math.min(0.12, elapsed);
    this.clock += dt;
    if (!restricted) this.advance(dt);
    if (this.mode === "rain" && !restricted && Math.random() < dt * 9) {
      const point = this.camera.unproject(
        rand(0, this.width),
        rand(0, this.height),
      );
      this.ripple(point.x, point.y, rand(0.18, 0.42), false);
    }
    this.paint();
    this.options.sway?.(dt, restricted);

    if (!restricted && elapsed < 0.2) {
      this.samples.push(elapsed);
      if (this.samples.length > 120) this.samples.shift();
      if (this.clock - this.qualityTime > 6 && this.samples.length >= 80) {
        this.qualityTime = this.clock;
        if (
          this.samples.filter((sample) => sample > 0.024).length > 75 &&
          this.pixel < 4
        ) {
          this.pixel++;
          if (!this.transition && !this.foreground) this.resizeBuffers();
          else this.pixel--;
        }
      }
    }
  };

  dispose() {
    cancelAnimationFrame(this.frame);
    this.resetObserver.disconnect();
    this.water.dispose();
    document.removeEventListener("visibilitychange", this.changeVisibility);
    this.reduced.removeEventListener("change", this.reducedListener);
  }
}
