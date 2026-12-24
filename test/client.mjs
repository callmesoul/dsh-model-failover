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
const PACKAGE_PATH = join(here, '..', 'package.json')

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
  const manifest = JSON.parse(await readFile(PACKAGE_PATH, 'utf8'))
  assert.ok(
    manifest.dsh?.client?.inject?.includes('@deepseek-ai/dsh-api-remotes'),
    'the plugin must declare the remote bridge dependency so remote.session.modelCatalog is available',
  )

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

  // The provider/model/effort fields must render as dropdowns (with a custom
  // escape hatch), not free-text inputs, even when the catalog has no data.
  function nodesWithTag(tree, tag) {
    if (tree === null || tree === undefined || typeof tree === 'string') return []
    if (Array.isArray(tree)) return tree.flatMap((entry) => nodesWithTag(entry, tag))
    const own = tree.tag === tag ? [tree] : []
    return [...own, ...tree.children.flatMap((entry) => nodesWithTag(entry, tag))]
  }
  const selects = nodesWithTag(page, 'select')
  assert.ok(selects.length >= 3, 'provider, model and effort must each render a <select> dropdown')
  assert.ok(text.includes(injected.t('custom')), 'each dropdown must offer the custom-entry escape hatch')
  const customOptions = selects.flatMap((node) => node.children).filter(
    (child) => child && child.props?.value === '__custom__',
  )
  assert.ok(customOptions.length >= 3, 'every dropdown must include a "Custom…" option')

  // Token Harbor is a profile-defined provider, so the Host catalog does not
  // return it. It must still appear in the provider dropdown and its models
  // must be selectable — both from the built-in fallback and when an existing
  // chain row stores the display name rather than the provider id.
  const allOptions = selects.flatMap((node) => node.children).filter((child) => child && child.props?.value)
  const optionValues = allOptions.map((child) => child.props.value)
  assert.ok(optionValues.includes('token-harbor'), 'Token Harbor provider must be offered even without a catalog entry')
  assert.ok(optionValues.includes('token-harbor-2'), 'the second Token Harbor account must also be offered')
  assert.ok(text.includes('Token Harbor'), 'Token Harbor must be visible by name in the provider dropdown')

  // The built-in Codex list must stay complete even when the Host catalog
  // hides models (e.g. gpt-6.2-sol is in `disabledModels`). mergeGroups unions
  // fallback models into a catalog group instead of dropping the whole group.
  for (const model of [
    'gpt-6.2-sol', 'gpt-6.2-astra', 'gpt-6.1-terra', 'gpt-6.1-sol',
    'gpt-6-astra', 'gpt-6-sol', 'gpt-6-luna', 'gpt-5.6-sol',
    'gpt-5.6-terra', 'gpt-5.6-luna',
  ]) {
    assert.ok(optionValues.includes(model), `Codex model "${model}" must be offered in the dropdown`)
  }
  assert.ok(optionValues.includes('ultra'), 'Codex models must offer the ultra reasoning effort')
  assert.ok(optionValues.includes('xhigh'), 'Codex models must offer the xhigh reasoning effort')

  // Model options are scoped to the selected provider, so check them on rows
  // that actually select Token Harbor — both by provider id and by the display
  // name that existing failover chains store.
  for (const provider of ['token-harbor', 'Token Harbor']) {
    const thState = {
      status: 'ready',
      value: { chain: [{ provider, model: 'deepseek-v4.1-flash:free' }] },
      revision: 7,
      writable: true,
    }
    const thCtx = fakeContext({ withForms: true, snapshot: thState })
    plugin.apply(thCtx)
    const thEntry = thCtx.slots.registrations.find((candidate) => candidate.spec.name === 'settings.section')
    const thPage = render(fakeReact.createElement(thEntry.component, thEntry.spec.inject()))
    const thSelects = nodesWithTag(thPage, 'select')
    const thOptionValues = thSelects.flatMap((node) => node.children)
      .filter((child) => child && child.props?.value)
      .map((child) => child.props.value)
    assert.ok(
      thOptionValues.includes('deepseek-v4.1-flash:free'),
      `Token Harbor models must resolve when the row uses provider "${provider}"`,
    )
    assert.ok(
      thOptionValues.includes('mimo-v2.6-flash:free'),
      `all Token Harbor models must resolve when the row uses "${provider}"`,
    )
    for (const dispose of thCtx.effects) dispose()
  }

  // QuWork is a plugin-defined provider (id `qurwork`, note the spelling).
  // It must be offered in the provider dropdown with all 12 of its models,
  // and its adjustable reasoning families must expose off/low/high/max.
  assert.ok(optionValues.includes('qurwork'), 'QuWork provider must be offered even without a catalog entry')
  assert.ok(text.includes('QuWork'), 'QuWork must be visible by name in the provider dropdown')
  const qwState = {
    status: 'ready',
    value: { chain: [{ provider: 'qurwork', model: 'deepseek-flash', reasoningEffort: 'off' }] },
    revision: 9,
    writable: true,
  }
  const qwCtx = fakeContext({ withForms: true, snapshot: qwState })
  plugin.apply(qwCtx)
  const qwEntry = qwCtx.slots.registrations.find((candidate) => candidate.spec.name === 'settings.section')
  const qwPage = render(fakeReact.createElement(qwEntry.component, qwEntry.spec.inject()))
  const qwSelects = nodesWithTag(qwPage, 'select')
  const qwOptionValues = qwSelects.flatMap((node) => node.children)
    .filter((child) => child && child.props?.value)
    .map((child) => child.props.value)
  for (const model of [
    'deepseek-flash', 'deepseek-v4-pro', 'deepseek-v4-flash', 'glm-5.3-flash', 'glm-5.2',
    'kimi-k2.7-code', 'kimi-k3', 'qwen3.8-max', 'qwen3.8-flash', 'qwen3.7-plus',
    'MiniMax-M2.5', 'Doubao-Seed-2.0-Code',
  ]) {
    assert.ok(qwOptionValues.includes(model), `QuWork model "${model}" must be offered in the dropdown`)
  }
  assert.ok(qwOptionValues.includes('off'), 'QuWork adjustable families must offer reasoning effort off')
  assert.ok(qwOptionValues.includes('max'), 'QuWork adjustable families must offer reasoning effort max')
  for (const dispose of qwCtx.effects) dispose()

  // dsh-qwenwork-connect registers `qwenwork` (CN) and `qwenwork-intl` (global).
  // Its chat-modes-v2 catalog is dynamic and the profile hides most CN models,
  // so both providers and their full model lists must come from the fallback.
  assert.ok(optionValues.includes('qwenwork'), 'QwenWork CN provider must be offered')
  assert.ok(optionValues.includes('qwenwork-intl'), 'QwenWork Global provider must be offered')
  assert.ok(text.includes('QwenWork Global'), 'QwenWork Global must be visible by name')
  const qwenModels = [
    'flash', 'pro', 'qwen4-max', 'qwen3.8-max-preview', 'qwen3.8-flash',
    'minimax-m4', 'step-5', 'glm-5.4', 'ling-3.1-flash', 'deepseek-flash',
    'deepseek-v4-pro', 'glm-5.3', 'glm-5.3-flash', 'kimi-k3.1-pro',
    'minimax-m3.1-flash',
  ]
  for (const provider of ['qwenwork', 'qwenwork-intl', 'QwenWork']) {
    const qwenState = {
      status: 'ready',
      value: { chain: [{ provider, model: 'deepseek-flash' }] },
      revision: 11,
      writable: true,
    }
    const qwenCtx = fakeContext({ withForms: true, snapshot: qwenState })
    plugin.apply(qwenCtx)
    const qwenEntry = qwenCtx.slots.registrations.find((candidate) => candidate.spec.name === 'settings.section')
    const qwenPage = render(fakeReact.createElement(qwenEntry.component, qwenEntry.spec.inject()))
    const values = nodesWithTag(qwenPage, 'select').flatMap((node) => node.children)
      .filter((child) => child && child.props?.value)
      .map((child) => child.props.value)
    for (const model of qwenModels) {
      assert.ok(values.includes(model), `QwenWork model "${model}" must be offered for provider "${provider}"`)
    }
    assert.ok(values.includes('max'), `QwenWork efforts must include max for provider "${provider}"`)
    for (const dispose of qwenCtx.effects) dispose()
  }
  // Effort options follow the selected model: qwen3.8-flash maps its thinking
  // levels to low/medium/xhigh rather than the low/high/max used above.
  const qwenEffortState = {
    status: 'ready',
    value: { chain: [{ provider: 'qwenwork', model: 'qwen3.8-flash' }] },
    revision: 12,
    writable: true,
  }
  const qwenEffortCtx = fakeContext({ withForms: true, snapshot: qwenEffortState })
  plugin.apply(qwenEffortCtx)
  const qwenEffortEntry = qwenEffortCtx.slots.registrations.find((candidate) => candidate.spec.name === 'settings.section')
  const qwenEffortPage = render(fakeReact.createElement(qwenEffortEntry.component, qwenEffortEntry.spec.inject()))
  const effortValues = nodesWithTag(qwenEffortPage, 'select').flatMap((node) => node.children)
    .filter((child) => child && child.props?.value)
    .map((child) => child.props.value)
  assert.ok(effortValues.includes('xhigh'), 'qwen3.8-flash must offer the xhigh effort')
  for (const dispose of qwenEffortCtx.effects) dispose()

  // dsh-connect-workbuddy also registers `workbuddy-global` (international,
  // display name "WorkBuddy Global"). The Host catalog only lists that
  // region's route once it is logged in, so the provider and its full global
  // model roster must come from the built-in fallback.
  assert.ok(optionValues.includes('workbuddy-global'), 'WorkBuddy Global provider must be offered')
  assert.ok(text.includes('WorkBuddy Global'), 'WorkBuddy Global must be visible by name')
  const workbuddyGlobalModels = [
    'fast-model', 'balanced-model', 'primary-model', 'hy4-preview', 'hy3',
    'deepseek-v4.1-flash', 'deepseek-v4.1-flash-sg', 'gpt-6-astra',
    'gpt-6.1-sol', 'gpt-6-sol', 'gpt-6-luna', 'gpt-5.6-sol', 'gpt-5.6-terra',
    'gpt-5.6-luna', 'gpt-5.5', 'gpt-5.4', 'grok-4.7', 'gemini-3.8-flash',
    'glm-5.3-flash', 'glm-5.3', 'glm-5.2', 'minimax-m3.1-flash',
    'kimi-k3.1-pro', 'kimi-k3.1-pro-highspeed', 'kimi-k3', 'max-model',
    'hy4std', 'hy4.1-flash', 'hy4.1-flash-paid', 'kimi-k3.2-flash',
    'kimi-k3.2-flash-paid', 'gpt-6.3-astra', 'gpt-6.2-astra', 'gpt-6.2-sol',
    'gpt-6.1-terra', 'gemini-4-carbon', 'gemini-4-neon', 'gemini-helium',
    'gemini-4-hydrogen', 'gemini-4-argon', 'glm-5.4', 'minimax-m4',
    'qwen4-max', 'step-5',
  ]
  for (const provider of ['workbuddy-global', 'WorkBuddy Global']) {
    const wbState = {
      status: 'ready',
      value: { chain: [{ provider, model: 'deepseek-v4.1-flash' }] },
      revision: 13,
      writable: true,
    }
    const wbCtx = fakeContext({ withForms: true, snapshot: wbState })
    plugin.apply(wbCtx)
    const wbEntry = wbCtx.slots.registrations.find((candidate) => candidate.spec.name === 'settings.section')
    const wbPage = render(fakeReact.createElement(wbEntry.component, wbEntry.spec.inject()))
    const values = nodesWithTag(wbPage, 'select').flatMap((node) => node.children)
      .filter((child) => child && child.props?.value)
      .map((child) => child.props.value)
    for (const model of workbuddyGlobalModels) {
      assert.ok(values.includes(model), `WorkBuddy Global model "${model}" must be offered for provider "${provider}"`)
    }
    for (const dispose of wbCtx.effects) dispose()
  }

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
