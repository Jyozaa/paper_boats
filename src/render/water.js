// The framebuffer samples the same world coordinates as the boats and ripples.
// Anisotropic domains flatten waves towards the fixed camera without a horizon.
const vertexSource = `
attribute vec2 a_position;
void main() { gl_Position = vec4(a_position, 0.0, 1.0); }
`;

const fragmentSource = `
precision highp float;
uniform vec2 u_size;
uniform vec2 u_origin;
uniform vec2 u_span;
uniform float u_time;
uniform float u_evening;
uniform float u_rain;
float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 s = f*f*(3.0-2.0*f);
  return mix(mix(hash(i), hash(i+vec2(1,0)), s.x),
             mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), s.x), s.y);
}
void main() {
  vec2 uv = vec2(gl_FragCoord.x, u_size.y-gl_FragCoord.y) / u_size;
  vec2 world = u_origin + uv * u_span;
  vec2 stepSize = vec2(3.0, 2.0);
  vec2 cells = floor(world/stepSize);
  vec2 p = world / 194.0;
  vec2 stair = cells * stepSize / 194.0;
  float t = u_time;
  vec2 drift = vec2(t*.013,-t*.009);
  float broad = noise(p*vec2(.43,.62)+drift);
  float banks = noise(p*vec2(1.21,2.13)-drift*1.2);
  float texture = noise(stair*vec2(3.7,6.05)+drift*2.5);
  float fleck = noise(stair*vec2(17.4,31.1)+vec2(t*.088,-t*.048));
  float chips = noise(stair*vec2(35.0,59.0));
  float warp = noise(p*vec2(1.32,2.15)+vec2(3.2,-6.1)-drift);
  float wakeWarp = noise(p*vec2(2.8,3.9)-drift*.6);
  float a = sin(stair.y*16.5 + stair.x*2.8 + 9.4*warp + (texture-.5)*2.25 + t*.22);
  float b = sin(stair.y*34.8 - stair.x*5.1 + 10.6*wakeWarp - t*.35);
  float seams = smoothstep(.67,.98,a) * smoothstep(.36,.73,banks*.48+texture*.36+fleck*.16);
  float crest = smoothstep(.885,.997,a) * smoothstep(.57,.80,fleck*.56+texture*.31+chips*.13);
  float smaller = smoothstep(.93,.997,b) * smoothstep(.60,.81,banks*.25+fleck*.59+chips*.16);
  float level = clamp(.57 + .53*(broad-.5) + .37*(banks-.5) + .14*(texture-.5)
    + seams*.086 + b*.014 + (fleck-.5)*.037 + (chips-.5)*.009,0.,1.);
  // Many small steps keep the quiet stretches coherent at full size.
  level = floor(level*63.0+.5)/63.0;
  vec3 deep = vec3(.302,.504,.605);
  vec3 blue = vec3(.592,.739,.787);
  vec3 surface = mix(deep,blue,level);
  surface = mix(surface,vec3(.785,.855,.85), crest*.62 + smaller*.37);
  float gold = noise(stair*vec2(3.5,5.6)+vec2(48.0,-t*.031));
  float glint = smoothstep(.72,.90,.72*gold+.28*fleck) * smoothstep(.976,.998,a);
  surface = mix(surface,vec3(.89,.885,.79),glint*.55*(1.0-u_evening));
  surface = mix(surface,surface*vec3(.69,.78,.88)+vec3(.012,.023,.035),u_evening*.70);
  surface = mix(surface,surface*vec3(.81,.88,.96),u_rain*.47);
  gl_FragColor = vec4(surface, 1.0);
}
`;

function shader(gl, type, source) {
  const result = gl.createShader(type);
  gl.shaderSource(result, source);
  gl.compileShader(result);
  if (!gl.getShaderParameter(result, gl.COMPILE_STATUS)) {
    const error = gl.getShaderInfoLog(result);
    gl.deleteShader(result);
    throw new Error(error);
  }
  return result;
}

function webgl(canvas) {
  const gl = canvas.getContext("webgl", {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    powerPreference: "low-power",
  });
  if (!gl) return null;
  const program = gl.createProgram();
  const vertex = shader(gl, gl.VERTEX_SHADER, vertexSource);
  const fragment = shader(gl, gl.FRAGMENT_SHADER, fragmentSource);
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS))
    throw new Error(gl.getProgramInfoLog(program));
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);
  gl.useProgram(program);
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 3, -1, -1, 3]),
    gl.STATIC_DRAW,
  );
  const position = gl.getAttribLocation(program, "a_position");
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
  const size = gl.getUniformLocation(program, "u_size");
  const origin = gl.getUniformLocation(program, "u_origin");
  const span = gl.getUniformLocation(program, "u_span");
  const time = gl.getUniformLocation(program, "u_time");
  const evening = gl.getUniformLocation(program, "u_evening");
  const rain = gl.getUniformLocation(program, "u_rain");
  return {
    name: "webgl",
    draw(seconds, dusk, rainfall, camera) {
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(size, canvas.width, canvas.height);
      gl.uniform2f(origin, camera.x, camera.y);
      gl.uniform2f(
        span,
        camera.width / camera.scale,
        camera.height / camera.scale,
      );
      gl.uniform1f(time, seconds);
      gl.uniform1f(evening, dusk);
      gl.uniform1f(rain, rainfall);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
  };
}

