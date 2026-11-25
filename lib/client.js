/**
 * @local/dsh-model-failover — Web client
 *
 * A settings page that edits the plugin's ordered model chain. The chain is a
 * `volatile()` config field, so saving here takes effect on the next request
 * without restarting the plugin or the app.
 *
 * Everything below runs in the browser: the bundle only REGISTERS the factory,
 * so all module-body work (locale dictionaries, CSS injection, slot
 * registration) lives inside the factory closure and is performed from `apply`.
 */

window.__ModuleLoader__.load({
  id: '@local/dsh-model-failover',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    /** Client locale namespace for this page. */
    const NS = 'settings.modelFailover'
    /** Slot id — also the settings nav key and the icon key. */
    const SECTION_ID = 'model-failover'
    /**
     * Profile entry id first: that is what the settings service namespaces forms
     * by. The other spellings cover hosts that mount the row as an include row;
     * a `whileServed` subscription only fires for a name it actually sees, so a
     * missing spelling means the page never binds at all.
     */
    const NAMESPACES = [
      'dsh-model-failover',
      'include:dsh-model-failover',
      '@local/dsh-model-failover',
    ]

    const zh = {
      nav: '模型故障转移',
      title: '模型故障转移顺序',
      intro:
        '当某个模型的额度用尽（或鉴权失败）时，按下面的顺序自动切换到下一个模型，并在同一步里继续生成，不需要重发消息。',
      codexHint:
        'openai-codex 会先把 Codex 订阅账号逐个轮换完，再进入下一个模型；其他服务商使用它们自己的账号池。',
      empty: '还没有配置任何模型。添加第一个模型后，故障转移才会生效。',
      order: '顺序',
      provider: '服务商',
      model: '模型',
      effort: '推理强度',
      label: '显示名称',
      labelPlaceholder: '可选，用于日志与列表显示',
      effortDefault: '默认',
      addTitle: '添加模型',
      add: '添加',
      moveUp: '上移',
      moveDown: '下移',
      remove: '删除',
      save: '保存',
      saving: '保存中…',
      discard: '撤销修改',
      dirty: '有未保存的修改',
      saved: '已保存，下一次请求立即生效',
      loading: '正在读取配置…',
      unavailable: '当前部署没有提供这个插件的配置表单，无法在这里编辑。',
      readOnly: '当前配置是只读的，无法保存修改。',
      conflict: '配置已被其他地方修改，请撤销后重新编辑。',
      saveFailed: '保存失败',
      needProvider: '请先选择服务商',
      needModel: '请先选择模型',
      catalogFailed: '模型列表读取失败，请手动填写服务商与模型名称。',
      catalogLoading: '正在读取可用模型…',
      manualProvider: '服务商 ID',
      manualModel: '模型 ID',
      currentOnly: '（当前值不在目录中）',
    }

    const en = {
      nav: 'Model failover',
      title: 'Model failover order',
      intro:
        'When a model runs out of quota (or fails authentication), the next model in this list takes over automatically and the same step keeps generating — no need to resend the message.',
      codexHint:
        'openai-codex rotates through every Codex subscription account first, then moves on to the next model. Other providers use their own account pools.',
      empty: 'No models configured yet. Add the first one to enable failover.',
      order: 'Order',
      provider: 'Provider',
      model: 'Model',
      effort: 'Reasoning effort',
      label: 'Display name',
      labelPlaceholder: 'Optional; shown in logs and this list',
      effortDefault: 'Default',
      addTitle: 'Add a model',
      add: 'Add',
      moveUp: 'Move up',
      moveDown: 'Move down',
      remove: 'Remove',
      save: 'Save',
      saving: 'Saving…',
      discard: 'Discard changes',
      dirty: 'Unsaved changes',
      saved: 'Saved — applies to the next request',
      loading: 'Reading configuration…',
      unavailable: 'This deployment does not expose a configuration form for this plugin, so it cannot be edited here.',
      readOnly: 'The configuration is read-only, so changes cannot be saved.',
      conflict: 'The configuration changed elsewhere. Discard and edit again.',
      saveFailed: 'Save failed',
      needProvider: 'Pick a provider first',
      needModel: 'Pick a model first',
      catalogFailed: 'Could not read the model list. Enter the provider and model ids manually.',
      catalogLoading: 'Reading available models…',
      manualProvider: 'Provider id',
      manualModel: 'Model id',
      currentOnly: '(current value is not in the catalog)',
    }

    /**
     * Styles are scoped to `mf-` classes and only use real `--dsw-alias-*`
     * tokens, so the page follows the host theme in both light and dark mode.
     */
    const STYLE = `
.mf-root { display: flex; flex-direction: column; gap: 12px; container-type: inline-size; }
.mf-header { display: flex; flex-direction: column; gap: 6px; }
.mf-title { margin: 0; color: var(--dsw-alias-label-primary); font-size: 16px; font-weight: 600; line-height: 24px; }
.mf-intro { margin: 0; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 18px; }
.mf-hint { margin: 0; color: var(--dsw-alias-label-tertiary); font-size: 12px; line-height: 18px; }
.mf-list { display: flex; flex-direction: column; gap: 8px; margin: 0; padding: 0; list-style: none; }
.mf-row { border: .5px solid var(--dsw-alias-settings-card-stroke); background: var(--dsw-alias-settings-card-fill); border-radius: var(--dsw-radius-lg); padding: 10px 12px; display: flex; flex-direction: column; gap: 8px; }
.mf-row-head { display: flex; align-items: center; gap: 8px; }
.mf-index { flex: none; min-width: 20px; height: 20px; border-radius: var(--dsw-radius-xs); background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); font-size: 12px; font-weight: 500; display: inline-flex; align-items: center; justify-content: center; }
.mf-row-title { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--dsw-alias-label-primary); font-size: 13px; font-weight: 500; }
.mf-row-tail { margin-left: auto; display: flex; align-items: center; gap: 4px; }
.mf-btn { appearance: none; border: .5px solid transparent; background: transparent; color: var(--dsw-alias-label-secondary); border-radius: var(--dsw-radius-sm); font: inherit; font-size: 12px; line-height: 18px; padding: 3px 7px; cursor: pointer; }
.mf-btn:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.mf-btn:active:not(:disabled) { background: var(--dsw-alias-interactive-bg-active); }
.mf-btn:disabled { opacity: .4; cursor: default; }
.mf-btn-danger:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover-danger); color: var(--dsw-alias-state-error-primary); }
.mf-fields { display: grid; grid-template-columns: minmax(0,1fr) minmax(0,1.3fr); gap: 8px; }
.mf-field { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.mf-field-wide { grid-column: 1 / -1; }
.mf-label { color: var(--dsw-alias-label-tertiary); font-size: 11px; line-height: 16px; }
.mf-input { appearance: none; width: 100%; box-sizing: border-box; border: .5px solid var(--dsw-alias-border-l3); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); border-radius: var(--dsw-radius-sm); font: inherit; font-size: 12px; line-height: 18px; padding: 4px 6px; }
.mf-input:focus { outline: none; border-color: var(--dsw-alias-state-business-primary); box-shadow: 0 0 0 2px var(--dsw-focus-ring-color); }
.mf-input:disabled { opacity: .6; }
.mf-empty { border: .5px dashed var(--dsw-alias-border-l3); border-radius: var(--dsw-radius-lg); color: var(--dsw-alias-label-tertiary); font-size: 12px; line-height: 18px; padding: 16px 12px; text-align: center; }
.mf-add { border: .5px solid var(--dsw-alias-border-l3); border-radius: var(--dsw-radius-lg); padding: 10px 12px; display: flex; flex-direction: column; gap: 8px; }
.mf-add-title { color: var(--dsw-alias-label-secondary); font-size: 12px; font-weight: 500; line-height: 18px; }
.mf-add-row { display: grid; grid-template-columns: minmax(0,1fr) minmax(0,1.3fr) auto; gap: 8px; align-items: end; }
.mf-footer { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.mf-primary { appearance: none; border: none; background: var(--dsw-alias-button-primary-fill); color: var(--dsw-alias-label-primary-foreground); border-radius: var(--dsw-radius-sm); font: inherit; font-size: 12px; font-weight: 500; line-height: 18px; padding: 5px 12px; cursor: pointer; }
.mf-primary:hover:not(:disabled) { background: var(--dsw-alias-button-primary-hover); }
.mf-primary:disabled { opacity: .5; cursor: default; }
.mf-status { font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary); }
.mf-status-error { color: var(--dsw-alias-state-error-primary); }
.mf-status-ok { color: var(--dsw-alias-state-success-primary); }
@container (width <= 420px) { .mf-fields { grid-template-columns: minmax(0,1fr); } .mf-add-row { grid-template-columns: minmax(0,1fr); } }
`

    /**
     * Stand-in while the settings mirror has not answered yet. `loading` is the
     * honest status: the page registers immediately so the nav entry exists, and
     * the scope arrives with the first `settings.describe` view.
     */
    const EMPTY_FORM = {
      subscribe() { return () => {} },
      getSnapshot() { return { status: 'loading', value: undefined, base: undefined, user: undefined, revision: undefined, writable: false } },
    }

    /**
     * Stand-in for a deployment that has no `configForms` service at all. Staying
     * on `loading` there would spin "reading configuration…" forever, so this
     * reports `unavailable` and the page explains why it cannot be edited.
     */
    const UNAVAILABLE_FORM = {
      subscribe() { return () => {} },
      getSnapshot() { return { status: 'unavailable', value: undefined, base: undefined, user: undefined, revision: undefined, writable: false } },
    }

    function useStore(store) {
      return React.useSyncExternalStore(
        store.subscribe.bind(store),
        store.getSnapshot.bind(store),
        store.getSnapshot.bind(store),
      )
    }

    /**
     * Model catalog: provider → models, read from the Host once and reused while
     * the page stays mounted.
     * @param {() => Promise<Array<object>>} load
     */
    function createCatalog(load) {
      let state = { status: 'idle', groups: [], error: null }
      let pending
      const listeners = new Set()
      const emit = () => {
        for (const listener of listeners) {
          try { listener() } catch {}
        }
      }
      return {
        subscribe(listener) {
          listeners.add(listener)
          return () => { listeners.delete(listener) }
        },
        getSnapshot() { return state },
        /** Load once; concurrent callers share the same promise. */
        ensure() {
          if (pending) return pending
          if (state.status === 'ready') return Promise.resolve(state.groups)
          state = { status: 'loading', groups: state.groups, error: null }
          emit()
          pending = (async () => {
            try {
              const groups = await load()
              state = { status: 'ready', groups: Array.isArray(groups) ? groups : [], error: null }
              return state.groups
            } catch (error) {
              state = { status: 'error', groups: [], error: error?.message || String(error) }
              return []
            } finally {
              pending = undefined
              emit()
            }
          })()
          return pending
        },
      }
    }

    function modelsOf(groups, provider) {
      const group = groups.find((candidate) => candidate && candidate.id === provider)
      return group && Array.isArray(group.models) ? group.models : []
    }

    function effortsOf(groups, provider, model) {
      const entry = modelsOf(groups, provider).find((candidate) => candidate && candidate.id === model)
      const efforts = entry && entry.reasoning ? entry.reasoning.efforts : undefined
      return Array.isArray(efforts) ? efforts : []
    }

    function cleanRow(row) {
      const next = { provider: String(row.provider || '').trim(), model: String(row.model || '').trim() }
      const effort = String(row.reasoningEffort || '').trim()
      const label = String(row.label || '').trim()
      if (effort) next.reasoningEffort = effort
      if (label) next.label = label
      return next
    }

    function initialDraft(snapshot) {
      const chain = snapshot && snapshot.value ? snapshot.value.chain : undefined
      return (Array.isArray(chain) ? chain : []).map((row) => ({
        provider: String(row?.provider || ''),
        model: String(row?.model || ''),
        reasoningEffort: String(row?.reasoningEffort || ''),
        label: String(row?.label || ''),
      }))
    }

    function sameChain(a, b) {
      if (a.length !== b.length) return false
      return a.every((row, index) => {
        const other = b[index]
        return row.provider === other.provider && row.model === other.model
          && row.reasoningEffort === other.reasoningEffort && row.label === other.label
      })
    }

    /** One editable chain row. */
    function ChainRow(props) {
      const { index, row, groups, disabled, t, onChange, onMove, onRemove, isFirst, isLast } = props
      const models = modelsOf(groups, row.provider)
      const efforts = effortsOf(groups, row.provider, row.model)
      const modelInCatalog = models.some((candidate) => candidate.id === row.model)
      const providerInCatalog = groups.some((candidate) => candidate.id === row.provider)
      const effortInList = !row.reasoningEffort || efforts.some((candidate) => candidate.id === row.reasoningEffort)
      const title = row.provider && row.model ? `${row.provider}/${row.model}` : t('labelPlaceholder')

      const set = (patch) => onChange(index, patch)

      return h('li', { className: 'mf-row' },
        h('div', { className: 'mf-row-head' },
          h('span', { className: 'mf-index' }, String(index + 1)),
          h('span', { className: 'mf-row-title', title }, row.label || title),
          h('div', { className: 'mf-row-tail' },
            h('button', {
              type: 'button',
              className: 'mf-btn',
              disabled: disabled || isFirst,
              title: t('moveUp'),
              'aria-label': t('moveUp'),
              onClick: () => onMove(index, -1),
            }, '↑'),
            h('button', {
              type: 'button',
              className: 'mf-btn',
              disabled: disabled || isLast,
              title: t('moveDown'),
              'aria-label': t('moveDown'),
              onClick: () => onMove(index, 1),
            }, '↓'),
            h('button', {
              type: 'button',
              className: 'mf-btn mf-btn-danger',
              disabled,
              title: t('remove'),
              'aria-label': t('remove'),
              onClick: () => onRemove(index),
            }, '✕'),
          ),
        ),
        h('div', { className: 'mf-fields' },
          h('label', { className: 'mf-field' },
            h('span', { className: 'mf-label' }, t('provider')),
            groups.length === 0
              ? h('input', {
                className: 'mf-input',
                value: row.provider,
                disabled,
                placeholder: t('manualProvider'),
                onChange: (event) => set({ provider: event.target.value, model: '', reasoningEffort: '' }),
              })
              : h('select', {
                className: 'mf-input',
                value: row.provider,
                disabled,
                onChange: (event) => set({ provider: event.target.value, model: '', reasoningEffort: '' }),
              },
              !providerInCatalog && row.provider
                ? h('option', { value: row.provider }, row.provider)
                : null,
              ...groups.map((group) => h('option', { key: group.id, value: group.id }, group.name || group.id)),
              ),
          ),
          h('label', { className: 'mf-field' },
            h('span', { className: 'mf-label' }, t('model')),
            models.length === 0
              ? h('input', {
                className: 'mf-input',
                value: row.model,
                disabled,
                placeholder: t('manualModel'),
                onChange: (event) => set({ model: event.target.value, reasoningEffort: '' }),
              })
              : h('select', {
                className: 'mf-input',
                value: row.model,
                disabled,
                onChange: (event) => set({ model: event.target.value, reasoningEffort: '' }),
              },
              !modelInCatalog && row.model
                ? h('option', { value: row.model }, `${row.model} ${t('currentOnly')}`)
                : null,
              ...models.map((model) => h('option', { key: model.id, value: model.id }, model.name || model.id)),
              ),
          ),
          efforts.length > 0
            ? h('label', { className: 'mf-field' },
              h('span', { className: 'mf-label' }, t('effort')),
              h('select', {
                className: 'mf-input',
                value: row.reasoningEffort,
                disabled,
                onChange: (event) => set({ reasoningEffort: event.target.value }),
              },
              h('option', { value: '' }, t('effortDefault')),
              !effortInList ? h('option', { value: row.reasoningEffort }, row.reasoningEffort) : null,
              ...efforts.map((effort) => h('option', { key: effort.id, value: effort.id }, effort.name || effort.id)),
              ),
            )
            : h('label', { className: 'mf-field' },
              h('span', { className: 'mf-label' }, t('effort')),
              h('input', {
                className: 'mf-input',
                value: row.reasoningEffort,
                disabled,
                placeholder: t('effortDefault'),
                onChange: (event) => set({ reasoningEffort: event.target.value }),
              }),
            ),
          h('label', { className: 'mf-field mf-field-wide' },
            h('span', { className: 'mf-label' }, t('label')),
            h('input', {
              className: 'mf-input',
              value: row.label,
              disabled,
              placeholder: t('labelPlaceholder'),
              onChange: (event) => set({ label: event.target.value }),
            }),
          ),
        ),
      )
    }

    /** The settings page itself. */
    function ModelFailoverSection(props) {
      const { t, catalog } = props
      // No scope yet is either "the mirror has not answered" (loading) or "this
      // deployment has no configForms service at all" (unavailable, never retries).
      const form = props.settingsScope || (props.settingsUnavailable ? UNAVAILABLE_FORM : EMPTY_FORM)
      const snapshot = useStore(form)
      const catalogState = useStore(catalog)
      const [draft, setDraft] = React.useState(null)
      const [busy, setBusy] = React.useState(false)
      const [error, setError] = React.useState(null)
      const [notice, setNotice] = React.useState(null)
      const [newProvider, setNewProvider] = React.useState('')
      const [newModel, setNewModel] = React.useState('')

      React.useEffect(() => {
        catalog.ensure()
      }, [catalog])

      const ready = snapshot.status === 'ready'
      const revisionKey = ready ? String(snapshot.revision) : ''
      React.useEffect(() => {
        if (!ready) return
        setDraft(initialDraft(snapshot))
        setError(null)
        setNotice(null)
      }, [ready, revisionKey])

      const saved = initialDraft(snapshot)
      // Fall back to the saved chain, not to an empty list: the draft is only
      // seeded by the effect above, so a first paint would otherwise flash the
      // "no models configured" state for every session.
      const rows = draft || saved
      const dirty = draft !== null && !sameChain(rows, saved)
      const writable = snapshot.writable !== false
      const disabled = !ready || !writable || busy
      const groups = catalogState.groups || []

      const onChange = React.useCallback((index, patch) => {
        setNotice(null)
        setDraft((current) => {
          if (!current) return current
          const next = current.slice()
          next[index] = { ...next[index], ...patch }
          return next
        })
      }, [])

      const onMove = React.useCallback((index, delta) => {
        setNotice(null)
        setDraft((current) => {
          if (!current) return current
          const target = index + delta
          if (target < 0 || target >= current.length) return current
          const next = current.slice()
          const [row] = next.splice(index, 1)
          next.splice(target, 0, row)
          return next
        })
      }, [])

      const onRemove = React.useCallback((index) => {
        setNotice(null)
        setDraft((current) => current ? current.filter((_, position) => position !== index) : current)
      }, [])

      const append = React.useCallback(() => {
        const provider = newProvider.trim()
        const model = newModel.trim()
        if (!provider) { setError(t('needProvider')); return }
        if (!model) { setError(t('needModel')); return }
        setError(null)
        setNotice(null)
        setDraft((current) => [...(current || []), { provider, model, reasoningEffort: '', label: '' }])
        setNewModel('')
      }, [newProvider, newModel, t])

      const save = React.useCallback(async () => {
        if (!draft || !ready) return
        setBusy(true)
        setError(null)
        setNotice(null)
        try {
          const ok = await form.set('chain', draft.map(cleanRow).filter((row) => row.provider && row.model))
          if (ok === false) setError(t('conflict'))
          else setNotice(t('saved'))
        } catch (failure) {
          setError(`${t('saveFailed')}: ${failure?.message || failure}`)
        } finally {
          setBusy(false)
        }
      }, [draft, ready, form, t])

      const discard = React.useCallback(() => {
        setDraft(initialDraft(snapshot))
        setError(null)
        setNotice(null)
      }, [snapshot])

      const newModels = modelsOf(groups, newProvider)

      return h('div', { className: 'mf-root' },
        h('div', { className: 'mf-header' },
          h('h2', { className: 'mf-title' }, t('title')),
          h('p', { className: 'mf-intro' }, t('intro')),
          h('p', { className: 'mf-hint' }, t('codexHint')),
        ),
        !ready
          ? h('div', { className: 'mf-empty' }, snapshot.status === 'unavailable' ? t('unavailable') : t('loading'))
          : rows.length === 0
            ? h('div', { className: 'mf-empty' }, t('empty'))
            : h('ul', { className: 'mf-list' },
              ...rows.map((row, index) => h(ChainRow, {
                key: `${index}:${row.provider}:${row.model}`,
                index,
                row,
                groups,
                disabled,
                t,
                isFirst: index === 0,
                isLast: index === rows.length - 1,
                onChange,
                onMove,
                onRemove,
              })),
            ),
        ready
          ? h('div', { className: 'mf-add' },
            h('span', { className: 'mf-add-title' }, t('addTitle')),
            h('div', { className: 'mf-add-row' },
              h('label', { className: 'mf-field' },
                h('span', { className: 'mf-label' }, t('provider')),
                groups.length === 0
                  ? h('input', {
                    className: 'mf-input',
                    value: newProvider,
                    disabled,
                    placeholder: t('manualProvider'),
                    onChange: (event) => { setNewProvider(event.target.value); setNewModel('') },
                  })
                  : h('select', {
                    className: 'mf-input',
                    value: newProvider,
                    disabled,
                    onChange: (event) => { setNewProvider(event.target.value); setNewModel('') },
                  },
                  h('option', { value: '' }, '—'),
                  ...groups.map((group) => h('option', { key: group.id, value: group.id }, group.name || group.id)),
                  ),
              ),
              h('label', { className: 'mf-field' },
                h('span', { className: 'mf-label' }, t('model')),
                newModels.length === 0
                  ? h('input', {
                    className: 'mf-input',
                    value: newModel,
                    disabled,
                    placeholder: t('manualModel'),
                    onChange: (event) => setNewModel(event.target.value),
                  })
                  : h('select', {
                    className: 'mf-input',
                    value: newModel,
                    disabled,
                    onChange: (event) => setNewModel(event.target.value),
                  },
                  h('option', { value: '' }, '—'),
                  ...newModels.map((model) => h('option', { key: model.id, value: model.id }, model.name || model.id)),
                  ),
              ),
              h('button', {
                type: 'button',
                className: 'mf-primary',
                disabled,
                onClick: append,
              }, t('add')),
            ),
            catalogState.status === 'error'
              ? h('p', { className: 'mf-hint' }, t('catalogFailed'))
              : catalogState.status === 'loading'
                ? h('p', { className: 'mf-hint' }, t('catalogLoading'))
                : null,
          )
          : null,
        ready
          ? h('div', { className: 'mf-footer' },
            h('button', {
              type: 'button',
              className: 'mf-primary',
              disabled: disabled || !dirty,
              onClick: save,
            }, busy ? t('saving') : t('save')),
            h('button', {
              type: 'button',
              className: 'mf-btn',
              disabled: disabled || !dirty,
              onClick: discard,
            }, t('discard')),
            h('span', { className: 'mf-status' }, dirty ? t('dirty') : ''),
          )
          : null,
        error
          ? h('p', { className: 'mf-status mf-status-error', role: 'alert' }, error)
          : null,
        notice
          ? h('p', { className: 'mf-status mf-status-ok', role: 'status' }, notice)
          : null,
        ready && !writable
          ? h('p', { className: 'mf-hint' }, t('readOnly'))
          : null,
      )
    }

    /** Nav glyph: an ordered list with an arrow fall-through. */
    function SectionIcon(props) {
      const size = typeof props?.size === 'number' ? props.size : 16
      return h('svg', {
        width: size,
        height: size,
        viewBox: '0 0 16 16',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.3,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
        style: { display: 'block', opacity: props?.active === false ? 0.75 : 1 },
      },
      h('path', { d: 'M2.5 4h5' }),
      h('path', { d: 'M2.5 8h5' }),
      h('path', { d: 'M2.5 12h3' }),
      h('path', { d: 'M11 3.5v9' }),
      h('path', { d: 'M8.8 10.2L11 12.5l2.2-2.3' }),
      )
    }

    const inject = ['slots', 'locale']

    function apply(ctx) {
      const t = ctx.locale.bind(NS)
      ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'model-failover: locale')
      ctx.effect(() => {
        const tag = document.createElement('style')
        tag.dataset.plugin = 'dsh-model-failover'
        tag.textContent = STYLE
        document.head.append(tag)
        return () => { tag.remove() }
      }, 'model-failover: style')

      const remote = ctx.get('remote')
      const catalog = createCatalog(async () => {
        if (!remote || !remote.session || typeof remote.session.modelCatalog !== 'function') {
          throw new Error('model catalog is unavailable')
        }
        const response = await remote.session.modelCatalog()
        if (!response || response.ok !== true) {
          throw new Error(response && response.error ? response.error.message : 'model catalog is unavailable')
        }
        return response.value && response.value.groups ? response.value.groups : []
      })

      const forms = ctx.get('configForms')
      let scope
      let scopeUnavailable = !forms || typeof forms.get !== 'function'
      let liveDisposers = []

      const disposeAll = () => {
        for (const dispose of liveDisposers) {
          try { dispose() } catch {}
        }
        liveDisposers = []
      }

      /** Register this page (and its glyph) for the CURRENT scope binding. */
      const registerSlots = () => {
        try {
          liveDisposers.push(ctx.slots.inject('settings.section', () => {
            const disposers = []
            disposers.push(ctx.slots.register({
              name: 'settings.section',
              id: SECTION_ID,
              order: 25,
              label: () => t('nav'),
              locale: NS,
              inject: () => ({ t, settingsScope: scope, settingsUnavailable: scopeUnavailable, catalog }),
            }, ModelFailoverSection))
            try {
              disposers.push(ctx.slots.inject('settings.section.icon', () => ctx.slots.register({
                name: 'settings.section.icon',
                id: SECTION_ID,
                locale: NS,
              }, SectionIcon)))
            } catch (error) {
              console.error('[model-failover] nav icon registration failed (page unaffected):', error)
            }
            return () => {
              for (const dispose of disposers) {
                try { dispose() } catch {}
              }
            }
          }))
        } catch (error) {
          console.error('[model-failover] settings section registration failed:', error)
        }
      }

      /**
       * Re-register after the served namespace changes.
       *
       * The renderer caches each entry's `inject` result by entry identity, so a
       * late-arriving settings namespace can only take effect through fresh
       * registrations. Dispose FIRST: keyed slots throw when a key is registered
       * twice.
       */
      const rebind = () => {
        disposeAll()
        registerSlots()
      }

      const bindScope = () => {
        if (!forms || typeof forms.get !== 'function') {
          scope = undefined
          scopeUnavailable = true
          rebind()
          return
        }
        if (typeof forms.whileServed !== 'function') {
          scope = forms.get(NAMESPACES[0])
          scopeUnavailable = false
          rebind()
          return
        }
        ctx.effect(() => forms.whileServed(NAMESPACES, (served) => {
          const namespace = NAMESPACES.find((candidate) => served.has(candidate))
            || [...served].find((candidate) => /model-failover/i.test(candidate))
          scope = namespace === undefined ? undefined : forms.get(namespace)
          scopeUnavailable = namespace === undefined
          rebind()
          return disposeAll
        }), 'model-failover: settings namespace')
        rebind()
      }

      // `whileServed` only fires once a matching namespace is served. If this host
      // never mounts one (for example the profile row is missing), waiting would
      // leave the page on "reading configuration…" forever, so stop waiting and
      // say the page is not editable here. Ten seconds is far longer than the
      // settings describe round-trip.
      ctx.effect(() => {
        const timer = setTimeout(() => {
          if (scope !== undefined) return
          scopeUnavailable = true
          rebind()
        }, 10_000)
        // Node timers keep the process alive; browsers return a number without
        // `unref`. Harmless in both, and it keeps tests from waiting 10s.
        if (timer && typeof timer.unref === 'function') timer.unref()
        return () => clearTimeout(timer)
      }, 'model-failover: settings fallback')

      bindScope()
    }

    return { inject, apply }
  },
})
