/**
 * Client bundle smoke test.
 *
 * The Web UI lives inside `lib/client.js`, which is only ever executed by the
 * DSH browser module loader — a syntax check cannot prove the bundle registers
 * the factory and wires the settings section correctly. This test loads the
 * file in a fake loader + fake Cordis client context, so wiring mistakes fail
 * here instead of silently blanking the settings page after a restart.
 *
 * It deliberately does NOT render React: the React implementation is fake, so
 * only registration-time behaviour is covered.
 */

import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const CLIENT_PATH = join(here, '..', 'lib', 'client.js')

/**
 * Just enough React to render every component in the bundle exactly once.
 *
 * A one-pass render cannot observe state updates, but it does execute every
 * component body, which is what catches the failure mode that matters here: a
 * throwing component blanks the whole slot entry ("slot entry crashed in
 * 'settings.section'") and the user just sees an empty page.
 */
let hookCursor = 0
const fakeReact = {
  createElement: (type, props, ...children) => ({ type, props: props || {}, children: children.flat(Infinity) }),
  useState: (initial) => { hookCursor += 1; return [initial, () => {}] },
  useMemo: (factory) => { hookCursor += 1; return factory() },
  useCallback: (fn) => { hookCursor += 1; return fn },
  useEffect: () => { hookCursor += 1 },
  useSyncExternalStore: (subscribe, getSnapshot) => { hookCursor += 1; return getSnapshot() },
}

/**
 * Render a descriptor tree to `{ tag, props, children }` nodes plus text.
 * @param {unknown} node - Descriptor from `fakeReact.createElement`.
 * @returns {unknown}
 */
function render(node) {
  if (node === null || node === undefined || node === false || node === true) return null
  if (Array.isArray(node)) return node.map(render)
  if (typeof node !== 'object') return String(node)
  const props = node.props || {}
  if (typeof node.type === 'function') {
    hookCursor = 0
    return render(node.type({ ...props, children: node.children }))
  }
  return { tag: node.type, props, children: node.children.map(render) }
}

/** Every text node in a rendered tree, in order. */
function textOf(tree) {
  if (tree === null || tree === undefined) return []
  if (typeof tree === 'string') return [tree]
  if (Array.isArray(tree)) return tree.flatMap(textOf)
  return textOf(tree.children)
}

/** Every rendered node carrying `className`, for structural assertions. */
function nodesWithClass(tree, className) {
  if (tree === null || tree === undefined) return []
  if (typeof tree === 'string') return []
  if (Array.isArray(tree)) return tree.flatMap((entry) => nodesWithClass(entry, className))
  const own = String(tree.props?.className || '').split(/\s+/).includes(className) ? [tree] : []
  return [...own, ...tree.children.flatMap((entry) => nodesWithClass(entry, className))]
}

function fakeLocale() {
  const registered = new Map()
  return {
    registered,
    bind: (ns) => (key) => {
      const faces = registered.get(ns)
      return faces?.en?.[key] ?? faces?.zh?.[key] ?? key
    },
    register: (ns, faces) => {
      assert.equal(registered.has(ns), false, `locale namespace registered twice: ${ns}`)
      registered.set(ns, faces)
      return () => registered.delete(ns)
    },
  }
}

function fakeSlots() {
  const registrations = []
  return {
    registrations,
    register: (spec, component) => {
      registrations.push({ spec, component })
      return () => {
        const index = registrations.findIndex((entry) => entry.spec === spec)
        if (index !== -1) registrations.splice(index, 1)
      }
    },
    inject: (name, callback) => {
      // The real slot service runs the callback once the declaring slot exists.
      // Call it immediately so registration-time mistakes surface here.
      return callback()
    },
  }
}

function fakeContext({ withForms, snapshot }) {
  const locale = fakeLocale()
  const slots = fakeSlots()
  const effects = []
  const form = {
    subscribe: () => () => {},
    getSnapshot: () => snapshot || {
      status: 'ready',
      value: { chain: [{ provider: 'openai-codex', model: 'gpt-5.6-sol' }] },
      base: undefined,
      user: undefined,
      revision: 1,
      writable: true,
    },
    set: async () => true,
    unset: async () => true,
  }
  const services = withForms
    ? {
      configForms: {
        get: () => form,
        whileServed: (namespaces, register) => {
          // Real contract: the callback returns a disposer that runs when the
          // namespace stops being served (or when the owner is unloaded).
          const dispose = register(new Set([namespaces[0]]))
          return () => { if (typeof dispose === 'function') dispose() }
        },
      },
      remote: {
        session: {
          modelCatalog: async () => ({
            ok: true,
            value: { groups: [{ id: 'openai-codex', name: 'Codex', models: [{ id: 'gpt-5.6-sol', name: 'GPT-5.6 sol' }] }] },
          }),
        },
      },
    }
    : {}
  return {
    slots,
    locale,
    effects,
    get: (name) => services[name],
    effect: (run) => {
      const dispose = run()
      if (typeof dispose === 'function') effects.push(dispose)
      return dispose
    },
  }
}

/** Minimal DOM: the bundle injects one <style> element on apply. */
function installFakeDocument() {
  const head = {
    children: [],
    append(node) { this.children.push(node) },
  }
  const document = {
    head,
    createElement(tag) {
      return { tag, dataset: {}, textContent: '', remove() { const i = head.children.indexOf(this); if (i !== -1) head.children.splice(i, 1) } }
    },
  }
  globalThis.document = document
  return head
}

