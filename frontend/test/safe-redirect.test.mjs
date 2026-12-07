import assert from 'node:assert/strict'
import { test } from 'node:test'
import { build } from 'esbuild'

const bundle = await build({ entryPoints: ['src/helpers/safeRedirect.ts'], bundle: true, write: false, format: 'esm', platform: 'browser' })
const source = Buffer.from(bundle.outputFiles[0].text).toString('base64')
const { safeRedirect } = await import(`data:text/javascript;base64,${source}`)
const origin = 'https://app.example.com'

test('post-login redirects stay on the application origin', () => {
  for (const value of ['/\\evil.com', '//evil.com/path', 'https://evil.com', '/\\', '/auth/sign-in', '/foo/../auth/sign-in']) {
    assert.equal(safeRedirect(value, origin), null, value)
  }
  assert.equal(safeRedirect('/tasks/all?status=open#list', origin), '/tasks/all?status=open#list')
  assert.equal(safeRedirect('/projects', origin), '/projects')
})
