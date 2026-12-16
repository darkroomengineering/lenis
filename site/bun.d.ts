// Minimal ambient declarations for Bun build, dev server, and Vercel API routes
interface BunBuildOutput {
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
    minify?: boolean
    target?: 'browser' | 'bun' | 'node'
    format?: 'esm' | 'cjs' | 'iife'
    splitting?: boolean
    sourcemap?: 'none' | 'inline' | 'external'
    external?: string[]
  }): Promise<BunBuildResult>
  file(path: string): Blob
  serve(options: {
    port: number
    fetch(req: Request): Response | Promise<Response>
  }): { port: number; stop(): void }
}

declare const Bun: BunNamespace
declare const process: { env: Record<string, string | undefined> }

interface ImportMeta {
  dir: string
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
