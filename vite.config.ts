import { chmodSync, globSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
import { compact } from './scripts/compact.ts'

/** Packs the models in the built game. Those in `public` stay as they are. */
function smallModels(): Plugin {
  let out: string
  return {
    name: 'small-models',
    apply: 'build',
    configResolved: (config) => void (out = config.build.outDir),
    async closeBundle() {
      let before = 0
      let after = 0
      for (const file of globSync(`${out}/**/*.glb`)) {
        const glb = readFileSync(file)
        const small = await compact(glb)
        writeFileSync(file, small)
        before += glb.length
        after += small.length
      }
      console.log(`3D models: ${(before / 1e6).toFixed(1)} MB in public, ${(after / 1e6).toFixed(1)} MB in ${out}`)
      // Copies keep the rights of the originals, and a web server must be able to read them all.
      for (const path of globSync(`${out}/**/*`)) chmodSync(path, statSync(path).isDirectory() ? 0o755 : 0o644)
    },
  }
}

// A relative base makes the built game work in any folder of a server.
export default defineConfig({ base: './', plugins: [react(), smallModels()] })
