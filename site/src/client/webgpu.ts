import {
  type ArmPose,
  CAMERA_FAR,
  CAMERA_NEAR,
  CAMERA_Z,
  createParticleData,
  DARK_BASE,
  DARK_PINK,
  evaluatePose,
  type GpuController,
  type GpuOptions,
  LIGHT_AMBIENT,
  LIGHT_CLEAR_VAL,
  LIGHT_DIR_1,
  LIGHT_DIR_2,
  LIGHT_WHITE,
  mat4ComposeEulerXYZ,
  mat4Multiply,
  mat4OrthoGPU,
  mat4Translation,
  PARTICLE_COUNT,
  type ParsedGlbMesh,
  parseGlb,
  requestHardwareWebGPU,
} from './gpu-shared'
import { addRaf } from './raf'

const BUF_INDEX = 0x10
const BUF_VERTEX = 0x20
const BUF_UNIFORM = 0x40
const BUF_COPY_DST = 0x08
const TEX_RENDER_ATTACHMENT = 0x10
const MSAA_SAMPLES = 4

const ARM_WGSL = `
const PI: f32 = 3.14159265359;

struct ArmUniforms {
  mvp: mat4x4f,
  model: mat4x4f,
  baseColorRough: vec4f,
  ambientMetal: vec4f,
  lightDir1Int: vec4f,
  lightColor1Pad: vec4f,
  lightDir2Int: vec4f,
  lightColor2Pad: vec4f,
};

@group(0) @binding(0) var<uniform> u: ArmUniforms;

struct VsIn {
  @location(0) aPosition: vec3f,
  @location(1) aNormal: vec3f,
};

struct VsOut {
  @builtin(position) pos: vec4f,
  @location(0) vNormal: vec3f,
};

@vertex
fn vsMain(in: VsIn) -> VsOut {
  let m3 = mat3x3f(u.model[0].xyz, u.model[1].xyz, u.model[2].xyz);
  var out: VsOut;
  out.pos = u.mvp * vec4f(in.aPosition, 1.0);
  out.vNormal = normalize(m3 * in.aNormal);
  return out;
}

fn distributionGGX(NdotH: f32, a2: f32) -> f32 {
  let denom = NdotH * NdotH * (a2 - 1.0) + 1.0;
  return a2 / max(PI * denom * denom, 1e-5);
}

fn visibilitySmithGGX(NdotV: f32, NdotL: f32, a2: f32) -> f32 {
  let gv = NdotL * sqrt(NdotV * NdotV * (1.0 - a2) + a2);
  let gl = NdotV * sqrt(NdotL * NdotL * (1.0 - a2) + a2);
  return 0.5 / max(gv + gl, 1e-5);
}

fn fresnelSchlick(cosTheta: f32, F0: vec3f) -> vec3f {
  let f = pow(clamp(1.0 - cosTheta, 0.0, 1.0), 5.0);
  return F0 + (vec3f(1.0) - F0) * f;
}

fn evalDirectLight(
  N: vec3f,
  V: vec3f,
  NdotV: f32,
  L: vec3f,
  lightColor: vec3f,
  intensity: f32,
  diffuseColor: vec3f,
  F0: vec3f,
  a2: f32
) -> vec3f {
  let NdotL = max(dot(N, L), 0.0);
  if (NdotL <= 0.0) {
    return vec3f(0.0);
  }
  let H = normalize(L + V);
  let NdotH = max(dot(N, H), 0.0);
  let VdotH = max(dot(V, H), 0.0);

  let D = distributionGGX(NdotH, a2);
  let Vis = visibilitySmithGGX(NdotV, NdotL, a2);
  let F = fresnelSchlick(VdotH, F0);

  let irradiance = lightColor * intensity * PI;
  let diffuse = diffuseColor / PI;
  let specular = D * Vis * F;
  return (diffuse + specular) * irradiance * NdotL;
}

fn rrtAndOdtFit(v: vec3f) -> vec3f {
  let a = v * (v + 0.0245786) - 0.000090537;
  let b = v * (0.983729 * v + 0.4329510) + 0.238081;
  return a / b;
}

fn acesFilmicToneMapping(color: vec3f) -> vec3f {
  let ACESInputMat = mat3x3f(
    vec3f(0.59719, 0.07600, 0.02840),
    vec3f(0.35458, 0.90834, 0.13383),
    vec3f(0.04823, 0.01566, 0.83777)
  );
  let ACESOutputMat = mat3x3f(
    vec3f( 1.60475, -0.10208, -0.00327),
    vec3f(-0.53108,  1.10813, -0.07276),
    vec3f(-0.07367, -0.00605,  1.07602)
  );
  var v = ACESInputMat * (color / 0.6);
  v = rrtAndOdtFit(v);
  return clamp(ACESOutputMat * v, vec3f(0.0), vec3f(1.0));
}

fn linearToSRGB(c: vec3f) -> vec3f {
  let lo = c * 12.92;
  let hi = 1.055 * pow(max(c, vec3f(0.0)), vec3f(1.0 / 2.4)) - 0.055;
  return select(hi, lo, c <= vec3f(0.0031308));
}

@fragment
fn fsMain(in: VsOut, @builtin(front_facing) frontFacing: bool) -> @location(0) vec4f {
  var N = normalize(in.vNormal);
  if (!frontFacing) {
    N = -N;
  }

  let V = vec3f(0.0, 0.0, 1.0);
  let NdotV = max(dot(N, V), 1e-4);

  let baseColor = u.baseColorRough.xyz;
  let roughness = u.baseColorRough.w;
  let ambientColor = u.ambientMetal.xyz;
  let metalness = u.ambientMetal.w;

  let alpha = max(roughness * roughness, 0.002);
  let a2 = alpha * alpha;

  let diffuseColor = baseColor * (1.0 - metalness);
  let F0 = mix(vec3f(0.04), baseColor, metalness);

  var Lo = vec3f(0.0);
  Lo = Lo + evalDirectLight(N, V, NdotV, u.lightDir1Int.xyz, u.lightColor1Pad.xyz, u.lightDir1Int.w, diffuseColor, F0, a2);
  Lo = Lo + evalDirectLight(N, V, NdotV, u.lightDir2Int.xyz, u.lightColor2Pad.xyz, u.lightDir2Int.w, diffuseColor, F0, a2);

  let ambient = diffuseColor * ambientColor;
  var color = ambient + Lo;
  color = acesFilmicToneMapping(color);
  color = linearToSRGB(color);

  return vec4f(color, 1.0);
}
`

