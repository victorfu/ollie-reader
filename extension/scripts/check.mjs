import { readFileSync, existsSync, readdirSync } from 'node:fs'
import assert from 'node:assert/strict'
const root = '.output/chrome-mv3/'
const manifest = JSON.parse(readFileSync(root + 'manifest.json', 'utf8'))
assert.equal(manifest.manifest_version, 3)
assert.equal(manifest.minimum_chrome_version, '142')
assert.deepEqual(manifest.permissions.sort(), ['activeTab','identity','offscreen','sidePanel','storage','tabCapture'])
assert.equal(manifest.host_permissions.length, 2)
assert.ok(manifest.host_permissions.every(host => /^https:\/\/[^*/]+\/\*$/.test(host)))
assert.ok(!manifest.externally_connectable && !manifest.content_scripts && !manifest.action.default_popup)
for (const path of [manifest.side_panel.default_path, manifest.background.service_worker, manifest.options_ui.page, 'offscreen.html']) {
  assert.ok(existsSync(root + path), path)
}
if (manifest.oauth2) {
  assert.deepEqual(manifest.oauth2.scopes, ['https://www.googleapis.com/auth/userinfo.email'])
} else console.warn('OAuth client missing. Sign-in disabled until configured and rebuilt.')
for (const file of readdirSync(root, { recursive: true })) {
  assert.ok(!/\.env|\.wav$|\.map$/.test(file))
  if (!/\.(js|html|json)$/.test(file)) continue
  const text = readFileSync(root + file, 'utf8')
  assert.ok(!/sk-[\w-]{20}|BEGIN .*PRIVATE KEY|OPENAI_API_KEY|demo-ollie-buddy|Emulator sign in|onConnectExternal|onMessageExternal|http:\/\/(localhost|127\.0\.0\.1):\d+|I like drawing after school/.test(text), file)
}
console.log('Production package checked')
