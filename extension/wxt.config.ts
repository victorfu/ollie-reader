import { defineConfig } from 'wxt'
import { existsSync, readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'

function read(path: string) {
  return existsSync(path) ? parseEnv(readFileSync(path, 'utf8')) : {}
}
const mode = process.env.BUDDY_MODE || 'production'
const test = mode === 'demo' || mode === 'synthetic'
const env = { ...read('../.env.local'), ...read('.env.local'), ...process.env }
const client = mode === 'demo' ? undefined : test ? env.BUDDY_TEST_CLIENT_ID : env.BUDDY_CLIENT_ID
const key = mode === 'demo' ? undefined : test ? env.BUDDY_TEST_PUBLIC_KEY : env.BUDDY_PUBLIC_KEY
const api = mode === 'synthetic' ? 'http://localhost:3000' :
  env.BUDDY_API_ORIGIN || 'https://server-one-xi-16.vercel.app'
if (new URL(api).origin !== api || (!api.startsWith('https://') && mode !== 'synthetic') || api.includes('*')) {
  throw Error('Invalid Buddy HTTPS API origin')
}
if (client && !/^\d+-[a-z0-9]+\.apps\.googleusercontent\.com$/.test(client)) throw Error('Invalid Chrome OAuth client ID')
if (key && !/^[A-Za-z0-9+/]+=*$/.test(key)) throw Error('Expected a base64 public manifest key')

export default defineConfig({
  srcDir: 'src',
  outDir: test ? '.output-' + mode : '.output',
  publicDir: mode === 'synthetic' ? 'public' : 'static',
  modules: ['@wxt-dev/module-react'],
  manifest: {
    name: test ? 'English Buddy · ' + mode : 'Ollie Reader · English Buddy',
    minimum_chrome_version: '142',
    action: { default_title: 'English Buddy' },
    permissions: ['activeTab', 'sidePanel', 'storage', 'offscreen', 'identity', ...(mode === 'synthetic' ? [] : ['tabCapture'] as const)],
    host_permissions: mode === 'demo' ? [] : [api + '/*', 'https://api.openai.com/*'],
    ...(key && { key }),
    ...(client && { oauth2: { client_id: client, scopes: ['https://www.googleapis.com/auth/userinfo.email'] } }),
  },
  vite: () => ({
    define: {
      __DEMO__: mode === 'demo',
      __SYNTHETIC__: mode === 'synthetic',
      __ARMED__: process.env.BUDDY_PAID === 'yes' && Number(process.env.BUDDY_BUDGET) > 0 &&
        Number.isFinite(Number(process.env.BUDDY_BUDGET)) && ['300', '400', '550'].includes(process.env.BUDDY_VAD || '400'),
      __API__: JSON.stringify(api),
      __FULL__: process.env.BUDDY_FULL === 'yes',
      __BUDGET__: Number(process.env.BUDDY_BUDGET || 0),
      __VAD__: mode === 'synthetic' ? Number(process.env.BUDDY_VAD || 400) : 400,
      __FIREBASE__: JSON.stringify({
        apiKey: env.VITE_FIREBASE_API_KEY, projectId: env.VITE_FIREBASE_PROJECT_ID, appId: env.VITE_FIREBASE_APP_ID,
      }),
    },
  }),
})
