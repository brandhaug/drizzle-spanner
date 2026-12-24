/**
 * Runs the integration suite on Node, which has no `bun:test`, against the
 * built packages: `node --import ./tests/node/register.ts --test <files>`.
 * Imports of `src/*.js` load the compiled `dist/*.js`, so the run covers what
 * npm publishes.
 */
import { existsSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { fileURLToPath } from 'node:url'

const BUN_TEST = new URL('bun-test.ts', import.meta.url).href

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'bun:test') {
      return { url: BUN_TEST, shortCircuit: true }
    }
    if (specifier.startsWith('.') && context.parentURL?.endsWith('.ts')) {
      const target = new URL(specifier, context.parentURL)
      if (target.pathname.includes('/src/')) {
        target.pathname = target.pathname.replace('/src/', '/dist/')
        return nextResolve(target.href, context)
      }
      const source = new URL(target.href.replace(/\.js$/, '.ts'))
      if (existsSync(fileURLToPath(source))) {
        return nextResolve(source.href, context)
      }
    }
    return nextResolve(specifier, context)
  }
})
