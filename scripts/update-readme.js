import fs from 'node:fs'

import packageJson from '../package.json' with { type: 'json' }

const readmePath = './README.md'
const pluginPath = './plugin.json'

function updateVersion() {
  const data = fs.readFileSync(readmePath, 'utf8')
  const updatedReadme = data.replace(
    /\/lenis@([^/]+)\//g,
    `/lenis@${packageJson.version}/`
  )
  fs.writeFileSync(readmePath, updatedReadme, 'utf8')
}

// keep the agent plugin manifest on the published version
function updatePluginVersion() {
  const plugin = fs.readFileSync(pluginPath, 'utf8')
  fs.writeFileSync(
    pluginPath,
    plugin.replace(/"version": "[^"]+"/, `"version": "${packageJson.version}"`),
    'utf8'
  )
}

if (!packageJson.version.includes('-dev')) {
  updateVersion()
  updatePluginVersion()
}
