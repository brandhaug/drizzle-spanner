/** The part of `bun:test` the integration suite uses, on `node:test`. */
import { after, before, beforeEach as nodeBeforeEach } from 'node:test'
import { expect } from 'expect'
import { spyOn } from 'jest-mock'

export { describe, it } from 'node:test'
export { expect, spyOn }

type Hook = () => unknown

export function beforeAll(hook: Hook, timeout?: number): void {
  before(
    async () => {
      await hook()
    },
    { timeout }
  )
}

export function afterAll(hook: Hook, timeout?: number): void {
  after(
    async () => {
      await hook()
    },
    { timeout }
  )
}

export function beforeEach(hook: Hook): void {
  nodeBeforeEach(async () => {
    await hook()
  })
}
