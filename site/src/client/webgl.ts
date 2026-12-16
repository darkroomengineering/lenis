import { addRaf } from './raf'

export interface WebGLController {
  setScroll(scroll: number): void
  setThresholds(thresholds: Record<string, number>): void
  resize(): void
  destroy(): void
}

export interface WebGLOptions {
  arm?: boolean
}

interface StepKeyframe {
  readonly position: readonly [number, number, number]
  readonly scale: number
  readonly rotation: readonly [number, number, number]
  readonly type: 1 | 2
}

const DEG = Math.PI / 180

const STEPS: readonly StepKeyframe[] = [
  {
    position: [-0.1, -1.75, 0],
    scale: 0.045,
    rotation: [0, Math.PI * 0.5, 0],
    type: 1,
  },
  {
    position: [0.15, -0.4, 0],
    scale: 0.02,
    rotation: [-45 * DEG, -135 * DEG, -45 * DEG],
    type: 1,
  },
  {
    position: [0.15, -0.4, 0],
    scale: 0.02,
    rotation: [45 * DEG, -315 * DEG, -45 * DEG],
    type: 1,
  },
  {
    position: [-0.2, -0.35, 0],
    scale: 0.02,
    rotation: [-90 * DEG, -405 * DEG, -45 * DEG],
    type: 1,
  },
  {
    position: [-1.2, -0.6, 0],
    scale: 0.05,
    rotation: [-90 * DEG, -405 * DEG, -45 * DEG],
    type: 1,
  },
  {
    position: [-1.6, -0.6, 0],
    scale: 0.05,
    rotation: [-90 * DEG, -405 * DEG, -45 * DEG],
    type: 1,
  },
  {
    position: [0.16, -1.38, 0],
    scale: 0.05,
    rotation: [0, 200 * DEG, -16 * DEG],
    type: 2,
  },
  {
    position: [0, -0.68, 0],
    scale: 0.04,
    rotation: [0, -14 * DEG, -16 * DEG],
    type: 2,
  },
  {
    position: [0.2, -0.46, 0],
    scale: 0.03,
    rotation: [0, -(340 + 360) * DEG, -16 * DEG],
    type: 2,
  },
]

const NOOP_CONTROLLER: WebGLController = {
  setScroll() {},
  setThresholds() {},
  resize() {},
  destroy() {},
}

const PARTICLE_COUNT = 100
const CAMERA_Z = 1000
const CAMERA_NEAR = 0.01
const CAMERA_FAR = 10000
const LIGHT_CLEAR_VAL = 0xef / 255

const SOFTWARE_RENDERER_RE = /swiftshader|llvmpipe|software/i

// === Color & Math Utilities ===

function srgbChannelToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

function hexToLinearRgb(hex: number): readonly [number, number, number] {
  const r = srgbChannelToLinear(((hex >> 16) & 0xff) / 255)
  const g = srgbChannelToLinear(((hex >> 8) & 0xff) / 255)
  const b = srgbChannelToLinear((hex & 0xff) / 255)
  return [r, g, b]
}

function normalize3(
  x: number,
  y: number,
  z: number
): readonly [number, number, number] {
  const len = Math.hypot(x, y, z) || 1
  return [x / len, y / len, z / len]
}

const DARK_BASE = hexToLinearRgb(0xb0b0b0)
const DARK_PINK = hexToLinearRgb(0xff98a2)
const LIGHT_WHITE = hexToLinearRgb(0xefefef)
const LIGHT_AMBIENT = hexToLinearRgb(0xb0b0b0)
const LIGHT_DIR_1 = normalize3(-200, 150, 50)
const LIGHT_DIR_2 = normalize3(300, -100, 150)

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function mat4Identity(out: Float32Array): void {
  out.fill(0)
  out[0] = 1
  out[5] = 1
  out[10] = 1
  out[15] = 1
}

function mat4Ortho(
  out: Float32Array,
  left: number,
  right: number,
  bottom: number,
  top: number,
  near: number,
  far: number
): void {
  const invRL = 1 / (right - left)
  const invTB = 1 / (top - bottom)
  const invFN = 1 / (far - near)

  out.fill(0)
  out[0] = 2 * invRL
  out[5] = 2 * invTB
  out[10] = -2 * invFN
  out[12] = -(right + left) * invRL
  out[13] = -(top + bottom) * invTB
  out[14] = -(far + near) * invFN
  out[15] = 1
}

function mat4Translation(
  out: Float32Array,
  x: number,
  y: number,
  z: number
): void {
  mat4Identity(out)
  out[12] = x
  out[13] = y
  out[14] = z
}

/**
 * Column-major TRS matrix with intrinsic XYZ Euler order (Rx * Ry * Rz),
 * matching Three.js Matrix4.makeRotationFromEuler(Euler(rx, ry, rz, 'XYZ')).
 */
function mat4ComposeEulerXYZ(
  out: Float32Array,
  tx: number,
  ty: number,
  tz: number,
  rx: number,
  ry: number,
  rz: number,
  scale: number
): void {
  const a = Math.cos(rx)
  const b = Math.sin(rx)
  const c = Math.cos(ry)
  const d = Math.sin(ry)
  const e = Math.cos(rz)
  const f = Math.sin(rz)

  const ae = a * e
  const af = a * f
  const be = b * e
  const bf = b * f

  out[0] = c * e * scale
  out[1] = (af + be * d) * scale
  out[2] = (bf - ae * d) * scale
  out[3] = 0

  out[4] = -c * f * scale
  out[5] = (ae - bf * d) * scale
  out[6] = (be + af * d) * scale
  out[7] = 0

  out[8] = d * scale
  out[9] = -b * c * scale
  out[10] = a * c * scale
  out[11] = 0

  out[12] = tx
  out[13] = ty
  out[14] = tz
  out[15] = 1
}

