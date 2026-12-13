import { createWater } from "./water.js";
import {
  boatSprite,
  drawFold,
  foldSteps,
  materials,
  paperInk,
} from "./paper.js";

const ease = (n) => n * n * (3 - 2 * n);
const lerp = (a, b, t) => a + (b - a) * t;
const rand = (low, high) => low + Math.random() * (high - low);
const day = 86400000;
const isAged = (letter) => Date.now() - letter.created > 35 * day;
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
  ctx.fillStyle = `rgba(168,208,207,${alpha})`;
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

function contact(ctx, boat, time, pixel) {
  const x = Math.round(boat.x / pixel);
  const y = Math.round((boat.y + boat.size * 0.137) / pixel);
  const radius = (boat.size / pixel) * 0.58;
  const wind = boat.seed * 5.4 + time * 0.82;
  const tint = materials[boat.paper].rgb;
  const gap = (boat.lift || 0) / pixel;
  ctx.save();
  ctx.globalAlpha = boat.alpha;
  ctx.fillStyle = `rgba(13,44,56,${0.27 / (1 + gap * 0.075)})`;
  for (let line = -5; line < 6; line++) {
    const span = Math.round((Math.sqrt(36 - line * line) / 6) * radius * 0.91);
    ctx.fillRect(x - span - 2, y + line, span * 2, 1);
  }
  for (let line = 1; line < radius * 0.52; line++) {
    const strength = ((1 - line / (radius * 0.55)) * 0.49) / (1 + gap * 0.08);
    const offset = Math.sin(line * 0.49 + wind) * (3 + line * 0.13);
    const span = radius * Math.sqrt(Math.max(0, 1 - line / (radius * 0.54)));
    for (let fragment = -3; fragment <= 3; fragment++) {
      const shape =
        Math.cos(line * 6.8 + fragment * 7.9 + boat.seed * 3) +
        0.65 * Math.sin(wind + fragment);
      if (shape < -0.3) continue;
      const start = Math.round(x + offset + span * fragment * 0.235);
      ctx.fillStyle = `rgba(${tint.join(",")},${strength * (0.38 + shape * 0.27)})`;
      ctx.fillRect(
        start,
        y + line,
        Math.max(1, Math.round(span * (0.08 + 0.07 * shape))),
        line % 5 === 0 ? 2 : 1,
      );
    }
  }
  for (let ring = 0; ring < 3; ring++) {
    const drift = Math.hypot(boat.vx, boat.vy);
    const stretch = (Math.min(radius * 0.35, drift * 0.7) * ring) / 3;
    const spread = radius * (0.92 + ring * 0.215) + 2.4 * Math.sin(wind + ring);
    brokenRing(
      ctx,
      x - boat.vx * ring * 0.19,
      y - boat.vy * ring * 0.15,
      spread + stretch,
      spread * (0.19 + 0.012 * ring),
      wind + ring,
      (0.33 + 0.12 * (boat.hover ?? 0)) / (1 + ring * 0.52 + gap * 0.18),
      ring + Math.round(boat.seed),
    );
  }
  ctx.restore();
}

export class Ocean {
  constructor(canvas, targets, options) {
    this.canvas = canvas;
    this.targets = targets;
    this.options = options;
    this.water = createWater(document.querySelector("#water"));
    this.waterCanvas = document.querySelector("#water");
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
    this.restoreWater = () => {
      this.water = createWater(document.querySelector("#water"));
      this.waterCanvas = document.querySelector("#water");
      this.resize();
    };
    this.reducedListener = () => {
      if (this.transition) this.finish();
    };
    this.waterCanvas.addEventListener(
      "webglcontextrestored",
      this.restoreWater,
    );
    this.waterCanvas.addEventListener("webglcontextlost", (event) =>
      event.preventDefault(),
    );
    document.addEventListener("visibilitychange", this.changeVisibility);
    this.reduced.addEventListener("change", this.reducedListener);
    this.resize();
    if (this.visible) this.frame = requestAnimationFrame(this.tick);
  }

