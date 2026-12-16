import { addRaf } from './raf'

export interface ParticlesController {
  setScroll(scroll: number): void
  setThresholds(thresholds: Record<string, number>): void
  resize(): void
  destroy(): void
}

const NOOP: ParticlesController = {
  setScroll() {},
  setThresholds() {},
  resize() {},
  destroy() {},
}

const VERT_SRC = `#version 300 es
precision highp float;

vec3 permute(vec3 x) { return mod(((x * 34.0) + 1.0) * x, 289.0); }

float snoise(vec2 v) {
  const vec4 C = vec4(0.211324865405187, 0.366025403784439, -0.577350269189626, 0.024390243902439);
  vec2 i = floor(v + dot(v, C.yy));
  vec2 x0 = v - i + dot(i, C.xx);
  vec2 i1 = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
  vec4 x12 = x0.xyxy + C.xxzz;
  x12.xy -= i1;
  i = mod(i, 289.0);
  vec3 p = permute(permute(i.y + vec3(0.0, i1.y, 1.0)) + i.x + vec3(0.0, i1.x, 1.0));
  vec3 m = max(0.5 - vec3(dot(x0, x0), dot(x12.xy, x12.xy), dot(x12.zw, x12.zw)), 0.0);
  m = m * m;
  m = m * m;
  vec3 x = 2.0 * fract(p * C.www) - 1.0;
  vec3 h = abs(x) - 0.5;
  vec3 ox = floor(x + 0.5);
  vec3 a0 = x - ox;
  m *= 1.79284291400159 - 0.85373472095314 * (a0 * a0 + h * h);
  vec3 g;
  g.x = a0.x * x0.x + h.x * x0.y;
  g.yz = a0.yz * x12.xz + h.yz * x12.yw;
  return 130.0 * dot(m, g);
}

layout(location = 0) in vec3 aPosition;
layout(location = 1) in vec3 aNoise;
layout(location = 2) in float aSize;
layout(location = 3) in float aSpeed;
layout(location = 4) in float aScale;

uniform float uTime;
uniform float uScroll;
uniform vec2 uResolution;
uniform float uDpr;

void main() {
  vec3 pos = vec3(aPosition.x * uResolution.x, aPosition.y * uResolution.y, aPosition.z);
  pos.x += snoise(vec2(aNoise.x, uTime * aSpeed)) * aScale;
  pos.y += snoise(vec2(aNoise.y, uTime * aSpeed)) * aScale;
  pos.z += snoise(vec2(aNoise.z, uTime * aSpeed)) * aScale;

  float viewZPre = pos.z - 1000.0;
  float depth = 1.0 / max(-viewZPre, 1e-4);
  pos.y += uScroll * depth * 100.0;
  pos.y = mod(pos.y, uResolution.y) - uResolution.y * 0.5;

  float viewZ = pos.z - 1000.0;
  gl_Position = vec4(
    (2.0 * pos.x) / max(uResolution.x, 1.0),
    (2.0 * pos.y) / max(uResolution.y, 1.0),
    -(2.0 * viewZ + 10000.01) / 9999.99,
    1.0
  );
  gl_PointSize = aSize * 100.0 * (1.0 / max(-viewZ, 1e-4)) * uDpr;
}
`

const FRAG_SRC = `#version 300 es
precision highp float;
out vec4 fragColor;
void main() {
  float d = distance(gl_PointCoord, vec2(0.5));
  float strength = clamp(0.05 / max(d, 1e-4) - 0.1, 0.0, 1.0);
  fragColor = vec4(1.0, 207.0 / 255.0, 206.0 / 255.0, strength);
}
`

function compile(gl: WebGL2RenderingContext, type: number, src: string) {
  const s = gl.createShader(type)
  if (!s) return null
  gl.shaderSource(s, src)
  gl.compileShader(s)
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    gl.deleteShader(s)
    return null
  }
  return s
}

