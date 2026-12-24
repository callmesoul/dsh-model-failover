/**
 * @local/dsh-model-failover
 *
 * Ordered model failover for DeepSeek Harness.
 *
 * Design:
 *  - Seamless same-turn failover is implemented as an `llm/stream` waterfall
 *    listener. It wraps the stream lazily and only buffers chunks until the
 *    first real output byte. If the current node fails before emitting
 *    anything, the listener re-invokes `ctx.llm.stream` on the next chain node
 *    with a fresh options object marked in a WeakSet so our own listener does
 *    not recurse. Streaming latency is preserved after the first chunk.
 *  - When a switch happens we call `agent.model.select()` immediately, so the
 *    session log and UI reflect the new model from the next step. The current
 *    step's preparedCall is NOT mutated (forbidden by dsh-agent-loop).
 *  - dsh-codex-subscription has no account pool, so this plugin atomically
 *    advances its credential vault's activeId and retries the same model until
 *    every Codex account has failed. Other providers keep using their own
 *    built-in account pools.
 *  - A failure is classified before it is acted on. Only account-scoped failures
 *    (quota, auth, invalid credentials) may spend an account or advance the
 *    chain; transient ones (dropped connection, upstream 5xx, timeout, or an
 *    unclassifiable error thrown while sending) are retried on the same account
 *    instead, because otherwise a network blip burns healthy accounts and can
 *    walk the chain while the current account still has quota.
 *  - Node-scoped failures — the adapter cannot serve this request, the model
 *    lacks a requested capability, or the provider has no usable credentials —
 *    cannot be fixed by retrying or by rotating accounts, so they skip straight
 *    to the next chain node.
 *  - A session can use any model the catalog offers, not only the ones currently
 *    saved in the chain. When its model is not in the chain, the request itself
 *    is the temporary head and the configured chain follows as its fallbacks.
 *
 * @module @local/dsh-model-failover
 */

import { Config, DEFAULT_CHAIN } from './config.js'

export const name = 'dsh-model-failover'
// Only the services actually touched: provider-neutral streaming and the
// credential record used for Codex account rotation. Injecting unused services
// would make the plugin wait on them at startup for no reason.
export const inject = ['llm', 'credentials']

export { Config, DEFAULT_CHAIN }

const CODEX_PROVIDER = 'openai-codex'
const CODEX_ACCOUNT_VAULT_KEY = 'codex-subscription/accounts'

/**
 * Failure codes that implicate the *account* serving the request: it is out of
 * capacity, its credentials are stale, or its workspace revoked access. Only
 * these justify burning an account and moving to the next one.
 */
const ACCOUNT_CODES = new Set([
  'QUOTA', 'ACCOUNT_QUOTA', 'quota_exceeded', 'hard_credit', 'soft_rate',
  'AUTH', 'ACCOUNT_TOKEN_INVALID', 'INVALID_CREDENTIAL',
])

/**
 * Failure codes that usually mean "try that request again", not "this account
 * is spent": transport hiccups, upstream 5xx, timeouts and unclassifiable
 * provider errors.
 *
 * `PI_AI_ERROR` is deliberately in both worlds. dsh-llm-pi-ai produces it when
 * the upstream fails without leaving an attributable reason, which covers two
 * very different situations:
 *  - a terminal finish chunk, i.e. the provider itself ended the stream with an
 *    error (`finish_reason: "error"`). Quota exhaustion looks exactly like this,
 *    so it is treated as account-scoped.
 *  - a thrown error while sending, before a single event arrived. That is a
 *    network/preflight blip and must never burn an account or skip a model.
 * `classifyFailure` separates them with the `thrown` flag.
 */
const TRANSIENT_CODES = new Set([
  'PI_AI_ERROR', 'SERVER', 'TIMEOUT', 'TRANSPORT', 'STREAM_CLOSED',
  'EMPTY_RESPONSE', 'MALFORMED_RESPONSE', 'RATE_LIMIT', 'UNKNOWN',
])

