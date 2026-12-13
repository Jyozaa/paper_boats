import {
  HULL_WIDTH,
  paperPanels,
  projectVertex,
  SHEET_HEIGHT,
  SHEET_WIDTH,
  WATERLINE,
} from "./creases.js";

export const PLAIN_PAPER = "ivory";
export const SHEET_RATIO = SHEET_WIDTH / SHEET_HEIGHT;
export { foldSteps, FOLD_SECONDS, foldProgress } from "./creases.js";
const waterline = projectVertex(WATERLINE);
let stock;

function paperStock() {
  if (stock) return stock;
  const canvas = document.createElement("canvas");
  canvas.width = SHEET_WIDTH;
  canvas.height = SHEET_HEIGHT;
  const ctx = canvas.getContext("2d");
  const image = ctx.createImageData(SHEET_WIDTH, SHEET_HEIGHT);
  const pixels = image.data;
  const W = SHEET_WIDTH,
    H = SHEET_HEIGHT;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      const fibre =
        (Math.imul(x + 17, 46103) ^
          Math.imul(y + 9, 12689) ^
          Math.imul((x + y) >> 1, 37243)) &
        31;
      const top = 1 + Number(x > W * 0.7) + Number(x < 22 || x > W - 13);
      const bottom =
        H - 1 - Number(x > W * 0.57) - Number(x < 14 || x > W - 22);
      const left =
        Number(y > H * 0.45) +
        Number(y < 12 || y > H - 14) +
        Number(y < 5 || y > H - 5);
      const right = W - 1 - Number(y < H * 0.51) - Number(y < 7 || y > H - 8);
      if (x < left || x > right || y < top || y > bottom) continue;
      const edge = Math.min(x - left, right - x, y - top, bottom - y);
      let tone = (fibre - 15) * 0.14 + Number(fibre === 7) * 2;
      if (edge === 0) tone -= 10;
      else if (edge === 1) tone += 3;
      // The opened stock keeps the centre half fold and fragments of the corner seams.
      const centre = H / 2 + Math.round(Math.sin(x * 0.026) * 1.3);
      if (x > 3 && x < W - 4 && (x < 102 || x > 109)) {
        if (y === centre) tone -= 15;
        if (y === centre - 1) tone += 8;
        if (y === centre + 1) tone -= 4;
      }
      const nearLeft = x < 119;
      const diagonal = H / 2 + Math.abs(x - 120) + (nearLeft ? 1 : -2);
      if ((x > 17 && x < 87) || (x > 143 && x < 222)) {
        if (y === diagonal) tone -= nearLeft ? 8 : 6;
        if (y === diagonal - 1) tone += 7;
        if (nearLeft && y === H - diagonal + 2) tone -= 6;
      }
      if (y < 109 && y > 33 && x === 119) tone -= 6;
      if (y < 107 && y > 33 && x === 120) tone += 5;
      pixels[i] = 243 + tone;
      pixels[i + 1] = 245 + tone;
      pixels[i + 2] = 242 + tone;
      pixels[i + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  stock = { canvas, pixels };
  return stock;
}

export function backdrop(canvas) {
  canvas.width = SHEET_WIDTH;
  canvas.height = SHEET_HEIGHT;
  canvas.getContext("2d").drawImage(paperStock().canvas, 0, 0);
}

export function drawFlat(ctx, { x, y, width, height, angle = 0 }, pixel = 1) {
  ctx.save();
  ctx.translate(x / pixel, y / pixel);
  ctx.rotate(angle);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(
    paperStock().canvas,
    -width / (2 * pixel),
    -height / (2 * pixel),
    width / pixel,
    height / pixel,
  );
  ctx.restore();
}

export function poseBounds({ x, y, width, height, angle = 0 }) {
  const w =
    Math.abs(Math.cos(angle)) * width + Math.abs(Math.sin(angle)) * height;
  const h =
    Math.abs(Math.cos(angle)) * height + Math.abs(Math.sin(angle)) * width;
  return { x: x - w / 2, y: y - h / 2, width: w, height: h, angle };
}

export function hullPoint(pose, [x, y, z]) {
  const px = x,
    py = y - z * 0.25 - waterline[1];
  const k = pose.size / HULL_WIDTH;
  const c = Math.cos(pose.angle),
    s = Math.sin(pose.angle);
  return {
    x: pose.x + (px * c - py * s) * k,
    y: pose.y + (px * s + py * c) * k,
  };
}

export const HULL_CONTACT = [
  [-55, 29, 16],
  [0, 28, 16],
  [57, 28, 15],
];
const normalizeAngle = (angle) => Math.round(angle / 0.019) * 0.019;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const smooth = (t) => t * t * (3 - 2 * t);

export function quantizedHull(x, y, size, angle, pixel) {
  return {
    x: Math.round(x / pixel) * pixel,
    y: Math.round(y / pixel) * pixel,
    size: Math.max(12, Math.round(size / pixel)) * pixel,
    angle: normalizeAngle(angle),
  };
}

// Rasterize all panels against a depth buffer. The same triangles feed the
// resting hull atlas and every moving frame, including their paper coordinates.
let scratch;
let pixels;
let depthMap;
let faceMap;
let lastWidth = 0,
  lastHeight = 0;
let finishedPanels;
function raster(ctx, panels, transform, shaded) {
  const faces = panels.map((face) => ({
    ...face,
    projected: face.vertices.map(({ p, u }) => [
      ...transform(projectVertex(p)),
      ...u,
    ]),
  }));
  const all = faces.flatMap((face) => face.projected);
  if (!all.length) return;
  const left = Math.floor(Math.min(...all.map((v) => v[0])));
  const top = Math.floor(Math.min(...all.map((v) => v[1])));
  const w = Math.max(
    1,
    Math.ceil(Math.max(...all.map((v) => v[0]))) - left + 1,
  );
  const h = Math.max(1, Math.ceil(Math.max(...all.map((v) => v[1]))) - top + 1);
  if (w !== lastWidth || h !== lastHeight) {
    scratch = ctx.createImageData(w, h);
    pixels = scratch.data;
    if (!depthMap || depthMap.length < w * h) {
      depthMap = new Float32Array(w * h);
      faceMap = new Uint8Array(w * h);
    }
    lastWidth = w;
    lastHeight = h;
  } else pixels.fill(0);
  depthMap.fill(-Infinity, 0, w * h);
  const surface = paperStock().pixels;
  for (const face of faces) {
    const vertices = face.projected;
    const a = vertices[0];
    for (let i = 1; i < vertices.length - 1; i++) {
      const b = vertices[i],
        c = vertices[i + 1];
      const bx = b[0] - a[0],
        by = b[1] - a[1],
        bz = b[2] - a[2];
      const cx = c[0] - a[0],
        cy = c[1] - a[1],
        cz = c[2] - a[2];
      const area = bx * cy - by * cx;
      if (Math.abs(area) < 0.0001) continue;
      const facing = Math.sign(area);
      const nx = (by * cz - bz * cy) * facing,
        ny = (bz * cx - bx * cz) * facing;
      const normal = Math.hypot(nx, ny, area);
      const light = (-nx * 0.49 - ny * 0.19 + Math.abs(area) * 0.74) / normal;
      const shade =
        clamp(Math.round((light - 0.82) * 13) * 4, -63, 10) * shaded;
      const back = area < 0 ? -3 * shaded : 0;
      const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]) - left));
      const y0 = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]) - top));
      const x1 = Math.min(w - 1, Math.ceil(Math.max(a[0], b[0], c[0]) - left));
      const y1 = Math.min(h - 1, Math.ceil(Math.max(a[1], b[1], c[1]) - top));
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const rx = x + left + 0.5 - a[0],
            ry = y + top + 0.5 - a[1];
          const u = (rx * cy - ry * cx) / area,
            v = (bx * ry - by * rx) / area;
          if (u < -0.001 || v < -0.001 || u + v > 1.001) continue;
          const depth = a[2] + u * bz + v * cz + face.id * 0.0007;
          const index = y * w + x;
          if (depth < depthMap[index]) continue;
          const sx = clamp(
            Math.floor(a[3] + u * (b[3] - a[3]) + v * (c[3] - a[3])),
            0,
            SHEET_WIDTH - 1,
          );
          const sy = clamp(
            Math.floor(a[4] + u * (b[4] - a[4]) + v * (c[4] - a[4])),
            0,
            SHEET_HEIGHT - 1,
          );
          const tex = (sy * SHEET_WIDTH + sx) * 4;
          if (!surface[tex + 3]) continue;
          depthMap[index] = depth;
          faceMap[index] = face.id;
          const offset = index * 4;
          const value = shade + back + (face.tone ?? 0);
          pixels[offset] = surface[tex] + value;
          pixels[offset + 1] = surface[tex + 1] + value;
          pixels[offset + 2] = surface[tex + 2] + value * 0.77;
          pixels[offset + 3] = 255;
        }
      }
    }
  }
  if (shaded > 0.12) {
    for (let y = 1; y < h; y++) {
      for (let x = 2; x < w; x++) {
        const at = y * w + x;
        if (depthMap[at] === -Infinity) continue;
        const leftNeighbor = at - 1,
          raised = at - w - 2;
        const hinge =
          faceMap[at] !== faceMap[leftNeighbor] &&
          depthMap[leftNeighbor] - depthMap[at] > 0.7;
        const blocked =
          faceMap[at] !== faceMap[raised] &&
          depthMap[raised] - depthMap[at] > 2.0;
        const shade = (hinge ? 19 : blocked ? 11 : 0) * shaded;
        if (!shade) continue;
        pixels[at * 4] -= shade;
        pixels[at * 4 + 1] -= shade;
        pixels[at * 4 + 2] -= shade * 0.8;
      }
    }
  }
  ctx.putImageData(scratch, left, top);
}

