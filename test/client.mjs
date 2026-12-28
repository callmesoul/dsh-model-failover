/**
 * Functional regression tests for the browser bundle and its settings slot.
 * They run the loader factory against fake Cordis services and a small hook
 * harness so form edits, external-store notifications, and disposers can be
 * exercised without adding a test dependency. They do not verify browser UI.
 */

import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const CLIENT_URL = new URL('../lib/client.js', import.meta.url)
const PACKAGE_URL = new URL('../package.json', import.meta.url)
const NS = 'settings.modelFailover'
const SELECTED = { provider: 'live-provider', model: 'live-model' }
const LEGACY = {
  provider: 'Legacy Provider',
  model: 'past-model:free',
  reasoningEffort: 'experimental',
  label: 'Saved legacy route',
}
const ready = (chain, revision = 1, writable = true) => ({
  status: 'ready', value: { chain }, revision, writable,
})
const catalog = (groups, failures = []) => ({ status: 'ready', value: { groups, failures }, error: null })

let currentFrame
function useSlot(initialize) {
  assert.ok(currentFrame, 'hooks must run in a component')
  const index = currentFrame.cursor++
  if (!(index in currentFrame.slots)) currentFrame.slots[index] = initialize(currentFrame)
  return currentFrame.slots[index]
}

function changed(previous, next) {
  return !previous || !next || previous.length !== next.length
    || next.some((value, index) => !Object.is(value, previous[index]))
}

const fakeReact = {
  Fragment: Symbol('Fragment'),
  createElement(type, props, ...children) { return { type, props: props || {}, children: children.flat(Infinity) } },
  useState(initial) {
    const slot = useSlot(({ redraw }) => {
      const state = { value: typeof initial === 'function' ? initial() : initial }
      state.set = (update) => {
        const next = typeof update === 'function' ? update(state.value) : update
        if (!Object.is(next, state.value)) { state.value = next; redraw() }
      }
      return state
    })
    return [slot.value, slot.set]
  },
  useRef(initial) { return useSlot(() => ({ current: initial })) },
  useId() { return useSlot(({ path, cursor }) => `test-${path}-${cursor}`) },
  useMemo(factory, deps) {
    const slot = useSlot(() => ({}))
    if (changed(slot.deps, deps)) { slot.deps = deps; slot.value = factory() }
    return slot.value
  },
  useCallback(callback, deps) { return fakeReact.useMemo(() => callback, deps) },
  useEffect(effect, deps) {
    const slot = useSlot(() => ({}))
    if (!changed(slot.deps, deps)) return
    slot.deps = deps
    currentFrame.effects.push(() => { slot.cleanup?.(); slot.cleanup = effect() })
  },
  useSyncExternalStore(subscribe, getSnapshot) {
    const { redraw } = currentFrame
    fakeReact.useEffect(() => subscribe(redraw), [subscribe])
    return getSnapshot()
  },
}

function mount(component, props) {
  const instances = new Map()
  let dirty = true
  let tree
  const redraw = () => { dirty = true }
  const dispose = (frame) => frame.slots.forEach((slot) => slot.cleanup?.())
  function render(node, path, visited, effects) {
    if (node == null || typeof node === 'boolean') return null
    if (typeof node !== 'object') return String(node)
    const { type, props, children } = node
    if (typeof type === 'function') {
      let frame = instances.get(path)
      if (frame?.type !== type) {
        if (frame) dispose(frame)
        frame = { type, path, redraw, slots: [] }
        instances.set(path, frame)
      }
      visited.add(path)
      Object.assign(frame, { cursor: 0, effects })
      currentFrame = frame
      let output
      try { output = type({ ...props, children }) } finally { currentFrame = undefined }
      return render(output, `${path}/component`, visited, effects)
    }
    return { tag: type, props, children: children.map((child, index) => render(child, `${path}/${child?.props?.key ?? index}`, visited, effects)) }
  }
  return {
    get tree() {
      for (let pass = 0; dirty; pass++) {
        assert.ok(pass < 25, 'hook updates did not settle')
        dirty = false
        const visited = new Set()
        const effects = []
        tree = render(fakeReact.createElement(component, props), 'root', visited, effects)
        for (const [path, frame] of instances) {
          if (!visited.has(path)) { dispose(frame); instances.delete(path) }
        }
        effects.forEach((effect) => effect())
      }
      return tree
    },
    unmount() { instances.forEach(dispose); instances.clear() },
  }
}

