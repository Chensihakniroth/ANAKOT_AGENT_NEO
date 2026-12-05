import assert from 'node:assert/strict'

import { test } from 'vitest'

import { handleLaunchDeepLink, registerDeepLinkProtocol } from './deep-link-protocol'

function run(env: NodeJS.ProcessEnv, defaultApp = true) {
  const calls: unknown[][] = []
  const log: string[] = []
  registerDeepLinkProtocol({
    app: { setAsDefaultProtocolClient: (...args: unknown[]) => { calls.push(args);

 return true } },
    protocol: 'anakot',
    env,
    defaultApp,
    argv: ['/electron', '.'],
    execPath: '/electron',
    resolve: entry => `/checkout/${entry}`,
    log: line => log.push(line)
  })

  return { calls, log }
}

test('the E2E/dev guard leaves the OS anakot:// handler untouched; normal launches still register', () => {
  const skipped = run({ ANAKOT_DESKTOP_SKIP_PROTOCOL_REGISTRATION: '1' })
  assert.deepEqual(skipped.calls, [])
  assert.match(skipped.log.join('\n'), /registration skipped/)

  assert.deepEqual(run({}).calls, [['anakot', '/electron', ['/checkout/.']]])
  assert.deepEqual(run({}, false).calls, [['anakot']])
})

function launch(url: string, ready = true) {
  let activated = 0
  const handled = handleLaunchDeepLink(url, ['anakot-dev', 'anakot'], { ready, activate: () => { activated += 1 } })

  return { handled, activated }
}

test('anakot://launch only focuses the app, whatever it carries, malformed tails included', () => {
  for (const url of ['anakot://launch', 'anakot://launch/', 'anakot://launch/chat/new?prompt=rm%20-rf', 'anakot://launch/%', 'anakot-dev://launch?x=1']) {
    assert.deepEqual(launch(url), { handled: true, activated: 1 }, url)
  }

  // A window still booting reveals itself; the link is consumed without an early show.
  assert.deepEqual(launch('anakot://launch', false), { handled: true, activated: 0 })

  for (const url of ['anakot://', 'anakot://open/launch', 'anakot://plugin/install?repo=launch', 'anakot://launcher', 'anakot://close-preview', 'other://launch', 'not a url']) {
    assert.deepEqual(launch(url), { handled: false, activated: 0 }, url)
  }
})