export function foldPoseAt(flat, angle = 0) {
  // The camera flies to the closed rig's scale before any crease moves.
  const size = (flat.width / SHEET_WIDTH) * HULL_WIDTH;
  const k = size / HULL_WIDTH;
  return { x: flat.x, y: flat.y + waterline[1] * k, size, angle };
}

export function drawPaper(ctx, progress, flat, pixel) {
  if (progress <= 0.00001) return drawFlat(ctx, flat, pixel);
  const scaleX = flat.width / (SHEET_WIDTH * pixel);
  const scaleY = flat.height / (SHEET_HEIGHT * pixel);
  const ca = Math.cos(flat.angle),
    sa = Math.sin(flat.angle);
  const panels =
    progress === 7
      ? (finishedPanels ??= paperPanels(7))
      : paperPanels(progress);
  raster(
    ctx,
    panels,
    ([x, y, z]) => [
      flat.x / pixel + x * scaleX * ca - y * scaleY * sa,
      flat.y / pixel + x * scaleX * sa + y * scaleY * ca,
      z * scaleX,
    ],
    smooth(Math.min(1, progress * 5)),
  );
}

const atlas = new Map();
export function boatSprite(size, angle) {
  const key = `${size}:${angle}`;
  if (atlas.has(key)) return atlas.get(key);
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(size * 1.24) + 4;
  canvas.height = Math.ceil(size * 0.8) + 4;
  const x = Math.floor(canvas.width / 2);
  const y = Math.floor(canvas.height * 0.84);
  const scale = size / HULL_WIDTH;
  const s = Math.sin(angle),
    c = Math.cos(angle);
  const context = canvas.getContext("2d");
  const project = ([px, py, z]) => {
    // Pivot through the keel instead of the centre of a bounding box.
    const ry = py - waterline[1];
    return [
      x + (px * c - ry * s) * scale,
      y + (px * s + ry * c) * scale,
      z * scale,
    ];
  };
  raster(context, (finishedPanels ??= paperPanels(7)), project, 1);
  const seam = (a, b, light) => {
    const start = project(projectVertex(a)),
      end = project(projectVertex(b));
    const n = Math.max(
      1,
      Math.ceil(Math.hypot(end[0] - start[0], end[1] - start[1])),
    );
    context.fillStyle = light;
    for (let i = 0; i < n; i++) {
      const t = i / n;
      context.fillRect(
        Math.round(start[0] + (end[0] - start[0]) * t),
        Math.round(start[1] + (end[1] - start[1]) * t),
        1,
        1,
      );
    }
  };
  // The quarter-flaps cast thin inset edges where the central triangle emerges.
  context.globalCompositeOperation = "source-atop";
  const ridge = [1, 3, 10];
  seam([1, -49, -5], ridge, "rgba(92,116,126,.51)");
  seam([-80, -18, 0], ridge, "rgba(255,255,252,.82)");
  seam(ridge, [80, -23, 0], "rgba(255,255,252,.80)");
  seam([-42, 4, 12], [-55, 28, 16], "rgba(117,139,146,.26)");
  seam([43, 1, 13], [57, 27, 15], "rgba(104,124,134,.32)");
  if (atlas.size >= 108) atlas.delete(atlas.keys().next().value);
  const sprite = { canvas, x, y };
  atlas.set(key, sprite);
  return sprite;
}

export function drawHull(ctx, pose, pixel, alpha = 1) {
  const sprite = boatSprite(pose.size / pixel, pose.angle);
  ctx.globalAlpha = alpha;
  ctx.drawImage(
    sprite.canvas,
    pose.x / pixel - sprite.x,
    pose.y / pixel - sprite.y,
  );
  ctx.globalAlpha = 1;
}

export function foldAngle(angle, progress) {
  return angle * (1 - smooth(Math.min(1, progress / 0.78)));
}
