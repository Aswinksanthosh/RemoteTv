#!/usr/bin/env node
// Windows CLI for TCL Fire TV auto-wake + HDMI + volume + weather brightness.
// Usage:
//   node bin/tv-wake.mjs                   (run at sign-in; skips if no HDMI display)
//   node bin/tv-wake.mjs --brightness-only (hourly weather check; only flashes TV if level changed)
//   node bin/tv-wake.mjs --force           (run now, skip HDMI check)
//   node bin/tv-wake.mjs --setup           (interactive setup + Windows sign-in & hourly tasks)
//   node bin/tv-wake.mjs --remove          (delete tasks and saved config)

import { rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { createInterface } from 'node:readline/promises'
import { fileURLToPath } from 'node:url'
import {
  findAdbWin,
  loadTvConfig,
  runProcess,
  runTvWake,
  saveTvConfig,
  TV_TASK_NAME,
  TV_WEATHER_TASK_NAME,
  tvConfigPath,
  tvStatePath,
} from '../src/tv-wake.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const SCRIPT = join(HERE, 'tv-wake.mjs')
const args = process.argv.slice(2)
const arg = args[0] || ''

async function setup() {
  const rl = createInterface({ input: process.stdin, output: process.stdout })
  try {
    const existing = loadTvConfig()
    console.log('\n=== RemoteTv: Windows TV Auto-Wake Setup ===')
    console.log('Runs automatically at Windows sign-in when HDMI is connected,')
    console.log('and checks weather every 1 hour to adjust brightness if it changed.')
    console.log('Your TV IP and coordinates stay ONLY on this PC (never in GitHub).\n')

    const ask = async (label, def) => {
      const hint = def !== undefined && def !== null && def !== '' ? ` [${def}]` : ''
      const ans = (await rl.question(`${label}${hint}: `)).trim()
      return ans || (def ?? '')
    }

    const ip = await ask('TV IP address (Settings > My Fire TV > About > Network)', existing?.ip || '')
    const hdmi = await ask('HDMI port (1-4)', existing?.hdmi ?? 3)
    const vol = await ask('Volume on boot (0-100, or blank to leave unchanged)', existing?.vol ?? 40)
    const lat = await ask('City latitude for hourly weather/sunset brightness (blank to skip)', existing?.lat ?? '')
    const lon = lat ? await ask('City longitude', existing?.lon ?? '') : ''

    const saved = saveTvConfig({ ip, hdmi, vol, lat, lon })
    console.log(`\nSaved settings to ${tvConfigPath()}`)

    let adb = await findAdbWin()
    if (!adb && process.platform === 'win32') {
      console.log('Installing ADB (Google.PlatformTools) via winget...')
      await runProcess('winget', ['install', '-e', '--id', 'Google.PlatformTools', '--accept-source-agreements', '--accept-package-agreements'], { timeout: 120000 })
      adb = await findAdbWin()
    }
    if (!adb) {
      console.error('ADB not found. Install Google.PlatformTools and run Setup-TV-Wake.cmd again.')
      process.exit(1)
    }

    console.log(`Connecting to TV at ${saved.ip}:5555 (tick "Always allow" on TV if a popup appears)...`)
    const conn = await runProcess(adb, ['connect', `${saved.ip}:5555`])
    console.log((conn.stdout || conn.stderr).trim())

    if (process.platform === 'win32') {
      const nodeExe = process.execPath.replace(/'/g, "''")
      const scriptEsc = SCRIPT.replace(/'/g, "''")
      const wakeCmd = `powershell.exe -NoProfile -WindowStyle Hidden -Command "& '${nodeExe}' '${scriptEsc}'"`
      const tr = await runProcess('schtasks', ['/Create', '/F', '/TN', TV_TASK_NAME, '/SC', 'ONLOGON', '/TR', wakeCmd])
      if (tr.code !== 0) {
        console.error('Could not create Windows sign-in task:', tr.stderr || tr.stdout)
        process.exit(1)
      }
      console.log(`Scheduled task "${TV_TASK_NAME}" created (runs hidden at Windows sign-in).`)

      if (saved.lat !== null && saved.lon !== null) {
        const weatherCmd = `powershell.exe -NoProfile -WindowStyle Hidden -Command "& '${nodeExe}' '${scriptEsc}' '--brightness-only'"`
        const wr = await runProcess('schtasks', ['/Create', '/F', '/TN', TV_WEATHER_TASK_NAME, '/SC', 'HOURLY', '/MO', '1', '/TR', weatherCmd])
        if (wr.code !== 0) {
          console.error('Could not create hourly weather task:', wr.stderr || wr.stdout)
          process.exit(1)
        }
        console.log(`Scheduled task "${TV_WEATHER_TASK_NAME}" created (checks weather every 1 hour).`)
      } else {
        await runProcess('schtasks', ['/Delete', '/F', '/TN', TV_WEATHER_TASK_NAME])
      }
    }

    const runNow = (await ask('Test Wake + HDMI + Volume + Brightness right now? (y/n)', 'y')).toLowerCase()
    if (runNow === 'y' || runNow === 'yes') {
      await runTvWake(saved, { force: true, adb })
    }
    console.log('\nAll set! To remove later, run: node bin/tv-wake.mjs --remove')
  } finally {
    rl.close()
  }
}

async function remove() {
  if (process.platform === 'win32') {
    await runProcess('schtasks', ['/Delete', '/F', '/TN', TV_TASK_NAME])
    await runProcess('schtasks', ['/Delete', '/F', '/TN', TV_WEATHER_TASK_NAME])
  }
  rmSync(tvConfigPath(), { force: true })
  rmSync(tvStatePath(), { force: true })
  console.log(`Removed ${TV_TASK_NAME}, ${TV_WEATHER_TASK_NAME}, and ${tvConfigPath()}.`)
}

try {
  if (arg === '--setup') await setup()
  else if (arg === '--remove') await remove()
  else if (args.every((a) => ['--force', '--brightness-only'].includes(a))) {
    const cfg = loadTvConfig()
    if (!cfg) {
      console.error('Not set up yet. Double-click Setup-TV-Wake.cmd first.')
      process.exit(1)
    }
    await runTvWake(cfg, {
      force: args.includes('--force'),
      brightnessOnly: args.includes('--brightness-only'),
    })
  } else {
    console.error('Usage: node bin/tv-wake.mjs [--brightness-only] [--force] | --setup | --remove')
    process.exit(2)
  }
} catch (err) {
  console.error(err.message || err)
  process.exit(1)
}
