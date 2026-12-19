import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { readFileSync } from 'node:fs'

// Unique per deploy (build timestamp; a CI commit SHA if one is provided).
// Baked into the bundle as __BUILD_ID__ and written to /version.json so the
// running app can detect a new deploy and offer a refresh.
// The app's version number, from package.json (bump it for each release).
const appVersion = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version
const buildId = process.env.GITHUB_SHA || process.env.CF_PAGES_COMMIT_SHA || String(Date.now())

// Emits /version.json (served alongside the app) containing the build id.
const emitVersion = () => ({
  name: 'emit-version-json',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ build: buildId }) })
  },
})

// https://vite.dev/config/
export default defineConfig(({ command, mode }) => {
  // A production build without the web-push VAPID key ships an app where
  // nobody can turn on notifications ("missing VAPID key") — that happened
  // on 2026-11-21. The key is PUBLIC and lives in the committed
  // .env.production, so this only fires if that file is missing/emptied.
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  if (command === 'build' && mode === 'production' && !env.VITE_FIREBASE_VAPID_KEY) {
    const msg = 'VITE_FIREBASE_VAPID_KEY is missing — push notifications would be broken. '
      + 'Put the Web Push public key in teamhub/.env.production (see README → Push notifications).'
    // CI checks only warn; a real deploy build (local, or the deploy
    // workflow, which sets REQUIRE_VAPID) must stop.
    if (process.env.CI && !process.env.REQUIRE_VAPID) console.warn(`\n⚠ ${msg}\n`)
    else throw new Error(msg)
  }
  return {
    define: { __BUILD_ID__: JSON.stringify(buildId), __APP_VERSION__: JSON.stringify(appVersion) },
    plugins: [react(), emitVersion()],
    // Two pages: the team app (index.html) and the small public gamecast
    // page (live.html, served at /live/<shareId> — see firebase.json).
    build: { rollupOptions: { input: { main: 'index.html', live: 'live.html' } } },
  }
})