async function loadBundle() {
  const source = await readFile(CLIENT_PATH, 'utf8')
  let captured
  const window = {
    __ModuleLoader__: {
      load: (definition) => { captured = definition },
    },
  }
  // The bundle is a classic script that only touches `window`; evaluate it the
  // same way the loader would, without giving it module scope.
  new Function('window', source)(window)
  assert.ok(captured, 'bundle never called window.__ModuleLoader__.load')
  return captured
}

async function main() {
  const head = installFakeDocument()
  const definition = await loadBundle()
  assert.equal(definition.id, '@local/dsh-model-failover', 'module id must match the package name')

  const plugin = definition.factory((specifier) => {
    assert.equal(specifier, 'react', `bundle may only require react, got ${specifier}`)
    return fakeReact
  })
  assert.deepEqual(Object.keys(plugin).sort(), ['apply', 'inject'])
  assert.deepEqual(plugin.inject, ['slots', 'locale'])

  // Fully wired deployment: the settings page and its icon must both register.
  const ctx = fakeContext({ withForms: true })
  plugin.apply(ctx)
  const sections = ctx.slots.registrations.filter((entry) => entry.spec.name === 'settings.section')
  const icons = ctx.slots.registrations.filter((entry) => entry.spec.name === 'settings.section.icon')
  assert.equal(sections.length, 1, 'exactly one settings section must register')
  assert.equal(icons.length, 1, 'exactly one nav icon must register')
  const section = sections[0].spec
  assert.equal(section.id, 'model-failover')
  assert.equal(section.order, 25)
  assert.equal(section.locale, 'settings.modelFailover')
  assert.equal(typeof section.label, 'function', 'label must be a thunk so the nav follows locale changes')
  assert.equal(typeof sections[0].component, 'function', 'section component must be a function')
  assert.equal(typeof icons[0].component, 'function', 'icon component must be a function')
  assert.equal(ctx.locale.registered.has('settings.modelFailover'), true, 'locale namespace must be registered')
  const faces = ctx.locale.registered.get('settings.modelFailover')
  assert.equal(typeof faces.zh.nav, 'string')
  assert.equal(typeof faces.en.nav, 'string')

  const injected = section.inject()
  assert.equal(typeof injected.t('nav'), 'string')
  assert.equal(injected.settingsScope, ctx.get('configForms').get())
  assert.equal(typeof injected.catalog.ensure, 'function')

  // Render the page once. Any throw here is what the host reports as
  // "slot entry crashed in 'settings.section'" — an empty page for the user.
  const page = render(fakeReact.createElement(sections[0].component, injected))
  const text = textOf(page).join(' ')
  assert.ok(text.includes(injected.t('title')), 'the page must show its title')
  const rows = nodesWithClass(page, 'mf-row')
  assert.equal(rows.length, 1, 'one configured model must render as one row')
  assert.ok(text.includes('openai-codex'), 'the configured provider must be visible')
  assert.equal(nodesWithClass(page, 'mf-empty').length, 0, 'the empty state must not show for a configured chain')

  // The nav glyph is a separate component with its own props contract.
  const icon = render(fakeReact.createElement(icons[0].component, { size: 16, active: true }))
  assert.equal(icon.tag, 'svg', 'the nav icon must render an svg')

  // Every snapshot status must render, because a settings page can be opened
  // before the form has loaded and after the namespace went away.
  const cases = [
    { status: 'loading', writable: false },
    { status: 'unavailable', writable: false },
    { status: 'ready', value: { chain: [] }, revision: 2, writable: false },
    { status: 'ready', value: { chain: [{ provider: 'x', model: 'y', reasoningEffort: '', label: '' }] }, revision: 3, writable: true },
  ]
  for (const state of cases) {
    const view = fakeContext({ withForms: true, snapshot: state })
    plugin.apply(view)
    const entry = view.slots.registrations.find((candidate) => candidate.spec.name === 'settings.section')
    const output = render(fakeReact.createElement(entry.component, entry.spec.inject()))
    assert.ok(textOf(output).length > 0, `status ${state.status} must render visible text`)
    for (const dispose of view.effects) dispose()
  }

  // Degraded deployment (no config form service): the page must still register
  // so the user sees the explanatory message instead of a missing nav entry.
  const bare = fakeContext({ withForms: false })
  plugin.apply(bare)
  const bareSections = bare.slots.registrations.filter((entry) => entry.spec.name === 'settings.section')
  assert.equal(bareSections.length, 1, 'the page must register even without configForms')
  const bareProps = bareSections[0].spec.inject()
  assert.equal(bareProps.settingsScope, undefined)
  assert.equal(bareProps.settingsUnavailable, true, 'a host without configForms must not look like it is still loading')
  const bareText = textOf(render(fakeReact.createElement(bareSections[0].component, bareProps))).join(' ')
  assert.ok(bareText.length > 0, 'the degraded page must still render an explanation')
  for (const dispose of bare.effects) dispose()

  // Unload must not leave registrations behind.
  for (const dispose of ctx.effects) dispose()
  assert.equal(ctx.slots.registrations.length, 0, 'all slot registrations must be disposed')

  console.log('PASS: client bundle registers the settings section, icon, locale and survives a missing configForms service')
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
