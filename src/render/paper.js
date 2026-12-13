export const materials = {
  ivory: { label: "Ivory", rgb: [231, 218, 191], css: "#efe4cc" },
  notebook: { label: "Notebook", rgb: [226, 221, 204], css: "#eeeadb" },
  kraft: { label: "Kraft", rgb: [188, 146, 102], css: "#dfba90" },
  blue: { label: "Sea blue", rgb: [161, 193, 201], css: "#bfd6db" },
  floral: { label: "Floral", rgb: [223, 205, 176], css: "#ebdabe" },
};
const WIDTH = 240;
const HEIGHT = 276;
const textures = new Map();
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

function texture(material, age = false) {
  const key = `${material}:${age}`;
  if (textures.has(key)) return textures.get(key);
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const context = canvas.getContext("2d");
  const image = context.createImageData(WIDTH, HEIGHT);
  const base = materials[material].rgb;
  let random = 99387;
  const rand = () => {
    random = (Math.imul(random, 1664525) + 1013904223) >>> 0;
    return random / 4294967296;
  };
  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++) {
      const index = (y * WIDTH + x) * 4;
      const fibre =
        (rand() - 0.5) * 17 +
        3 * Math.sin(x * 0.12 + y * 0.29) +
        2 * Math.cos(y * 0.51 - x * 0.15);
      const edge = Math.max(
        0,
        8 - Math.min(x, y, WIDTH - 1 - x, HEIGHT - 1 - y),
      );
      const patina = age
        ? -edge * 1.8 + Math.cos(y * 0.09 + x * 0.07) * 5
        : -edge * 0.45;
      for (let channel = 0; channel < 3; channel++)
        image.data[index + channel] = clamp(
          base[channel] + fibre + patina,
          0,
          255,
        );
      image.data[index + 3] = 255;
    }
  }
  context.putImageData(image, 0, 0);
  if (material === "notebook") {
    context.fillStyle = "rgba(62,122,158,.76)";
    for (let y = 14; y < HEIGHT; y += 20) context.fillRect(0, y, WIDTH, 3);
    context.fillStyle = "rgba(157,74,64,.60)";
    context.fillRect(39, 0, 2, HEIGHT);
    context.fillRect(41, 0, 1, HEIGHT);
  }
  if (material === "floral") {
    for (let y = 13; y < HEIGHT; y += 30) {
      for (let x = 9; x < WIDTH; x += 37) {
        const cx = x + (y % 4) * 5 + rand() * 9;
        const cy = y + rand() * 13;
        const size = 3 + rand() * 4;
        context.fillStyle = "rgba(86,121,93,.59)";
        context.fillRect(cx - size * 1.9, cy + 2, size * 1.6, 2);
        context.fillRect(cx - size * 1.4, cy + 4, size * 1.4, 2);
        context.fillRect(cx + size, cy - size, size * 1.6, 3);
        for (let petal = 0; petal < 5; petal++) {
          const angle = petal * 1.256;
          context.fillStyle =
            petal % 2 ? "rgba(167,89,77,.60)" : "rgba(172,103,90,.66)";
          context.fillRect(
            Math.round(cx + Math.cos(angle) * size - 2),
            Math.round(cy + Math.sin(angle) * size - 2),
            4 + size / 3,
            4 + size / 3,
          );
        }
        context.fillStyle = "rgba(101,101,68,.70)";
        context.fillRect(cx - 1, cy - 1, 3, 3);
      }
    }
  }
  textures.set(key, canvas);
  return canvas;
}

const columns = [-120, -60, 0, 60, 120];
const rows = [0, 0.37, 0.73, 1];
const flat = (sign) =>
  rows.flatMap((row) => columns.map((x) => [x, sign * row * 138]));
const shape = (...lines) => lines.flat();
const row = (xs, ys) =>
  xs.map((x, index) => [x, typeof ys === "number" ? ys : ys[index]]);

const half = rows.flatMap((r) => columns.map((x) => [x, -62 + r * 138]));
const corners = shape(
  row([-117, -58, 0, 58, 117], [54, -4, -62, -4, 54]),
  row([-118, -60, 0, 60, 118], [54, 27, -8, 27, 54]),
  row(columns, 45),
  row(columns, 76),
);
const hat = shape(
  row([-116, -58, 0, 58, 116], [55, -4, -62, -4, 55]),
  row([-118, -60, 0, 60, 118], [55, 27, -8, 27, 55]),
  row(columns, 55),
  row([-112, -58, 0, 58, 112], 25),
);
const diamond = (side) =>
  shape(
    row([-74, -43, 0, 43, 74], [0, -43, -88, -43, 0]),
    row([-59, -29, 0, 29, 59], [15, 1, side, 1, 15]),
    row([-43, -22, 0, 22, 43], [41, 36, 31, 36, 41]),
    row([-39, -22, 0, 22, 39], [44, 65, 88, 65, 44]),
  );