function mat4Multiply(
  out: Float32Array,
  a: Float32Array,
  b: Float32Array
): void {
  for (let col = 0; col < 4; col++) {
    const b0 = b[col * 4] ?? 0
    const b1 = b[col * 4 + 1] ?? 0
    const b2 = b[col * 4 + 2] ?? 0
    const b3 = b[col * 4 + 3] ?? 0
    for (let row = 0; row < 4; row++) {
      out[col * 4 + row] =
        (a[row] ?? 0) * b0 +
        (a[4 + row] ?? 0) * b1 +
        (a[8 + row] ?? 0) * b2 +
        (a[12 + row] ?? 0) * b3
    }
  }
}

// === GLB Binary Parser ===

interface GltfAccessor {
  bufferView?: number
  byteOffset?: number
  componentType: number
  count: number
  type: string
}

interface GltfBufferView {
  buffer: number
  byteOffset?: number
  byteLength: number
  byteStride?: number
}

interface GltfPrimitive {
  attributes: {
    POSITION?: number
    NORMAL?: number
  }
  indices?: number
}

interface GltfMesh {
  primitives: GltfPrimitive[]
}

interface GltfDocument {
  meshes?: GltfMesh[]
  accessors?: GltfAccessor[]
  bufferViews?: GltfBufferView[]
}

interface ParsedGlbMesh {
  interleaved: boolean
  vertexData: Uint8Array
  normalData: Uint8Array | null
  vertexStride: number
  normalStride: number
  positionOffset: number
  normalOffset: number
  indexData: Uint8Array
  indexCount: number
  indexType: 5123 | 5125
}

interface GpuMesh {
  vao: WebGLVertexArrayObject
  vbos: WebGLBuffer[]
  ebo: WebGLBuffer
  indexCount: number
  indexType: number
}

const GLB_MAGIC = 0x46546c67
const GLB_CHUNK_JSON = 0x4e4f534a
const GLB_CHUNK_BIN = 0x004e4942
const COMPONENT_UNSIGNED_SHORT = 5123
const COMPONENT_UNSIGNED_INT = 5125
const COMPONENT_FLOAT = 5126

function parseGlb(buf: ArrayBuffer): ParsedGlbMesh {
  if (buf.byteLength < 12) {
    throw new Error('GLB buffer too short')
  }

  const dv = new DataView(buf)
  const magic = dv.getUint32(0, true)
  const version = dv.getUint32(4, true)
  if (magic !== GLB_MAGIC || version !== 2) {
    throw new Error('Invalid GLB header')
  }

  let jsonDoc: GltfDocument | null = null
  let binOffset = -1
  let binLength = 0

  let offset = 12
  while (offset + 8 <= buf.byteLength) {
    const chunkLen = dv.getUint32(offset, true)
    const chunkType = dv.getUint32(offset + 4, true)
    const dataStart = offset + 8
    if (dataStart + chunkLen > buf.byteLength) {
      throw new Error('Truncated GLB chunk')
    }

    if (chunkType === GLB_CHUNK_JSON && jsonDoc === null) {
      const text = new TextDecoder().decode(
        new Uint8Array(buf, dataStart, chunkLen)
      )
      jsonDoc = JSON.parse(text) as GltfDocument
    } else if (chunkType === GLB_CHUNK_BIN && binOffset === -1) {
      binOffset = dataStart
      binLength = chunkLen
    }

    offset = dataStart + chunkLen
  }

  if (!jsonDoc || binOffset === -1) {
    throw new Error('GLB missing JSON or BIN chunk')
  }

  const prim = jsonDoc.meshes?.[0]?.primitives[0]
  if (!prim) {
    throw new Error('GLB missing primitive 0')
  }

  const posIdx = prim.attributes.POSITION
  const normIdx = prim.attributes.NORMAL
  const indIdx = prim.indices
  if (posIdx === undefined || normIdx === undefined || indIdx === undefined) {
    throw new Error('GLB primitive missing POSITION, NORMAL, or indices')
  }

  const posAcc = jsonDoc.accessors?.[posIdx]
  const normAcc = jsonDoc.accessors?.[normIdx]
  const indAcc = jsonDoc.accessors?.[indIdx]
  if (!posAcc || !normAcc || !indAcc) {
    throw new Error('GLB missing accessor')
  }

  if (
    posAcc.componentType !== COMPONENT_FLOAT ||
    normAcc.componentType !== COMPONENT_FLOAT
  ) {
    throw new Error('GLB POSITION/NORMAL must be Float32')
  }

  if (
    indAcc.componentType !== COMPONENT_UNSIGNED_SHORT &&
    indAcc.componentType !== COMPONENT_UNSIGNED_INT
  ) {
    throw new Error('GLB indices must be Uint16 or Uint32')
  }

  if (
    posAcc.bufferView === undefined ||
    normAcc.bufferView === undefined ||
    indAcc.bufferView === undefined
  ) {
    throw new Error('GLB accessor missing bufferView')
  }

  const posBv = jsonDoc.bufferViews?.[posAcc.bufferView]
  const normBv = jsonDoc.bufferViews?.[normAcc.bufferView]
  const indBv = jsonDoc.bufferViews?.[indAcc.bufferView]
  if (!posBv || !normBv || !indBv) {
    throw new Error('GLB missing bufferView')
  }

  const indBytesPerElem =
    indAcc.componentType === COMPONENT_UNSIGNED_SHORT ? 2 : 4
  const indStart =
    binOffset + (indBv.byteOffset ?? 0) + (indAcc.byteOffset ?? 0)
  const indByteLen = indAcc.count * indBytesPerElem
  if (indStart + indByteLen > binOffset + binLength) {
    throw new Error('GLB index view out of bounds')
  }
  const indexData = new Uint8Array(buf, indStart, indByteLen)

  const interleaved = posAcc.bufferView === normAcc.bufferView
  const posBvStart = binOffset + (posBv.byteOffset ?? 0)
  if (posBvStart + posBv.byteLength > binOffset + binLength) {
    throw new Error('GLB vertex view out of bounds')
  }

  if (interleaved) {
    return {
      interleaved: true,
      vertexData: new Uint8Array(buf, posBvStart, posBv.byteLength),
      normalData: null,
      vertexStride: posBv.byteStride ?? 0,
      normalStride: posBv.byteStride ?? 0,
      positionOffset: posAcc.byteOffset ?? 0,
      normalOffset: normAcc.byteOffset ?? 0,
      indexData,
      indexCount: indAcc.count,
      indexType: indAcc.componentType,
    }
  }

  const normBvStart = binOffset + (normBv.byteOffset ?? 0)
  if (normBvStart + normBv.byteLength > binOffset + binLength) {
    throw new Error('GLB normal view out of bounds')
  }

  return {
    interleaved: false,
    vertexData: new Uint8Array(buf, posBvStart, posBv.byteLength),
    normalData: new Uint8Array(buf, normBvStart, normBv.byteLength),
    vertexStride: posBv.byteStride ?? 0,
    normalStride: normBv.byteStride ?? 0,
    positionOffset: posAcc.byteOffset ?? 0,
    normalOffset: normAcc.byteOffset ?? 0,
    indexData,
    indexCount: indAcc.count,
    indexType: indAcc.componentType,
  }
}