function all(node, predicate) {
  if (!node || typeof node !== 'object') return []
  return [...(predicate(node) ? [node] : []), ...node.children.flatMap((child) => all(child, predicate))]
}
const text = (node) => !node ? '' : typeof node === 'string' ? node : node.children.map(text).filter(Boolean).join(' ')
const tags = (node, tag) => all(node, (entry) => entry.tag === tag)
const byClass = (node, name) => all(node, (entry) => String(entry.props.className || '').split(/\s+/).includes(name))
const options = (node) => tags(node, 'option').map((option) => option.props.value)
const routeOption = (route) => JSON.stringify([route.provider, route.model])
const pickerOptions = (node) => all(node, (entry) => entry.props.role === 'option')
const openPicker = (node) => click(node, 'Conversation models')

function one(items, label) {
  assert.equal(items.length, 1, `expected exactly one ${label}`)
  return items[0]
}
function button(node, label) {
  return one(tags(node, 'button').filter((entry) => {
    const name = entry.props['aria-label'] || entry.props.title || text(entry)
    return name === label || name.startsWith(`${label}: `)
  }), `button ${label}`)
}
function control(node, tag, name) {
  const labels = tags(node, 'label')
  return one(tags(node, tag).filter((entry) => entry.props['aria-label'] === name || labels.some((label) => {
    const associated = (entry.props.id && label.props.htmlFor === entry.props.id) || tags(label, tag).includes(entry)
    return associated && text(label).startsWith(name)
  })), `${tag} labelled ${name}`)
}
function click(node, label) {
  const entry = button(node, label)
  assert.equal(Boolean(entry.props.disabled), false, `${label} must be enabled`)
  return entry.props.onClick()
}
function change(entry, value) {
  assert.equal(Boolean(entry.props.disabled), false, 'the field must be editable')
  entry.props.onChange({ target: { value }, currentTarget: { value } })
}

function observable(initial) {
  const listeners = new Set()
  let value = initial
  return {
    get listeners() { return listeners.size },
    getSnapshot: () => value,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener) },
    publish(next) { value = next; listeners.forEach((listener) => listener()) },
  }
}

function fakeDirectories(initial) {
  const catalogState = observable(initial)
  const calls = { read: 0, refresh: 0, picker: [] }
  return {
    calls, catalogState,
    readCatalog: async () => { calls.read++; return catalogState.getSnapshot().value },
    refreshCatalog: async () => { calls.refresh++; return catalogState.getSnapshot().value },
    pickerGroups(groups) {
      calls.picker.push(groups)
      return groups.filter(({ id }) => id !== 'unpickable')
    },
  }
}

function fakeContext({ snapshot = ready([LEGACY]), directories, withForms = true, set, mutate } = {}) {
  const namespaces = new Map()
  const registrations = []
  const disposers = []
  const writes = []
  const form = observable(snapshot)
  form.set = async (key, value) => {
    writes.push({ key, value })
    if (set) return set(key, value, form)
    form.publish(ready(value, form.getSnapshot().revision + 1))
    return true
  }
  if (mutate) form.mutate = mutate
  const forms = {
    get: () => form,
    whileServed(names, callback) { return callback(new Set([names[0]])) },
  }
  let watchDirectories
  let disposeDirectories
  function activate(service) {
    disposeDirectories?.()
    disposeDirectories = undefined
    if (service && watchDirectories) watchDirectories({
      modelDirectories: service,
      effect(run) { disposeDirectories = run() },
    })
  }
  return {
    namespaces, registrations, form, writes, activate,
    get(name) {
      if (name === 'remote') assert.fail('the page must not use a private remote catalog client')
      if (name === 'configForms') return withForms ? forms : undefined
    },
    inject(keys, callback) {
      assert.deepEqual(keys, ['modelDirectories'], 'the shared catalog must be optional and reactive')
      watchDirectories = callback
      activate(directories)
      const cleanup = () => { activate(null); watchDirectories = undefined }
      disposers.push(cleanup)
      return cleanup
    },
    locale: {
      register(name, faces) { namespaces.set(name, faces); return () => namespaces.delete(name) },
      bind: (name) => (key) => {
        const value = namespaces.get(name)?.en?.[key]
        assert.equal(typeof value, 'string', `missing English translation: ${key}`)
        return value
      },
    },
    slots: {
      inject: (_name, callback) => callback(),
      register(spec, component) {
        assert.ok(!registrations.some((entry) => entry.spec.name === spec.name && entry.spec.id === spec.id), 'duplicate slot registration')
        const entry = { spec, component }
        registrations.push(entry)
        return () => {
          const index = registrations.indexOf(entry)
          if (index !== -1) registrations.splice(index, 1)
        }
      },
    },
    effect(run) {
      const dispose = run()
      if (typeof dispose === 'function') disposers.push(dispose)
      return dispose
    },
    dispose() { disposers.reverse().forEach((dispose) => dispose()); disposers.length = 0 },
  }
}

