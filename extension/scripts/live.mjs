import { execFileSync } from 'node:child_process'
if (process.env.BUDDY_PAID !== 'yes' || !['300', '400', '550'].includes(process.env.BUDDY_VAD || '400')) {
  throw Error('Explicit opt-in and supported VAD required. See README.')
}
await import('./generate.mjs')
execFileSync('node_modules/.bin/wxt', ['build'], {
  stdio: 'inherit', env: { ...process.env, BUDDY_MODE: 'synthetic' },
})