// A lower-rate world-space field for software and context-loss recovery.
function fallback(canvas) {
  const ctx = canvas.getContext("2d", { alpha: false });
  let signature;
  let last = -10;
  let image;
  return {
    draw(t, dusk, rain, camera) {
      const { width, height } = canvas;
      const key = [
        width,
        height,
        camera.x,
        camera.y,
        camera.scale,
        dusk > 0.5,
        rain,
      ].join("/");
      if (key === signature && t - last < 0.1) return;
      signature = key;
      last = t;
      if (image?.width !== width || image.height !== height)
        image = ctx.createImageData(width, height);
      const binsX = camera.width / (width * camera.scale);
      const binsY = camera.height / (height * camera.scale);
      const light = dusk * 0.63 + rain * 0.19;
      for (let y = 0; y < height; y += 2) {
        const wy = Math.floor((camera.y + y * binsY) / 3) * 3;
        for (let x = 0; x < width; x += 3) {
          const wx = Math.floor((camera.x + x * binsX) / 4) * 4;
          const broad =
            Math.sin(wx * 0.005 + wy * 0.009 + t * 0.04) *
            Math.cos(wy * 0.014 - wx * 0.002);
          const mid =
            Math.sin(wx * 0.018 - wy * 0.027 - t * 0.05) *
            Math.cos(wx * 0.01 + wy * 0.018);
          const grain =
            ((Math.imul(wx, 19937) ^ Math.imul(wy, 48611)) & 63) / 63;
          const warp =
            4 * Math.sin(wx * 0.012 + wy * 0.013) +
            2 * Math.cos(wx * 0.023 - wy * 0.021 + t * 0.05);
          const phase = Math.sin(wx * 0.019 + wy * 0.109 + warp + t * 0.24);
          const flecks =
            Math.sin(wx * 0.108 + wy * 0.086) *
            Math.cos(wy * 0.132 - wx * 0.045);
          const crest =
            phase > 0.925 && flecks + mid * 0.42 + grain * 0.14 > 0.47 ? 14 : 0;
          const level = Math.round(
            broad * 11 + mid * 8 + grain * 2 + (phase > 0.54 ? 3 : 0),
          );
          for (let py = y; py < Math.min(height, y + 2); py++) {
            for (let px = x; px < Math.min(width, x + 3); px++) {
              const i = (py * width + px) * 4;
              image.data[i] = 114 + level + crest - 32 * light;
              image.data[i + 1] = 158 + level + crest - 35 * light;
              image.data[i + 2] = 177 + level + crest * 0.78 - 22 * light;
              image.data[i + 3] = 255;
            }
          }
        }
      }
      ctx.putImageData(image, 0, 0);
    },
  };
}

export function createWater(canvas) {
  let renderer;
  let mirror;
  let software;
  let width = canvas.width;
  let height = canvas.height;
  function useSoftware() {
    if (!mirror) {
      mirror = document.createElement("canvas");
      mirror.className = "water-fallback";
      mirror.setAttribute("aria-hidden", "true");
      canvas.after(mirror);
      software = fallback(mirror);
    }
    mirror.width = width;
    mirror.height = height;
    mirror.hidden = false;
    canvas.hidden = true;
    canvas.dataset.renderer = "canvas";
    renderer = software;
  }
  function initialize() {
    try {
      renderer = webgl(canvas);
    } catch {
      renderer = null;
    }
    if (!renderer) return useSoftware();
    canvas.hidden = false;
    canvas.dataset.renderer = "webgl";
    if (mirror) mirror.hidden = true;
  }
  function lost(event) {
    event.preventDefault();
    useSoftware();
  }
  canvas.addEventListener("webglcontextlost", lost);
  canvas.addEventListener("webglcontextrestored", initialize);
  initialize();
  return {
    resize(w, h) {
      width = w;
      height = h;
      canvas.width = w;
      canvas.height = h;
      if (mirror) {
        mirror.width = w;
        mirror.height = h;
      }
    },
    draw(...args) {
      renderer.draw(...args);
    },
    dispose() {
      canvas.removeEventListener("webglcontextlost", lost);
      canvas.removeEventListener("webglcontextrestored", initialize);
      mirror?.remove();
    },
  };
}
