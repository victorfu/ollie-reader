import { defineConfig } from 'wxt'
import { existsSync, readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'

function read(path: string) {
  return existsSync(path) ? parseEnv(readFileSync(path, 'utf8')) : {}
}
const mode = process.env.BUDDY_MODE || 'production'
if (mode !== 'production' && mode !== 'synthetic') throw Error('Unsupported BUDDY_MODE')
const synthetic = mode === 'synthetic'
const env = { ...read('../.env.local'), ...read('.env.local'), ...process.env }
const client = synthetic ? env.BUDDY_TEST_CLIENT_ID : env.BUDDY_CLIENT_ID
const key = synthetic ? env.BUDDY_TEST_PUBLIC_KEY : env.BUDDY_PUBLIC_KEY
const api = synthetic ? 'http://127.0.0.1:3000' :
  env.BUDDY_API_ORIGIN || 'https://server-one-xi-16.vercel.app'
if (new URL(api).origin !== api || (!api.startsWith('https://') && !synthetic) || api.includes('*')) {
  throw Error('Invalid Buddy HTTPS API origin')
}
if (client && !/^\d+-[a-z0-9]+\.apps\.googleusercontent\.com$/.test(client)) throw Error('Invalid Chrome OAuth client ID')
if (key && !/^[A-Za-z0-9+/]+=*$/.test(key)) throw Error('Expected a base64 public manifest key')

export default defineConfig({
  srcDir: 'src',
  outDir: synthetic ? '.output-synthetic' : '.output',
  publicDir: synthetic ? 'public' : 'static',
  modules: ['@wxt-dev/module-react'],
  manifest: {
    name: synthetic ? 'English Buddy · synthetic' : 'Ollie Reader · English Buddy',
    minimum_chrome_version: '142',
    action: { default_title: 'English Buddy' },
    permissions: ['activeTab', 'sidePanel', 'storage', 'offscreen', 'identity', ...(synthetic ? [] : ['tabCapture'] as const)],
    host_permissions: [api + '/*', 'https://api.openai.com/*'],
    ...(key && { key }),
    ...(client && { oauth2: { client_id: client, scopes: ['https://www.googleapis.com/auth/userinfo.email'] } }),
  },
  vite: () => ({
    define: {
      __SYNTHETIC__: synthetic,
      __ARMED__: synthetic && process.env.BUDDY_PAID === 'yes' && ['300', '400', '550'].includes(process.env.BUDDY_VAD || '400'),
      __API__: JSON.stringify(api),
      __FULL__: process.env.BUDDY_FULL === 'yes',
      __VAD__: synthetic ? Number(process.env.BUDDY_VAD || 400) : 400,
      __FIREBASE__: JSON.stringify({
        apiKey: env.VITE_FIREBASE_API_KEY, projectId: env.VITE_FIREBASE_PROJECT_ID, appId: env.VITE_FIREBASE_APP_ID,
      }),
    },
  }),
})
