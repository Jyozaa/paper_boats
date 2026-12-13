// The surface lives in screen space at the same pixel scale as the boat layer.
// Anisotropic domains flatten waves towards the fixed camera without a horizon.
const vertexSource = `
attribute vec2 a_position;
void main() { gl_Position = vec4(a_position, 0.0, 1.0); }
`;

const fragmentSource = `
precision highp float;
uniform vec2 u_size;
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
  vec2 pixel = vec2(floor(gl_FragCoord.x), floor(u_size.y-gl_FragCoord.y));
  vec2 uv = pixel/u_size;
  vec2 p = pixel / 98.0;
  float t = u_time;
  vec2 cells = floor(pixel / vec2(3.0,2.0));
  vec2 stair = cells * vec2(3.0,2.0) / 98.0;
  float grain = hash(pixel) - .5;
  float chips = hash(cells) - .5;
  vec2 drift = vec2(t*.016,-t*.011);
  float large = noise(p * vec2(.46,.58)+drift);
  float medium = noise(p * vec2(1.52,2.55)-drift*1.2);
  float cross = noise(stair * vec2(3.52,5.25)+drift*1.8);
  float fleck = noise(stair * vec2(12.1,24.3)+vec2(t*.10,-t*.064));
  float stipple = noise(stair * vec2(38.,56.)+vec2(-t*.12,t*.16));

  float curl = noise(p*vec2(1.65,2.86)+vec2(9.6,-6.1)-drift);
  float phase = stair.y*18.8 + stair.x*2.56 + 7.6*curl + (cross-.5)*3.2 + t*.23;
  float phaseB = stair.y*27.1 - stair.x*5.64 + 7.7*noise(p*vec2(2.2,3.62)+drift) - t*.24;
  float a = sin(phase);
  float b = sin(phaseB);
  float crest = smoothstep(.77+.12*fleck,.997,a) * smoothstep(.43,.73,fleck*.45+cross*.32+stipple*.23);
  float crestB = smoothstep(.87,.999,b) * smoothstep(.56,.78,cross*.40+fleck*.60);
  float trough = a < -.46 ? .023 : 0.;
  float fin = smoothstep(.48,.91,a) * smoothstep(.24,.67,cross) * .049;

  float level = clamp(.43 + .46*(large-.5) + .38*(medium-.5) + .19*(cross-.5)
    + fin - trough + b*.017 + (fleck-.5)*.093 + chips*.034 + grain*.029,0.,1.);
  level = floor(level*42.0+.5)/42.0;
  vec3 deep = vec3(.098,.250,.335);
  vec3 blue = vec3(.313,.549,.638);
  vec3 surface = mix(deep,blue,level);
  surface += crest*vec3(.218,.315,.308) + crestB*vec3(.105,.168,.167);
  float beam = smoothstep(.18,.83,1.0-length((uv-vec2(.76,.19))*vec2(.84,.84)));
  float gold = noise(stair*vec2(2.9,4.7)+vec2(48.0,-t*.039));
  float glint = smoothstep(.65,.85,.66*gold+.28*fleck+.06*hash(cells));
  glint *= smoothstep(.927,.996,a) * (.12+.88*beam);
  surface = mix(surface,vec3(.974,.892,.722),glint*.85*(1.0-u_evening));
  surface += beam * vec3(.022,.026,.016);
  surface *= 1.0 - .108*length((uv-vec2(.5,.46))*vec2(1.2,.93));
  surface = mix(surface, surface*vec3(.65,.77,.88)+vec3(.015,.012,.010),u_evening*.52);
  surface = mix(surface, surface*vec3(.83,.92,.98),u_rain*.42);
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
  const time = gl.getUniformLocation(program, "u_time");
  const evening = gl.getUniformLocation(program, "u_evening");
  const rain = gl.getUniformLocation(program, "u_rain");
  return {
    name: "webgl",
    draw(seconds, dusk, rainfall) {
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(size, canvas.width, canvas.height);
      gl.uniform1f(time, seconds);
      gl.uniform1f(evening, dusk);
      gl.uniform1f(rain, rainfall);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
  };
}

function fallback(canvas) {
  const context = canvas.getContext("2d", { alpha: false });
  let last = -10;
  let width = 0;
  let height = 0;
  return {
    name: "canvas",
    draw(time, evening) {
      if (
        time - last < 0.083 &&
        width === canvas.width &&
        height === canvas.height
      )
        return;
      last = time;
      width = canvas.width;
      height = canvas.height;
      context.fillStyle = evening > 0.5 ? "#294d60" : "#326278";
      context.fillRect(0, 0, width, height);
      for (let y = 0; y < height; y += 3) {
        for (let x = 0; x < width; x += 5) {
          const warp =
            4 * Math.sin(x * 0.016 + y * 0.012 - 0.15 * time) +
            2 * Math.cos(x * 0.041 - y * 0.034);
          const wave = Math.sin(x * 0.043 + y * 0.2 + warp + time * 0.36);
          const patch =
            Math.sin(x * 0.014 - y * 0.033 + time * 0.1) *
            Math.cos(y * 0.04 + x * 0.009);
          const grit =
            ((Math.imul(x + 8, 19937) ^ Math.imul(y + 8, 48611)) & 255) / 255 -
            0.5;
          const light = 0.15 + 0.1 * patch + grit * 0.12;
          context.fillStyle =
            wave > 0.91 && patch + grit > 0.02
              ? `rgba(144,185,187,${light + 0.19})`
              : `rgba(${wave > 0 ? "99,151,166" : "17,45,60"},${light})`;
          context.fillRect(x, y, 5, 3);
        }
      }
    },
  };
}

export function createWater(canvas) {
  try {
    const gpu = webgl(canvas);
    if (gpu) return gpu;
  } catch {
    const replacement = canvas.cloneNode();
    canvas.replaceWith(replacement);
    canvas = replacement;
  }
  return fallback(canvas);
}
