// Coordinates describe one sheet of paper. Z is positive toward the viewer.
export const SHEET_WIDTH = 240;
export const SHEET_HEIGHT = 284;
export const HULL_WIDTH = 166;
export const WATERLINE = [0, 28, 16];
const half = SHEET_WIDTH / 2;
const depth = SHEET_HEIGHT / 2;
const smooth = (v) => v * v * (3 - 2 * v);
const blend = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const corner = Math.PI;

export const foldSteps = [
  "Folding the sheet in half",
  "Bringing in the corners",
  "Turning up the brim",
  "Opening the hat into a diamond",
  "Folding the lower points",
  "Opening the smaller diamond",
  "Drawing out the hull",
];
// Each edge rotation has time to accelerate, close and rest before the next.
const stops = [0, 0.75, 1.49, 2.04, 2.76, 3.43, 4.01, 4.85];
export const FOLD_SECONDS = stops.at(-1);
export function foldProgress(seconds) {
  const segment = stops.findIndex((stop) => stop > seconds) - 1;
  if (seconds <= 0) return 0;
  if (segment < 0) return 7;
  const interval = stops[segment + 1] - stops[segment];
  return segment + Math.min(1, (seconds - stops[segment]) / (interval * 0.93));
}

function spin(point, origin, axis, angle) {
  const [x, y, z] = point.map((v, i) => v - origin[i]);
  const [a, b, c] = axis;
  const cos = Math.cos(angle),
    sin = Math.sin(angle);
  const dot = a * x + b * y + c * z;
  return [
    origin[0] + x * cos + (b * z - c * y) * sin + a * dot * (1 - cos),
    origin[1] + y * cos + (c * x - a * z) * sin + b * dot * (1 - cos),
    origin[2] + z * cos + (a * y - b * x) * sin + c * dot * (1 - cos),
  ];
}

const panels = [];
for (const layer of [0, 1]) {
  for (const side of [-1, 1]) {
    const pieces = [
      [
        "corner",
        [
          [0, 0],
          [half, 0],
          [half, half],
        ],
      ],
      [
        "centre",
        [
          [0, 0],
          [half, half],
          [0, half],
        ],
      ],
      [
        "brim",
        [
          [0, half],
          [half, half],
          [half, depth],
          [0, depth],
        ],
      ],
    ];
    for (const [role, points] of pieces) {
      // Winding follows the front of the original paper on both halves.
      if (side < 0 !== (layer === 1)) points.reverse();
      panels.push({
        role,
        side,
        layer,
        id: panels.length + 1,
        vertices: points.map(([x, y]) => ({
          p: [side * x, y, 0],
          u: [half + side * x, depth + (layer ? y : -y)],
        })),
      });
    }
  }
}

function packet(progress) {
  const inHalf = smooth(Math.min(1, progress));
  const corners = Math.max(0, Math.min(1, progress - 1));
  const brim = smooth(Math.max(0, Math.min(1, progress - 2)));
  return panels.map((face) => {
    const { layer, side, role } = face;
    const turn = smooth(
      Math.max(
        0,
        Math.min(1, corners * (side < 0 ? 1.17 : 1.29) - (side < 0 ? 0 : 0.29)),
      ),
    );
    return {
      ...face,
      vertices: face.vertices.map(({ p, u }) => {
        let point = [...p];
        if (role === "corner") {
          point = spin(
            point,
            [0, 0, 0],
            [side * Math.SQRT1_2, Math.SQRT1_2, 0],
            -side * corner * turn,
          );
        } else if (role === "brim") {
          const reverse = layer ? -1 : 1;
          point = spin(point, [0, half, 0], [1, 0, 0], reverse * corner * brim);
        }
        if (layer === 0 && progress < 1) {
          // The moving half passes over the lower half around the sheet's spine.
          point = spin(
            [point[0], -point[1], point[2]],
            [0, 0, 0],
            [1, 0, 0],
            -corner * inHalf,
          );
        }
        point[1] -= (half - depth / 2) * inHalf;
        point[2] += (layer ? -0.34 : 0.34) * inHalf;
        if (role === "corner") point[2] += 0.72 * turn;
        if (role === "brim") point[2] += (layer ? -1 : 1) * brim * 0.9;
        return { p: point, u };
      }),
    };
  });
}