const triangle = (side) =>
  shape(
    row([-74, -43, 0, 43, 74], [19, -30, -72, -30, 19]),
    row([-61, -30, 0, 30, 61], [19, 9, side, 9, 19]),
    row([-58, -29, 0, 29, 58], [20, 11, -8, 11, 20]),
    row([-52, -21, 0, 21, 52], [20, -18, -71, -18, 20]),
  );
const square = (side) =>
  shape(
    row([-47, -30, 0, 30, 47], [1, -27, -62, -27, 1]),
    row([-43, -24, 0, 24, 43], [9, -10, side, -10, 9]),
    row([-38, -21, 0, 21, 38], [23, 22, 22, 22, 23]),
    row([-37, -18, 0, 18, 37], [24, 37, 53, 37, 24]),
  );
const back = shape(
  row([-111, -60, 2, 58, 111], [-16, -14, -65, -13, -24]),
  row([-98, -49, 3, 58, 99], [-8, -5, -24, -9, -13]),
  row([-79, -43, 8, 45, 80], [12, 7, 5, 5, 8]),
  row([-75, -38, 1, 41, 74], [25, 21, 21, 18, 20]),
);
const hull = shape(
  row([-111, -59, 1, 62, 111], [-16, 0, 8, -5, -24]),
  row([-98, -47, 2, 50, 96], [0, 8, 13, 4, -4]),
  row([-78, -40, 9, 45, 78], [28, 22, 18, 17, 23]),
  row([-74, -38, 3, 41, 74], [35, 35, 29, 32, 31]),
);
const frames = [
  [flat(-1), flat(1)],
  [half, half],
  [corners, corners],
  [hat, hat],
  [diamond(-7), diamond(8)],
  [triangle(-8), triangle(3)],
  [square(-12), square(8)],
  [back, hull],
];
export const foldSteps = [
  "Folding the sheet in half",
  "Bringing the corners together",
  "Folding up the flaps",
  "Opening the hat into a diamond",
  "Folding up the lower corners",
  "Opening the smaller diamond",
  "Pulling the boat open",
];

const triangles = [];
for (let r = 0; r < 3; r++) {
  for (let c = 0; c < 4; c++) {
    const a = r * 5 + c;
    if (c < 2) triangles.push([a, a + 1, a + 6], [a, a + 6, a + 5]);
    else triangles.push([a, a + 1, a + 5], [a + 1, a + 6, a + 5]);
  }
}

function mix(a, b, t) {
  return a + (b - a) * t;
}
function smooth(t) {
  return t * t * (3 - 2 * t);
}

// Slide from crease to crease in projection. Texture coordinates are fixed at
// the vertices of both paper halves and each triangle carries its own affine map.
function pose(progress) {
  const step = Math.min(6, Math.floor(progress));
  const linear = progress - step;
  const t = smooth(linear);
  if (step === 0) {
    const hinge = -62 * t;
    const arc = linear * Math.PI;
    return [0, 1].map((side) =>
      rows.flatMap((r) =>
        columns.map((x) => [
          x,
          side
            ? hinge + r * 138
            : hinge - r * (138 * Math.cos(arc) + 16 * Math.sin(arc)),
        ]),
      ),
    );
  }
  return frames[step].map((side, sideIndex) =>
    side.map(([x, y], index) => {
      const to = frames[step + 1][sideIndex][index];
      const fold = Math.sin(linear * Math.PI);
      const depth = sideIndex ? 1 : -1;
      const r = rows[Math.floor(index / 5)];
      const hollow = step >= 3 && step <= 5 ? fold * depth * r * 24 : 0;
      return [
        mix(x, to[0], t) + hollow * (x / 120),
        mix(y, to[1], t) + hollow * 0.45,
      ];
    }),
  );
}

function face(ctx, map, points, source, shade) {
  const [a, b, c] = points;
  const [u, v, w] = source;
  const ux = v[0] - u[0],
    uy = v[1] - u[1],
    vx = w[0] - u[0],
    vy = w[1] - u[1];
  const det = ux * vy - uy * vx;
  if (
    Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) <
    0.06
  )
    return;
  const m11 = ((b[0] - a[0]) * vy - (c[0] - a[0]) * uy) / det;
  const m12 = ((b[1] - a[1]) * vy - (c[1] - a[1]) * uy) / det;
  const m21 = ((c[0] - a[0]) * ux - (b[0] - a[0]) * vx) / det;
  const m22 = ((c[1] - a[1]) * ux - (b[1] - a[1]) * vx) / det;
  // Subpixel bleed beneath neighbouring faces closes antialiased seams.
  const cx = (a[0] + b[0] + c[0]) / 3;
  const cy = (a[1] + b[1] + c[1]) / 3;
  ctx.save();
  ctx.beginPath();
  for (const [x, y] of points) {
    const d = Math.hypot(x - cx, y - cy) || 1;
    ctx.lineTo(x + ((x - cx) * 0.66) / d, y + ((y - cy) * 0.66) / d);
  }
  ctx.closePath();
  ctx.clip();
  ctx.transform(
    m11,
    m12,
    m21,
    m22,
    a[0] - m11 * u[0] - m21 * u[1],
    a[1] - m12 * u[0] - m22 * u[1],
  );
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(map, 0, 0);
  if (shade) {
    ctx.fillStyle =
      shade < 0 ? `rgba(31,53,59,${-shade})` : `rgba(255,247,216,${shade})`;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
  }
  ctx.restore();
}

