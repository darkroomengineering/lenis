import {
  createParticleData,
  type GpuController,
  PARTICLE_COUNT,
  requestHardwareWebGPU,
} from './gpu-shared'
import { addRaf } from './raf'

const BUF_VERTEX = 0x20
const BUF_UNIFORM = 0x40
const BUF_COPY_DST = 0x08

const PARTICLES_WGSL = `
struct Uniforms {
  resolution: vec2f,
  canvasPx: vec2f,
  time: f32,
  scroll: f32,
  dpr: f32,
  _pad: f32,
};

@group(0) @binding(0) var<uniform> u: Uniforms;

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
  let depthPre = 1.0 / max(-viewZPre, 1e-4);

  let t = u.time * in.aSpeed;
  pos.x = pos.x + snoise(vec2f(in.aNoise.x, t)) * in.aScale;
  pos.y = pos.y + snoise(vec2f(in.aNoise.y, t)) * in.aScale;
  pos.z = pos.z + snoise(vec2f(in.aNoise.z, t)) * in.aScale;

  pos.y = pos.y + u.scroll * depthPre * 100.0;
  pos.y = glslMod1(pos.y, u.resolution.y) - u.resolution.y * 0.5;

  let viewZ = pos.z - 1000.0;
  let pointSizePx = in.aSize * 100.0 * (1.0 / max(-viewZ, 1e-4)) * u.dpr;
  let offsetNdc = (corner * pointSizePx * 2.0) / max(u.canvasPx, vec2f(1.0));

  let cx = (2.0 * pos.x) / max(u.resolution.x, 1.0);
  let cy = (2.0 * pos.y) / max(u.resolution.y, 1.0);
  let cz = clamp(-(viewZ + 0.01) / 9999.99, 0.0, 1.0);

  var out: VsOut;
  out.pos = vec4f(cx + offsetNdc.x, cy + offsetNdc.y, cz, 1.0);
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

export function mountParticlesGPU(canvas: HTMLCanvasElement): GpuController {
  let scroll = 0
  let destroyed = false
  let fallback: GpuController | null = null
  let cleanupWebGPU: (() => void) | null = null
  let triggerResize: (() => void) | null = null
  let triggerStaticRender: (() => void) | null = null

  const fallbackToWebGL = () => {
    if (destroyed) return
    const fallbackUrl =
      typeof __WEBGL_PARTICLES_FALLBACK__ === 'string'
        ? __WEBGL_PARTICLES_FALLBACK__
        : './webgl-particles'
    void import(/* @vite-ignore */ fallbackUrl).then(
      (mod: {
        mountParticlesWebGL: (c: HTMLCanvasElement) => GpuController
      }) => {
        if (destroyed) return
        fallback = mod.mountParticlesWebGL(canvas)
        fallback.setScroll(scroll)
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

    const particleData = createParticleData(0x51a7f39d)
    const instanceBuf = device.createBuffer({
      size: particleData.byteLength,
      usage: BUF_VERTEX | BUF_COPY_DST,
    })
    device.queue.writeBuffer(instanceBuf, 0, particleData)

    const uniformData = new Float32Array(8)
    const uniformBuf = device.createBuffer({
      size: uniformData.byteLength,
      usage: BUF_UNIFORM | BUF_COPY_DST,
    })

    const module = device.createShaderModule({ code: PARTICLES_WGSL })
    const pipeline = device.createRenderPipeline({
      layout: 'auto',
      vertex: {
        module,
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
        module,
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
    })

    const bindGroup = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [{ binding: 0, resource: { buffer: uniformBuf } }],
    })

    let width = 1
    let height = 1
    let dpr = 1
    let elapsed = 0
    let deviceLost = false
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches

    const render = () => {
      if (destroyed || deviceLost) return
      uniformData[0] = width
      uniformData[1] = height
      uniformData[2] = canvas.width
      uniformData[3] = canvas.height
      uniformData[4] = elapsed
      uniformData[5] = scroll
      uniformData[6] = dpr
      uniformData[7] = 0
      device.queue.writeBuffer(uniformBuf, 0, uniformData)

      const encoder = device.createCommandEncoder()
      const pass = encoder.beginRenderPass({
        colorAttachments: [
          {
            view: context.getCurrentTexture().createView(),
            clearValue: { r: 0, g: 0, b: 0, a: 1 },
            loadOp: 'clear',
            storeOp: 'store',
          },
        ],
      })
      pass.setPipeline(pipeline)
      pass.setBindGroup(0, bindGroup)
      pass.setVertexBuffer(0, instanceBuf)
      pass.draw(6, PARTICLE_COUNT)
      pass.end()
      device.queue.submit([encoder.finish()])
    }

    const resize = () => {
      if (destroyed || deviceLost) return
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

    triggerResize = resize
    triggerStaticRender = () => {
      if (reduced) render()
    }

    resize()

    const stopRaf = reduced
      ? null
      : addRaf((_t, dt) => {
          elapsed += Math.min(dt, 100) * 0.001
          render()
        }, 20)

    void device.lost.then(() => {
      deviceLost = true
      stopRaf?.()
    })

    cleanupWebGPU = () => {
      ac.abort()
      stopRaf?.()
      instanceBuf.destroy()
      uniformBuf.destroy()
      context.unconfigure()
      device.destroy()
    }
  })()

  return {
    setScroll(next) {
      if (next === scroll) return
      scroll = next
      fallback?.setScroll(next)
      triggerStaticRender?.()
    },
    setThresholds() {},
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