/**
 * Failure codes that mean the *node* cannot serve this request at all: its
 * adapter is incompatible with this DSH build, the model lacks a requested
 * capability, or the provider has no usable credentials. Retrying the same
 * node or burning a sibling account would fail identically, so these skip
 * straight to the next chain node.
 *
 * `INVALID_ATTACHMENT_REF` belongs here because a provider adapter can build a
 * malformed image request target of its own (for example an outdated adapter
 * passing the wrong target fields), which makes every image-bearing request
 * fail before any network call. That is a defect of this node, not of the
 * account or the request as a whole: the next node uses its own adapter and
 * normally accepts the same history.
 */
const NODE_CODES = new Set([
  'INVALID_ATTACHMENT_REF',
  'NO_ADAPTER', 'MISSING_CREDENTIAL', 'NO_CREDENTIAL_STORE',
  'UNKNOWN_MODEL', 'MODEL_UNSUPPORTED',
  'UNSUPPORTED_CONTENT', 'UNSUPPORTED_OPTION', 'UNSUPPORTED_REASONING_EFFORT',
  'INVALID_CONFIG', 'INVALID_MODEL_CONTEXT', 'INVALID_MODEL_INFO',
  'INVALID_MODEL_MAX_TOKENS', 'INVALID_MODEL_REASONING',
])

/** Codes that must never trigger a chain advance. */
const NON_FAILOVER_CODES = new Set([
  'CONTEXT_WINDOW_EXCEEDED', 'MODEL_SWITCH_COMPACTION_FAILED',
])

/** Message substrings that identify a terminal quota failure. */
const FAILOVER_MESSAGE_PATTERNS = [
  'insufficient quota', 'insufficient balance', 'insufficient credit',
  'quota exceeded', 'quota exhausted', 'usage limit',
  'you have hit your chatgpt usage limit',
]

function sameNode(a, b) {
  if (!a || !b) return false
  return a.provider === b.provider && a.model === b.model
}

function nodeLabel(node) {
  if (!node) return '(none)'
  return node.label || `${node.provider}/${node.model}`
}

function isEmittedChunk(chunk) {
  // Only a real answer — prose or a tool call — commits the attempt.
  //
  // Reasoning is deliberately excluded. The harness assembler keeps one block
  // per index and ignores deltas for an index it already closed, so reasoning
  // that reached the consumer cannot be retracted when a failover follows: the
  // replacement attempt would be swallowed by the failed attempt's blocks.
  // Reasoning is therefore held back and flushed the moment the answer starts
  // (see `runNode`), which is what lets a provider that dies mid-thinking still
  // hand over to the next chain node — the exact shape a quota exhaustion takes.
  return chunk?.type === 'text-delta' || chunk?.type === 'tool-call-delta'
}

function failureOf(chunk) {
  if (chunk?.type === 'finish' && (chunk.reason?.kind === 'error' || chunk.reason?.kind === 'aborted')) {
    return chunk.reason.failure || { code: chunk.reason.kind, message: '' }
  }
  return null
}

/**
 * Classify a terminal failure.
 *
 * `'none'`      — the request must not fail over (context overflow, or a
 *                 failure neither the defaults nor the config recognise).
 * `'account'`   — the account serving the request is spent: rotate to the next
 *                 account of the same model before touching the chain.
 * `'transient'` — the request itself failed (network, upstream 5xx, opaque
 *                 provider error): retry the same account first, because burning
 *                 an account over a blip is exactly what skipped healthy
 *                 accounts before.
 * `'node'`      — this node cannot serve the request (adapter incompatibility,
 *                 missing credential, unsupported model/option): skip straight
 *                 to the next chain node without retrying or spending accounts.
 *
 * @param {object} failure - LlmFailure from a finish chunk or a thrown error.
 * @param {object} settings - Effective plugin config.
 * @param {boolean} [thrown] - True when the failure was a thrown error, i.e. it
 *   happened while sending/before any event arrived.
 * @returns {'none'|'account'|'transient'|'node'}
 */