export function mountParticlesWebGL(
  canvas: HTMLCanvasElement
): ParticlesController {
  const gl = canvas.getContext('webgl2', {
    alpha: true,
    antialias: false,
    powerPreference: 'high-performance',
    premultipliedAlpha: false,
  })
  if (!gl) return NOOP

  const dbg = gl.getExtension('WEBGL_debug_renderer_info')
  const renderer = String(
    dbg
      ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)
      : gl.getParameter(gl.RENDERER)
  )
  if (/swiftshader|llvmpipe|software/i.test(renderer)) return NOOP
  canvas.dataset.gpuBackend = 'webgl2'

  const vs = compile(gl, gl.VERTEX_SHADER, VERT_SRC)
  const fs = compile(gl, gl.FRAGMENT_SHADER, FRAG_SRC)
  const prog = gl.createProgram()
  if (!vs || !fs || !prog) return NOOP
  gl.attachShader(prog, vs)
  gl.attachShader(prog, fs)
  gl.linkProgram(prog)
  gl.deleteShader(vs)
  gl.deleteShader(fs)
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    gl.deleteProgram(prog)
    return NOOP
  }

  const COUNT = 100
  let seed = 0x51a7f39d
  const rand = () => {
    seed = (seed + 0x6d2b79f5) >>> 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }

  const data = new Float32Array(COUNT * 9)
  for (let i = 0; i < COUNT; i++) {
    const o = i * 9
    data[o] = rand() - 0.5
    data[o + 1] = rand() - 0.5
    data[o + 2] = (rand() - 0.5) * 500
    data[o + 3] = rand() * 100
    data[o + 4] = rand() * 100
    data[o + 5] = rand() * 100
    data[o + 6] = rand() * 150
    data[o + 7] = rand() * 0.2
    data[o + 8] = rand() * 100
  }

  const vao = gl.createVertexArray()
  const vbo = gl.createBuffer()
  gl.bindVertexArray(vao)
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo)
  gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW)
  const stride = 9 * 4
  gl.enableVertexAttribArray(0)
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, stride, 0)
  gl.enableVertexAttribArray(1)
  gl.vertexAttribPointer(1, 3, gl.FLOAT, false, stride, 12)
  gl.enableVertexAttribArray(2)
  gl.vertexAttribPointer(2, 1, gl.FLOAT, false, stride, 24)
  gl.enableVertexAttribArray(3)
  gl.vertexAttribPointer(3, 1, gl.FLOAT, false, stride, 28)
  gl.enableVertexAttribArray(4)
  gl.vertexAttribPointer(4, 1, gl.FLOAT, false, stride, 32)
  gl.bindVertexArray(null)

  const uTime = gl.getUniformLocation(prog, 'uTime')
  const uScroll = gl.getUniformLocation(prog, 'uScroll')
  const uRes = gl.getUniformLocation(prog, 'uResolution')
  const uDpr = gl.getUniformLocation(prog, 'uDpr')

  let width = 1
  let height = 1
  let dpr = 1
  let scroll = 0
  let elapsed = 0
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches

  const render = () => {
    gl.viewport(0, 0, canvas.width, canvas.height)
    gl.clearColor(0, 0, 0, 1)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.enable(gl.BLEND)
    gl.blendFuncSeparate(
      gl.SRC_ALPHA,
      gl.ONE_MINUS_SRC_ALPHA,
      gl.ONE,
      gl.ONE_MINUS_SRC_ALPHA
    )
    gl.useProgram(prog)
    gl.uniform1f(uTime, elapsed)
    gl.uniform1f(uScroll, scroll)
    gl.uniform2f(uRes, width, height)
    gl.uniform1f(uDpr, dpr)
    gl.bindVertexArray(vao)
    gl.drawArrays(gl.POINTS, 0, COUNT)
    gl.bindVertexArray(null)
  }

  const resize = () => {
    width = Math.max(1, window.innerWidth)
    height = Math.max(1, window.innerHeight)
    dpr = Math.min(window.devicePixelRatio || 1, 2)
    canvas.width = Math.round(width * dpr)
    canvas.height = Math.round(height * dpr)
    render()
  }

  const ac = new AbortController()
  window.addEventListener('resize', resize, {
    passive: true,
    signal: ac.signal,
  })
  resize()

  const stopRaf = reduced
    ? null
    : addRaf((_t, dt) => {
        elapsed += Math.min(dt, 100) * 0.001
        render()
      }, 20)

  return {
    setScroll(next) {
      if (next === scroll) return
      scroll = next
      if (reduced) render()
    },
    setThresholds() {},
    resize,
    destroy() {
      ac.abort()
      stopRaf?.()
      gl.deleteBuffer(vbo)
      gl.deleteVertexArray(vao)
      gl.deleteProgram(prog)
    },
  }
}