function uploadGlbMesh(
  gl: WebGL2RenderingContext,
  parsed: ParsedGlbMesh
): GpuMesh | null {
  const vao = gl.createVertexArray()
  const vbo = gl.createBuffer()
  const ebo = gl.createBuffer()
  if (!vao || !vbo || !ebo) {
    if (vao) gl.deleteVertexArray(vao)
    if (vbo) gl.deleteBuffer(vbo)
    if (ebo) gl.deleteBuffer(ebo)
    return null
  }

  const vbos: WebGLBuffer[] = [vbo]

  gl.bindVertexArray(vao)

  gl.bindBuffer(gl.ARRAY_BUFFER, vbo)
  gl.bufferData(gl.ARRAY_BUFFER, parsed.vertexData, gl.STATIC_DRAW)

  gl.enableVertexAttribArray(0)
  gl.vertexAttribPointer(
    0,
    3,
    gl.FLOAT,
    false,
    parsed.vertexStride,
    parsed.positionOffset
  )

  if (parsed.interleaved) {
    gl.enableVertexAttribArray(1)
    gl.vertexAttribPointer(
      1,
      3,
      gl.FLOAT,
      false,
      parsed.normalStride,
      parsed.normalOffset
    )
  } else if (parsed.normalData) {
    const normalVbo = gl.createBuffer()
    if (!normalVbo) {
      gl.bindVertexArray(null)
      gl.deleteVertexArray(vao)
      gl.deleteBuffer(vbo)
      gl.deleteBuffer(ebo)
      return null
    }
    vbos.push(normalVbo)
    gl.bindBuffer(gl.ARRAY_BUFFER, normalVbo)
    gl.bufferData(gl.ARRAY_BUFFER, parsed.normalData, gl.STATIC_DRAW)
    gl.enableVertexAttribArray(1)
    gl.vertexAttribPointer(
      1,
      3,
      gl.FLOAT,
      false,
      parsed.normalStride,
      parsed.normalOffset
    )
  }

  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ebo)
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, parsed.indexData, gl.STATIC_DRAW)

  gl.bindVertexArray(null)
  gl.bindBuffer(gl.ARRAY_BUFFER, null)

  return {
    vao,
    vbos,
    ebo,
    indexCount: parsed.indexCount,
    indexType: parsed.indexType,
  }
}

// === Shaders (GLSL 300 es) ===

const ARM_VERT_SRC = `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPosition;
layout(location = 1) in vec3 aNormal;

uniform mat4 uModel;
uniform mat4 uView;
uniform mat4 uProjection;

out vec3 vNormal;

void main() {
  vec4 worldPos = uModel * vec4(aPosition, 1.0);
  vNormal = normalize(mat3(uModel) * aNormal);
  gl_Position = uProjection * uView * worldPos;
}
`

