export interface GpuController {
  setScroll(scroll: number): void
  setThresholds(thresholds: Record<string, number>): void
  resize(): void
  destroy(): void
}

export interface GpuOptions {
  arm?: boolean
}

export const NOOP_GPU_CONTROLLER: GpuController = {
  setScroll() {},
  setThresholds() {},
  resize() {},
  destroy() {},
}

export const PARTICLE_COUNT = 100
export const CAMERA_Z = 1000
export const CAMERA_NEAR = 0.01
export const CAMERA_FAR = 10000
export const LIGHT_CLEAR_VAL = 0xef / 255
export const SOFTWARE_GPU_RE =
  /swiftshader|llvmpipe|software|warp|basic render/i

export interface StepKeyframe {
  readonly position: readonly [number, number, number]
  readonly scale: number
  readonly rotation: readonly [number, number, number]
  readonly type: 1 | 2
}

const DEG = Math.PI / 180

export const STEPS: readonly StepKeyframe[] = [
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

export const DARK_BASE = hexToLinearRgb(0xb0b0b0)
export const DARK_PINK = hexToLinearRgb(0xff98a2)
export const LIGHT_WHITE = hexToLinearRgb(0xefefef)
export const LIGHT_AMBIENT = hexToLinearRgb(0xb0b0b0)
export const LIGHT_DIR_1 = normalize3(-200, 150, 50)
export const LIGHT_DIR_2 = normalize3(300, -100, 150)

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

export function mulberry32(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function createParticleData(seed = 0x1e115): Float32Array {
  const data = new Float32Array(PARTICLE_COUNT * 9)
  const rand = mulberry32(seed)
  for (let i = 0; i < PARTICLE_COUNT; i++) {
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
  return data
}

export function mat4Identity(out: Float32Array): void {
  out.fill(0)
  out[0] = 1
  out[5] = 1
  out[10] = 1
  out[15] = 1
}

export function mat4OrthoGPU(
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
  out[10] = -invFN
  out[12] = -(right + left) * invRL
  out[13] = -(top + bottom) * invTB
  out[14] = -near * invFN
  out[15] = 1
}

export function mat4Translation(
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

export function mat4ComposeEulerXYZ(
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

export function mat4Multiply(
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

export interface ArmPose {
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

export function evaluatePose(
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

interface GltfDocument {
  meshes?: Array<{
    primitives: Array<{
      attributes: { POSITION?: number; NORMAL?: number }
      indices?: number
    }>
  }>
  accessors?: GltfAccessor[]
  bufferViews?: GltfBufferView[]
}

export interface ParsedGlbMesh {
  interleaved: boolean
  vertexData: Uint8Array
  normalData: Uint8Array | null
  vertexCount: number
  vertexStride: number
  normalStride: number
  positionOffset: number
  normalOffset: number
  indexData: Uint8Array
  indexCount: number
  indexType: 5123 | 5125
}

const GLB_MAGIC = 0x46546c67
const GLB_CHUNK_JSON = 0x4e4f534a
const GLB_CHUNK_BIN = 0x004e4942
const COMPONENT_UNSIGNED_SHORT = 5123
const COMPONENT_UNSIGNED_INT = 5125
const COMPONENT_FLOAT = 5126

export function parseGlb(buf: ArrayBuffer): ParsedGlbMesh {
  if (buf.byteLength < 12) throw new Error('GLB buffer too short')
  const dv = new DataView(buf)
  if (dv.getUint32(0, true) !== GLB_MAGIC || dv.getUint32(4, true) !== 2) {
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
      jsonDoc = JSON.parse(
        new TextDecoder().decode(new Uint8Array(buf, dataStart, chunkLen))
      ) as GltfDocument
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
  const posIdx = prim?.attributes.POSITION
  const normIdx = prim?.attributes.NORMAL
  const indIdx = prim?.indices
  if (posIdx === undefined || normIdx === undefined || indIdx === undefined) {
    throw new Error('GLB missing attributes or indices')
  }
  const posAcc = jsonDoc.accessors?.[posIdx]
  const normAcc = jsonDoc.accessors?.[normIdx]
  const indAcc = jsonDoc.accessors?.[indIdx]
  if (
    !posAcc ||
    !normAcc ||
    !indAcc ||
    posAcc.componentType !== COMPONENT_FLOAT ||
    normAcc.componentType !== COMPONENT_FLOAT ||
    (indAcc.componentType !== COMPONENT_UNSIGNED_SHORT &&
      indAcc.componentType !== COMPONENT_UNSIGNED_INT) ||
    posAcc.bufferView === undefined ||
    normAcc.bufferView === undefined ||
    indAcc.bufferView === undefined
  ) {
    throw new Error('Unsupported GLB accessor format')
  }

  const posBv = jsonDoc.bufferViews?.[posAcc.bufferView]
  const normBv = jsonDoc.bufferViews?.[normAcc.bufferView]
  const indBv = jsonDoc.bufferViews?.[indAcc.bufferView]
  if (!posBv || !normBv || !indBv) throw new Error('GLB missing bufferView')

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
      vertexCount: posAcc.count,
      vertexStride: posBv.byteStride ?? 24,
      normalStride: posBv.byteStride ?? 24,
      positionOffset: posAcc.byteOffset ?? 0,
      normalOffset: normAcc.byteOffset ?? 12,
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
    vertexCount: posAcc.count,
    vertexStride: posBv.byteStride ?? 12,
    normalStride: normBv.byteStride ?? 12,
    positionOffset: posAcc.byteOffset ?? 0,
    normalOffset: normAcc.byteOffset ?? 0,
    indexData,
    indexCount: indAcc.count,
    indexType: indAcc.componentType,
  }
}

export async function requestHardwareWebGPU(
  canvas: HTMLCanvasElement
): Promise<{
  device: GPUDevice
  context: GPUCanvasContext
  format: string
} | null> {
  if (typeof navigator === 'undefined' || !navigator.gpu) return null
  try {
    const adapter = await navigator.gpu.requestAdapter({
      powerPreference: 'high-performance',
    })
    if (!adapter) return null
    if (adapter.isFallbackAdapter) return null
    const infoText = [
      adapter.info?.vendor,
      adapter.info?.architecture,
      adapter.info?.device,
      adapter.info?.description,
    ]
      .filter(Boolean)
      .join(' ')
    if (SOFTWARE_GPU_RE.test(infoText)) return null
    const device = await adapter.requestDevice()
    const context = canvas.getContext('webgpu')
    if (!context) {
      device.destroy()
      return null
    }
    const format = navigator.gpu.getPreferredCanvasFormat()
    context.configure({ device, format, alphaMode: 'opaque' })
    return { device, context, format }
  } catch {
    return null
  }
}