function line(ctx, a, b, color, width) {
  ctx.beginPath();
  ctx.moveTo(...a);
  ctx.lineTo(...b);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
}

export function drawFold(
  ctx,
  material,
  progress,
  size,
  x,
  y,
  { angle = 0, age = false, ink } = {},
) {
  const map = texture(material, age);
  const mesh = pose(progress);
  const scale = size / 222;
  const finish = smooth(clamp(progress - 5.9, 0, 1));
  const sides = progress >= 0.5 && progress < 1 ? [1, 0] : [0, 1];
  ctx.save();
  ctx.translate(Math.round(x), Math.round(y));
  ctx.rotate(angle);
  ctx.scale(scale, scale);
  ctx.imageSmoothingEnabled = false;
  for (const side of sides) {
    for (const [index, tri] of triangles.entries()) {
      // The final front and back receive different stops to make the rim, sail
      // ridge and overlapping hull paper readable at ambient boat sizes.
      const column = Math.floor(index / 2) % 4;
      const band = Math.floor(index / 8);
      const finalShading =
        side === 0
          ? band === 0
            ? [-0.28, -0.13, 0.25, -0.17][column]
            : [-0.25, -0.32, -0.13, -0.32][column]
          : [
              [-0.2, 0.075, 0.2, -0.27],
              [-0.27, 0.045, 0.095, -0.29],
              [-0.37, -0.31, -0.13, -0.27],
            ][band][column] + (index % 2 ? -0.026 : 0.021);
      const shade =
        (0.025 - band * 0.025 - (side ? 0.035 : 0)) * (1 - finish) +
        finalShading * finish;
      const source = tri.map((vertex) => [
        ((vertex % 5) * (WIDTH - 1)) / 4,
        ((HEIGHT - 1) / 2) *
          (1 + rows[Math.floor(vertex / 5)] * (side ? 1 : -1)),
      ]);
      const facingInk = ink && (progress < 0.5 || (progress < 1 && side === 1));
      face(
        ctx,
        facingInk ? ink : map,
        tri.map((vertex) => mesh[side][vertex]),
        source,
        shade,
      );
    }
    if (finish > 0.05) {
      ctx.globalAlpha *= finish;
      if (side === 0) {
        line(ctx, mesh[0][2], mesh[0][12], "rgba(84,111,111,.68)", 3.2);
        line(ctx, mesh[0][2], mesh[0][7], "rgba(255,245,220,.92)", 1.2);
      } else {
        for (let i = 0; i < 4; i++)
          line(ctx, mesh[1][i], mesh[1][i + 1], "rgba(255,244,216,.89)", 1.55);
        line(ctx, mesh[1][1], mesh[1][15], "rgba(99,105,95,.55)", 1.12);
        line(ctx, mesh[1][2], mesh[1][15], "rgba(250,235,203,.50)", 1.02);
        line(ctx, mesh[1][3], mesh[1][19], "rgba(76,98,98,.42)", 1.12);
      }
      ctx.globalAlpha /= finish;
    }
  }
  ctx.restore();
}

export function paperInk(material, content, age = false) {
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(texture(material, age), 0, 0);
  ctx.fillStyle = "rgba(30,52,53,.78)";
  ctx.font = "12px Georgia, serif";
  let y = 43;
  for (const paragraph of content.split("\n")) {
    let line = "";
    for (const word of paragraph.split(/\s+/u)) {
      const next = line ? line + " " + word : word;
      if (ctx.measureText(next).width > 180 && line) {
        if (y > 246) break;
        ctx.fillText(line, 30, y);
        y += 16;
        line = word;
      } else line = next;
    }
    if (y > 246) break;
    ctx.fillText(line, 30, y, 180);
    y += 17;
  }
  return canvas;
}

const atlas = new Map();
export const spriteScale = 1.18;
export function boatSprite(material, width, angle, age) {
  const size = Math.max(20, Math.round(width / 3) * 3);
  const turn = Math.round(angle / 0.026);
  const key = `${material}:${size}:${turn}:${age}`;
  if (atlas.has(key)) return atlas.get(key);
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(size * spriteScale);
  canvas.height = Math.ceil(size * 0.73);
  drawFold(
    canvas.getContext("2d"),
    material,
    7,
    size,
    canvas.width / 2,
    canvas.height * 0.58,
    { angle: turn * 0.026, age },
  );
  if (atlas.size >= 156) atlas.delete(atlas.keys().next().value);
  atlas.set(key, canvas);
  return canvas;
}

export function backdrop(canvas, material, aged = false) {
  const context = canvas.getContext("2d");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  context.drawImage(texture(material, aged), 0, 0);
}