const HOME_PARTICLES_WGSL = `
struct ParticleUniforms {
  viewProj: mat4x4f,
  resolution: vec2f,
  canvasPx: vec2f,
  time: f32,
  scroll: f32,
  dpr: f32,
  _pad: f32,
};

@group(0) @binding(0) var<uniform> u: ParticleUniforms;

fn glslMod1(x: f32, y: f32) -> f32 {
  return x - y * floor(x / y);
}

fn glslMod2(x: vec2f, y: f32) -> vec2f {
  return x - y * floor(x / y);
}

fn glslMod3(x: vec3f, y: f32) -> vec3f {
  return x - y * floor(x / y);
}

fn permute(x: vec3f) -> vec3f {
  return glslMod3(((x * 34.0) + 1.0) * x, 289.0);
}

fn snoise(v: vec2f) -> f32 {
  let C = vec4f(0.211324865405187, 0.366025403784439, -0.577350269189626, 0.024390243902439);
  var i = floor(v + dot(v, C.yy));
  let x0 = v - i + dot(i, C.xx);
  let i1 = select(vec2f(0.0, 1.0), vec2f(1.0, 0.0), x0.x > x0.y);
  var x12 = x0.xyxy + C.xxzz;
  x12 = vec4f(x12.xy - i1, x12.zw);
  i = glslMod2(i, 289.0);
  let p = permute(permute(i.y + vec3f(0.0, i1.y, 1.0)) + i.x + vec3f(0.0, i1.x, 1.0));
  var m = max(0.5 - vec3f(dot(x0, x0), dot(x12.xy, x12.xy), dot(x12.zw, x12.zw)), vec3f(0.0));
  m = m * m;
  m = m * m;
  let x = 2.0 * fract(p * C.www) - 1.0;
  let h = abs(x) - 0.5;
  let ox = floor(x + 0.5);
  let a0 = x - ox;
  m = m * (1.79284291400159 - 0.85373472095314 * (a0 * a0 + h * h));
  let g = vec3f(
    a0.x * x0.x + h.x * x0.y,
    a0.y * x12.x + h.y * x12.y,
    a0.z * x12.z + h.z * x12.w
  );
  return 130.0 * dot(m, g);
}

struct VsIn {
  @builtin(vertex_index) vid: u32,
  @location(0) aPosition: vec3f,
  @location(1) aNoise: vec3f,
  @location(2) aSize: f32,
  @location(3) aSpeed: f32,
  @location(4) aScale: f32,
};

struct VsOut {
  @builtin(position) pos: vec4f,
  @location(0) uv: vec2f,
};

@vertex
fn vsMain(in: VsIn) -> VsOut {
  let corners = array<vec2f, 6>(
    vec2f(-0.5, -0.5),
    vec2f( 0.5, -0.5),
    vec2f( 0.5,  0.5),
    vec2f(-0.5, -0.5),
    vec2f( 0.5,  0.5),
    vec2f(-0.5,  0.5)
  );
  let corner = corners[in.vid];

  var pos = vec3f(in.aPosition.x * u.resolution.x, in.aPosition.y * u.resolution.y, in.aPosition.z);
  let viewZPre = pos.z - 1000.0;
  let depth = 1.0 / max(-viewZPre, 1e-4);

  let t = u.time * in.aSpeed;
  pos.x = pos.x + snoise(vec2f(in.aNoise.x, t)) * in.aScale;
  pos.y = pos.y + snoise(vec2f(in.aNoise.y, t)) * in.aScale;
  pos.z = pos.z + snoise(vec2f(in.aNoise.z, t)) * in.aScale;

  pos.y = pos.y + u.scroll * depth * 100.0;
  pos.y = glslMod1(pos.y, u.resolution.y) - u.resolution.y * 0.5;

  let viewZ = pos.z - 1000.0;
  let pointSizePx = in.aSize * 100.0 * (1.0 / max(-viewZ, 1e-4)) * u.dpr;
  let offsetNdc = (corner * pointSizePx * 2.0) / max(u.canvasPx, vec2f(1.0));

  let clip = u.viewProj * vec4f(pos, 1.0);
  var out: VsOut;
  out.pos = vec4f(clip.x + offsetNdc.x * clip.w, clip.y + offsetNdc.y * clip.w, clip.z, clip.w);
  out.uv = corner + vec2f(0.5, 0.5);
  return out;
}

@fragment
fn fsMain(in: VsOut) -> @location(0) vec4f {
  let d = distance(in.uv, vec2f(0.5, 0.5));
  let strength = 0.05 / max(d, 0.0001) - 0.1;
  if (strength <= 0.0) {
    discard;
  }
  return vec4f(1.0, 207.0 / 255.0, 206.0 / 255.0, clamp(strength, 0.0, 1.0));
}
`