function classifyFailure(failure, settings, thrown = false) {
  if (!failure) return 'none'
  const code = String(failure.code || '')
  if (NON_FAILOVER_CODES.has(code)) return 'none'

  // Checked before the config so listing `PI_AI_ERROR` in `failoverCodes` (the
  // default does) cannot turn a dropped connection into a burned account: the
  // code is ambiguous by construction and only the throw/finish distinction can
  // tell the two meanings apart.
  if (code === 'PI_AI_ERROR') return thrown ? 'transient' : 'account'

  // An explicitly configured code is a deliberate statement that it ends the
  // node, so it outranks the built-in classification. This is the escape hatch
  // for "my provider reports capacity problems as SERVER".
  if ((settings.failoverCodes || []).includes(code)) return 'account'

  if (ACCOUNT_CODES.has(code)) return 'account'
  if (TRANSIENT_CODES.has(code)) return 'transient'
  if (NODE_CODES.has(code)) return 'node'

  const detail = String(failure.message || '')
  if (!detail) return 'none'
  const lower = detail.toLowerCase()
  const matched = [...FAILOVER_MESSAGE_PATTERNS, ...(settings.failoverMessagePatterns || [])]
    .some((pattern) => lower.includes(String(pattern).toLowerCase()))
  return matched ? 'account' : 'none'
}

/** Abortable sleep used between transient retries. */
function sleep(ms, signal) {
  if (!(ms > 0) || signal?.aborted) return Promise.resolve()
  return new Promise((resolve) => {
    // Deliberately not unref'd: a pending retry is real work, and letting the
    // event loop drain here would silently drop the request.
    const timer = setTimeout(done, ms)
    function done() {
      clearTimeout(timer)
      signal?.removeEventListener?.('abort', done)
      resolve()
    }
    signal?.addEventListener?.('abort', done, { once: true })
  })
}

/**
 * Unwrap a live config reference (`volatile()`) into its current plain value.
 * A volatile field is served as `{ get() }` rather than the value itself, so
 * reading it directly would silently look empty.
 * @param {unknown} value - Config field, volatile or plain.
 * @returns {unknown}
 */
function unwrapVolatile(value) {
  return value !== null && typeof value === 'object' && typeof value.get === 'function'
    ? value.get()
    : value
}

/**
 * Build a normalized chain from config with validation.
 * The chain is volatile, so this must be called at use time rather than once at
 * startup: a settings edit re-resolves the ref in place without re-running
 * `apply`.
 * @param {object} config - Plugin config.
 * @returns {Array<object>}
 */
function buildChain(config) {
  const raw = unwrapVolatile(config?.chain)
  const chain = Array.isArray(raw) && raw.length > 0 ? raw : DEFAULT_CHAIN
  return chain
    .filter((node) => node && typeof node.provider === 'string' && typeof node.model === 'string')
    .map((node) => ({
      provider: node.provider,
      model: node.model,
      ...(node.reasoningEffort ? { reasoningEffort: node.reasoningEffort } : {}),
      ...(node.label ? { label: node.label } : {}),
    }))
}

/**
 * Find the chain index matching a provider/model selection.
 * @param {Array<object>} chain - Ordered chain.
 * @param {object} selection - Object with provider/model fields.
 * @returns {number} index, or -1 when the request is outside the chain.
 */
function findChainIndex(chain, selection) {
  if (!selection) return -1
  return chain.findIndex((node) =>
    node.provider === selection.provider && node.model === selection.model)
}

