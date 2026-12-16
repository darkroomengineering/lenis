// Minimal ambient declarations for Bun build, dev server, WebGPU, and Vercel API routes
interface BunBuildOutput {
  path: string
  kind: 'entry-point' | 'chunk' | 'asset' | 'sourcemap' | 'bytecode'
  text(): Promise<string>
}

interface BunBuildResult {
  success: boolean
  outputs: BunBuildOutput[]
  logs: Array<{ message: string }>
}

interface BunNamespace {
  build(options: {
    entrypoints: string[]
    outdir?: string
    publicPath?: string
    naming?: string | { entry?: string; chunk?: string; asset?: string }
    minify?: boolean
    target?: 'browser' | 'bun' | 'node'
    format?: 'esm' | 'cjs' | 'iife'
    splitting?: boolean
    sourcemap?: 'none' | 'inline' | 'external'
    external?: string[]
    define?: Record<string, string>
  }): Promise<BunBuildResult>
  file(path: string): Blob
  serve(options: {
    port: number
    fetch(req: Request): Response | Promise<Response>
  }): { port: number; stop(): void }
}

declare const Bun: BunNamespace
declare const process: { env: Record<string, string | undefined> }
declare const __WEBGL_HOME_FALLBACK__: string
declare const __WEBGL_PARTICLES_FALLBACK__: string

interface ImportMeta {
  dir: string
}

// Minimal WebGPU ambient declarations (zero external type dependencies)
interface GPUAdapterInfo {
  readonly vendor?: string
  readonly architecture?: string
  readonly device?: string
  readonly description?: string
}

interface GPUAdapter {
  readonly info?: GPUAdapterInfo
  readonly isFallbackAdapter?: boolean
  requestDevice(): Promise<GPUDevice>
}

interface GPUBuffer {
  destroy(): void
}

interface GPUTextureView {}

interface GPUTexture {
  createView(): GPUTextureView
  destroy(): void
}

interface GPUShaderModule {}
interface GPURenderPipeline {
  getBindGroupLayout(index: number): unknown
}
interface GPUBindGroup {}

interface GPURenderPassEncoder {
  setPipeline(pipeline: GPURenderPipeline): void
  setBindGroup(index: number, bindGroup: GPUBindGroup): void
  setVertexBuffer(slot: number, buffer: GPUBuffer, offset?: number): void
  setIndexBuffer(
    buffer: GPUBuffer,
    indexFormat: 'uint16' | 'uint32',
    offset?: number
  ): void
  draw(
    vertexCount: number,
    instanceCount?: number,
    firstVertex?: number,
    firstInstance?: number
  ): void
  drawIndexed(
    indexCount: number,
    instanceCount?: number,
    firstIndex?: number,
    baseVertex?: number,
    firstInstance?: number
  ): void
  end(): void
}

interface GPUCommandEncoder {
  beginRenderPass(descriptor: {
    colorAttachments: Array<{
      view: GPUTextureView
      resolveTarget?: GPUTextureView
      clearValue: { r: number; g: number; b: number; a: number }
      loadOp: 'clear' | 'load'
      storeOp: 'store' | 'discard'
    }>
    depthStencilAttachment?: {
      view: GPUTextureView
      depthClearValue: number
      depthLoadOp: 'clear' | 'load'
      depthStoreOp: 'store' | 'discard'
    }
  }): GPURenderPassEncoder
  finish(): unknown
}

interface GPUQueue {
  writeBuffer(
    buffer: GPUBuffer,
    bufferOffset: number,
    data: ArrayBufferView | ArrayBuffer,
    dataOffset?: number,
    size?: number
  ): void
  submit(commandBuffers: unknown[]): void
}

interface GPUDevice {
  readonly queue: GPUQueue
  readonly lost: Promise<{ reason?: string; message?: string }>
  createBuffer(descriptor: { size: number; usage: number }): GPUBuffer
  createTexture(descriptor: {
    size: [number, number]
    format: string
    usage: number
    sampleCount?: number
  }): GPUTexture
  createShaderModule(descriptor: { code: string }): GPUShaderModule
  createRenderPipeline(descriptor: unknown): GPURenderPipeline
  createBindGroup(descriptor: {
    layout: unknown
    entries: Array<{ binding: number; resource: { buffer: GPUBuffer } }>
  }): GPUBindGroup
  createCommandEncoder(): GPUCommandEncoder
  destroy(): void
}

interface GPUCanvasContext {
  configure(config: {
    device: GPUDevice
    format: string
    alphaMode?: 'opaque' | 'premultiplied'
  }): void
  getCurrentTexture(): GPUTexture
  unconfigure(): void
}

interface GPU {
  requestAdapter(options?: {
    powerPreference?: 'low-power' | 'high-performance'
  }): Promise<GPUAdapter | null>
  getPreferredCanvasFormat(): string
}

interface Navigator {
  readonly gpu?: GPU
}

interface HTMLCanvasElement {
  getContext(contextId: 'webgpu'): GPUCanvasContext | null
}

declare module 'node:crypto' {
  export function createHash(algorithm: string): {
    update(data: Uint8Array | string): { digest(encoding: 'hex'): string }
  }
}

declare module 'node:fs' {
  export function cpSync(
    src: string,
    dest: string,
    opts?: { recursive?: boolean }
  ): void
  export function existsSync(path: string): boolean
  export function mkdirSync(path: string, opts?: { recursive?: boolean }): void
  export function readdirSync(path: string): string[]
  export function readFileSync(path: string, encoding: 'utf8'): string
  export function rmSync(
    path: string,
    opts?: { recursive?: boolean; force?: boolean }
  ): void
  export function statSync(path: string): { isFile(): boolean }
  export function writeFileSync(
    path: string,
    data: string,
    encoding?: 'utf8'
  ): void
}

declare module 'node:path' {
  export function dirname(path: string): string
  export function join(...paths: string[]): string
  export function resolve(...paths: string[]): string
}
