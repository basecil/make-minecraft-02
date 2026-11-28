// BOUNTY HUNT's WebGL2 renderer: a dark terminal void, one lit pass for the
// codebase, a wireframe pass for the aimed block, an additive point pass for
// scan beams, bug glow and chips. No library, no textures, no network.
//
// The world is Y-up and block aligned. A mesh is an interleaved Float32Array:
//   px py pz  nx ny nz  r g b  emissive
// ten floats per vertex, triangles only.

import { multiply, perspective, viewMatrix } from './math.js';

const VOID_VS = `#version 300 es
out vec2 vUv;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vUv = p * 2.0 - 1.0;
  gl_Position = vec4(vUv, 0.999, 1.0);
}`;

const VOID_FS = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform vec3 uTop;
uniform vec3 uHorizon;
uniform vec3 uBottom;
uniform vec3 uGlow;
uniform float uAspect;
uniform float uTanHalf;
uniform float uTime;

void main() {
  float h = vUv.y;
  vec3 color;
  if (h >= 0.0) {
    color = mix(uHorizon, uTop, pow(clamp(h, 0.0, 1.0), 0.55));
  } else {
    color = mix(uHorizon, uBottom, pow(clamp(-h * 2.2, 0.0, 1.0), 0.7));
  }
  // A low band of stale-green light along the horizon, like a monitor left on.
  float band = exp(-pow((h + 0.02) * 6.5, 2.0));
  color += uGlow * band * 0.55;
  // Faint CRT scanlines and a vignette: the whole scene sits behind glass.
  color *= 0.965 + 0.035 * sin(vUv.y * 900.0 + uTime * 0.5);
  float vignette = 1.0 - 0.42 * dot(vUv * vec2(uAspect * 0.62, 1.0), vUv * vec2(uAspect * 0.62, 1.0));
  color *= clamp(vignette, 0.0, 1.0);
  outColor = vec4(color, 1.0);
}`;

const VOXEL_VS = `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec3 aColor;
layout(location = 3) in float aEmissive;
uniform mat4 uViewProj;
uniform vec3 uEye;
out vec3 vColor;
out vec3 vNormal;
out vec3 vWorld;
out float vEmissive;
out float vDist;
void main() {
  vColor = aColor;
  vNormal = aNormal;
  vWorld = aPos;
  vEmissive = aEmissive;
  vDist = length(aPos - uEye);
  gl_Position = uViewProj * vec4(aPos, 1.0);
}`;

const VOXEL_FS = `#version 300 es
precision highp float;
in vec3 vColor;
in vec3 vNormal;
in vec3 vWorld;
in float vEmissive;
in float vDist;
out vec4 outColor;
uniform vec3 uKeyDir;
uniform vec3 uKeyColor;
uniform vec3 uFillColor;
uniform vec3 uFogColor;
uniform float uFogNear;
uniform float uFogFar;
uniform float uTime;
uniform float uScan;