interface WebGpuMesh {
  vertexBuffer: GPUBuffer
  indexBuffer: GPUBuffer
  indexCount: number
  indexFormat: 'uint16' | 'uint32'
}

function align4(bytes: number): number {
  return (bytes + 3) & ~3
}

function uploadMeshWebGPU(
  device: GPUDevice,
  parsed: ParsedGlbMesh
): WebGpuMesh {
  let packed: Uint8Array
  if (
    parsed.interleaved &&
    parsed.vertexStride === 24 &&
    parsed.positionOffset === 0 &&
    parsed.normalOffset === 12
  ) {
    packed = parsed.vertexData
  } else {
    const out = new Float32Array(parsed.vertexCount * 6)
    const pView = new DataView(
      parsed.vertexData.buffer,
      parsed.vertexData.byteOffset,
      parsed.vertexData.byteLength
    )
    const nBytes = parsed.normalData ?? parsed.vertexData
    const nView = new DataView(
      nBytes.buffer,
      nBytes.byteOffset,
      nBytes.byteLength
    )
    const pStride = parsed.vertexStride || 12
    const nStride = parsed.normalStride || 12
    for (let i = 0; i < parsed.vertexCount; i++) {
      const po = parsed.positionOffset + i * pStride
      const no = parsed.normalOffset + i * nStride
      const o = i * 6
      out[o] = pView.getFloat32(po, true)
      out[o + 1] = pView.getFloat32(po + 4, true)
      out[o + 2] = pView.getFloat32(po + 8, true)
      out[o + 3] = nView.getFloat32(no, true)
      out[o + 4] = nView.getFloat32(no + 4, true)
      out[o + 5] = nView.getFloat32(no + 8, true)
    }
    packed = new Uint8Array(out.buffer)
  }

  const vSize = align4(packed.byteLength)
  const vertexBuffer = device.createBuffer({
    size: vSize,
    usage: BUF_VERTEX | BUF_COPY_DST,
  })
  if (vSize === packed.byteLength) {
    device.queue.writeBuffer(vertexBuffer, 0, packed)
  } else {
    const padded = new Uint8Array(vSize)
    padded.set(packed)
    device.queue.writeBuffer(vertexBuffer, 0, padded)
  }

  const iSize = align4(parsed.indexData.byteLength)
  const indexBuffer = device.createBuffer({
    size: iSize,
    usage: BUF_INDEX | BUF_COPY_DST,
  })
  if (iSize === parsed.indexData.byteLength) {
    device.queue.writeBuffer(indexBuffer, 0, parsed.indexData)
  } else {
    const padded = new Uint8Array(iSize)
    padded.set(parsed.indexData)
    device.queue.writeBuffer(indexBuffer, 0, padded)
  }

  return {
    vertexBuffer,
    indexBuffer,
    indexCount: parsed.indexCount,
    indexFormat: parsed.indexType === 5123 ? 'uint16' : 'uint32',
  }
}