function entry(ctx, name = 'settings.section') {
  return one(ctx.registrations.filter((candidate) => candidate.spec.name === name), `slot entry ${name}`)
}
function page(ctx) {
  const { component, spec } = entry(ctx)
  return mount(component, spec.inject())
}
function installFakeDocument() {
  const styles = new Set()
  globalThis.document = {
    head: { append: (tag) => styles.add(tag) },
    createElement: () => {
      const tag = { dataset: {}, remove: () => styles.delete(tag) }
      return tag
    },
  }
  return styles
}

async function testSaveStates(plugin) {
  // An invalid entry elsewhere must not be silently dropped during a write.
  const invalid = fakeContext({ snapshot: ready([{ provider: '', model: 'incomplete' }, SELECTED]) })
  plugin.apply(invalid)
  const incomplete = page(invalid)
  click(byClass(incomplete.tree, 'mf-row')[0], 'Move down')
  await click(incomplete.tree, 'Save')
  assert.deepEqual(invalid.writes, [])
  assert.match(text(one(all(incomplete.tree, (node) => node.props.role === 'alert'), 'validation alert')), /provider and model/i)
  incomplete.unmount()
  invalid.dispose()

  let rejectWrite
  const ctx = fakeContext({
    snapshot: ready([LEGACY, SELECTED]),
    set: () => new Promise((_resolve, reject) => { rejectWrite = reject }),
  })
  plugin.apply(ctx)
  const view = page(ctx)
  const rows = () => byClass(view.tree, 'mf-row')
  click(rows()[1], 'Move up')
  assert.match(text(rows()[0]), /live-model/)
  const saving = click(view.tree, 'Save')
  assert.equal(Boolean(button(view.tree, 'Saving…').props.disabled), true, 'a write in flight cannot be submitted again')
  assert.deepEqual(ctx.writes, [{ key: 'chain', value: [SELECTED, LEGACY] }])
  rejectWrite(new Error('write rejected'))
  await saving
  assert.match(text(one(all(view.tree, (node) => node.props.role === 'alert'), 'save alert')), /save failed.*write rejected/i)
  assert.match(text(rows()[0]), /live-model/, 'failed save preserves the local order')

  // A new remote form revision locks the local draft until it is discarded.
  const replacement = { provider: 'external-provider', model: 'external-model' }
  ctx.form.publish(ready([replacement], 2))
  assert.match(text(one(all(view.tree, (node) => node.props.role === 'alert'), 'conflict alert')), /configuration changed elsewhere/i)
  assert.equal(Boolean(button(view.tree, 'Save').props.disabled), true)
  click(view.tree, 'Discard changes')
  assert.match(text(one(rows(), 'new remote row')), /external-model/)
  assert.equal(ctx.writes.length, 1, 'handling a conflict cannot issue another write')
  view.unmount()
  ctx.dispose()

  const mutations = []
  const fenced = fakeContext({
    snapshot: ready([LEGACY, SELECTED], 17),
    mutate: async (patch, revision) => { mutations.push({ patch, revision }); return false },
  })
  plugin.apply(fenced)
  const rejected = page(fenced)
  click(byClass(rejected.tree, 'mf-row')[0], 'Remove')
  await click(rejected.tree, 'Save')
  assert.deepEqual(fenced.writes, [], 'do not fall back to an unfenced write when revisioned mutation is supported')
  assert.deepEqual(mutations, [{ patch: [{ op: 'set', path: ['chain'], value: [SELECTED] }], revision: 17 }])
  assert.match(text(one(all(rejected.tree, (node) => node.props.role === 'alert'), 'rejected save alert')), /did not accept the save/i)
  assert.equal(byClass(rejected.tree, 'mf-row').length, 1, 'the rejected write preserves the draft')
  rejected.unmount()
  fenced.dispose()
}

