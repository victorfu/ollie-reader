import { build, preview } from 'vite'

const config = {
  configFile: false, envDir: false,
  build: { outDir: '.output-lab' },
  preview: { host: '127.0.0.1', port: 4179, strictPort: true },
}
await build(config)
const server = await preview(config)
server.printUrls()
