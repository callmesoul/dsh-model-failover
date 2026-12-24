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
      catalogFailed: '模型目录读取失败，已载入内置常用项；如需其他型号请选择“自定义…”。',
      catalogLoading: '正在读取可用模型…',
      manualProvider: '服务商 ID',
      manualModel: '模型 ID',
      currentOnly: '（当前值不在目录中）',
      custom: '自定义…',
      backToSelect: '返回下拉选择',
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
      catalogFailed: 'Could not read the model catalog; built-in common options are shown. Choose "Custom…" for other ids.',
      catalogLoading: 'Reading available models…',
      manualProvider: 'Provider id',
      manualModel: 'Model id',
      currentOnly: '(current value is not in the catalog)',
      custom: 'Custom…',
      backToSelect: 'Back to dropdown',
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
.mf-btn-link { padding: 2px 4px; color: var(--dsw-alias-state-business-primary); font-size: 11px; }
.mf-custom { display: flex; align-items: center; gap: 6px; }
.mf-custom .mf-input { flex: 1; min-width: 0; }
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

    // QuWork's adjustable reasoning families accept off/low/high/max (verified
    // by the adapter's own comparison experiment); non-adjustable families
    // declare no efforts and fall back to the generic low/medium/high list.
    const QUWORK_EFFORTS = [
      { id: 'off', name: 'Off (关)' },
      { id: 'low', name: 'Low (低)' },
      { id: 'high', name: 'High (高)' },
      { id: 'max', name: 'Max (极高)' },
    ]

    // Codex reasoning levels mirror the live Host catalog cache. A model only
    // exposes the levels it actually supports.
    const CODEX_LEVELS = {
      low: { id: 'low', name: 'Low (低)' },
      medium: { id: 'medium', name: 'Medium (中)' },
      high: { id: 'high', name: 'High (高)' },
      xhigh: { id: 'xhigh', name: 'XHigh (极高)' },
      max: { id: 'max', name: 'Max (最大)' },
      ultra: { id: 'ultra', name: 'Ultra (自动委派)' },
    }
    const codexEfforts = (...levels) => levels.map((level) => CODEX_LEVELS[level]).filter(Boolean)
    const CODEX_ALL = codexEfforts('low', 'medium', 'high', 'xhigh', 'max', 'ultra')
    const CODEX_NO_ULTRA = codexEfforts('low', 'medium', 'high', 'xhigh', 'max')

    // QwenWork supplies its catalog dynamically via `chat-modes-v2`; the
    // profile can hide individual models, and the global site needs a separate
    // login, so neither provider is guaranteed to appear in the Host catalog.
    // These ids/names mirror the live CN catalog. Thinking levels map to the
    // effort ids the failover settings use; models without a thinking policy
    // get the generic low/medium/high list.
    const QWEN_LEVELS = {
      low: { id: 'low', name: 'Low (低)' },
      medium: { id: 'medium', name: 'Medium (中)' },
      high: { id: 'high', name: 'High (高)' },
      xhigh: { id: 'xhigh', name: 'XHigh (极高)' },
      max: { id: 'max', name: 'Max (最大)' },
    }
    const qwEfforts = (...levels) => levels.map((level) => QWEN_LEVELS[level]).filter(Boolean)
    const QW_GENERIC = qwEfforts('low', 'medium', 'high')
    const QW_LOW_HIGH = qwEfforts('low', 'high')
    const QW_LOW_HIGH_MAX = qwEfforts('low', 'high', 'max')
    const QW_LOW_MED_XHIGH = qwEfforts('low', 'medium', 'xhigh')
    const QWENWORK_MODELS = [
      { id: 'flash', name: '标准 (Standard)', reasoning: { efforts: QW_GENERIC } },
      { id: 'pro', name: '高级 (Pro)', reasoning: { efforts: QW_LOW_HIGH_MAX } },
      { id: 'qwen4-max', name: 'Qwen4-Max', reasoning: { efforts: QW_LOW_HIGH_MAX } },
      { id: 'qwen3.8-max-preview', name: 'Qwen3.8-Max', reasoning: { efforts: QW_LOW_MED_XHIGH } },
      { id: 'qwen3.8-flash', name: 'Qwen3.8-Flash', reasoning: { efforts: QW_LOW_MED_XHIGH } },
      { id: 'minimax-m4', name: 'MiniMax-M4', reasoning: { efforts: QW_LOW_HIGH } },
      { id: 'step-5', name: 'Step-5', reasoning: { efforts: QW_LOW_HIGH_MAX } },
      { id: 'glm-5.4', name: 'GLM-5.4', reasoning: { efforts: QW_LOW_HIGH_MAX } },
      { id: 'ling-3.1-flash', name: 'Ling-3.1-Flash', reasoning: { efforts: QW_GENERIC } },
      { id: 'deepseek-flash', name: 'DeepSeek-V4.1-Flash', reasoning: { efforts: QW_LOW_HIGH_MAX } },
      { id: 'deepseek-v4-pro', name: 'Deepseek-V4-Pro', reasoning: { efforts: QW_LOW_HIGH_MAX } },
      { id: 'glm-5.3', name: 'GLM-5.3', reasoning: { efforts: QW_LOW_HIGH_MAX } },
      { id: 'glm-5.3-flash', name: 'GLM-5.3-Flash', reasoning: { efforts: QW_LOW_HIGH_MAX } },
      { id: 'kimi-k3.1-pro', name: 'Kimi-K3.1-Pro', reasoning: { efforts: QW_LOW_HIGH_MAX } },
      { id: 'minimax-m3.1-flash', name: 'MiniMax-M3.1-Flash', reasoning: { efforts: QW_GENERIC } },
    ]

    // dsh-connect-workbuddy registers two routes: `workbuddy` (CN) and
    // `workbuddy-global` (international, display name "WorkBuddy Global").
    // The global catalog is fetched dynamically and only lists the models
    // enabled in the profile, so mirror the global roster here as a fallback
    // to keep the provider and its models selectable even when the Host
    // catalog omits the route (e.g. before that region is logged in).
    const WORKBUDDY_GLOBAL_MODELS = [
      { id: 'fast-model', name: 'Fast' },
      { id: 'balanced-model', name: 'Balanced' },
      { id: 'primary-model', name: 'Primary' },
      { id: 'hy4-preview', name: 'Hy4 Preview' },
      { id: 'hy3', name: 'Hy3' },
      { id: 'deepseek-v4.1-flash', name: 'DeepSeek-V4.1-Flash' },
      { id: 'deepseek-v4.1-flash-sg', name: 'DeepSeek-V4.1-Flash (SG)' },
      { id: 'gpt-6-astra', name: 'GPT-6-Astra' },
      { id: 'gpt-6.1-sol', name: 'GPT-6.1-Sol' },
      { id: 'gpt-6-sol', name: 'GPT-6-Sol' },
      { id: 'gpt-6-luna', name: 'GPT-6-Luna' },
      { id: 'gpt-5.6-sol', name: 'GPT-5.6-Sol' },
      { id: 'gpt-5.6-terra', name: 'GPT-5.6-Terra' },
      { id: 'gpt-5.6-luna', name: 'GPT-5.6-Luna' },
      { id: 'gpt-5.5', name: 'GPT-5.5' },
      { id: 'gpt-5.4', name: 'GPT-5.4' },
      { id: 'grok-4.7', name: 'Grok-4.7' },
      { id: 'gemini-3.8-flash', name: 'Gemini-3.8-Flash' },
      { id: 'glm-5.3-flash', name: 'GLM-5.3-Flash' },
      { id: 'glm-5.3', name: 'GLM-5.3' },
      { id: 'glm-5.2', name: 'GLM-5.2' },
      { id: 'minimax-m3.1-flash', name: 'MiniMax-M3.1-Flash' },
      { id: 'kimi-k3.1-pro', name: 'Kimi-K3.1-Pro' },
      { id: 'kimi-k3.1-pro-highspeed', name: 'Kimi-K3.1-Pro-Highspeed' },
      { id: 'kimi-k3', name: 'Kimi-K3' },
      { id: 'max-model', name: 'Max' },
      { id: 'hy4std', name: 'Hy4' },
      { id: 'hy4.1-flash', name: 'Hy4.1 Flash' },
      { id: 'hy4.1-flash-paid', name: 'Hy4.1 Flash (Paid)' },
      { id: 'kimi-k3.2-flash', name: 'Kimi-K3.2-Flash' },
      { id: 'kimi-k3.2-flash-paid', name: 'Kimi-K3.2-Flash (Paid)' },
      { id: 'gpt-6.3-astra', name: 'GPT-6.3-Astra' },
      { id: 'gpt-6.2-astra', name: 'GPT-6.2-Astra' },
      { id: 'gpt-6.2-sol', name: 'GPT-6.2-Sol' },
      { id: 'gpt-6.1-terra', name: 'GPT-6.1-Terra' },
      { id: 'gemini-4-carbon', name: 'Gemini 4 Carbon' },
      { id: 'gemini-4-neon', name: 'Gemini 4 Neon' },
      { id: 'gemini-helium', name: 'Gemini Helium' },
      { id: 'gemini-4-hydrogen', name: 'Gemini-4-Hydrogen' },
      { id: 'gemini-4-argon', name: 'Gemini-4-Argon' },
      { id: 'glm-5.4', name: 'GLM-5.4' },
      { id: 'minimax-m4', name: 'MiniMax-M4' },
      { id: 'qwen4-max', name: 'Qwen4-Max' },
      { id: 'step-5', name: 'Step-5' },
    ]

    const DEFAULT_GROUPS = [
      {
        id: 'openai-codex',
        name: 'OpenAI Codex',
        models: [
          { id: 'gpt-6.2-sol', name: 'GPT-6.2 Sol', reasoning: { efforts: CODEX_ALL } },
          { id: 'gpt-6.2-astra', name: 'GPT-6.2 Astra', reasoning: { efforts: CODEX_ALL } },
          { id: 'gpt-6.1-terra', name: 'GPT-6.1 Terra', reasoning: { efforts: CODEX_ALL } },
          { id: 'gpt-6.1-sol', name: 'GPT-6.1 Sol', reasoning: { efforts: CODEX_ALL } },
          { id: 'gpt-6-astra', name: 'GPT-6 Astra', reasoning: { efforts: CODEX_ALL } },
          { id: 'gpt-6-sol', name: 'GPT-6 Sol', reasoning: { efforts: CODEX_ALL } },
          { id: 'gpt-6-luna', name: 'GPT-6 Luna', reasoning: { efforts: CODEX_NO_ULTRA } },
          { id: 'gpt-5.6-sol', name: 'GPT-5.6 Sol', reasoning: { efforts: CODEX_ALL } },
          { id: 'gpt-5.6-terra', name: 'GPT-5.6 Terra', reasoning: { efforts: CODEX_ALL } },
          { id: 'gpt-5.6-luna', name: 'GPT-5.6 Luna', reasoning: { efforts: CODEX_NO_ULTRA } },
        ],
      },
      {
        id: 'workbuddy',
        name: 'WorkBuddy',
        models: [
          { id: 'hy4flash-free', name: 'Hy4 Flash Free' },
          { id: 'deepseek-v4.1-flash', name: 'DeepSeek V4.1 Flash' },
        ],
      },
      {
        id: 'workbuddy-global',
        name: 'WorkBuddy Global',
        models: WORKBUDDY_GLOBAL_MODELS,
      },
      {
        id: 'trae',
        name: 'Trae',
        models: [
          { id: 'DeepSeek-V4-Pro-Official', name: 'DeepSeek V4 Pro Official' },
        ],
      },
      {
        id: 'qoder-global',
        name: 'Qoder Global',
        models: [
          { id: 'dfmodel', name: 'DeepSeek Flash (dfmodel)' },
        ],
      },
      // Token Harbor is a profile-defined provider (not shipped with DSH), so it
      // is not part of the Host catalog's built-in groups. Keep it in the
      // built-in list with its real provider ids — `token-harbor` /
      // `token-harbor-2` — so it stays selectable even when catalog loading
      // fails or the profile was added after the page was opened.
      {
        id: 'token-harbor',
        name: 'Token Harbor',
        models: [
          { id: 'deepseek-v4.1-flash:free', name: 'DeepSeek V4.1 Flash (free)' },
          { id: 'mimo-v2.6-flash:free', name: 'MiMo V2.6 Flash (free)' },
        ],
      },
      {
        id: 'token-harbor-2',
        name: 'Token Harbor（账号 2）',
        models: [
          { id: 'deepseek-v4.1-flash:free', name: 'DeepSeek V4.1 Flash (free)' },
          { id: 'mimo-v2.6-flash:free', name: 'MiMo V2.6 Flash (free)' },
        ],
      },
      // QuWork is supplied by the @local/dsh-connect-quwork plugin through a
      // custom llm adapter (provider id `qurwork`, note the spelling). It is a
      // profile/plugin-defined route that the Host catalog does not expose, so
      // mirror its model list here as a fallback. The adjustable reasoning
      // families accept off/low/high/max; the others declare no efforts.
      {
        id: 'qurwork',
        name: 'QuWork',
        models: [
          { id: 'deepseek-flash', name: 'DeepSeek-V4.1-Flash', reasoning: { efforts: QUWORK_EFFORTS } },
          { id: 'deepseek-v4-pro', name: 'DeepSeek-V4-Pro', reasoning: { efforts: QUWORK_EFFORTS } },
          { id: 'deepseek-v4-flash', name: 'DeepSeek-V4-Flash', reasoning: { efforts: QUWORK_EFFORTS } },
          { id: 'glm-5.3-flash', name: 'GLM-5.3-Flash', reasoning: { efforts: QUWORK_EFFORTS } },
          { id: 'glm-5.2', name: 'GLM-5.2', reasoning: { efforts: QUWORK_EFFORTS } },
          { id: 'kimi-k2.7-code', name: 'Kimi-K2.7-Code' },
          { id: 'kimi-k3', name: 'Kimi-K3' },
          { id: 'qwen3.8-max', name: 'Qwen3.8-Max', reasoning: { efforts: QUWORK_EFFORTS } },
          { id: 'qwen3.8-flash', name: 'Qwen3.8-Flash', reasoning: { efforts: QUWORK_EFFORTS } },
          { id: 'qwen3.7-plus', name: 'Qwen3.7-Plus', reasoning: { efforts: QUWORK_EFFORTS } },
          { id: 'MiniMax-M2.5', name: 'MiniMax-M2.5' },
          { id: 'Doubao-Seed-2.0-Code', name: 'Doubao-Seed-2.0-Code' },
        ],
      },
      // dsh-qwenwork-connect registers two provider ids: `qwenwork` (CN) and
      // `qwenwork-intl` (global). Both use the same dynamic chat-modes-v2
      // catalog, which the Host may omit entirely until that site is logged
      // in — mirror the model list here so both stay selectable.
      {
        id: 'qwenwork',
        name: 'QwenWork',
        models: QWENWORK_MODELS,
      },
      {
        id: 'qwenwork-intl',
        name: 'QwenWork Global',
        models: QWENWORK_MODELS,
      },
    ]

    /**
     * Built-in groups are always merged into the Host catalog. The catalog can
     * omit a provider entirely (profile-only routes) or list only a subset of
     * its models (e.g. Codex models hidden by the user's `disabledModels`), so
     * a catalog group never suppresses the built-in models for the same
     * provider. Matching is by id OR display name. Models are unioned by id,
     * with the first definition winning so catalog metadata is retained.
     */
    function mergeGroups(primary, fallback) {
      const result = (Array.isArray(primary) ? primary : []).map((group) => ({
        ...group,
        models: Array.isArray(group?.models) ? group.models.slice() : [],
      }))
      const find = (groups, group) => groups.find((candidate) => candidate
        && (group.id && candidate.id === group.id || group.name && candidate.name === group.name))
      for (const group of fallback || []) {
        if (!group || (!group.id && !group.name)) continue
        const target = find(result, group)
        if (target) {
          const known = new Set(target.models.filter((m) => m && m.id).map((m) => m.id))
          for (const model of group.models || []) {
            if (model && model.id && !known.has(model.id)) target.models.push(model)
          }
        } else {
          result.push({ ...group, models: Array.isArray(group.models) ? group.models.slice() : [] })
        }
      }
      return result
    }

    /**
     * Find a group by provider id OR by display name. Existing failover chains
     * store the display name (`Token Harbor`) rather than the provider id
     * (`token-harbor`); matching both keeps the model dropdown populated for
     * those rows instead of silently showing an empty list.
     */
    function findGroup(groups, provider) {
      const effectiveGroups = (groups && groups.length > 0) ? groups : DEFAULT_GROUPS
      if (!provider) return undefined
      return effectiveGroups.find((candidate) => candidate
        && (candidate.id === provider || candidate.name === provider))
    }

    function modelsOf(groups, provider) {
      const group = findGroup(groups, provider)
      return group && Array.isArray(group.models) ? group.models : []
    }

    function effortsOf(groups, provider, model) {
      const entry = modelsOf(groups, provider).find((candidate) => candidate && candidate.id === model)
      const efforts = entry && entry.reasoning ? entry.reasoning.efforts : undefined
      if (Array.isArray(efforts) && efforts.length > 0) return efforts
      return [
        { id: 'low', name: 'Low (低)' },
        { id: 'medium', name: 'Medium (中)' },
        { id: 'high', name: 'High (高)' },
      ]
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

    /**
     * A dropdown-first field with an escape hatch to manual entry.
     *
     * Always renders a <select> for the common case; an extra "Custom…"
     * option switches to a free-text input so any provider/model/effort id can
     * still be used. The current value is always offered even if it is not in
     * the option list, so existing configs never silently change on load.
     */
    function SmartSelect({ value, options, disabled, placeholder, t, onChange }) {
      const [custom, setCustom] = React.useState(false)
      const list = Array.isArray(options) ? options : []
      const inList = list.some((option) => option && option.id === value)
      const valueNode = value && !inList
        ? h('option', { key: `current:${value}`, value }, `${value} ${t('currentOnly')}`)
        : null
      const select = h('select', {
        className: 'mf-input',
        value,
        disabled,
        onChange: (event) => {
          const next = event.target.value
          if (next === '__custom__') setCustom(true)
          else onChange(next)
        },
      },
      h('option', { value: '' }, placeholder || t('effortDefault')),
      valueNode,
      ...list.map((option) => h('option', { key: option.id, value: option.id }, option.name || option.id)),
      h('option', { value: '__custom__' }, t('custom')),
      )
      if (custom) {
        return h('div', { className: 'mf-custom' },
          h('input', {
            className: 'mf-input',
            value,
            disabled,
            placeholder,
            onChange: (event) => onChange(event.target.value),
          }),
          h('button', {
            type: 'button',
            className: 'mf-btn mf-btn-link',
            disabled,
            title: t('backToSelect'),
            onClick: () => setCustom(false),
          }, t('backToSelect')),
        )
      }
      return select
    }

    /** One editable chain row. */
    function ChainRow(props) {
      const { index, row, groups, disabled, t, onChange, onMove, onRemove, isFirst, isLast } = props
      const models = modelsOf(groups, row.provider)
      const efforts = effortsOf(groups, row.provider, row.model)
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
            h(SmartSelect, {
              value: row.provider,
              options: groups.map((group) => ({ id: group.id, name: group.name || group.id })),
              disabled,
              placeholder: t('manualProvider'),
              t,
              onChange: (value) => set({ provider: value, model: '', reasoningEffort: '' }),
            }),
          ),
          h('label', { className: 'mf-field' },
            h('span', { className: 'mf-label' }, t('model')),
            h(SmartSelect, {
              value: row.model,
              options: models.map((model) => ({ id: model.id, name: model.name || model.id })),
              disabled,
              placeholder: t('manualModel'),
              t,
              onChange: (value) => set({ model: value, reasoningEffort: '' }),
            }),
          ),
          h('label', { className: 'mf-field' },
            h('span', { className: 'mf-label' }, t('effort')),
            h(SmartSelect, {
              value: row.reasoningEffort,
              options: efforts.map((effort) => ({ id: effort.id, name: effort.name || effort.id })),
              disabled,
              placeholder: t('effortDefault'),
              t,
              onChange: (value) => set({ reasoningEffort: value }),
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
      // The Host catalog is authoritative for the models it returns, but it can
      // omit profile-only providers (Token Harbor) or fail entirely. Merge the
      // built-in groups so those options are never missing from the dropdown.
      const groups = mergeGroups(catalogState.groups, DEFAULT_GROUPS)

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
                h(SmartSelect, {
                  value: newProvider,
                  options: groups.map((group) => ({ id: group.id, name: group.name || group.id })),
                  disabled,
                  placeholder: t('manualProvider'),
                  t,
                  onChange: (value) => { setNewProvider(value); setNewModel('') },
                }),
              ),
              h('label', { className: 'mf-field' },
                h('span', { className: 'mf-label' }, t('model')),
                h(SmartSelect, {
                  value: newModel,
                  options: newModels.map((model) => ({ id: model.id, name: model.name || model.id })),
                  disabled,
                  placeholder: t('manualModel'),
                  t,
                  onChange: (value) => setNewModel(value),
                }),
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