async function main() {
  let definition
  new Function('window', await readFile(CLIENT_URL, 'utf8'))({ __ModuleLoader__: { load: (value) => { definition = value } } })
  assert.ok(definition, 'bundle must register with the browser loader')
  const manifest = JSON.parse(await readFile(PACKAGE_URL, 'utf8'))
  assert.equal(definition.id, manifest.name)
  assert.deepEqual(manifest.dsh.client.inject, ['@deepseek-ai/dsh-client-ui-settings'], 'the catalog must not make the client manifest depend on the remote bridge')
  const plugin = definition.factory((specifier) => {
    assert.equal(specifier, 'react', 'the factory must stay a plain React client')
    return fakeReact
  })
  assert.deepEqual(plugin.inject, ['slots', 'locale'], 'settings must load even when the catalog service does not')
  const styles = installFakeDocument()

  const groups = [
    { id: SELECTED.provider, name: 'Live provider', models: [
      { id: SELECTED.model, name: 'Live model' },
      { id: 'thinking-model', name: 'Thinking model', reasoning: { efforts: [{ id: 'intense', name: 'Intense' }] } },
    ] },
    { id: 'unpickable', name: 'Hidden provider', models: [{ id: 'hidden-model' }] },
  ]
  const directories = fakeDirectories({ status: 'loading', value: null, error: null })
  const ctx = fakeContext()
  plugin.apply(ctx)
  const sheet = [...styles].map((tag) => tag.textContent || '').join('')
  assert.match(sheet, /\.mf-popover-list\s*\{[^}]*max-height:[^}]*overflow-y:\s*auto/,
    'the model dropdown must scroll inside a bounded list')
  const { spec } = entry(ctx)
  assert.deepEqual([spec.id, spec.order, spec.locale], ['model-failover', 25, NS])
  assert.equal(typeof spec.label(), 'string')
  assert.equal(typeof ctx.namespaces.get(NS).zh.nav, 'string')
  const glyph = mount(entry(ctx, 'settings.section.icon').component, { size: 16, active: true })
  assert.equal(glyph.tree.tag, 'svg')
  glyph.unmount()
  const view = page(ctx)
  assert.equal(byClass(view.tree, 'mf-row').length, 1)
  assert.equal(byClass(view.tree, 'mf-editor').length, 0, 'the chain must start collapsed')
  assert.equal(tags(view.tree, 'select').length + tags(view.tree, 'input').length, 0)
  assert.ok(text(view.tree).includes(LEGACY.label))
  assert.ok(text(view.tree).includes(LEGACY.model))
  assert.equal(Boolean(button(view.tree, 'Save').props.disabled), true, 'a clean chain cannot be saved')
  click(view.tree, 'Add model')
  assert.deepEqual(tags(view.tree, 'optgroup'), [], 'a missing directory must never offer static model lists')
  assert.equal(byClass(view.tree, 'mf-editor').length, 1)
  assert.equal(control(view.tree, 'input', 'Provider ID').props.value, '')
  click(view.tree, 'Cancel')
  assert.equal(ctx.writes.length, 0)

  // A service that arrives after initial apply must become usable without a
  // remount. Publisher updates must reach an already-mounted editor.
  const live = view
  click(live.tree, 'Add model')
  assert.equal(control(live.tree, 'input', 'Provider ID').props.value, '', 'manual entry is available when no catalog service exists')
  ctx.activate(directories)
  assert.equal(directories.catalogState.listeners, 1)
  assert.ok(directories.calls.read > 0, 'the settings must request the shared catalog')
  assert.deepEqual(pickerOptions(live.tree), [], 'a loading catalog must not offer static model lists')
  assert.equal(tags(live.tree, 'label').filter((label) => text(label).startsWith('Provider ID')).length, 0,
    'loading the catalog must not flash a provider input')
  assert.match(text(live.tree), /syncing conversation models/i)
  directories.catalogState.publish(catalog(groups, [{ provider: 'offline-provider', error: 'offline' }]))
  click(live.tree, 'Enter IDs manually')
  change(control(live.tree, 'input', 'Provider ID'), 'typed-provider')
  change(control(live.tree, 'input', 'Model ID'), 'typed-model')
  directories.catalogState.publish(catalog(groups, [{ provider: 'offline-provider', error: 'offline' }]))
  assert.equal(control(live.tree, 'input', 'Provider ID').props.value, 'typed-provider',
    'a late catalog update must not replace IDs the user began entering')
  assert.equal(control(live.tree, 'input', 'Model ID').props.value, 'typed-model')
  click(live.tree, 'Choose from catalog')
  assert.equal(tags(live.tree, 'label').filter((label) => text(label).startsWith('Search models')).length, 0,
    'search belongs inside the model dropdown, not as a separate field')
  openPicker(live.tree)
  assert.deepEqual(pickerOptions(live.tree).map((node) => node.props['aria-label']), [
    'Live provider / Live model',
    'Live provider / Thinking model',
  ])
  assert.match(text(live.tree), /some providers.*could not be loaded/i)
  assert.equal(Boolean(button(live.tree, 'Retry').props.disabled), false, 'partial failures can be retried')
  assert.ok(directories.calls.picker.includes(groups), 'use the service projection, not raw catalog groups')
  const search = () => control(live.tree, 'input', 'Search models or providers')
  assert.equal(search().props.value, '')
  change(search(), 'thinking')
  assert.deepEqual(pickerOptions(live.tree).map((node) => node.props['aria-label']), ['Live provider / Thinking model'])
  change(search(), '')
  click(live.tree, 'Live provider / Thinking model')
  assert.deepEqual(options(control(live.tree, 'select', 'Reasoning effort')).filter(Boolean), ['intense'])
  openPicker(live.tree)
  click(live.tree, 'Live provider / Live model')
  assert.equal(tags(live.tree, 'select').length, 0, 'do not invent reasoning settings when the model has no effort metadata')
  click(live.tree, 'Done')
  assert.equal(byClass(live.tree, 'mf-editor').length, 0)
  assert.equal(byClass(live.tree, 'mf-row').length, 2)
  assert.equal(ctx.writes.length, 0, 'Done stages but does not persist')

  // The exact saved identifiers are editable even when the catalog omits them.
  const first = byClass(live.tree, 'mf-row')[0]
  assert.match(text(first), /not in the conversation model list/i)
  click(first, 'Edit')
  click(live.tree, 'Enter IDs manually')
  let editor = one(byClass(live.tree, 'mf-editor'), 'active editor')
  let provider = control(editor, 'input', 'Provider ID')
  let manualModel = control(editor, 'input', 'Model ID')
  assert.deepEqual([provider.props.value, manualModel.props.value], [LEGACY.provider, LEGACY.model])
  assert.equal(control(editor, 'input', 'Reasoning effort').props.value, LEGACY.reasoningEffort)
  assert.equal(Boolean(button(live.tree, 'Save').props.disabled), true, 'finish or cancel the open editor before saving')
  change(manualModel, '   ')
  editor = one(byClass(live.tree, 'mf-editor'), 'active editor')
  const done = button(editor, 'Done')
  if (!done.props.disabled) {
    click(editor, 'Done')
    assert.ok(all(live.tree, (node) => node.props.role === 'alert').length, 'invalid IDs need feedback')
  }
  assert.equal(byClass(live.tree, 'mf-editor').length, 1, 'invalid IDs cannot be staged')
  assert.equal(ctx.writes.length, 0, 'invalid IDs cannot be persisted')
  click(one(byClass(live.tree, 'mf-editor'), 'active editor'), 'Cancel')
  assert.ok(text(byClass(live.tree, 'mf-row')[0]).includes(LEGACY.model), 'Cancel restores the staged row')
  await click(live.tree, 'Save')
  assert.deepEqual(ctx.writes, [{ key: 'chain', value: [LEGACY, SELECTED] }])
  assert.ok(all(live.tree, (node) => node.props.role === 'status').some((node) => text(node).includes('Saved')))

  click(byClass(live.tree, 'mf-row')[1], 'Edit')
  click(live.tree, 'Enter IDs manually')
  editor = one(byClass(live.tree, 'mf-editor'), 'active editor')
  provider = control(editor, 'input', 'Provider ID')
  manualModel = control(editor, 'input', 'Model ID')
  assert.deepEqual([provider.props.value, manualModel.props.value], [SELECTED.provider, SELECTED.model])
  change(manualModel, 'different-model')
  click(live.tree, 'Done')
  click(live.tree, 'Discard changes')
  assert.ok(!text(live.tree).includes('different-model'))
  assert.equal(ctx.writes.length, 1, 'discard must not write')

  click(live.tree, 'Add model')
  directories.catalogState.publish({ status: 'error', value: null, error: new Error('catalog offline') })
  assert.deepEqual(pickerOptions(live.tree), [], 'failure must not introduce curated fallback models')
  assert.match(text(live.tree), /could not sync conversation models/i)
  await click(live.tree, 'Retry')
  assert.equal(directories.calls.refresh, 1, 'retry must refresh through the shared catalog')
  assert.equal(Boolean(control(live.tree, 'input', 'Model ID').props.disabled), false, 'manual entry remains available during failures')
  directories.catalogState.publish(catalog([], [{ id: 'offline-provider', name: 'Offline', message: 'offline' }]))
  assert.match(text(live.tree), /could not sync conversation models/i, 'provider discovery failures are not a successful empty catalog')
  directories.catalogState.publish(catalog([]))
  assert.match(text(live.tree), /no conversation models are available/i)
  directories.catalogState.publish(catalog(groups))
  openPicker(live.tree)
  assert.deepEqual(pickerOptions(live.tree).map((entry) => entry.props['aria-label']), [
    'Live provider / Live model · Already added',
    'Live provider / Thinking model',
  ], 'a refreshed catalog recovers in-place and marks already-selected routes')
  assert.equal(Boolean(pickerOptions(live.tree)[0].props.disabled), true, 'already-selected models cannot be picked again')
  assert.equal(Boolean(pickerOptions(live.tree)[1].props.disabled), false)
  click(live.tree, 'Live provider / Thinking model')
  click(live.tree, 'Done')
  directories.catalogState.publish(catalog([
    { ...groups[0], models: Array.from({ length: 13 }, (_, i) => ({ id: `model-${i}`, name: `Model ${i}` })) },
    { id: 'another-provider', name: 'Another provider', models: [{ id: 'model-12', name: 'Model 12' }] },
  ]))
  click(live.tree, 'Add model')
  openPicker(live.tree)
  change(control(live.tree, 'input', 'Search models or providers'), 'Model 12')
  assert.deepEqual(pickerOptions(live.tree).map((entry) => entry.props['aria-label']), [
    'Live provider / Model 12',
    'Another provider / Model 12',
  ], 'dropdown search preserves distinct provider routes')
  click(live.tree, 'Cancel')
  directories.catalogState.publish(catalog(groups))
  click(byClass(live.tree, 'mf-row')[1], 'Edit')
  openPicker(live.tree)
  assert.equal(Boolean(pickerOptions(live.tree).find((entry) => entry.props['aria-label'] === 'Live provider / Live model').props.disabled),
    false, 'editing a row may keep its own route')
  assert.equal(Boolean(pickerOptions(live.tree).find((entry) => entry.props['aria-label'].startsWith('Live provider / Thinking model')).props.disabled),
    true, 'other rows in the chain remain unavailable')
  click(live.tree, 'Cancel')
  ctx.activate(null)
  assert.deepEqual(pickerOptions(live.tree), [], 'service detachment must not leave its picker active')
  assert.equal(directories.catalogState.listeners, 0, 'service detachment unsubscribes from the shared catalog')
  live.unmount()
  assert.equal(ctx.form.listeners, 0, 'unmount unsubscribes from the settings form')
  ctx.dispose()
  assert.equal(ctx.registrations.length, 0, 'unload cleans up slots')
  assert.equal(ctx.namespaces.size, 0, 'unload cleans up locales')

  for (const test of [
    { context: { withForms: false }, message: /does not support editing failover settings/i },
    { context: { snapshot: { status: 'loading', writable: false } }, message: /reading configuration/i },
    { context: { snapshot: { status: 'unavailable', writable: false } }, message: /does not support editing failover settings/i },
    { context: { snapshot: ready([], 1, false) }, message: /read.only/i },
    { context: { snapshot: ready([]) }, message: /no fallback models yet/i },
  ]) {
    const state = fakeContext(test.context)
    plugin.apply(state)
    const degraded = page(state)
    assert.match(text(degraded.tree), test.message)
    degraded.unmount()
    state.dispose()
  }

  await testSaveStates(plugin)
  assert.equal(styles.size, 0, 'unload removes the style element')
  console.log('PASS: client settings use the shared catalog and preserve manual routes through editing and save')
}

main().catch((error) => { console.error(error); process.exitCode = 1 })