const ARM_FRAG_SRC = `#version 300 es
precision highp float;

const float PI = 3.14159265359;

in vec3 vNormal;

uniform vec3 uBaseColor;
uniform float uRoughness;
uniform float uMetalness;
uniform vec3 uAmbientColor;
uniform vec3 uLightDir1;
uniform vec3 uLightColor1;
uniform float uLightIntensity1;
uniform vec3 uLightDir2;
uniform vec3 uLightColor2;
uniform float uLightIntensity2;
uniform float uLightMode;

out vec4 fragColor;

float distributionGGX(float NdotH, float a2) {
  float denom = NdotH * NdotH * (a2 - 1.0) + 1.0;
  return a2 / max(PI * denom * denom, 1e-5);
}

float visibilitySmithGGX(float NdotV, float NdotL, float a2) {
  float gv = NdotL * sqrt(NdotV * NdotV * (1.0 - a2) + a2);
  float gl = NdotV * sqrt(NdotL * NdotL * (1.0 - a2) + a2);
  return 0.5 / max(gv + gl, 1e-5);
}

vec3 fresnelSchlick(float cosTheta, vec3 F0) {
  float f = pow(clamp(1.0 - cosTheta, 0.0, 1.0), 5.0);
  return F0 + (1.0 - F0) * f;
}

vec3 fresnelSchlickRoughness(float cosTheta, vec3 F0, float roughness) {
  float f = pow(clamp(1.0 - cosTheta, 0.0, 1.0), 5.0);
  return F0 + (max(vec3(1.0 - roughness), F0) - F0) * f;
}

vec3 evalDirectLight(
  vec3 N,
  vec3 V,
  float NdotV,
  vec3 L,
  vec3 lightColor,
  float intensity,
  vec3 diffuseColor,
  vec3 F0,
  float a2
) {
  float NdotL = max(dot(N, L), 0.0);
  if (NdotL <= 0.0) return vec3(0.0);

  vec3 H = normalize(L + V);
  float NdotH = max(dot(N, H), 0.0);
  float VdotH = max(dot(V, H), 0.0);

  float D = distributionGGX(NdotH, a2);
  float Vis = visibilitySmithGGX(NdotV, NdotL, a2);
  vec3 F = fresnelSchlick(VdotH, F0);

  vec3 irradiance = lightColor * intensity * PI;
  vec3 diffuse = diffuseColor / PI;
  vec3 specular = D * Vis * F;

  return (diffuse + specular) * irradiance * NdotL;
}

vec3 rrtAndOdtFit(vec3 v) {
  vec3 a = v * (v + 0.0245786) - 0.000090537;
  vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081;
  return a / b;
}

vec3 acesFilmicToneMapping(vec3 color) {
  const mat3 ACESInputMat = mat3(
    0.59719, 0.07600, 0.02840,
    0.35458, 0.90834, 0.13383,
    0.04823, 0.01566, 0.83777
  );
  const mat3 ACESOutputMat = mat3(
     1.60475, -0.10208, -0.00327,
    -0.53108,  1.10813, -0.07276,
    -0.07367, -0.00605,  1.07602
  );
  vec3 v = ACESInputMat * (color / 0.6);
  v = rrtAndOdtFit(v);
  return clamp(ACESOutputMat * v, 0.0, 1.0);
}

vec3 linearToSRGB(vec3 c) {
  vec3 lo = c * 12.92;
  vec3 hi = 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;
  return mix(hi, lo, step(c, vec3(0.0031308)));
}

void main() {
  vec3 N = normalize(vNormal);
  if (!gl_FrontFacing) N = -N;

  // Orthographic camera view direction along +Z
  vec3 V = vec3(0.0, 0.0, 1.0);
  float NdotV = max(dot(N, V), 1e-4);

  float alpha = max(uRoughness * uRoughness, 0.002);
  float a2 = alpha * alpha;

  vec3 diffuseColor = uBaseColor * (1.0 - uMetalness);
  vec3 F0 = mix(vec3(0.04), uBaseColor, uMetalness);

  vec3 Lo = vec3(0.0);
  Lo += evalDirectLight(N, V, NdotV, uLightDir1, uLightColor1, uLightIntensity1, diffuseColor, F0, a2);
  Lo += evalDirectLight(N, V, NdotV, uLightDir2, uLightColor2, uLightIntensity2, diffuseColor, F0, a2);

  // Diffuse ambient matching Three.js ambientLight (no scene.environment IBL)
  vec3 ambient = diffuseColor * uAmbientColor;

  vec3 color = ambient + Lo;
  color = acesFilmicToneMapping(color);
  color = linearToSRGB(color);

  fragColor = vec4(color, 1.0);
}
`

const PARTICLES_VERT_SRC = `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPosition;
layout(location = 1) in vec3 aNoise;
layout(location = 2) in float aSize;
layout(location = 3) in float aSpeed;
layout(location = 4) in float aScale;

uniform mat4 uView;
uniform mat4 uProjection;
uniform vec2 uResolution;
uniform float uTime;
uniform float uScroll;
uniform float uDpr;

vec3 permute(vec3 x) {
  return mod(((x * 34.0) + 1.0) * x, 289.0);
}

float snoise(vec2 v) {
  const vec4 C = vec4(
    0.211324865405187,
    0.366025403784439,
    -0.577350269189626,
    0.024390243902439
  );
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

void main() {
  vec4 modelPosition = vec4(aPosition.x * uResolution.x, aPosition.y * uResolution.y, aPosition.z, 1.0);

  vec4 viewPositionPre = uView * modelPosition;
  float depth = 1.0 / -viewPositionPre.z;

  float t = uTime * aSpeed;
  modelPosition.x += snoise(vec2(aNoise.x, t)) * aScale;
  modelPosition.y += snoise(vec2(aNoise.y, t)) * aScale;
  modelPosition.z += snoise(vec2(aNoise.z, t)) * aScale;

  modelPosition.y += uScroll * depth * 100.0;
  modelPosition.y = mod(modelPosition.y, uResolution.y) - uResolution.y * 0.5;

  vec4 viewPosition = uView * modelPosition;
  gl_Position = uProjection * viewPosition;
  gl_PointSize = aSize * 100.0 * (1.0 / -viewPosition.z) * uDpr;
}
`

const PARTICLES_FRAG_SRC = `#version 300 es
precision highp float;

uniform vec3 uColor;

out vec4 fragColor;

void main() {
  float dist = distance(gl_PointCoord, vec2(0.5));
  float strength = 0.05 / max(dist, 0.0001) - 0.1;
  if (strength <= 0.0) discard;
  fragColor = vec4(uColor, clamp(strength, 0.0, 1.0));
}
`

function compileShader(
  gl: WebGL2RenderingContext,
  type: number,
  source: string
): WebGLShader | null {
  const shader = gl.createShader(type)
  if (!shader) return null
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader)
    return null
  }
  return shader
}

function createProgram(
  gl: WebGL2RenderingContext,
  vertSrc: string,
  fragSrc: string
): WebGLProgram | null {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vertSrc)
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragSrc)
  if (!vs || !fs) {
    if (vs) gl.deleteShader(vs)
    if (fs) gl.deleteShader(fs)
    return null
  }

  const program = gl.createProgram()
  if (!program) {
    gl.deleteShader(vs)
    gl.deleteShader(fs)
    return null
  }

  gl.attachShader(program, vs)
  gl.attachShader(program, fs)
  gl.linkProgram(program)

  gl.detachShader(program, vs)
  gl.detachShader(program, fs)
  gl.deleteShader(vs)
  gl.deleteShader(fs)

  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program)
    return null
  }

  return program
}

function isSoftwareRenderer(gl: WebGL2RenderingContext): boolean {
  const debugInfo = gl.getExtension('WEBGL_debug_renderer_info')
  if (debugInfo) {
    const unmasked = String(
      gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) ?? ''
    )
    if (SOFTWARE_RENDERER_RE.test(unmasked)) {
      return true
    }
  }
  const renderer = String(gl.getParameter(gl.RENDERER) ?? '')
  return SOFTWARE_RENDERER_RE.test(renderer)
}