const lift = half - depth / 2;
const firstSkin = packet(3);
const diamondHalf = half * Math.SQRT1_2;

function joints(length, t, startY) {
  // Four right triangles remain joined at their identical side lengths. As the
  // pockets open, their outer corners meet and the front/back vertices separate.
  const angle = (Math.PI / 4) * t;
  const height = length * Math.cos(angle);
  const pocket = length * Math.sin(angle);
  const bottom = (pocket * pocket) / height;
  const span = Math.sqrt(Math.max(0, height * height - bottom * bottom));
  const yaw = (Math.PI / 2) * smooth(t);
  const y = startY * (1 - t);
  const turn = ([x, dy, z]) => [
    x * Math.cos(yaw) + z * Math.sin(yaw),
    y + dy,
    z * Math.cos(yaw) - x * Math.sin(yaw),
  ];
  return {
    apex: turn([0, -height, 0]),
    left: turn([-span, bottom, 0]),
    right: turn([span, bottom, 0]),
    front: turn([0, 0, pocket]),
    back: turn([0, 0, -pocket]),
  };
}

function mapFace(face, coords, length, base) {
  const tip = face.side < 0 ? coords.left : coords.right;
  const pocket = face.layer === 0 ? coords.front : coords.back;
  return {
    ...face,
    vertices: face.vertices.map(({ p, u }) => {
      const side = (face.side * p[0]) / length;
      const apex = (base - p[1]) / length;
      const q = coords.apex.map(
        (v, i) => apex * v + side * tip[i] + (1 - apex - side) * pocket[i],
      );
      q[2] += p[2];
      return { p: q, u };
    }),
  };
}

function polygonClip(vertices, distance) {
  const polygon = [];
  for (let i = 0; i < vertices.length; i++) {
    const a = vertices[i],
      b = vertices[(i + 1) % vertices.length];
    const da = distance(a.p),
      db = distance(b.p);
    if (da >= 0) polygon.push(a);
    if (da < 0 !== db < 0) {
      const t = da / (da - db);
      polygon.push({ p: blend(a.p, b.p, t), u: blend(a.u, b.u, t) });
    }
  }
  return polygon;
}

function foldedPoints(faces, amount) {
  return faces.flatMap((face) => {
    const top = polygonClip(face.vertices, (p) => -p[1]);
    const lower = polygonClip(face.vertices, (p) => p[1]);
    const turn = (face.side < 0 ? -1 : 1) * corner * amount;
    return [
      { ...face, vertices: top },
      {
        ...face,
        id: face.id + 16,
        vertices: lower.map(({ p, u }) => {
          const q = spin(p, [0, 0, 0], [1, 0, 0], turn);
          return { p: q, u };
        }),
      },
    ].filter((part) => part.vertices.length >= 3);
  });
}

const diamond = firstSkin.map((face) =>
  mapFace(face, joints(half, 1, 0), half, half - lift),
);
const secondSkin = foldedPoints(diamond, 1).flatMap((face) => {
  return [-1, 1]
    .map((side) => ({
      ...face,
      side,
      layer: face.side < 0 ? 0 : 1,
      // The closed layers are nearly coplanar. Keep their physical stacking.
      vertices: polygonClip(face.vertices, (p) => side * p[0]),
    }))
    .filter((part) => part.vertices.length >= 3);
});

