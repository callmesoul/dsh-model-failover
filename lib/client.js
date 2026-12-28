/** Browser-only settings section for the volatile failover chain. */
window.__ModuleLoader__.load({
  id: '@local/dsh-model-failover',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const NS = 'settings.modelFailover'
    const SECTION_ID = 'model-failover'
    const NAMESPACES = ['dsh-model-failover', 'include:dsh-model-failover', '@local/dsh-model-failover']

    const zh = {
      nav: '模型故障转移', title: '降级顺序', intro: '当前模型无法继续时，按列表顺序尝试备选模型。',
      empty: '还没有备选模型。', order: '降级顺序', add: '添加模型', edit: '编辑', done: '完成', cancel: '取消',
      provider: '服务商 ID', model: '模型 ID', choose: '会话模型', choosePlaceholder: '选择模型',
      manual: '手动输入 ID', fromCatalog: '从目录选择', search: '搜索模型或服务商', noMatches: '没有匹配的模型。', alreadyAdded: '已添加',
      effort: '推理强度', effortDefault: '模型默认', label: '显示名称', labelPlaceholder: '选填，用于列表和日志',
      unavailableModel: '不在会话模型列表中', moveUp: '上移', moveDown: '下移', remove: '删除',
      save: '保存', saving: '保存中…', discard: '撤销修改', dirty: '有未保存的修改', saved: '已保存，下次请求生效',
      loading: '正在读取配置…', unavailable: '当前环境不支持在此编辑故障转移配置。', readOnly: '当前配置为只读。',
      conflict: '配置已在其他地方修改。请撤销本地修改后重新编辑。', saveFailed: '保存失败', saveRejected: '宿主未接受本次保存，可重试。', invalid: '请填写每条规则的服务商和模型。',
      catalogLoading: '正在同步会话模型…', catalogFailed: '无法同步会话模型，可重试或手动输入 ID。',
      catalogUnavailable: '当前环境未提供会话模型目录，可手动输入 ID。', catalogEmpty: '会话模型列表为空，可手动输入 ID。', retry: '重试',
      catalogPartial: '部分服务商的模型暂未加载。', finishEditing: '请先完成或取消当前编辑。',
    }
    const en = {
      nav: 'Model failover', title: 'Failover order', intro: 'When the current model cannot continue, try these models in order.',
      empty: 'No fallback models yet.', order: 'Failover order', add: 'Add model', edit: 'Edit', done: 'Done', cancel: 'Cancel',
      provider: 'Provider ID', model: 'Model ID', choose: 'Conversation models', choosePlaceholder: 'Choose a model',
      manual: 'Enter IDs manually', fromCatalog: 'Choose from catalog', search: 'Search models or providers', noMatches: 'No matching models.', alreadyAdded: 'Already added',
      effort: 'Reasoning effort', effortDefault: 'Model default', label: 'Display name', labelPlaceholder: 'Optional; used in the list and logs',
      unavailableModel: 'Not in the conversation model list', moveUp: 'Move up', moveDown: 'Move down', remove: 'Remove',
      save: 'Save', saving: 'Saving…', discard: 'Discard changes', dirty: 'Unsaved changes', saved: 'Saved — applies to the next request',
      loading: 'Reading configuration…', unavailable: 'This deployment does not support editing failover settings here.', readOnly: 'This configuration is read-only.',
      conflict: 'The configuration changed elsewhere. Discard your changes before editing again.', saveFailed: 'Save failed', saveRejected: 'The host did not accept the save. Try again.', invalid: 'Enter a provider and model for every rule.',
      catalogLoading: 'Syncing conversation models…', catalogFailed: 'Could not sync conversation models. Retry or enter IDs manually.',
      catalogUnavailable: 'The conversation catalog is unavailable here. You can enter IDs manually.', catalogEmpty: 'No conversation models are available. You can enter IDs manually.', retry: 'Retry',
      catalogPartial: 'Some providers’ models could not be loaded.', finishEditing: 'Finish or cancel your current edit first.',
    }

    const STYLE = `
.mf-root { display: grid; gap: 16px; color: var(--dsw-alias-label-primary); }
.mf-header, .mf-footer, .mf-editor-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; }
.mf-header { justify-content: space-between; }
.mf-title { margin: 0; font-size: 16px; line-height: 24px; font-weight: 600; }
.mf-muted { margin: 0; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); }
.mf-list { margin: 0; padding: 0; list-style: none; }
.mf-list, .mf-empty, .mf-add-editor { border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; background: var(--dsw-alias-bg-layer-1); }
.mf-row + .mf-row { border-top: 1px solid var(--dsw-alias-border-l1); }
.mf-row-head { display: flex; flex-wrap: wrap; gap: 8px 10px; align-items: center; padding: 9px 12px; }
.mf-index { display: grid; place-items: center; min-width: 24px; height: 24px; padding-inline: 3px; border-radius: 6px; box-sizing: border-box; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); font-size: 12px; }
.mf-summary { min-width: min(100%, 8rem); flex: 1; overflow-wrap: anywhere; }
.mf-row-title { font-size: 13px; font-weight: 600; line-height: 18px; }
.mf-row-actions { margin-inline-start: auto; display: flex; gap: 3px; }
.mf-btn { min-height: 30px; padding: 3px 9px; border: 1px solid transparent; border-radius: 6px; background: transparent; color: var(--dsw-alias-label-primary); font: inherit; font-size: 12px; line-height: 18px; cursor: pointer; }
.mf-btn:hover:not(:disabled) { background: var(--dsw-alias-bg-layer-2); }
.mf-btn:disabled { opacity: .45; cursor: default; }
.mf-btn-outline { border-color: var(--dsw-alias-border-l2); }
.mf-btn-primary { background: var(--dsw-alias-button-primary-fill); color: var(--dsw-alias-label-primary-foreground); }
.mf-btn-primary:hover:not(:disabled) { background: var(--dsw-alias-button-primary-hover); }
.mf-btn-remove:hover:not(:disabled), .mf-error { color: var(--dsw-alias-state-error-primary); }
.mf-empty { padding: 14px 12px; }
.mf-editor { display: grid; gap: 10px; padding: 12px; border-radius: 9px; background: var(--dsw-alias-bg-layer-2); }
.mf-row .mf-editor { margin: 0 8px 8px; }
.mf-editor-fields { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 10rem), 1fr)); gap: 8px; }
.mf-field { display: grid; gap: 4px; min-width: 0; font-size: 12px; color: var(--dsw-alias-label-secondary); }
.mf-input { box-sizing: border-box; width: 100%; min-height: 32px; padding: 4px 8px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 6px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); font: inherit; font-size: 13px; }
.mf-input:focus-visible, .mf-btn:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
.mf-editor-actions { justify-content: space-between; }
.mf-button-group { display: flex; flex-wrap: wrap; gap: 6px; }
.mf-footer { padding-top: 12px; border-top: 1px solid var(--dsw-alias-border-l1); }
.mf-ok { color: var(--dsw-alias-state-success-primary); }
.mf-warning { color: var(--dsw-alias-state-warn-primary); }
.mf-select { position: relative; min-width: 0; }
.mf-select-trigger { display: flex; align-items: center; justify-content: space-between; gap: 8px; text-align: start; cursor: pointer; }
.mf-select-trigger:disabled { opacity: .45; cursor: default; }
.mf-select-caret { color: var(--dsw-alias-label-secondary); font-size: 10px; }
.mf-popover { position: absolute; z-index: 30; inset-block-start: calc(100% + 4px); inset-inline: 0; display: grid; gap: 6px; min-width: max(100%, 16rem); box-sizing: border-box; padding: 8px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 8px; background: var(--dsw-alias-bg-layer-1); box-shadow: 0 8px 24px rgba(0, 0, 0, .18); }
.mf-popover-search { flex: none; }
.mf-popover-list { display: grid; gap: 4px; min-height: 0; max-height: min(18rem, 50vh); overflow-y: auto; overscroll-behavior: contain; }
.mf-popover-group-label { padding: 4px 6px; font-size: 11px; font-weight: 600; color: var(--dsw-alias-label-secondary); }
.mf-popover-option { display: flex; align-items: center; justify-content: space-between; gap: 8px; width: 100%; min-height: 30px; padding: 4px 8px; border: 0; border-radius: 6px; background: transparent; color: var(--dsw-alias-label-primary); font: inherit; font-size: 13px; text-align: start; cursor: pointer; }
.mf-popover-option:hover:not(:disabled), .mf-option-active { background: var(--dsw-alias-bg-layer-2); }
.mf-option-selected { color: var(--dsw-alias-brand-primary); }
.mf-option-used { opacity: .45; cursor: default; }
.mf-option-tag { font-size: 11px; color: var(--dsw-alias-label-secondary); }
`

    const staticStore = (snapshot) => ({ subscribe: () => () => {}, getSnapshot: () => snapshot })
    const EMPTY_FORM = staticStore({ status: 'loading', writable: false })
    const UNAVAILABLE_FORM = staticStore({ status: 'unavailable', writable: false })
    const NO_CATALOG = { status: 'unavailable', value: null, error: null }
    const EMPTY_ROW = { provider: '', model: '', reasoningEffort: '', label: '' }

    function useStore(store) {
      const subscribe = React.useCallback((listener) => store.subscribe(listener), [store])
      const getSnapshot = React.useCallback(() => store.getSnapshot(), [store])
      return React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
    }

    // Follow the same observable the composer uses. A late service binding or
    // removal changes this one store without remounting the form or its draft.
    function createCatalog() {
      const listeners = new Set()
      const emit = () => { for (const listener of listeners) listener() }
      let directories
      let store
      return {
        bind(service) {
          directories = service
          store = service.catalogState
          const unsubscribe = store.subscribe(emit)
          emit()
          void service.readCatalog()
          return () => {
            unsubscribe()
            if (directories !== service) return
            directories = undefined
            store = undefined
            emit()
          }
        },
        subscribe(listener) {
          listeners.add(listener)
          return () => { listeners.delete(listener) }
        },
        getSnapshot: () => store?.getSnapshot() ?? NO_CATALOG,
        groups: (state) => state.value ? directories?.pickerGroups(state.value.groups) ?? [] : [],
        refresh: () => directories?.refreshCatalog(),
      }
    }

    function initialRows(snapshot) {
      return (Array.isArray(snapshot.value?.chain) ? snapshot.value.chain : []).map((row) => ({
        provider: String(row?.provider ?? ''), model: String(row?.model ?? ''),
        reasoningEffort: String(row?.reasoningEffort ?? ''), label: String(row?.label ?? ''),
      }))
    }

    function cleanRow(row) {
      const result = { provider: row.provider.trim(), model: row.model.trim() }
      if (row.reasoningEffort.trim()) result.reasoningEffort = row.reasoningEffort.trim()
      if (row.label.trim()) result.label = row.label.trim()
      return result
    }

    function sameRows(a, b) {
      return a.length === b.length && a.every((row, index) =>
        row.provider === b[index].provider && row.model === b[index].model
        && row.reasoningEffort === b[index].reasoningEffort && row.label === b[index].label)
    }

    function resolveRoute(groups, row) {
      // Older chains may have been entered by display name. Only resolve a name
      // if it's unambiguous, and never rewrite it just by opening the panel.
      let group = groups.find(({ id }) => id === row.provider)
      if (!group) {
        const named = groups.filter(({ name }) => name === row.provider)
        if (named.length === 1) group = named[0]
      }
      return { group, model: group?.models.find(({ id }) => id === row.model) }
    }

    const routeKey = (provider, model) => JSON.stringify([provider, model])

    function button(text, props = {}) {
      const { className = '', ...rest } = props
      return h('button', { type: 'button', className: `mf-btn ${className}`.trim(), ...rest }, text)
    }

    function field(label, control) {
      return h('label', { className: 'mf-field' }, h('span', null, label), control)
    }

    function ModelSelect({ value, resolved, groups, taken, catalogLoading, disabled, t, onChange }) {
      const [open, setOpen] = React.useState(false)
      const [query, setQuery] = React.useState('')
      const [active, setActive] = React.useState(0)
      const rootRef = React.useRef(null)
      const triggerRef = React.useRef(null)
      const listRef = React.useRef(null)
      const { group, model } = resolved
      const selected = model ? routeKey(group.id, model.id) : ''
      const search = query.trim().toLowerCase()
      const visibleGroups = search ? groups.map((item) => ({ ...item, models: item.models.filter((candidate) =>
        [item.name, item.id, candidate.name, candidate.id].some((text) => text?.toLowerCase().includes(search)))
      })).filter((item) => item.models.length) : groups
      const entries = visibleGroups.flatMap((item) => item.models.map((candidate) => ({
        item, candidate, key: routeKey(item.id, candidate.id), used: taken.has(routeKey(item.id, candidate.id)),
      })))
      const enabled = entries.filter(({ used }) => !used)
      const current = enabled[Math.min(active, Math.max(enabled.length - 1, 0))]
      const choose = (entry) => {
        if (!entry || entry.used) return
        onChange([entry.item.id, entry.candidate.id])
        setOpen(false)
        setQuery('')
        setActive(0)
        triggerRef.current?.focus?.()
      }
      const close = () => { setOpen(false); setQuery(''); setActive(0); triggerRef.current?.focus?.() }
      React.useEffect(() => {
        if (!open) return
        const doc = globalThis.document
        const handleOutside = (event) => { if (!rootRef.current?.contains?.(event.target)) setOpen(false) }
        doc?.addEventListener?.('mousedown', handleOutside)
        return () => doc?.removeEventListener?.('mousedown', handleOutside)
      }, [open])
      React.useEffect(() => {
        if (!open) return
        listRef.current?.querySelector?.('.mf-option-active')?.scrollIntoView?.({ block: 'nearest' })
      }, [open, active, query])

      const label = catalogLoading && !value.provider && !value.model ? t('catalogLoading')
        : model ? (model.name || model.id)
          : value.provider && value.model ? `${value.provider} / ${value.model} · ${t('unavailableModel')}` : t('choosePlaceholder')
      const keyHandler = (event) => {
        if (event.key === 'Escape') { event.preventDefault?.(); close() }
        else if (event.key === 'ArrowDown') { event.preventDefault?.(); setActive((index) => Math.min(index + 1, Math.max(enabled.length - 1, 0))) }
        else if (event.key === 'ArrowUp') { event.preventDefault?.(); setActive((index) => Math.max(index - 1, 0)) }
        else if (event.key === 'Enter' && current) { event.preventDefault?.(); choose(current) }
      }

      return h('div', { className: 'mf-select', ref: rootRef },
        h('button', { type: 'button', ref: triggerRef, className: 'mf-input mf-select-trigger', 'aria-label': t('choose'),
          'aria-haspopup': 'listbox', 'aria-expanded': open, disabled,
          onClick: () => { if (!disabled) setOpen((was) => !was) },
          onKeyDown: (event) => {
            if (disabled) return
            if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') { event.preventDefault?.(); setOpen(true) }
            else if (event.key === 'Escape') close()
          },
        }, h('span', null, label), h('span', { className: 'mf-select-caret', 'aria-hidden': true }, '▾')),
        open && h('div', { className: 'mf-popover' },
          h('input', { className: 'mf-input mf-popover-search', type: 'search', autoFocus: true,
            value: query, placeholder: t('search'), 'aria-label': t('search'),
            onChange: (event) => { setQuery(event.target.value); setActive(0) },
            onKeyDown: keyHandler,
          }),
          h('div', { className: 'mf-popover-list', role: 'listbox', ref: listRef },
            groups.length === 0 ? h('p', { className: 'mf-muted', role: 'status' }, t('catalogLoading'))
              : visibleGroups.length === 0 ? h('p', { className: 'mf-muted', role: 'status' }, t('noMatches'))
                : visibleGroups.map((item) => h('div', { key: item.id, className: 'mf-popover-group', role: 'group', 'aria-label': item.name || item.id },
                  h('div', { className: 'mf-popover-group-label' }, item.name || item.id),
                  ...item.models.map((candidate) => {
                    const key = routeKey(item.id, candidate.id)
                    const used = taken.has(key)
                    return h('button', { type: 'button', key: candidate.id, role: 'option',
                      'aria-selected': key === selected, 'aria-disabled': used, disabled: used,
                      className: `mf-popover-option${key === selected ? ' mf-option-selected' : ''}${used ? ' mf-option-used' : ''}${current?.key === key && !used ? ' mf-option-active' : ''}`,
                      'aria-label': `${item.name || item.id} / ${candidate.name || candidate.id}${used ? ` · ${t('alreadyAdded')}` : ''}`,
                      onClick: () => choose({ item, candidate, used }),
                    }, h('span', null, candidate.name || candidate.id), used && h('span', { className: 'mf-option-tag' }, t('alreadyAdded')))
                  }),
                )),
          ),
        ),
      )
    }

    function RowEditor({ row, groups, catalogStatus, taken, t, disabled, onDone, onCancel }) {
      const [value, setValue] = React.useState(row)
      const [manualMode, setManual] = React.useState(null)
      const hasCatalog = groups.length > 0
      const catalogLoading = catalogStatus === 'idle' || catalogStatus === 'loading'
      // The catalog select already carries provider + model. Only show the
      // provider ID input when no catalog is available or the user explicitly
      // opts into manual entry — never flash it while the catalog is loading.
      const manual = manualMode === true || (!hasCatalog && !catalogLoading)
      const { group, model } = resolveRoute(groups, value)
      const selected = model ? JSON.stringify([group.id, model.id]) : ''
      const efforts = model?.reasoning?.efforts ?? []
      const effort = efforts.find(({ id }) => id === value.reasoningEffort)
      const set = (patch) => setValue((current) => ({ ...current, ...patch }))
      const ready = Boolean(value.provider.trim() && value.model.trim())
      const input = (name, props = {}) => h('input', {
        className: 'mf-input', value: value[name], disabled, ...props,
        onChange: (event) => {
          if (manual) setManual(true)
          set({ [name]: event.target.value,
            ...(name === 'provider' || name === 'model' ? { reasoningEffort: '' } : {}),
          })
        },
      })

      return h('div', { className: 'mf-editor', role: 'group', 'aria-label': t(row.model ? 'edit' : 'add') },
        manual ? h('div', { className: 'mf-editor-fields' },
          field(t('provider'), input('provider', { autoFocus: true, spellCheck: false })),
          field(t('model'), input('model', { spellCheck: false })),
        ) : h('div', { className: 'mf-editor-fields' },
          h(ModelSelect, { value, resolved: { group, model }, groups, taken, catalogLoading, disabled, t,
            onChange: ([provider, nextModel]) => set({ provider, model: nextModel, reasoningEffort: '' }),
          }),
        ),
        h('div', { className: 'mf-editor-fields' },
          field(t('label'), input('label', { placeholder: t('labelPlaceholder') })),
          manual ? field(t('effort'), input('reasoningEffort', { placeholder: t('effortDefault') }))
            : (efforts.length > 0 || value.reasoningEffort) && field(t('effort'), h('select', {
              className: 'mf-input', value: value.reasoningEffort, disabled,
              onChange: (event) => set({ reasoningEffort: event.target.value }),
            }, h('option', { value: '' }, t('effortDefault')),
            value.reasoningEffort && !effort && h('option', { value: value.reasoningEffort }, value.reasoningEffort),
            ...efforts.map((level) => h('option', { key: level.id, value: level.id }, level.name || level.id)))),
        ),
        h('div', { className: 'mf-editor-actions' },
          hasCatalog ? button(t(manual ? 'fromCatalog' : 'manual'), { disabled, onClick: () => setManual(!manual) }) : h('span'),
          h('div', { className: 'mf-button-group' },
            button(t('cancel'), { onClick: onCancel }),
            button(t('done'), { className: 'mf-btn-outline', disabled: disabled || !ready,
              onClick: () => onDone({ ...EMPTY_ROW, ...cleanRow(value) }) }),
          ),
        ),
      )
    }

    function ChainRow({ row, index, groups, showMissing, locked, isLast, t, onEdit, onMove, onRemove, children }) {
      const { group, model } = resolveRoute(groups, row)
      const modelName = model?.name || row.model || t('choosePlaceholder')
      const title = row.label || modelName
      const effort = model?.reasoning?.efforts?.find(({ id }) => id === row.reasoningEffort)
      const detail = [group?.name || row.provider, row.label && modelName !== row.label ? modelName : '', effort?.name || row.reasoningEffort].filter(Boolean).join(' · ')
      const action = (glyph, key, disabled, onClick, className) => button(glyph, {
        disabled, onClick, className, title: t(key), 'aria-label': `${t(key)}: ${title}`,
      })
      return h('li', { className: 'mf-row' },
        h('div', { className: 'mf-row-head' },
          h('span', { className: 'mf-index', 'aria-hidden': true }, index + 1),
          h('div', { className: 'mf-summary' },
            h('div', { className: 'mf-row-title' }, title),
            detail && h('p', { className: 'mf-muted' }, detail),
            showMissing && !model && h('p', { className: 'mf-muted mf-warning' }, t('unavailableModel')),
          ),
          h('div', { className: 'mf-row-actions' },
            action(t('edit'), 'edit', locked, onEdit),
            action('↑', 'moveUp', locked || index === 0, () => onMove(-1)),
            action('↓', 'moveDown', locked || isLast, () => onMove(1)),
            action('×', 'remove', locked, onRemove, 'mf-btn-remove'),
          ),
        ),
        children,
      )
    }

    function ModelFailoverSection({ t, catalog, settingsScope, settingsUnavailable }) {
      const form = settingsScope || (settingsUnavailable ? UNAVAILABLE_FORM : EMPTY_FORM)
      const snapshot = useStore(form)
      const catalogState = useStore(catalog)
      const [draft, setDraft] = React.useState(null)
      const [editor, setEditor] = React.useState(null)
      const [busy, setBusy] = React.useState(false)
      const [error, setError] = React.useState(null)
      const [notice, setNotice] = React.useState(null)
      const [returnFocus, setReturnFocus] = React.useState(null)
      React.useEffect(() => {
        if (!returnFocus) return
        returnFocus.focus?.()
        setReturnFocus(null)
      }, [returnFocus])

      const ready = snapshot.status === 'ready'
      const writable = ready && snapshot.writable !== false
      const saved = initialRows(snapshot)
      const rows = draft?.rows ?? saved
      const dirty = draft !== null && !sameRows(rows, saved)
      const conflict = dirty && draft.revision !== snapshot.revision
      const disabled = !writable || busy || conflict
      const locked = disabled || editor !== null
      const groups = catalog.groups(catalogState)
      const hasCatalogFailures = Boolean(catalogState.value?.failures?.length)
      const catalogMessage = ({ idle: 'catalogLoading', loading: 'catalogLoading', error: 'catalogFailed', unavailable: 'catalogUnavailable' })[catalogState.status]
        || (hasCatalogFailures ? (groups.length === 0 ? 'catalogFailed' : 'catalogPartial') : groups.length === 0 ? 'catalogEmpty' : null)

      const changeRows = (next, revision = draft?.revision ?? snapshot.revision) => {
        setNotice(null)
        setError(null)
        setDraft(sameRows(next, saved) ? null : { rows: next, revision })
      }
      const openEditor = (index, trigger) => {
        setEditor({ index, row: index < 0 ? EMPTY_ROW : rows[index], revision: snapshot.revision, trigger })
        setNotice(null)
      }
      const closeEditor = () => { setReturnFocus(editor?.trigger ?? null); setEditor(null) }
      const applyEditor = (row) => {
        const next = rows.slice()
        if (editor.index < 0) next.push(row)
        else next[editor.index] = row
        changeRows(next, editor.revision)
        closeEditor()
      }
      const move = (index, delta) => {
        const next = rows.slice()
        const target = index + delta
        if (target < 0 || target >= next.length) return
        const row = next[index]
        next[index] = next[target]
        next[target] = row
        changeRows(next)
      }
      const save = async () => {
        if (locked || !dirty) return
        const next = rows.map(cleanRow)
        if (next.some(({ provider, model }) => !provider || !model)) { setError(t('invalid')); return }
        setBusy(true)
        setError(null)
        setNotice(null)
        try {
          const ok = typeof form.mutate === 'function'
            ? await form.mutate([{ op: 'set', path: ['chain'], value: next }], draft.revision)
            : await form.set('chain', next)
          if (ok === false) setError(t('saveRejected'))
          else { setDraft(null); setNotice(t('saved')) }
        } catch (failure) {
          setError(`${t('saveFailed')}: ${failure?.message || failure}`)
        } finally {
          setBusy(false)
        }
      }
      const discard = () => { setDraft(null); setEditor(null); setError(null); setNotice(null) }
      const taken = React.useMemo(() => new Set(editor ? rows.filter((_, index) => index !== editor.index)
        .map((row) => routeKey(row.provider, row.model)) : []), [rows, editor?.index])
      const renderEditor = () => h(RowEditor, { row: editor.row, groups, catalogStatus: catalogState.status, taken, t,
        disabled: disabled || editor.revision !== snapshot.revision, onDone: applyEditor, onCancel: closeEditor })
      const visibleError = conflict || (editor && editor.revision !== snapshot.revision) ? t('conflict') : error

      return h('div', { className: 'mf-root' },
        h('div', { className: 'mf-header' },
          h('div', null, h('h2', { className: 'mf-title' }, t('title')), h('p', { className: 'mf-muted' }, t('intro'))),
          writable && button(`+ ${t('add')}`, { className: 'mf-btn-outline', disabled: locked, 'aria-label': t('add'), onClick: (event) => openEditor(-1, event?.currentTarget) }),
        ),
        ready && editor?.index === -1 && h('div', { className: 'mf-add-editor' }, renderEditor()),
        !ready ? h('p', { className: 'mf-empty mf-muted', role: 'status' }, t(snapshot.status === 'unavailable' ? 'unavailable' : 'loading'))
          : rows.length > 0 ? h('ol', { className: 'mf-list', 'aria-label': t('order'), role: 'list' },
            ...rows.map((row, index) => h(ChainRow, { key: index, row, index, groups, locked, isLast: index === rows.length - 1, t,
              showMissing: catalogState.status === 'ready', onEdit: (event) => openEditor(index, event?.currentTarget), onMove: (delta) => move(index, delta),
              onRemove: () => changeRows(rows.filter((_, position) => position !== index)),
            }, editor?.index === index && renderEditor())),
          ) : editor?.index !== -1 && h('p', { className: 'mf-empty mf-muted' }, t('empty')),
        ready && catalogMessage && h('div', { className: 'mf-button-group' },
          h('p', { className: 'mf-muted', role: 'status' }, t(catalogMessage)),
          (catalogMessage === 'catalogFailed' || catalogMessage === 'catalogPartial') && button(t('retry'), { onClick: () => void catalog.refresh() }),
        ),
        ready && !writable && h('p', { className: 'mf-muted' }, t('readOnly')),
        visibleError && h('p', { className: 'mf-muted mf-error', role: 'alert' }, visibleError),
        writable && h('div', { className: 'mf-footer' },
          button(busy ? t('saving') : t('save'), { className: 'mf-btn-primary', disabled: locked || !dirty, onClick: save }),
          dirty && button(t('discard'), { disabled: busy || editor !== null, onClick: discard }),
          h('span', { className: `mf-muted${notice ? ' mf-ok' : ''}`, role: 'status' }, notice || (editor ? t('finishEditing') : dirty ? t('dirty') : '')),
        ),
      )
    }

    function SectionIcon(props) {
      const size = typeof props?.size === 'number' ? props.size : 16
      return h('svg', { width: size, height: size, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.3, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true,
        style: { display: 'block', opacity: props?.active === false ? 0.75 : 1 },
      }, h('path', { d: 'M2.5 4h5 M2.5 8h5 M2.5 12h3 M11 3.5v9 M8.8 10.2 11 12.5l2.2-2.3' }))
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
        return () => tag.remove()
      }, 'model-failover: style')

      const catalog = createCatalog()
      ctx.inject(['modelDirectories'], (child) => {
        child.effect(() => catalog.bind(child.modelDirectories), 'model-failover: shared conversation model catalog')
      })

      const forms = ctx.get('configForms')
      let scope
      let scopeUnavailable = !forms || typeof forms.get !== 'function'
      let disposeSlots = () => {}
      let disposed = false

      // The slot caches the entry's inject result, so re-register if the form
      // namespace arrives late. Catalog updates use the independent store above.
      const rebind = () => {
        if (disposed) return
        disposeSlots()
        disposeSlots = ctx.slots.inject('settings.section', () => {
          const disposeSection = ctx.slots.register({
            name: 'settings.section', id: SECTION_ID, order: 25, label: () => t('nav'), locale: NS,
            inject: () => ({ t, settingsScope: scope, settingsUnavailable: scopeUnavailable, catalog }),
          }, ModelFailoverSection)
          const disposeIcon = ctx.slots.inject('settings.section.icon', () => ctx.slots.register({
            name: 'settings.section.icon', id: SECTION_ID, locale: NS,
          }, SectionIcon))
          return () => { disposeIcon(); disposeSection() }
        })
      }
      ctx.effect(() => () => { disposed = true; disposeSlots() }, 'model-failover: slots')

      if (scopeUnavailable) {
        rebind()
      } else if (typeof forms.whileServed !== 'function') {
        scope = forms.get(NAMESPACES[0])
        rebind()
      } else {
        rebind()
        ctx.effect(() => forms.whileServed(NAMESPACES, (served) => {
          const namespace = NAMESPACES.find((name) => served.has(name))
          scope = namespace === undefined ? undefined : forms.get(namespace)
          scopeUnavailable = namespace === undefined
          rebind()
          return () => { scope = undefined; scopeUnavailable = true; rebind() }
        }), 'model-failover: settings namespace')
        ctx.effect(() => {
          const timer = setTimeout(() => {
            if (scope !== undefined || scopeUnavailable) return
            scopeUnavailable = true
            rebind()
          }, 10_000)
          timer?.unref?.()
          return () => clearTimeout(timer)
        }, 'model-failover: settings fallback')
      }
    }

    return { inject, apply }
  },
})