/**
 * Plan the failover route for one selection without rewriting the configured
 * chain. A selection already in the chain starts at its own position, so only
 * the models after it are fallbacks. A selection outside the chain becomes a
 * temporary head: rotating its accounts still retries the same model, and once
 * those are exhausted the configured chain is tried from the first node.
 *
 * The head keeps the request's reasoning effort because it represents that
 * exact request, not a user-configured chain entry.
 *
 * @param {Array<object>} chain - Ordered configured chain.
 * @param {object} selection - Requested provider/model (and reasoning effort).
 * @returns {{nodes: Array<object>, startIndex: number}|null}
 */
function planFailoverRoute(chain, selection) {
  if (!selection || typeof selection.provider !== 'string' || typeof selection.model !== 'string') return null
  const match = findChainIndex(chain, selection)
  if (match >= 0) return { nodes: chain, startIndex: match }
  const head = {
    provider: selection.provider,
    model: selection.model,
    ...(selection.reasoningEffort !== undefined ? { reasoningEffort: selection.reasoningEffort } : {}),
  }
  return { nodes: [head, ...chain], startIndex: 0 }
}

/**
 * Consume a source stream, yielding chunks in real time once the answer starts.
 *
 * Everything before the first answer chunk — block starts, usage, and reasoning
 * deltas — is buffered, so a provider that dies mid-thinking can still hand the
 * request to the next chain node. Buffering is bounded by `reasoningGrace`, the
 * { chars, ms } window after which the held chunks are flushed and the attempt
 * is committed: reasoning that reached the consumer can no longer be retracted
 * (the harness keeps one block per index), so past that point a failover would
 * only produce a silently empty reply.
 *
 * When a terminal failure lands before the attempt is committed, the failure and
 * the buffered chunks are stored in `state` and nothing is yielded, letting the
 * caller try the next chain node.
 */
async function* runNode(source, state, reasoningGrace) {
  const buffered = []
  let reasoningChars = 0
  let reasoningSince = 0
  let started = false

  const commit = function* commit() {
    if (started) return
    started = true
    state.emitted = true
    yield* buffered
    buffered.length = 0
  }

  for await (const chunk of source) {
    const failure = failureOf(chunk)
    if (failure && !started) {
      state.failure = failure
      state.chunks = [...buffered, chunk]
      return
    }
    if (isEmittedChunk(chunk)) {
      yield* commit()
      yield chunk
      continue
    }
    if (started) {
      yield chunk
      continue
    }
    if (chunk?.type === 'reasoning-delta') {
      reasoningChars += chunk.text?.length || 0
      if (reasoningSince === 0) reasoningSince = Date.now()
      const overChars = reasoningGrace.chars > 0 && reasoningChars >= reasoningGrace.chars
      const overMs = reasoningGrace.ms > 0 && Date.now() - reasoningSince >= reasoningGrace.ms
      if (overChars || overMs) {
        yield* commit()
        yield chunk
        continue
      }
    }
    buffered.push(chunk)
  }
  state.chunks = buffered
  if (!started) yield* buffered
}

/** Copy request options without touching the frozen original. */
function copyOptions(options, node) {
  const copy = { ...options, provider: node.provider, model: node.model }
  if (node.reasoningEffort !== undefined) copy.reasoningEffort = node.reasoningEffort
  else delete copy.reasoningEffort
  return copy
}

function normalizeThrown(error) {
  if (!error) return null
  if (typeof error === 'object') {
    if (error.failure) return error.failure
    if (error.code) return { message: String(error.message || ''), code: String(error.code) }
  }
  return { message: String(error), code: 'UNKNOWN' }
}

function codexVaultPayload(record) {
  const payload = record?.kind === 'grant' ? record.payload : null
  if (payload?.version !== 1 || typeof payload.activeId !== 'string' || !Array.isArray(payload.accounts)) return null
  if (!payload.accounts.every((account) => account && typeof account.id === 'string')) return null
  if (!payload.accounts.some((account) => account.id === payload.activeId)) return null
  return payload
}