export function mountHomeGPU(
  canvas: HTMLCanvasElement,
  options?: GpuOptions
): GpuController {
  const armEnabled = options?.arm ?? true
  let scroll = 0
  let latestThresholds: Record<string, number> | null = null
  let lightStart: number | undefined
  let sortedThresholds: number[] = []
  let destroyed = false
  let fallback: GpuController | null = null
  let cleanupWebGPU: (() => void) | null = null
  let triggerResize: (() => void) | null = null
  let triggerStaticRender: (() => void) | null = null

  const applyThresholds = (thresholds: Record<string, number>) => {
    latestThresholds = thresholds
    const nextLightStart = thresholds['light-start']
    lightStart =
      typeof nextLightStart === 'number' && Number.isFinite(nextLightStart)
        ? nextLightStart
        : undefined
    sortedThresholds = Object.values(thresholds)
      .filter((v) => Number.isFinite(v))
      .sort((a, b) => a - b)
  }

  const fallbackToWebGL = () => {
    if (destroyed) return
    const fallbackUrl =
      typeof __WEBGL_HOME_FALLBACK__ === 'string'
        ? __WEBGL_HOME_FALLBACK__
        : './webgl'
    void import(/* @vite-ignore */ fallbackUrl).then(
      (mod: {
        mountWebGL: (c: HTMLCanvasElement, o?: GpuOptions) => GpuController
      }) => {
        if (destroyed) return
        fallback = mod.mountWebGL(canvas, options)
        fallback.setScroll(scroll)
        if (latestThresholds) fallback.setThresholds(latestThresholds)
      }
    )
  }

  void (async () => {
    const gpu = await requestHardwareWebGPU(canvas)
    if (destroyed) {
      gpu?.device.destroy()
      return
    }
    if (!gpu) {
      fallbackToWebGL()
      return
    }

    const { device, context, format } = gpu
    canvas.dataset.gpuBackend = 'webgpu'

    // Particles pipeline
    const particleData = createParticleData(0x1e115)
    const particleVbo = device.createBuffer({
      size: particleData.byteLength,
      usage: BUF_VERTEX | BUF_COPY_DST,
    })
    device.queue.writeBuffer(particleVbo, 0, particleData)

    const particleUniformData = new Float32Array(24)
    const particleUniformBuf = device.createBuffer({
      size: particleUniformData.byteLength,
      usage: BUF_UNIFORM | BUF_COPY_DST,
    })

    const particlesMod = device.createShaderModule({
      code: HOME_PARTICLES_WGSL,
    })
    const particlesPipeline = device.createRenderPipeline({
      layout: 'auto',
      vertex: {
        module: particlesMod,
        entryPoint: 'vsMain',
        buffers: [
          {
            arrayStride: 9 * 4,
            stepMode: 'instance',
            attributes: [
              { shaderLocation: 0, offset: 0, format: 'float32x3' },
              { shaderLocation: 1, offset: 12, format: 'float32x3' },
              { shaderLocation: 2, offset: 24, format: 'float32' },
              { shaderLocation: 3, offset: 28, format: 'float32' },
              { shaderLocation: 4, offset: 32, format: 'float32' },
            ],
          },
        ],
      },
      fragment: {
        module: particlesMod,
        entryPoint: 'fsMain',
        targets: [
          {
            format,
            blend: {
              color: {
                srcFactor: 'src-alpha',
                dstFactor: 'one-minus-src-alpha',
                operation: 'add',
              },
              alpha: {
                srcFactor: 'one',
                dstFactor: 'one-minus-src-alpha',
                operation: 'add',
              },
            },
          },
        ],
      },
      primitive: { topology: 'triangle-list' },
      depthStencil: {
        format: 'depth24plus',
        depthWriteEnabled: false,
        depthCompare: 'less',
      },
      multisample: { count: MSAA_SAMPLES },
    })

    const particlesBindGroup = device.createBindGroup({
      layout: particlesPipeline.getBindGroupLayout(0),
      entries: [{ binding: 0, resource: { buffer: particleUniformBuf } }],
    })

    // 3D Arm PBR pipeline
    const armUniformData = new Float32Array(56)
    const armUniformBuf = armEnabled
      ? device.createBuffer({
          size: armUniformData.byteLength,
          usage: BUF_UNIFORM | BUF_COPY_DST,
        })
      : null

    let armPipeline: GPURenderPipeline | null = null
    let armBindGroup: GPUBindGroup | null = null
    if (armEnabled && armUniformBuf) {
      const armMod = device.createShaderModule({ code: ARM_WGSL })
      armPipeline = device.createRenderPipeline({
        layout: 'auto',
        vertex: {
          module: armMod,
          entryPoint: 'vsMain',
          buffers: [
            {
              arrayStride: 24,
              stepMode: 'vertex',
              attributes: [
                { shaderLocation: 0, offset: 0, format: 'float32x3' },
                { shaderLocation: 1, offset: 12, format: 'float32x3' },
              ],
            },
          ],
        },
        fragment: {
          module: armMod,
          entryPoint: 'fsMain',
          targets: [{ format }],
        },
        primitive: { topology: 'triangle-list', cullMode: 'none' },
        depthStencil: {
          format: 'depth24plus',
          depthWriteEnabled: true,
          depthCompare: 'less',
        },
        multisample: { count: MSAA_SAMPLES },
      })
      armBindGroup = device.createBindGroup({
        layout: armPipeline.getBindGroupLayout(0),
        entries: [{ binding: 0, resource: { buffer: armUniformBuf } }],
      })
    }

    // Pre-allocated matrices & pose scratch space
    const projectionMatrix = new Float32Array(16)
    const viewMatrix = new Float32Array(16)
    const viewProjMatrix = new Float32Array(16)
    const parentMatrix = new Float32Array(16)
    const floatMatrix = new Float32Array(16)
    const modelMatrix = new Float32Array(16)
    const mvpMatrix = new Float32Array(16)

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

    let width = 1
    let height = 1
    let dpr = 1
    let elapsedTime = 0
    let deviceLost = false
    let arm1Mesh: WebGpuMesh | null = null
    let arm2Mesh: WebGpuMesh | null = null
    let msaaColorTex: GPUTexture | null = null
    let depthTex: GPUTexture | null = null
    let unsubRaf: (() => void) | null = null
    let staticFrameId: number | null = null

    const abortController = new AbortController()
    const reducedMotionMq =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null
    let reducedMotion = reducedMotionMq?.matches ?? false

    const destroyMesh = (mesh: WebGpuMesh | null) => {
      if (!mesh) return
      mesh.vertexBuffer.destroy()
      mesh.indexBuffer.destroy()
    }

    const rebuildTargets = () => {
      msaaColorTex?.destroy()
      depthTex?.destroy()
      const w = Math.max(1, canvas.width)
      const h = Math.max(1, canvas.height)
      msaaColorTex = device.createTexture({
        size: [w, h],
        format,
        usage: TEX_RENDER_ATTACHMENT,
        sampleCount: MSAA_SAMPLES,
      })
      depthTex = device.createTexture({
        size: [w, h],
        format: 'depth24plus',
        usage: TEX_RENDER_ATTACHMENT,
        sampleCount: MSAA_SAMPLES,
      })
    }

    const render = () => {
      if (destroyed || deviceLost || !msaaColorTex || !depthTex) return
      const isLight = lightStart !== undefined && scroll >= lightStart

      // Update particle uniforms
      particleUniformData.set(viewProjMatrix, 0)
      particleUniformData[16] = width
      particleUniformData[17] = height
      particleUniformData[18] = canvas.width
      particleUniformData[19] = canvas.height
      particleUniformData[20] = elapsedTime
      particleUniformData[21] = scroll
      particleUniformData[22] = dpr
      particleUniformData[23] = 0
      device.queue.writeBuffer(particleUniformBuf, 0, particleUniformData)

      // Determine active arm mesh and update arm uniforms
      let activeMesh: WebGpuMesh | null = null
      if (armEnabled && armPipeline && armBindGroup && armUniformBuf) {
        evaluatePose(pose, scroll, sortedThresholds)
        const candidate = pose.type === 1 ? arm1Mesh : arm2Mesh
        if (pose.visible && candidate) {
          activeMesh = candidate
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
          mat4Multiply(mvpMatrix, viewProjMatrix, modelMatrix)

          armUniformData.set(mvpMatrix, 0)
          armUniformData.set(modelMatrix, 16)
          if (isLight) {
            armUniformData[32] = LIGHT_WHITE[0]
            armUniformData[33] = LIGHT_WHITE[1]
            armUniformData[34] = LIGHT_WHITE[2]
            armUniformData[35] = 0.4
            armUniformData[36] = LIGHT_AMBIENT[0]
            armUniformData[37] = LIGHT_AMBIENT[1]
            armUniformData[38] = LIGHT_AMBIENT[2]
            armUniformData[39] = 0.6
            armUniformData[40] = LIGHT_DIR_1[0]
            armUniformData[41] = LIGHT_DIR_1[1]
            armUniformData[42] = LIGHT_DIR_1[2]
            armUniformData[43] = 1.0
            armUniformData[44] = LIGHT_WHITE[0]
            armUniformData[45] = LIGHT_WHITE[1]
            armUniformData[46] = LIGHT_WHITE[2]
            armUniformData[47] = 0
            armUniformData[48] = LIGHT_DIR_2[0]
            armUniformData[49] = LIGHT_DIR_2[1]
            armUniformData[50] = LIGHT_DIR_2[2]
            armUniformData[51] = 1.0
            armUniformData[52] = LIGHT_WHITE[0]
            armUniformData[53] = LIGHT_WHITE[1]
            armUniformData[54] = LIGHT_WHITE[2]
            armUniformData[55] = 0
          } else {
            armUniformData[32] = DARK_BASE[0]
            armUniformData[33] = DARK_BASE[1]
            armUniformData[34] = DARK_BASE[2]
            armUniformData[35] = 0.4
            armUniformData[36] = DARK_PINK[0]
            armUniformData[37] = DARK_PINK[1]
            armUniformData[38] = DARK_PINK[2]
            armUniformData[39] = 1.0
            armUniformData[40] = LIGHT_DIR_1[0]
            armUniformData[41] = LIGHT_DIR_1[1]
            armUniformData[42] = LIGHT_DIR_1[2]
            armUniformData[43] = 0.35
            armUniformData[44] = DARK_PINK[0]
            armUniformData[45] = DARK_PINK[1]
            armUniformData[46] = DARK_PINK[2]
            armUniformData[47] = 0
            armUniformData[48] = LIGHT_DIR_2[0]
            armUniformData[49] = LIGHT_DIR_2[1]
            armUniformData[50] = LIGHT_DIR_2[2]
            armUniformData[51] = 0.15
            armUniformData[52] = DARK_PINK[0]
            armUniformData[53] = DARK_PINK[1]
            armUniformData[54] = DARK_PINK[2]
            armUniformData[55] = 0
          }
          device.queue.writeBuffer(armUniformBuf, 0, armUniformData)
        }
      }

      const encoder = device.createCommandEncoder()
      const pass = encoder.beginRenderPass({
        colorAttachments: [
          {
            view: msaaColorTex.createView(),
            resolveTarget: context.getCurrentTexture().createView(),
            clearValue: isLight
              ? {
                  r: LIGHT_CLEAR_VAL,
                  g: LIGHT_CLEAR_VAL,
                  b: LIGHT_CLEAR_VAL,
                  a: 1,
                }
              : { r: 0, g: 0, b: 0, a: 1 },
            loadOp: 'clear',
            storeOp: 'discard',
          },
        ],
        depthStencilAttachment: {
          view: depthTex.createView(),
          depthClearValue: 1.0,
          depthLoadOp: 'clear',
          depthStoreOp: 'discard',
        },
      })

      if (activeMesh && armPipeline && armBindGroup) {
        pass.setPipeline(armPipeline)
        pass.setBindGroup(0, armBindGroup)
        pass.setVertexBuffer(0, activeMesh.vertexBuffer)
        pass.setIndexBuffer(activeMesh.indexBuffer, activeMesh.indexFormat)
        pass.drawIndexed(activeMesh.indexCount)
      }

      pass.setPipeline(particlesPipeline)
      pass.setBindGroup(0, particlesBindGroup)
      pass.setVertexBuffer(0, particleVbo)
      pass.draw(6, PARTICLE_COUNT)

      pass.end()
      device.queue.submit([encoder.finish()])
    }

    const scheduleStaticRender = () => {
      if (destroyed || !reducedMotion || staticFrameId !== null) return
      staticFrameId = requestAnimationFrame(() => {
        staticFrameId = null
        render()
      })
    }

    const syncLoopMode = () => {
      if (destroyed || deviceLost) return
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
          unsubRaf = addRaf((_t, dt) => {
            elapsedTime += Math.min(dt, 100) * 0.001
            render()
          }, 10)
        }
      }
    }

    const resize = () => {
      if (destroyed || deviceLost) return
      const rect = canvas.getBoundingClientRect()
      width = Math.max(1, Math.round(rect.width || window.innerWidth))
      height = Math.max(1, Math.round(rect.height || window.innerHeight))
      dpr = Math.min(window.devicePixelRatio || 1, 2)
      canvas.width = Math.max(1, Math.round(width * dpr))
      canvas.height = Math.max(1, Math.round(height * dpr))
      mat4OrthoGPU(
        projectionMatrix,
        -width * 0.5,
        width * 0.5,
        -height * 0.5,
        height * 0.5,
        CAMERA_NEAR,
        CAMERA_FAR
      )
      mat4Multiply(viewProjMatrix, projectionMatrix, viewMatrix)
      rebuildTargets()
      if (reducedMotion) scheduleStaticRender()
    }

    const loadModel = (url: string, assign: (mesh: WebGpuMesh) => void) => {
      fetch(url, { signal: abortController.signal })
        .then((res) => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`)
          return res.arrayBuffer()
        })
        .then((buf) => {
          if (destroyed || deviceLost) return
          const mesh = uploadMeshWebGPU(device, parseGlb(buf))
          if (destroyed || deviceLost) {
            destroyMesh(mesh)
            return
          }
          assign(mesh)
          if (reducedMotion) scheduleStaticRender()
        })
        .catch(() => {})
    }

    const onReducedChange = (e: MediaQueryListEvent) => {
      reducedMotion = e.matches
      syncLoopMode()
    }

    reducedMotionMq?.addEventListener('change', onReducedChange)
    window.addEventListener('resize', resize, {
      passive: true,
      signal: abortController.signal,
    })

    triggerResize = resize
    triggerStaticRender = scheduleStaticRender

    resize()

    if (armEnabled) {
      loadModel('/models/arm.glb', (mesh) => {
        destroyMesh(arm1Mesh)
        arm1Mesh = mesh
      })
      loadModel('/models/arm2.glb', (mesh) => {
        destroyMesh(arm2Mesh)
        arm2Mesh = mesh
      })
    }

    syncLoopMode()

    void device.lost.then(() => {
      deviceLost = true
      unsubRaf?.()
      unsubRaf = null
    })

    cleanupWebGPU = () => {
      abortController.abort()
      reducedMotionMq?.removeEventListener('change', onReducedChange)
      unsubRaf?.()
      if (staticFrameId !== null) cancelAnimationFrame(staticFrameId)
      destroyMesh(arm1Mesh)
      destroyMesh(arm2Mesh)
      msaaColorTex?.destroy()
      depthTex?.destroy()
      particleVbo.destroy()
      particleUniformBuf.destroy()
      armUniformBuf?.destroy()
      context.unconfigure()
      device.destroy()
    }
  })()

  return {
    setScroll(next) {
      if (destroyed || next === scroll) return
      scroll = next
      fallback?.setScroll(next)
      triggerStaticRender?.()
    },
    setThresholds(thresholds) {
      if (destroyed) return
      applyThresholds(thresholds)
      fallback?.setThresholds(thresholds)
      triggerStaticRender?.()
    },
    resize() {
      fallback?.resize()
      triggerResize?.()
    },
    destroy() {
      if (destroyed) return
      destroyed = true
      fallback?.destroy()
      cleanupWebGPU?.()
    },
  }
}
