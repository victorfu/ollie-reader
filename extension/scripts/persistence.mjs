import { build } from 'vite'
import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const outDir = resolve('.output-persistence')
await build({ configFile: false, root: 'tests/persistence', envDir: false,
  build: {
    outDir, emptyOutDir: true, target: 'chrome142',
    rollupOptions: {
      input: { index: resolve('tests/persistence/index.html'), background: resolve('tests/persistence/background.ts') },
      output: { entryFileNames: '[name].js' },
    },
  } })
writeFileSync(outDir + '/manifest.json', JSON.stringify({
  name: 'Buddy local Auth Emulator check', version: '1.0', manifest_version: 3,
  background: { service_worker: 'background.js', type: 'module' }, options_ui: { page: 'index.html', open_in_tab: true },
  permissions: ['storage'], host_permissions: ['http://127.0.0.1/*'],
  content_security_policy: { extension_pages: "script-src 'self'; object-src 'self'; connect-src http://127.0.0.1:9099" },
}))