interface ParticleResources {
  vao: WebGLVertexArrayObject
  vbo: WebGLBuffer
}

function createParticles(gl: WebGL2RenderingContext): ParticleResources | null {
  const vao = gl.createVertexArray()
  const vbo = gl.createBuffer()
  if (!vao || !vbo) {
    if (vao) gl.deleteVertexArray(vao)
    if (vbo) gl.deleteBuffer(vbo)
    return null
  }

  // Interleaved: position(3), noise(3), size(1), speed(1), scale(1) = 9 floats (36 bytes)
  const strideFloats = 9
  const strideBytes = strideFloats * 4
  const data = new Float32Array(PARTICLE_COUNT * strideFloats)
  const rand = mulberry32(0x1e115)

  for (let i = 0; i < PARTICLE_COUNT; i++) {
    const base = i * strideFloats
    // Normalized X/Y in [-0.5, 0.5] scaled by uResolution in vertex shader -> [-w/2, w/2], [-h/2, h/2]
    data[base] = rand() - 0.5
    data[base + 1] = rand() - 0.5
    data[base + 2] = (rand() - 0.5) * 500
    data[base + 3] = rand() * 100
    data[base + 4] = rand() * 100
    data[base + 5] = rand() * 100
    data[base + 6] = rand() * 150
    data[base + 7] = rand() * 0.2
    data[base + 8] = rand() * 100
  }

  gl.bindVertexArray(vao)
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo)
  gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW)

  gl.enableVertexAttribArray(0)
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, strideBytes, 0)

  gl.enableVertexAttribArray(1)
  gl.vertexAttribPointer(1, 3, gl.FLOAT, false, strideBytes, 12)

  gl.enableVertexAttribArray(2)
  gl.vertexAttribPointer(2, 1, gl.FLOAT, false, strideBytes, 24)

  gl.enableVertexAttribArray(3)
  gl.vertexAttribPointer(3, 1, gl.FLOAT, false, strideBytes, 28)

  gl.enableVertexAttribArray(4)
  gl.vertexAttribPointer(4, 1, gl.FLOAT, false, strideBytes, 32)

  gl.bindVertexArray(null)
  gl.bindBuffer(gl.ARRAY_BUFFER, null)

  return { vao, vbo }
}

interface ArmPose {
  visible: boolean
  type: 1 | 2
  x: number
  y: number
  z: number
  scale: number
  rx: number
  ry: number
  rz: number
}

function evaluatePose(
  out: ArmPose,
  scroll: number,
  sortedThresholds: readonly number[]
): void {
  const firstStep = STEPS[0]
  const lastStep = STEPS[STEPS.length - 1]
  if (!firstStep || !lastStep) {
    out.visible = false
    return
  }

  if (sortedThresholds.length === 0) {
    out.visible = true
    out.type = firstStep.type
    out.x = firstStep.position[0]
    out.y = firstStep.position[1]
    out.z = firstStep.position[2]
    out.scale = firstStep.scale
    out.rx = firstStep.rotation[0]
    out.ry = firstStep.rotation[1]
    out.rz = firstStep.rotation[2]
    return
  }

  const nextIdx = sortedThresholds.findIndex((v) => scroll < v)
  const current = nextIdx - 1

  if (nextIdx === -1) {
    const clampedIdx = Math.min(sortedThresholds.length - 1, STEPS.length - 1)
    const step = STEPS[clampedIdx] ?? lastStep
    out.visible = true
    out.type = step.type
    out.x = step.position[0]
    out.y = step.position[1]
    out.z = step.position[2]
    out.scale = step.scale
    out.rx = step.rotation[0]
    out.ry = step.rotation[1]
    out.rz = step.rotation[2]
    return
  }

  if (current < 0) {
    out.visible = true
    out.type = firstStep.type
    out.x = firstStep.position[0]
    out.y = firstStep.position[1]
    out.z = firstStep.position[2]
    out.scale = firstStep.scale
    out.rx = firstStep.rotation[0]
    out.ry = firstStep.rotation[1]
    out.rz = firstStep.rotation[2]
    return
  }

  const fromIdx = Math.min(current, STEPS.length - 1)
  const toIdx = Math.min(current + 1, STEPS.length - 1)
  const from = STEPS[fromIdx]
  const to = STEPS[toIdx]
  if (!from || !to) {
    out.visible = false
    return
  }

  if (from.type !== to.type) {
    out.visible = false
    out.type = from.type
    return
  }

  const start = sortedThresholds[current] ?? 0
  const end = sortedThresholds[current + 1] ?? start
  const t =
    end === start
      ? 0
      : Math.min(1, Math.max(0, (scroll - start) / (end - start)))

  out.visible = true
  out.type = from.type
  out.x = lerp(from.position[0], to.position[0], t)
  out.y = lerp(from.position[1], to.position[1], t)
  out.z = lerp(from.position[2], to.position[2], t)
  out.scale = lerp(from.scale, to.scale, t)
  out.rx = lerp(from.rotation[0], to.rotation[0], t)
  out.ry = lerp(from.rotation[1], to.rotation[1], t)
  out.rz = lerp(from.rotation[2], to.rotation[2], t)
}