const final = {
  apex: [1, -50, -5],
  left: [0, 28, 16],
  right: [1, 10, -15],
  front: [83, -24, 0],
  back: [-83, -19, 0],
  "apex:front": [40, -15, -5],
  "apex:back": [-42, -10, -5],
  "apex:left": [1, 3, 10],
  "apex:right": [5, -17, -10],
  "front:left": [59, 28, 15],
  "back:left": [-57, 29, 16],
  "front:right": [50, -8, -14],
  "back:right": [-50, -6, -14],
};
const order = ["apex", "back", "front", "left", "right"];
const edgeName = (a, b) =>
  [a, b].sort((a, b) => order.indexOf(a) - order.indexOf(b)).join(":");

function finalSkin(t) {
  const closed = joints(diamondHalf, 1, 0);
  const spread = smooth(t);
  const points = {};
  for (const [name, end] of Object.entries(final)) {
    let start = closed[name];
    if (!start) {
      const [a, b] = name.split(":");
      start = blend(closed[a], closed[b], 0.5);
    }
    const pose = blend(start, end, spread);
    // Lift the walls along the seam while the two tips are pulled apart.
    if (name.includes(":"))
      pose[2] += Math.sin(Math.PI * t) * (name.includes("left") ? 8 : 3);
    points[name] = pose;
  }
  return secondSkin.flatMap((face) => {
    const tip = face.side < 0 ? "left" : "right";
    const pocket = face.layer === 0 ? "front" : "back";
    const names = ["apex", tip, pocket];
    const factors = [
      (p) => -p[1] / diamondHalf,
      (p) => (face.side * p[0]) / diamondHalf,
      (p) => 1 + p[1] / diamondHalf - (face.side * p[0]) / diamondHalf,
    ];
    const edges = [
      [1, 2],
      [0, 2],
      [0, 1],
    ].map(([a, b]) => points[edgeName(names[a], names[b])]);
    return [0, 1, 2, 3]
      .map((part) => {
        const polygon =
          part === 3
            ? factors.reduce(
                (rest, weight) => polygonClip(rest, (p) => 0.5 - weight(p)),
                face.vertices,
              )
            : polygonClip(face.vertices, (p) => factors[part](p) - 0.5);
        const tone =
          face.side < 0
            ? (face.layer ? [-24, -21, -11, -27] : [0, -29, -2, -11])[part]
            : (face.layer ? [-21, -33, -23, -31] : [1, -18, -11, -15])[part];
        return {
          ...face,
          id: face.id + (part + 1) * 32,
          tone: tone * spread,
          vertices: polygon.map(({ p, u }) => {
            const weights = factors.map((f) => f(p));
            const point =
              part === 3
                ? edges[0].map((v, i) =>
                    edges.reduce(
                      (sum, edge, k) => sum + edge[i] * (1 - 2 * weights[k]),
                      0,
                    ),
                  )
                : points[names[part]].map((v, i) => {
                    let value = v * (2 * weights[part] - 1);
                    for (let k = 0; k < 3; k++)
                      if (k !== part)
                        value += edges[3 - part - k][i] * weights[k] * 2;
                    return value;
                  });
            point[2] += p[2] * (1 - spread * 0.65);
            return { p: point, u };
          }),
        };
      })
      .filter((part) => part.vertices.length >= 3);
  });
}

export function paperPanels(progress) {
  const step = Math.min(6, Math.floor(progress));
  const t = Math.min(1, progress - step);
  if (step < 3) return packet(progress);
  if (step === 3) {
    const coords = joints(half, smooth(t), half - lift);
    return firstSkin.map((face) => mapFace(face, coords, half, half - lift));
  }
  if (step === 4) return foldedPoints(diamond, smooth(t));
  if (step === 5) {
    const coords = joints(diamondHalf, smooth(t), 0);
    return secondSkin.map((face) => mapFace(face, coords, diamondHalf, 0));
  }
  return finalSkin(t);
}

export function projectVertex([x, y, z]) {
  return [x, y - z * 0.25, z + y * 0.19];
}
