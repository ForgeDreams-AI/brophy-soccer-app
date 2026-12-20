// `npm run shots -- <args>` → starts the emulators and runs e2e/shots.mjs
// inside them with <args> (e.g. --only home,chat). A plain npm script can't
// do this: extra args would land on `firebase emulators:exec` itself, whose
// own --only flag picks emulators. See the top of e2e/shots.mjs.
//
//   flock /tmp/brophy-shots.lock npm run shots -- --only home
import { spawn } from 'node:child_process'

const quote = (a) => (/^[\w.,:=/@-]+$/.test(a) ? a : `'${a.replace(/'/g, `'\\''`)}'`)
const inner = ['node', 'e2e/shots.mjs', ...process.argv.slice(2)].map(quote).join(' ')
const child = spawn('npx', ['-y', 'firebase-tools@14', 'emulators:exec', '--only', 'auth,firestore,storage', '--project', 'demo-brophy', inner], { stdio: 'inherit' })
child.on('exit', (code, signal) => process.exit(signal ? 1 : code ?? 1))