export function mountWebGL(
  canvas: HTMLCanvasElement,
  options?: WebGLOptions
): WebGLController {
  const rawGl = canvas.getContext('webgl2', {
    alpha: true,
    antialias: true,
    powerPreference: 'high-performance',
    premultipliedAlpha: false,
  })

  if (!rawGl || isSoftwareRenderer(rawGl)) {
    return NOOP_CONTROLLER
  }

  const gl: WebGL2RenderingContext = rawGl
  canvas.dataset.gpuBackend = 'webgl2'
  const armEnabled = options?.arm ?? true

  interface ParticleLocations {
    view: WebGLUniformLocation | null
    projection: WebGLUniformLocation | null
    resolution: WebGLUniformLocation | null
    time: WebGLUniformLocation | null
    scroll: WebGLUniformLocation | null
    dpr: WebGLUniformLocation | null
    color: WebGLUniformLocation | null
  }

  interface ArmLocations {
    model: WebGLUniformLocation | null
    view: WebGLUniformLocation | null
    projection: WebGLUniformLocation | null
    baseColor: WebGLUniformLocation | null
    roughness: WebGLUniformLocation | null
    metalness: WebGLUniformLocation | null
    ambientColor: WebGLUniformLocation | null
    lightDir1: WebGLUniformLocation | null
    lightColor1: WebGLUniformLocation | null
    lightIntensity1: WebGLUniformLocation | null
    lightDir2: WebGLUniformLocation | null
    lightColor2: WebGLUniformLocation | null
    lightIntensity2: WebGLUniformLocation | null
    lightMode: WebGLUniformLocation | null
  }

  interface GlResources {
    particlesProgram: WebGLProgram
    armProgram: WebGLProgram | null
    particles: ParticleResources
    pLoc: ParticleLocations
    aLoc: ArmLocations | null
    arm1Mesh: GpuMesh | null
    arm2Mesh: GpuMesh | null
    fetchAc: AbortController
  }

  type WebGLState =
    | { kind: 'active'; res: GlResources }
    | { kind: 'lost' }
    | { kind: 'destroyed' }

  function deleteGpuMesh(mesh: GpuMesh | null): void {
    if (!mesh) return
    gl.deleteVertexArray(mesh.vao)
    for (let i = 0; i < mesh.vbos.length; i++) {
      const vbo = mesh.vbos[i]
      if (vbo) gl.deleteBuffer(vbo)
    }
    gl.deleteBuffer(mesh.ebo)
  }

  function buildResources(): GlResources | null {
    const rawParticlesProgram = createProgram(
      gl,
      PARTICLES_VERT_SRC,
      PARTICLES_FRAG_SRC
    )
    const armProgram = armEnabled
      ? createProgram(gl, ARM_VERT_SRC, ARM_FRAG_SRC)
      : null
    const rawParticles = createParticles(gl)

    if (!rawParticlesProgram || !rawParticles || (armEnabled && !armProgram)) {
      if (rawParticlesProgram) gl.deleteProgram(rawParticlesProgram)
      if (armProgram) gl.deleteProgram(armProgram)
      if (rawParticles) {
        gl.deleteVertexArray(rawParticles.vao)
        gl.deleteBuffer(rawParticles.vbo)
      }
      return null
    }

    const pLoc: ParticleLocations = {
      view: gl.getUniformLocation(rawParticlesProgram, 'uView'),
      projection: gl.getUniformLocation(rawParticlesProgram, 'uProjection'),
      resolution: gl.getUniformLocation(rawParticlesProgram, 'uResolution'),
      time: gl.getUniformLocation(rawParticlesProgram, 'uTime'),
      scroll: gl.getUniformLocation(rawParticlesProgram, 'uScroll'),
      dpr: gl.getUniformLocation(rawParticlesProgram, 'uDpr'),
      color: gl.getUniformLocation(rawParticlesProgram, 'uColor'),
    }

    const aLoc: ArmLocations | null = armProgram
      ? {
          model: gl.getUniformLocation(armProgram, 'uModel'),
          view: gl.getUniformLocation(armProgram, 'uView'),
          projection: gl.getUniformLocation(armProgram, 'uProjection'),
          baseColor: gl.getUniformLocation(armProgram, 'uBaseColor'),
          roughness: gl.getUniformLocation(armProgram, 'uRoughness'),
          metalness: gl.getUniformLocation(armProgram, 'uMetalness'),
          ambientColor: gl.getUniformLocation(armProgram, 'uAmbientColor'),
          lightDir1: gl.getUniformLocation(armProgram, 'uLightDir1'),
          lightColor1: gl.getUniformLocation(armProgram, 'uLightColor1'),
          lightIntensity1: gl.getUniformLocation(
            armProgram,
            'uLightIntensity1'
          ),
          lightDir2: gl.getUniformLocation(armProgram, 'uLightDir2'),
          lightColor2: gl.getUniformLocation(armProgram, 'uLightColor2'),
          lightIntensity2: gl.getUniformLocation(
            armProgram,
            'uLightIntensity2'
          ),
          lightMode: gl.getUniformLocation(armProgram, 'uLightMode'),
        }
      : null

    gl.useProgram(rawParticlesProgram)
    gl.uniform3f(pLoc.color, 1.0, 207 / 255, 206 / 255)

    if (armProgram && aLoc) {
      gl.useProgram(armProgram)
      gl.uniform3f(
        aLoc.lightDir1,
        LIGHT_DIR_1[0],
        LIGHT_DIR_1[1],
        LIGHT_DIR_1[2]
      )
      gl.uniform3f(
        aLoc.lightDir2,
        LIGHT_DIR_2[0],
        LIGHT_DIR_2[1],
        LIGHT_DIR_2[2]
      )
    }

    return {
      particlesProgram: rawParticlesProgram,
      armProgram,
      particles: rawParticles,
      pLoc,
      aLoc,
      arm1Mesh: null,
      arm2Mesh: null,
      fetchAc: new AbortController(),
    }
  }

  function disposeResources(res: GlResources, deleteGlObjects: boolean): void {
    res.fetchAc.abort()
    if (!deleteGlObjects) return
    deleteGpuMesh(res.arm1Mesh)
    deleteGpuMesh(res.arm2Mesh)
    res.arm1Mesh = null
    res.arm2Mesh = null
    gl.deleteVertexArray(res.particles.vao)
    gl.deleteBuffer(res.particles.vbo)
    gl.deleteProgram(res.particlesProgram)
    if (res.armProgram) gl.deleteProgram(res.armProgram)
  }

  const initialRes = buildResources()
  if (!initialRes) return NOOP_CONTROLLER

  // Pre-allocated matrices & pose scratch space
  const projectionMatrix = new Float32Array(16)
  const viewMatrix = new Float32Array(16)
  const parentMatrix = new Float32Array(16)
  const floatMatrix = new Float32Array(16)
  const modelMatrix = new Float32Array(16)

  mat4Translation(viewMatrix, 0, 0, -CAMERA_Z)

  const pose: ArmPose = {
    visible: true,
    type: 1,
    x: 0,
    y: 0,
    z: 0,
    scale: 0.045,
    rx: 0,
    ry: 0,
    rz: 0,
  }

  // Mutable state
  let width = 1
  let height = 1
  let dpr = 1
  let scroll = 0
  let lightStart: number | undefined
  let sortedThresholds: number[] = []
  let elapsedTime = 0
  let state: WebGLState = { kind: 'active', res: initialRes }
  let unsubRaf: (() => void) | null = null
  let staticFrameId: number | null = null

  const reducedMotionMq =
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)')
      : null
  let reducedMotion = reducedMotionMq?.matches ?? false

  function stopLoop(): void {
    if (unsubRaf) {
      unsubRaf()
      unsubRaf = null
    }
    if (staticFrameId !== null) {
      cancelAnimationFrame(staticFrameId)
      staticFrameId = null
    }
  }

  function render(): void {
    if (state.kind !== 'active') return
    const { res } = state
    const { particlesProgram, armProgram, particles, pLoc, aLoc } = res

    const isLight = lightStart !== undefined && scroll >= lightStart

    gl.depthMask(true)
    if (isLight) {
      gl.clearColor(LIGHT_CLEAR_VAL, LIGHT_CLEAR_VAL, LIGHT_CLEAR_VAL, 1)
    } else {
      gl.clearColor(0, 0, 0, 1)
    }
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)

    // 1. Render 3D Arm (opaque, depth write enabled, DoubleSide)
    if (armEnabled && armProgram && aLoc) {
      evaluatePose(pose, scroll, sortedThresholds)
      const activeMesh = pose.type === 1 ? res.arm1Mesh : res.arm2Mesh

      if (pose.visible && activeMesh) {
        mat4ComposeEulerXYZ(
          parentMatrix,
          width * pose.x,
          height * pose.y,
          pose.z,
          pose.rx,
          pose.ry,
          pose.rz,
          height * pose.scale
        )

        if (reducedMotion) {
          modelMatrix.set(parentMatrix)
        } else {
          const t = elapsedTime
          const rotX = Math.cos(t / 4) / 8
          const rotY = Math.sin(t / 4) / 8
          const rotZ = Math.sin(t / 4) / 20
          const yOffset = (Math.sin(t / 4) / 10) * height * 0.08
          mat4ComposeEulerXYZ(floatMatrix, 0, yOffset, 0, rotX, rotY, rotZ, 1)
          mat4Multiply(modelMatrix, floatMatrix, parentMatrix)
        }

        gl.enable(gl.DEPTH_TEST)
        gl.depthMask(true)
        gl.disable(gl.BLEND)
        gl.disable(gl.CULL_FACE)

        gl.useProgram(armProgram)
        gl.uniformMatrix4fv(aLoc.model, false, modelMatrix)
        gl.uniformMatrix4fv(aLoc.view, false, viewMatrix)
        gl.uniformMatrix4fv(aLoc.projection, false, projectionMatrix)

        if (isLight) {
          gl.uniform3f(
            aLoc.baseColor,
            LIGHT_WHITE[0],
            LIGHT_WHITE[1],
            LIGHT_WHITE[2]
          )
          gl.uniform1f(aLoc.roughness, 0.4)
          gl.uniform1f(aLoc.metalness, 0.6)
          gl.uniform3f(
            aLoc.ambientColor,
            LIGHT_AMBIENT[0],
            LIGHT_AMBIENT[1],
            LIGHT_AMBIENT[2]
          )
          gl.uniform3f(
            aLoc.lightColor1,
            LIGHT_WHITE[0],
            LIGHT_WHITE[1],
            LIGHT_WHITE[2]
          )
          gl.uniform1f(aLoc.lightIntensity1, 1.0)
          gl.uniform3f(
            aLoc.lightColor2,
            LIGHT_WHITE[0],
            LIGHT_WHITE[1],
            LIGHT_WHITE[2]
          )
          gl.uniform1f(aLoc.lightIntensity2, 1.0)
          gl.uniform1f(aLoc.lightMode, 1.0)
        } else {
          gl.uniform3f(aLoc.baseColor, DARK_BASE[0], DARK_BASE[1], DARK_BASE[2])
          gl.uniform1f(aLoc.roughness, 0.4)
          gl.uniform1f(aLoc.metalness, 1.0)
          gl.uniform3f(
            aLoc.ambientColor,
            DARK_PINK[0],
            DARK_PINK[1],
            DARK_PINK[2]
          )
          gl.uniform3f(
            aLoc.lightColor1,
            DARK_PINK[0],
            DARK_PINK[1],
            DARK_PINK[2]
          )
          gl.uniform1f(aLoc.lightIntensity1, 0.35)
          gl.uniform3f(
            aLoc.lightColor2,
            DARK_PINK[0],
            DARK_PINK[1],
            DARK_PINK[2]
          )
          gl.uniform1f(aLoc.lightIntensity2, 0.15)
          gl.uniform1f(aLoc.lightMode, 0.0)
        }

        gl.bindVertexArray(activeMesh.vao)
        gl.drawElements(
          gl.TRIANGLES,
          activeMesh.indexCount,
          activeMesh.indexType,
          0
        )
      }
    }

    // 2. Render 100 Simplex-Noise Particles (alpha blended, no depth write)
    gl.enable(gl.DEPTH_TEST)
    gl.depthMask(false)
    gl.enable(gl.BLEND)
    gl.blendFuncSeparate(
      gl.SRC_ALPHA,
      gl.ONE_MINUS_SRC_ALPHA,
      gl.ONE,
      gl.ONE_MINUS_SRC_ALPHA
    )

    gl.useProgram(particlesProgram)
    gl.uniformMatrix4fv(pLoc.view, false, viewMatrix)
    gl.uniformMatrix4fv(pLoc.projection, false, projectionMatrix)
    gl.uniform2f(pLoc.resolution, width, height)
    gl.uniform1f(pLoc.time, elapsedTime)
    gl.uniform1f(pLoc.scroll, scroll)
    gl.uniform1f(pLoc.dpr, dpr)

    gl.bindVertexArray(particles.vao)
    gl.drawArrays(gl.POINTS, 0, PARTICLE_COUNT)

    gl.bindVertexArray(null)
  }

  function scheduleStaticRender(): void {
    if (state.kind !== 'active' || !reducedMotion || staticFrameId !== null)
      return
    staticFrameId = requestAnimationFrame(() => {
      staticFrameId = null
      render()
    })
  }

  function onFrame(_time: number, delta: number): void {
    elapsedTime += Math.min(delta, 100) * 0.001
    render()
  }

  function syncLoopMode(): void {
    if (state.kind !== 'active') return
    if (reducedMotion) {
      if (unsubRaf) {
        unsubRaf()
        unsubRaf = null
      }
      scheduleStaticRender()
    } else {
      if (staticFrameId !== null) {
        cancelAnimationFrame(staticFrameId)
        staticFrameId = null
      }
      if (!unsubRaf) {
        unsubRaf = addRaf(onFrame, 10)
      }
    }
  }

  function onReducedMotionChange(event: MediaQueryListEvent): void {
    reducedMotion = event.matches
    syncLoopMode()
  }

  function loadModel(
    res: GlResources,
    url: string,
    assign: (mesh: GpuMesh) => void
  ): void {
    fetch(url, { signal: res.fetchAc.signal })
      .then((response) => {
        if (!response.ok) {
          throw new Error(`Failed to fetch ${url}: ${response.status}`)
        }
        return response.arrayBuffer()
      })
      .then((buf) => {
        if (state.kind !== 'active' || state.res !== res) return
        const parsed = parseGlb(buf)
        const gpuMesh = uploadGlbMesh(gl, parsed)
        if (!gpuMesh) return
        if (state.kind !== 'active' || state.res !== res) {
          deleteGpuMesh(gpuMesh)
          return
        }
        assign(gpuMesh)
        if (reducedMotion) {
          scheduleStaticRender()
        }
      })
      .catch(() => {
        // Ignore aborted or failed model fetches; particles and backdrop remain functional
      })
  }

  function loadArmModels(res: GlResources): void {
    if (!armEnabled) return
    loadModel(res, '/models/arm.glb', (mesh) => {
      deleteGpuMesh(res.arm1Mesh)
      res.arm1Mesh = mesh
    })
    loadModel(res, '/models/arm2.glb', (mesh) => {
      deleteGpuMesh(res.arm2Mesh)
      res.arm2Mesh = mesh
    })
  }

  function onContextLost(event: Event): void {
    event.preventDefault()
    if (state.kind !== 'active') return
    disposeResources(state.res, false)
    stopLoop()
    state = { kind: 'lost' }
  }

  function onContextRestored(): void {
    if (state.kind !== 'lost') return
    const rebuilt = buildResources()
    if (!rebuilt) return
    state = { kind: 'active', res: rebuilt }
    resize()
    loadArmModels(rebuilt)
    syncLoopMode()
  }

  function resize(): void {
    if (state.kind !== 'active') return
    dpr = Math.min(window.devicePixelRatio || 1, 2)
    width = Math.max(1, Math.round(canvas.clientWidth || window.innerWidth))
    height = Math.max(1, Math.round(canvas.clientHeight || window.innerHeight))

    const pixelWidth = Math.round(width * dpr)
    const pixelHeight = Math.round(height * dpr)
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth
      canvas.height = pixelHeight
    }

    gl.viewport(0, 0, pixelWidth, pixelHeight)
    mat4Ortho(
      projectionMatrix,
      -width * 0.5,
      width * 0.5,
      -height * 0.5,
      height * 0.5,
      CAMERA_NEAR,
      CAMERA_FAR
    )

    if (reducedMotion) {
      scheduleStaticRender()
    }
  }

  canvas.addEventListener('webglcontextlost', onContextLost)
  canvas.addEventListener('webglcontextrestored', onContextRestored)
  reducedMotionMq?.addEventListener('change', onReducedMotionChange)
  if (
    typeof window !== 'undefined' &&
    typeof window.addEventListener === 'function'
  ) {
    window.addEventListener('resize', resize, { passive: true })
  }

  resize()
  loadArmModels(initialRes)
  syncLoopMode()

  return {
    setScroll(nextScroll: number): void {
      if (state.kind === 'destroyed' || nextScroll === scroll) return
      scroll = nextScroll
      if (reducedMotion) {
        scheduleStaticRender()
      }
    },

    setThresholds(thresholds: Record<string, number>): void {
      if (state.kind === 'destroyed') return
      const nextLightStart = thresholds['light-start']
      lightStart =
        typeof nextLightStart === 'number' && Number.isFinite(nextLightStart)
          ? nextLightStart
          : undefined
      sortedThresholds = Object.values(thresholds)
        .filter((v) => Number.isFinite(v))
        .sort((a, b) => a - b)

      if (reducedMotion) {
        scheduleStaticRender()
      }
    },

    resize,

    destroy(): void {
      if (state.kind === 'destroyed') return
      const prev = state
      state = { kind: 'destroyed' }

      stopLoop()

      canvas.removeEventListener('webglcontextlost', onContextLost)
      canvas.removeEventListener('webglcontextrestored', onContextRestored)
      reducedMotionMq?.removeEventListener('change', onReducedMotionChange)
      if (
        typeof window !== 'undefined' &&
        typeof window.removeEventListener === 'function'
      ) {
        window.removeEventListener('resize', resize)
      }

      if (prev.kind === 'active') {
        disposeResources(prev.res, true)
      }
    },
  }
}