function nextCodexAccount(payload, triedIds) {
  triedIds.add(payload.activeId)
  const start = payload.accounts.findIndex((account) => account.id === payload.activeId)
  for (let offset = 1; offset < payload.accounts.length; offset += 1) {
    const account = payload.accounts[(start + offset) % payload.accounts.length]
    if (!triedIds.has(account.id)) return account
  }
  return null
}

/**
 * Read the account id that the next Codex request would use, so the rotation
 * can compare-and-swap against the account that actually served the failed
 * request. Returns null when the vault is unreadable (fail open, no CAS).
 */
async function activeCodexAccountId(credentials) {
  if (!credentials || typeof credentials.readRecord !== 'function') return null
  try {
    const payload = codexVaultPayload(await credentials.readRecord(CODEX_ACCOUNT_VAULT_KEY))
    return payload ? payload.activeId : null
  } catch {
    return null
  }
}

/**
 * Atomically select the next untried Codex account while preserving any
 * concurrent refresh-token updates stored in the same credential record.
 *
 * - The mutator re-reads the record inside the credentials lock, so a refresh
 *   that landed meanwhile is never overwritten by a stale snapshot.
 * - When `usedAccountId` is known and the record's `activeId` already moved
 *   away from it, another actor (manual switch or a concurrent failure in
 *   another session) rotated first: adopt that choice instead of rotating
 *   again, which would skip an account.
 * - A vault whose schema/version is unknown is left untouched (fail closed).
 */
async function rotateCodexAccount(credentials, triedIds, usedAccountId) {
  if (!credentials || typeof credentials.readRecord !== 'function' || typeof credentials.modifyRecord !== 'function') return null
  if (usedAccountId) triedIds.add(usedAccountId)

  let result = null
  await credentials.modifyRecord(CODEX_ACCOUNT_VAULT_KEY, async (current) => {
    const payload = codexVaultPayload(current)
    if (!payload || payload.accounts.length < 2) return current
    if (usedAccountId && payload.activeId !== usedAccountId && !triedIds.has(payload.activeId)) {
      // Somebody else already moved the active account to one we have not
      // tried: retry with it instead of rotating again, so no account is
      // skipped. A bounce back to an account this request already burned falls
      // through to our own rotation below.
      triedIds.add(payload.activeId)
      result = { id: payload.activeId, label: accountLabel(payload, payload.activeId), total: payload.accounts.length, switched: false }
      return current
    }
    const account = nextCodexAccount(payload, triedIds)
    if (!account) return current
    result = { id: account.id, label: accountLabel(payload, account.id), total: payload.accounts.length, switched: true }
    return {
      ...current,
      payload: { ...payload, activeId: account.id },
    }
  })
  return result
}

function accountLabel(payload, id) {
  const account = payload.accounts.find((candidate) => candidate.id === id)
  return account && typeof account.label === 'string' ? account.label : ''
}

