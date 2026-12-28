import { execFileSync } from 'node:child_process'
const budget = Number(process.env.BUDDY_BUDGET)
if (process.env.BUDDY_PAID !== 'yes' || !Number.isFinite(budget) || budget <= 0 ||
    !['300','400','550'].includes(process.env.BUDDY_VAD || '400')) {
  throw Error('Explicit opt-in, positive USD budget and supported VAD required. See README.')
}
await import('./generate.mjs')
execFileSync('node_modules/.bin/wxt', ['build'], {
  stdio: 'inherit', env: { ...process.env, BUDDY_MODE: 'synthetic' },
})
await import('./serve.mjs')