  resize() {
    const width = this.canvas.clientWidth;
    const height = this.canvas.clientHeight;
    if (!width || !height) return;
    const sx = width / (this.width || width);
    const sy = height / (this.height || height);
    for (const boat of this.boats) {
      boat.x *= sx;
      boat.y *= sy;
      boat.size = this.boatSize(boat.factor, width, height);
    }
    this.width = width;
    this.height = height;
    this.pixel = Math.max(2, Math.ceil(Math.sqrt((width * height) / 600000)));
    this.canvas.width = this.waterCanvas.width = Math.ceil(width / this.pixel);
    this.canvas.height = this.waterCanvas.height = Math.ceil(
      height / this.pixel,
    );
    this.context.imageSmoothingEnabled = false;
  }

  boatSize(factor, width = this.width, height = this.height) {
    return (
      Math.max(78, Math.min(176, width * (width < height ? 0.245 : 0.119))) *
      factor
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
        this.add(entry, x * this.width, y * this.height, factor);
      }
      this.nextArrival = this.clock + 8;
    }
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
      age: isAged(letter),
      ...options,
    };
    if (!boat.personal) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "boat-target";
      button.setAttribute(
        "aria-label",
        `Open ${materials[boat.paper].label.toLowerCase()} paper boat`,
      );
      button.addEventListener("click", () => this.options.open(boat));
      const highlight = () => {
        boat.highlight = true;
        if (!this.reduced.matches)
          this.ripple(boat.x, boat.y + boat.size * 0.12, 0.33, false);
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

  center() {
    return { x: this.width / 2, y: this.height * 0.47 };
  }

  sheetSize() {
    return Math.min(416, (this.width - 42) * 0.925, this.height * 0.56);
  }

  // Motion is a sequence of short physical poses. The last pose hands the same paper
  // material, size and direction to the floating simulation at the contact point.
  animate(type, letter, { boat, size, x, y } = {}) {
    const center = this.center();
    const spec = {
      fold: [
        0,
        7,
        3.65,
        this.sheetSize(),
        Math.min(this.width * 0.52, 290),
        0,
        -0.036,
      ],
      unfold: [
        7,
        0,
        2.7,
        Math.min(this.width * 0.52, 290),
        this.sheetSize(),
        -0.036,
        0,
      ],
      pickup: [
        7,
        7,
        0.88,
        boat?.size,
        Math.min(this.width * 0.52, 290),
        boat?.angle,
        -0.036,
      ],
      place: [
        7,
        7,
        0.86,
        Math.min(this.width * 0.52, 290),
        size,
        -0.036,
        boat?.heading ?? -0.042,
      ],
    }[type];
    const [fromFold, toFold, duration, fromSize, toSize, fromAngle, toAngle] =
      spec;
    const reverse = type === "place";
    const from =
      type === "pickup" ? { x: boat.x, y: boat.y - boat.bob } : center;
    const to = reverse
      ? { x: x ?? center.x, y: y ?? center.y + this.height * 0.065 }
      : center;
    const time = this.reduced.matches ? 0.01 : duration;
    if (type === "pickup") {
      this.ripple(boat.x, boat.y + boat.size * 0.12, 0.8);
      this.remove(boat);
    }
    return new Promise((resolve) => {
      this.transition = {
        type,
        letter,
        from,
        to,
        fromFold,
        toFold,
        fromSize,
        toSize,
        fromAngle,
        toAngle,
        duration: time,
        start: this.clock,
        resolve,
        lastStep: -1,
        ink:
          ["fold", "unfold"].includes(type) && letter.body
            ? paperInk(letter.paper, letter.body, isAged(letter))
            : undefined,
      };
      if (time < 0.02) this.finish();
    });
  }

  finish() {
    const transition = this.transition;
    if (!transition) return;
    this.transition = null;
    this.foreground =
      transition.toFold === 7 && transition.type !== "place"
        ? {
            ...transition.to,
            size: transition.toSize,
            angle: transition.toAngle,
            letter: transition.letter,
          }
        : null;
    transition.resolve({
      ...transition.to,
      size: transition.toSize,
      heading: transition.toAngle,
    });
  }

  clearForeground() {
    this.foreground = null;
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
      const margin = boat.size * 1.05;
      if (
        boat.alpha === 0 ||
        boat.x > this.width + margin ||
        boat.y < -margin ||
        boat.y > this.height + margin
      )
        this.remove(boat);
    }
    if (
      this.clock > this.nextArrival &&
      this.boats.filter((boat) => !boat.personal).length < this.density
    ) {
      const present = new Set(this.boats.map((boat) => boat.id));
      const candidates = this.pool.filter((letter) => !present.has(letter.id));
      if (candidates.length) {
        const item = this.options.choose(candidates);
        this.add(
          item,
          -this.boatSize(1) * 0.7,
          this.height * rand(0.22, 0.8),
          rand(0.82, 1.05),
        );
      }
      this.nextArrival = this.clock + rand(3, 7);
    }
  }

  paintBoats(time) {
    const p = this.pixel;
    const ctx = this.context;
    const held = this.transition || this.foreground;
    const center = this.center();
    for (const boat of this.boats) {
      const phase = time * 1.09 + boat.seed;
      boat.bob = this.reduced.matches
        ? 0
        : 1.75 * Math.sin(phase) +
          Math.cos(phase * 0.57) * 0.82 +
          boat.hover * 2;
      boat.angle =
        boat.heading +
        (this.reduced.matches
          ? 0
          : Math.sin(phase * 0.85) *
            (0.033 + boat.hover * 0.012 + boat.kick * 0.12));
      // The hand-held paper is in front of the water. Sink nearby silhouettes
      // into the background briefly so their hulls never read as extra folds.
      const distance = Math.hypot(
        boat.x - center.x,
        (boat.y - center.y) * 1.32,
      );
      const target = held ? 0.72 * Math.max(0, 1 - distance / 260) ** 0.68 : 0;
      boat.foregroundShade = lerp(boat.foregroundShade || 0, target, 0.15);
      const alpha = boat.alpha;
      boat.alpha *= 1 - boat.foregroundShade;
      contact(ctx, boat, time, p);
      const sprite = boatSprite(
        boat.paper,
        boat.size / p,
        boat.angle,
        boat.age,
      );
      const x = Math.round(boat.x / p - sprite.width / 2);
      const y = Math.round((boat.y - boat.bob) / p - sprite.height * 0.58);
      ctx.globalAlpha = boat.alpha;
      ctx.drawImage(sprite, x, y);
      ctx.globalAlpha = 1;
      boat.alpha = alpha;
      if (boat.button) {
        const width = Math.max(52, boat.size * 0.96);
        const height = Math.max(49, boat.size * 0.54);
        const safe =
          boat.x + width / 2 > 12 &&
          boat.x - width / 2 < this.width - 12 &&
          boat.y > 48 &&
          boat.y < this.height - 38;
        boat.button.tabIndex = safe && !boat.departing ? 0 : -1;
        boat.button.style.width = width + "px";
        boat.button.style.height = height + "px";
        boat.button.style.transform = `translate(${Math.round(boat.x - width / 2)}px,${Math.round(boat.y - height * 0.6 - boat.bob)}px)`;
      }
    }
  }

  paintRipples() {
    const ctx = this.context;
    const p = this.pixel;
    this.ripples = this.ripples.filter((wave) => this.clock - wave.since < 2);
    for (const wave of this.ripples) {
      const t = (this.clock - wave.since) / 2;
      const fade = Math.sin(Math.PI * Math.min(1, t * 1.05)) * (1 - t);
      const radius = (5 + 58 * (1 - Math.exp(-t * 2.1)) * wave.strength) / p;
      brokenRing(
        ctx,
        wave.x / p,
        wave.y / p,
        radius,
        radius * 0.41,
        t * 2,
        fade * wave.strength * 0.76,
        wave.seed,
      );
      if (t > 0.14)
        brokenRing(
          ctx,
          wave.x / p,
          wave.y / p,
          radius * 0.75,
          radius * 0.24,
          t * 2,
          fade * wave.strength * 0.29,
          wave.seed + 2,
        );
    }
  }

  paintForeground() {
    const p = this.pixel;
    const ctx = this.context;
    if (this.transition) {
      const tr = this.transition;
      const relative = Math.min(1, (this.clock - tr.start) / tr.duration);
      const t = ease(relative);
      const progress = lerp(tr.fromFold, tr.toFold, relative);
      const x = lerp(tr.from.x, tr.to.x, t);
      const y = lerp(tr.from.y, tr.to.y, t);
      const size = lerp(tr.fromSize, tr.toSize, t);
      const angle = lerp(tr.fromAngle, tr.toAngle, t);
      if (tr.type === "place") {
        contact(
          ctx,
          {
            ...tr.letter,
            x: tr.to.x,
            y: tr.to.y,
            vx: 0.1,
            vy: 0.1,
            seed: 7,
            alpha: t,
            size: tr.toSize,
            lift: (1 - t) * 45,
          },
          this.clock,
          p,
        );
      }
      this.paintHeld(tr.letter, progress, size, x, y, angle, tr.ink);
      if (tr.fromFold !== tr.toFold) {
        const step = Math.min(6, Math.floor(progress));
        if (step !== tr.lastStep) {
          tr.lastStep = step;
          this.options.crease(foldSteps[step], tr.type);
        }
      }
      if (relative === 1) this.finish();
    } else if (this.foreground) {
      const { size, angle, letter } = this.foreground;
      const { x, y } = this.center();
      this.paintHeld(letter, 7, size, x, y, angle);
    }
  }

  paintHeld(letter, progress, size, x, y, angle, ink) {
    const p = this.pixel;
    const ctx = this.context;
    const radius = (size / p) * 0.43;
    ctx.fillStyle = "rgba(14,43,50,.21)";
    ctx.beginPath();
    ctx.ellipse(
      x / p,
      y / p + (size / p) * 0.33,
      radius,
      radius * 0.14,
      0,
      0,
      Math.PI * 2,
    );
    ctx.fill();
    drawFold(ctx, letter.paper, progress, size / p, x / p, y / p, {
      angle,
      age: isAged(letter),
      ink,
    });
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
    const time = restricted ? this.clock * 0.05 : this.clock;
    const light =
      this.mode === "evening"
        ? 1
        : this.mode === "day"
          ? 0
          : this.mode === "rain"
            ? 0.45
            : (1 - Math.cos(time / 96)) * 0.27;
    if (this.mode === "rain" && !restricted && Math.random() < dt * 9) {
      this.ripple(
        rand(0, this.width),
        rand(0, this.height),
        rand(0.18, 0.42),
        false,
      );
    }
    this.water.draw(time, light, this.mode === "rain" ? 1 : 0);
    this.context.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.paintBoats(time);
    this.paintRipples();
    this.paintForeground();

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
          this.canvas.width = this.waterCanvas.width = Math.ceil(
            this.width / this.pixel,
          );
          this.canvas.height = this.waterCanvas.height = Math.ceil(
            this.height / this.pixel,
          );
          this.context.imageSmoothingEnabled = false;
        }
      }
    }
  };

  dispose() {
    cancelAnimationFrame(this.frame);
    this.resetObserver.disconnect();
    this.waterCanvas.removeEventListener(
      "webglcontextrestored",
      this.restoreWater,
    );
    document.removeEventListener("visibilitychange", this.changeVisibility);
    this.reduced.removeEventListener("change", this.reducedListener);
  }
}

export function landingSize(width, height) {
  return (
    Math.max(78, Math.min(176, width * (width < height ? 0.245 : 0.119))) * 1.06
  );
}