export async function apply(ctx, config = {}) {
  const settings = {
    seamless: config.seamless !== false,
    codexAccountRotation: config.codexAccountRotation !== false,
    recordSelection: config.recordSelection !== false,
    notify: config.notify !== false,
    failoverCodes: Array.isArray(config.failoverCodes) ? config.failoverCodes : [],
    failoverMessagePatterns: Array.isArray(config.failoverMessagePatterns) ? config.failoverMessagePatterns : [],
    reasoningGrace: {
      chars: Number.isFinite(config.reasoningGraceChars) ? Math.max(0, config.reasoningGraceChars) : 1200,
      ms: Number.isFinite(config.reasoningGraceMs) ? Math.max(0, config.reasoningGraceMs) : 3000,
    },
    transientRetries: Number.isFinite(config.transientRetries) ? Math.max(0, Math.floor(config.transientRetries)) : 2,
    transientRetryDelayMs: Number.isFinite(config.transientRetryDelayMs) ? Math.max(0, config.transientRetryDelayMs) : 1500,
    advanceOnTransient: config.advanceOnTransient === true,
  }
  /**
   * The chain as configured right now.
   *
   * `chain` is a volatile config field, so a settings edit replaces the value in
   * place without re-running `apply`. Rebuilding it per request keeps the UI
   * authoritative instead of pinning whatever was configured at load time.
   */
  function currentChain() {
    return buildChain(config)
  }

  /** Options objects created by our own fallback calls (never intercepted again). */
  const ownCalls = new WeakSet()
  /** Last agent reference per session, for durable selection recording. */
  const sessionAgentByKey = new Map()

  function keyFor(options) {
    return options?.sessionId || null
  }

  function log(level, message) {
    if (!settings.notify) return
    const logger = ctx.logger
    if (logger && typeof logger[level] === 'function') logger[level](`[model-failover] ${message}`)
    else if (logger && typeof logger.info === 'function') logger.info(`[model-failover] ${message}`)
  }

  function recordSelection(node, key) {
    if (!settings.recordSelection || !node) return
    const agent = key ? sessionAgentByKey.get(key) : null
    if (!agent || typeof agent.model?.select !== 'function') return
    try {
      if (!sameNode(agent.model.current?.(), node)) {
        agent.model.select({ provider: node.provider, model: node.model })
        log('info', `recorded model selection: ${nodeLabel(node)}`)
      }
    } catch (error) {
      log('warn', `failed to record model selection: ${error?.message || error}`)
    }
  }

  function markOwn(opts) {
    ownCalls.add(opts)
    return opts
  }

  /**
   * llm/stream waterfall listener: wrap the stream lazily and retry on the
   * next chain node when the current one fails before emitting any bytes.
   */
  const offStream = ctx.on('llm/stream', (options, next) => {
    if (!settings.seamless || ownCalls.has(options)) return next()
    // Snapshot the chain for this request: an in-flight request must keep the
    // order it started with even if the user edits the list meanwhile.
    const route = planFailoverRoute(currentChain(), options)
    if (!route) return next()
    const chain = route.nodes
    // A single-node chain is still worth intercepting when that node is Codex,
    // because account rotation retries the same model.
    const canRotate = settings.codexAccountRotation && chain.some((node) => node.provider === CODEX_PROVIDER)
    if (chain.length < 2 && !canRotate) return next()
    const index = route.startIndex
    const key = keyFor(options)
    const signal = options.signal

    return (async function* failoverStream() {
      let currentIndex = index
      let firstDispatch = true
      let retries = 0
      const triedCodexAccounts = new Set()
      while (true) {
        if (signal?.aborted) return
        const node = chain[currentIndex]
        const rotatesAccounts = settings.codexAccountRotation && node.provider === CODEX_PROVIDER
        // Remember which account will serve this attempt so a later rotation can
        // compare-and-swap instead of blindly rotating again.
        const usedAccountId = rotatesAccounts ? await activeCodexAccountId(ctx.credentials) : null
        let source
        let dispatchError = null
        try {
          source = firstDispatch
            ? next()
            : ctx.llm.stream(markOwn(copyOptions(options, node)))
        } catch (error) {
          // A synchronous throw from dispatch is still a failure of this node;
          // route it through the same classification as an in-stream failure.
          dispatchError = error
        }
        firstDispatch = false
        const state = { failure: null, chunks: [], emitted: false, thrown: null }
        try {
          if (dispatchError) throw dispatchError
          yield* runNode(source, state, settings.reasoningGrace)
        } catch (error) {
          state.failure = normalizeThrown(error)
          state.chunks = []
          state.thrown = error
        }

        if (!state.failure) {
          if (currentIndex !== index) recordSelection(node, key)
          return
        }
        const kind = state.emitted ? 'none' : classifyFailure(state.failure, settings, Boolean(state.thrown))
        if (kind === 'none') {
          if (state.thrown) throw state.thrown
          yield* state.chunks
          return
        }

        // A transient failure — a network blip, an upstream 5xx, an opaque
        // provider error thrown while sending — says nothing about the account's
        // quota, so it must neither burn an account nor skip a model. Retry the
        // same account, then surface the failure and let the ordinary retry
        // policy handle it.
        if (kind === 'transient') {
          if (retries < settings.transientRetries) {
            retries += 1
            log('warn', `${nodeLabel(node)} transient failure (${state.failure.code}); retry ${retries}/${settings.transientRetries}`)
            await sleep(settings.transientRetryDelayMs, signal)
            continue
          }
          if (!settings.advanceOnTransient) {
            log('warn', `${nodeLabel(node)} transient failure (${state.failure.code}); not switching models`)
            if (state.thrown) throw state.thrown
            yield* state.chunks
            return
          }
        }

        if (rotatesAccounts && kind === 'account') {
          try {
            const account = await rotateCodexAccount(ctx.credentials, triedCodexAccounts, usedAccountId)
            if (account) {
              const accountName = account.label || account.id
              const verb = account.switched ? 'switching Codex account to' : 'adopting concurrent Codex account switch to'
              log('warn', `${nodeLabel(node)} failed (${state.failure.code}); ${verb} ${accountName}`)
              retries = 0
              continue
            }
          } catch (error) {
            log('warn', `failed to rotate Codex account: ${error?.message || error}`)
          }
        }

        const nextIndex = currentIndex + 1
        if (nextIndex >= chain.length) {
          log('warn', `all chain nodes exhausted at ${nodeLabel(node)}: ${state.failure.message || state.failure.code}`)
          if (state.thrown) throw state.thrown
          yield* state.chunks
          return
        }

        if (kind === 'node') {
          log('warn', `${nodeLabel(node)} cannot serve this request (${state.failure.code}); skipping to ${nodeLabel(chain[nextIndex])}`)
        } else {
          log('warn', `${nodeLabel(node)} failed (${state.failure.code}); switching to ${nodeLabel(chain[nextIndex])}`)
        }
        recordSelection(chain[nextIndex], key)
        currentIndex = nextIndex
        retries = 0
      }
    })()
  })

  /**
   * Non-seamless fallback: when `seamless` is disabled, `llm/stream` is left
   * untouched. On a terminal quota error we select the next chain node so the
   * next step/turn uses it (dsh-agent-loop locks the selection at preStep).
   */
  const offError = ctx.on('agent/request-error', async (payload, next) => {
    // Only an account-scoped or node-scoped failure justifies leaving this
    // model: the failed turn is already over, and switching models over a
    // network blip would skip a model that is still perfectly usable.
    const kind = classifyFailure(payload.failure, settings, false)
    if (settings.seamless || (kind !== 'account' && kind !== 'node')) return next()
    const agent = payload.agent
    const current = agent?.model?.current?.() || { provider: payload.provider }
    const route = planFailoverRoute(currentChain(), current)
    const chain = route?.nodes || []
    const index = route?.startIndex ?? -1
    const target = index >= 0 ? chain[index + 1] : null
    if (target) {
      try {
        if (typeof agent?.model?.select === 'function') {
          agent.model.select({ provider: target.provider, model: target.model })
          log('info', `recorded model selection for next step: ${nodeLabel(target)}`)
        }
      } catch (error) {
        log('warn', `failed to record model selection: ${error?.message || error}`)
      }
    }
    return next()
  })

  const offCreated = ctx.on('agent/created', ({ agent, signal }) => {
    const key = agent?.session?.id
    if (!key || signal?.aborted) return
    sessionAgentByKey.set(key, agent)
  })

  ctx.effect(() => {
    return () => {
      offStream?.()
      offError?.()
      offCreated?.()
      sessionAgentByKey.clear()
    }
  }, 'model-failover-listeners')
}