void main() {
  vec3 n = normalize(vNormal);
  float key = max(dot(n, normalize(uKeyDir)), 0.0);
  float up = max(n.y, 0.0);
  vec3 light = uFillColor * (0.34 + 0.26 * up) + uKeyColor * key * 0.85;
  vec3 color = vColor * light;

  // Coarse terminal grain: large faces get a quiet dither, not plastic.
  float grain = 0.93 + 0.07 * fract(sin(dot(floor(vWorld * 9.0), vec3(12.9898, 78.233, 37.719))) * 43758.5453);
  color *= grain;

  // Glowing cells (quarantined bugs) pulse magenta and ignore most shading.
  float pulse = 0.78 + 0.22 * sin(uTime * 3.1 + vWorld.y * 0.7);
  vec3 glow = min(vColor * (0.86 + 0.18 * pulse) + vec3(0.10, 0.0, 0.09) * pulse, vec3(1.0));
  color = mix(color, glow, clamp(vEmissive, 0.0, 1.0));

  // A scan charge washes the whole scene in cold green for a breath.
  color += vec3(0.02, 0.14, 0.06) * uScan * 0.5;

  float fog = smoothstep(uFogNear, uFogFar, vDist);
  color = mix(color, uFogColor, fog * 0.94);
  outColor = vec4(color, 1.0);
}`;

const LINE_VS = `#version 300 es
layout(location = 0) in vec3 aPos;
uniform mat4 uViewProj;
uniform vec3 uOffset;
uniform float uScale;
void main() {
  gl_Position = uViewProj * vec4(aPos * uScale + uOffset, 1.0);
}`;

const LINE_FS = `#version 300 es
precision highp float;
out vec4 outColor;
uniform vec3 uColor;
uniform float uAlpha;
void main() { outColor = vec4(uColor, uAlpha); }`;

const POINT_VS = `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aColor;
layout(location = 2) in float aSize;
uniform mat4 uViewProj;
uniform float uPixels;
out vec3 vColor;
void main() {
  vec4 clip = uViewProj * vec4(aPos, 1.0);
  gl_Position = clip;
  gl_PointSize = clamp(aSize * uPixels / max(clip.w, 0.35), 1.0, 34.0);
  vColor = aColor;
}`;

const POINT_FS = `#version 300 es
precision highp float;
in vec3 vColor;
out vec4 outColor;
void main() {
  vec2 d = gl_PointCoord - vec2(0.5);
  float r = length(d);
  if (r > 0.5) discard;
  float a = smoothstep(0.5, 0.18, r);
  outColor = vec4(vColor, a);
}`;

function compile(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(`shader compile failed: ${log}`);
  }
  return shader;
}

function program(gl, vsSource, fsSource) {
  const vs = compile(gl, gl.VERTEX_SHADER, vsSource);
  const fs = compile(gl, gl.FRAGMENT_SHADER, fsSource);
  const prog = gl.createProgram();
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    throw new Error(`program link failed: ${gl.getProgramInfoLog(prog)}`);
  }
  const uniforms = {};
  const count = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < count; i++) {
    const info = gl.getActiveUniform(prog, i);
    uniforms[info.name.replace(/\[0\]$/, '')] = gl.getUniformLocation(prog, info.name);
  }
  return { prog, uniforms };
}

const CUBE_EDGES = (() => {
  const corners = [
    [0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1],
    [0, 1, 0], [1, 1, 0], [1, 1, 1], [0, 1, 1],
  ];
  const edges = [
    [0, 1], [1, 2], [2, 3], [3, 0],
    [4, 5], [5, 6], [6, 7], [7, 4],
    [0, 4], [1, 5], [2, 6], [3, 7],
  ];
  const data = new Float32Array(edges.length * 2 * 3);
  let at = 0;
  for (const [a, b] of edges) {
    data.set(corners[a], at); at += 3;
    data.set(corners[b], at); at += 3;
  }
  return data;
})();

export function createRenderer(canvas) {
  const gl = canvas.getContext('webgl2', {
    antialias: true,
    alpha: false,
    depth: true,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: true,
  });
  if (!gl) throw new Error('WebGL2 is not available in this browser');

  const voidPass = program(gl, VOID_VS, VOID_FS);
  const voxel = program(gl, VOXEL_VS, VOXEL_FS);
  const line = program(gl, LINE_VS, LINE_FS);
  const point = program(gl, POINT_VS, POINT_FS);

  const voidVao = gl.createVertexArray();

  const meshVao = gl.createVertexArray();
  const meshBuffer = gl.createBuffer();
  gl.bindVertexArray(meshVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, meshBuffer);
  const stride = 10 * 4;
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, stride, 0);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 3, gl.FLOAT, false, stride, 12);
  gl.enableVertexAttribArray(2);
  gl.vertexAttribPointer(2, 3, gl.FLOAT, false, stride, 24);
  gl.enableVertexAttribArray(3);
  gl.vertexAttribPointer(3, 1, gl.FLOAT, false, stride, 36);
  gl.bindVertexArray(null);

  const lineVao = gl.createVertexArray();
  const lineBuffer = gl.createBuffer();
  gl.bindVertexArray(lineVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, lineBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, CUBE_EDGES, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);

  const ghostVao = gl.createVertexArray();
  const ghostBuffer = gl.createBuffer();
  gl.bindVertexArray(ghostVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, ghostBuffer);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, stride, 0);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 3, gl.FLOAT, false, stride, 12);
  gl.enableVertexAttribArray(2);
  gl.vertexAttribPointer(2, 3, gl.FLOAT, false, stride, 24);
  gl.enableVertexAttribArray(3);
  gl.vertexAttribPointer(3, 1, gl.FLOAT, false, stride, 36);
  gl.bindVertexArray(null);
  let ghostCount = 0;

  const pointVao = gl.createVertexArray();
  const pointBuffer = gl.createBuffer();
  gl.bindVertexArray(pointVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, pointBuffer);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 28, 0);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 28, 12);
  gl.enableVertexAttribArray(2);
  gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 28, 24);
  gl.bindVertexArray(null);

  const glowVao = gl.createVertexArray();
  const glowBuffer = gl.createBuffer();
  gl.bindVertexArray(glowVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, glowBuffer);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 28, 0);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 28, 12);
  gl.enableVertexAttribArray(2);
  gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 28, 24);
  gl.bindVertexArray(null);

  const proj = new Float32Array(16);
  const view = new Float32Array(16);
  const viewProj = new Float32Array(16);

  const state = {
    width: 1,
    height: 1,
    dpr: 1,
    eye: [0, 0, 0],
    yaw: 0,
    pitch: 0,
    fov: 66 * Math.PI / 180,
    near: 0.06,
    far: 220,
    vertexCount: 0,
    fogNear: 30,
    fogFar: 112,
    keyDir: [0.42, 0.82, 0.38],
    time: 0,
    scan: 0,
    topColor: [0.006, 0.012, 0.008],
    horizon: [0.02, 0.07, 0.038],
    bottom: [0.004, 0.008, 0.006],
    glow: [0.05, 0.34, 0.12],
    keyColor: [0.62, 0.92, 0.7],
    fillColor: [0.13, 0.32, 0.2],
    fogColor: [0.012, 0.035, 0.02],
    drawn: { highlight: 0, particles: 0, glow: 0, ghost: 0, beams: 0 },
  };

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.max(1, Math.floor(canvas.clientWidth * dpr));
    const height = Math.max(1, Math.floor(canvas.clientHeight * dpr));
    state.dpr = dpr;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    state.width = width;
    state.height = height;
    gl.viewport(0, 0, width, height);
  }

  function setCamera(eye, yaw, pitch) {
    state.eye = eye;
    state.yaw = yaw;
    state.pitch = pitch;
  }

  function setMesh(mesh) {
    gl.bindBuffer(gl.ARRAY_BUFFER, meshBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.vertices, gl.DYNAMIC_DRAW);
    state.vertexCount = mesh.vertices.length / 10;
  }

  function frame(time) {
    state.time = time;
    resize();
    const aspect = state.width / state.height;
    perspective(proj, state.fov, aspect, state.near, state.far);
    viewMatrix(view, state.eye, state.yaw, state.pitch);
    multiply(viewProj, proj, view);
  }

  function drawVoid() {
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.disable(gl.CULL_FACE);
    gl.useProgram(voidPass.prog);
    gl.bindVertexArray(voidVao);
    const u = voidPass.uniforms;
    gl.uniform3fv(u.uTop, state.topColor);
    gl.uniform3fv(u.uHorizon, state.horizon);
    gl.uniform3fv(u.uBottom, state.bottom);
    gl.uniform3fv(u.uGlow, state.glow);
    gl.uniform1f(u.uAspect, state.width / state.height);
    gl.uniform1f(u.uTanHalf, Math.tan(state.fov / 2));
    gl.uniform1f(u.uTime, state.time);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
    gl.depthMask(true);
    gl.enable(gl.DEPTH_TEST);
  }

  function drawVoxels(vao, count) {
    if (count === 0) return;
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    gl.useProgram(voxel.prog);
    gl.bindVertexArray(vao);
    const u = voxel.uniforms;
    gl.uniformMatrix4fv(u.uViewProj, false, viewProj);
    gl.uniform3fv(u.uEye, state.eye);
    gl.uniform3fv(u.uKeyDir, state.keyDir);
    gl.uniform3fv(u.uKeyColor, state.keyColor);
    gl.uniform3fv(u.uFillColor, state.fillColor);
    gl.uniform3fv(u.uFogColor, state.fogColor);
    gl.uniform1f(u.uFogNear, state.fogNear);
    gl.uniform1f(u.uFogFar, state.fogFar);
    gl.uniform1f(u.uTime, state.time);
    gl.uniform1f(u.uScan, state.scan);
    gl.drawArrays(gl.TRIANGLES, 0, count);
    gl.bindVertexArray(null);
  }

  function drawWorld() {
    drawVoxels(meshVao, state.vertexCount);
  }

  function setGhostMesh(mesh) {
    gl.bindBuffer(gl.ARRAY_BUFFER, ghostBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.vertices, gl.DYNAMIC_DRAW);
    ghostCount = mesh.vertices.length / 10;
  }

  function drawGhost() {
    if (ghostCount === 0) return;
    state.drawn.ghost++;
    drawVoxels(ghostVao, ghostCount);
  }

  /** Halo / column beam. Points are [x,y,z, r,g,b, size] ... `opaque` draws a
   * normal-blended core, which is how the CRITICAL column keeps its magenta
   * against the phosphor green island instead of washing out to white. */
  function drawGlow(points, depthTest = true, opaque = false) {
    if (!points || points.length === 0) return;
    state.drawn.glow++;
    if (depthTest) gl.enable(gl.DEPTH_TEST);
    else gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND);
    if (opaque) gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    else gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
    gl.bindBuffer(gl.ARRAY_BUFFER, glowBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, points, gl.DYNAMIC_DRAW);
    gl.useProgram(point.prog);
    gl.bindVertexArray(glowVao);
    const u = point.uniforms;
    gl.uniformMatrix4fv(u.uViewProj, false, viewProj);
    gl.uniform1f(u.uPixels, state.height / (2 * Math.tan(state.fov / 2)));
    gl.drawArrays(gl.POINTS, 0, points.length / 7);
    gl.bindVertexArray(null);
    gl.disable(gl.BLEND);
    gl.depthMask(true);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
  }

  function drawHighlight(block, color, grow = 0.004, alpha = 0.95) {
    if (!block) return;
    state.drawn.highlight++;
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(line.prog);
    gl.bindVertexArray(lineVao);
    const u = line.uniforms;
    gl.uniformMatrix4fv(u.uViewProj, false, viewProj);
    gl.uniform3f(u.uOffset, block[0] - grow, block[1] - grow, block[2] - grow);
    gl.uniform1f(u.uScale, 1 + grow * 2);
    gl.uniform3fv(u.uColor, color);
    gl.uniform1f(u.uAlpha, alpha);
    gl.drawArrays(gl.LINES, 0, CUBE_EDGES.length / 3);
    gl.bindVertexArray(null);
    gl.disable(gl.BLEND);
    gl.enable(gl.CULL_FACE);
  }

  function drawParticles(data, count) {
    if (count <= 0) return;
    state.drawn.particles++;
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindBuffer(gl.ARRAY_BUFFER, pointBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, data.subarray(0, count * 7), gl.DYNAMIC_DRAW);
    gl.useProgram(point.prog);
    gl.bindVertexArray(pointVao);
    const u = point.uniforms;
    gl.uniformMatrix4fv(u.uViewProj, false, viewProj);
    gl.uniform1f(u.uPixels, state.height / (2 * Math.tan(state.fov / 2)));
    gl.drawArrays(gl.POINTS, 0, count);
    gl.bindVertexArray(null);
    gl.disable(gl.BLEND);
    gl.depthMask(true);
    gl.enable(gl.CULL_FACE);
  }

  function clear() {
    gl.clearColor(state.bottom[0], state.bottom[1], state.bottom[2], 1);
    gl.clearDepth(1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  }

  /** Project a world point to CSS pixels: [x, y, clipW]. */
  function project(point) {
    const v = viewProj;
    const x = point[0], y = point[1], z = point[2];
    const cx = v[0] * x + v[4] * y + v[8] * z + v[12];
    const cy = v[1] * x + v[5] * y + v[9] * z + v[13];
    const cw = v[3] * x + v[7] * y + v[11] * z + v[15];
    if (Math.abs(cw) < 1e-6) return null;
    return [
      ((cx / cw) * 0.5 + 0.5) * state.width / state.dpr,
      (1 - ((cy / cw) * 0.5 + 0.5)) * state.height / state.dpr,
      cw,
    ];
  }

  return {
    gl, state, resize, setCamera, setMesh, frame, drawVoid, drawWorld, drawHighlight,
    drawParticles, setGhostMesh, drawGhost, drawGlow, project, clear,
  };
}
