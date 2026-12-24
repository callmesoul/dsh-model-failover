import assert from 'node:assert/strict'
import { cp, mkdir, rm, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const profileDir = process.env.DSH_PROFILE_DIR || path.join(homedir(), '.dsh', 'profiles', 'desktop')
const tempDir = path.join(profileDir, 'node_modules', `.dsh-model-failover-test-${process.pid}`)

async function loadPlugin() {
  await mkdir(tempDir, { recursive: true })
  await cp(path.join(projectRoot, 'lib'), tempDir, { recursive: true })
  await writeFile(path.join(tempDir, 'package.json'), JSON.stringify({ type: 'module' }))
  return import(`${pathToFileURL(path.join(tempDir, 'index.js')).href}?t=${Date.now()}`)
}

function finishError(code, message = code) {
  return { type: 'finish', reason: { kind: 'error', failure: { code, message } } }
}

function makeContext(adapter, credentials) {
  const handlers = new Map()
  const cleanups = []
  const ctx = {
    credentials,
    logger: { info() {}, warn() {} },
    agents: {},
    sessionProjections: {},
    on(name, handler) {
      handlers.set(name, handler)
      return () => {
        if (handlers.get(name) === handler) handlers.delete(name)
      }
    },
    effect(register) {
      cleanups.push(register())
    },
    llm: {
      stream(options) {
        const handler = handlers.get('llm/stream')
        return handler ? handler(options, () => adapter(options)) : adapter(options)
      },
    },
  }
  return { ctx, handlers, cleanups }
}

function makeCredentials() {
  let record = {
    kind: 'grant',
    payload: {
      version: 1,
      activeId: 'A',
      legacyAccountId: 'legacy',
      accounts: [
        { id: 'A', label: 'Alpha', credential: { access: 'secret-a' } },
        { id: 'B', label: 'Beta', credential: { access: 'secret-b' } },
        { id: 'C', label: 'Gamma', credential: { access: 'secret-c' } },
      ],
    },
  }
  return {
    async readRecord(key) {
      assert.equal(key, 'codex-subscription/accounts')
      return structuredClone(record)
    },
    async modifyRecord(key, mutate) {
      assert.equal(key, 'codex-subscription/accounts')
      record = await mutate(structuredClone(record))
      return structuredClone(record)
    },
    snapshot() {
      return structuredClone(record)
    },
    /** Simulate the codex plugin refreshing a token mid-flight. */
    refreshToken(id, token) {
      record = {
        ...record,
        payload: {
          ...record.payload,
          accounts: record.payload.accounts.map((account) => (
            account.id === id ? { ...account, credential: { access: token } } : account
          )),
        },
      }
    },
    /** Simulate a manual switch or another session switching first. */
    switchTo(id) {
      record = { ...record, payload: { ...record.payload, activeId: id } }
    },
    replaceRecord(next) {
      record = structuredClone(next)
    },
  }
}

async function collect(stream) {
  const chunks = []
  for await (const chunk of stream) chunks.push(chunk)
  return chunks
}

async function testCodexAccountsThenNextModel(plugin) {
  const credentials = makeCredentials()
  const calls = []
  async function* adapter(options) {
    if (options.provider === 'openai-codex') {
      const active = credentials.snapshot().payload.activeId
      calls.push(`${options.provider}/${options.model}:${active}`)
      yield finishError('QUOTA', `quota ${active}`)
      return
    }
    calls.push(`${options.provider}/${options.model}`)
    yield { type: 'text-delta', index: 0, text: 'OK' }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }

  const { ctx, handlers } = makeContext(adapter, credentials)
  await plugin.apply(ctx, {
    chain: [
      { provider: 'openai-codex', model: 'gpt-test' },
      { provider: 'next-provider', model: 'next-model' },
    ],
    seamless: true,
    codexAccountRotation: true,
    notify: false,
  })

  let selection = { provider: 'openai-codex', model: 'gpt-test' }
  handlers.get('agent/created')({
    agent: {
      session: { id: 'session-1' },
      model: {
        current: () => selection,
        select: (next) => { selection = next },
      },
    },
  })

  const chunks = await collect(ctx.llm.stream({
    provider: 'openai-codex',
    model: 'gpt-test',
    sessionId: 'session-1',
  }))

  assert.deepEqual(calls, [
    'openai-codex/gpt-test:A',
    'openai-codex/gpt-test:B',
    'openai-codex/gpt-test:C',
    'next-provider/next-model',
  ])
  assert.equal(credentials.snapshot().payload.activeId, 'C')
  assert.deepEqual(credentials.snapshot().payload.accounts.map((account) => account.credential.access), [
    'secret-a', 'secret-b', 'secret-c',
  ])
  assert.equal(credentials.snapshot().payload.legacyAccountId, 'legacy')
  assert.deepEqual(selection, { provider: 'next-provider', model: 'next-model' })
  assert.equal(chunks.find((chunk) => chunk.type === 'text-delta')?.text, 'OK')
  assert.equal(chunks.at(-1)?.reason?.kind, 'stop')
}

async function testNonFailoverFinishIsPreserved(plugin) {
  const credentials = makeCredentials()
  let attempts = 0
  async function* adapter() {
    attempts += 1
    yield { type: 'block-start', index: 0, blockType: 'text' }
    // Not a code the plugin knows, and no quota wording: the failure is passed
    // through untouched instead of being retried or blamed on the model.
    yield finishError('SOMETHING_ELSE', 'unrelated failure')
  }
  const { ctx } = makeContext(adapter, credentials)
  await plugin.apply(ctx, {
    chain: [
      { provider: 'openai-codex', model: 'gpt-test' },
      { provider: 'next-provider', model: 'next-model' },
    ],
    notify: false,
  })
  const chunks = await collect(ctx.llm.stream({ provider: 'openai-codex', model: 'gpt-test' }))
  assert.equal(attempts, 1)
  assert.equal(chunks.length, 2)
  assert.equal(chunks.at(-1)?.reason?.failure?.code, 'SOMETHING_ELSE')
}

async function testThrownErrorIsPreserved(plugin) {
  const credentials = makeCredentials()
  const expected = Object.assign(new Error('network timeout'), { code: 'TIMEOUT' })
  let attempts = 0
  async function* adapter() {
    attempts += 1
    throw expected
  }
  const { ctx } = makeContext(adapter, credentials)
  await plugin.apply(ctx, {
    chain: [
      { provider: 'openai-codex', model: 'gpt-test' },
      { provider: 'next-provider', model: 'next-model' },
    ],
    notify: false,
    transientRetries: 0,
  })
  await assert.rejects(() => collect(ctx.llm.stream({ provider: 'openai-codex', model: 'gpt-test' })), (error) => error === expected)
  assert.equal(attempts, 1)
}

async function testConcurrentRotationIsAdoptedNotSkipped(plugin) {
  const credentials = makeCredentials()
  const calls = []
  let first = true
  async function* adapter(options) {
    const active = credentials.snapshot().payload.activeId
    calls.push(`${options.provider}/${options.model}:${active}`)
    if (first) {
      first = false
      // Another session (or a manual switch) rotates to B while this request
      // is failing for account A.
      credentials.switchTo('B')
      yield finishError('QUOTA', 'quota A')
      return
    }
    yield { type: 'text-delta', index: 0, text: 'OK' }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }

  const { ctx } = makeContext(adapter, credentials)
  await plugin.apply(ctx, {
    chain: [
      { provider: 'openai-codex', model: 'gpt-test' },
      { provider: 'next-provider', model: 'next-model' },
    ],
    notify: false,
  })

  const chunks = await collect(ctx.llm.stream({ provider: 'openai-codex', model: 'gpt-test' }))
  assert.deepEqual(calls, ['openai-codex/gpt-test:A', 'openai-codex/gpt-test:B'])
  assert.equal(credentials.snapshot().payload.activeId, 'B')
  assert.equal(chunks.at(-1)?.reason?.kind, 'stop')
}

async function testConcurrentTokenRefreshIsPreserved(plugin) {
  const credentials = makeCredentials()
  let first = true
  async function* adapter(options) {
    const active = credentials.snapshot().payload.activeId
    if (first) {
      first = false
      // The codex plugin refreshes account A's token while our request runs.
      credentials.refreshToken('A', 'fresh-a')
      yield finishError('ACCOUNT_QUOTA', 'quota A')
      return
    }
    assert.equal(active, 'B')
    yield { type: 'text-delta', index: 0, text: 'OK' }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }

  const { ctx } = makeContext(adapter, credentials)
  await plugin.apply(ctx, {
    chain: [
      { provider: 'openai-codex', model: 'gpt-test' },
      { provider: 'next-provider', model: 'next-model' },
    ],
    notify: false,
  })

  await collect(ctx.llm.stream({ provider: 'openai-codex', model: 'gpt-test' }))
  const payload = credentials.snapshot().payload
  assert.equal(payload.activeId, 'B')
  assert.deepEqual(payload.accounts.map((account) => account.credential.access), [
    'fresh-a', 'secret-b', 'secret-c',
  ])
  assert.equal(payload.legacyAccountId, 'legacy')
}

async function testUnknownVaultSchemaIsLeftUntouched(plugin) {
  const credentials = makeCredentials()
  const before = credentials.snapshot()
  // Future schema version: the plugin must not guess.
  credentials.replaceRecord({ ...before, payload: { ...before.payload, version: 2 } })
  const snapshot = credentials.snapshot()
  let codexCalls = 0
  async function* adapter(options) {
    if (options.provider === 'openai-codex') {
      codexCalls += 1
      yield finishError('QUOTA', 'quota')
      return
    }
    yield { type: 'text-delta', index: 0, text: 'OK' }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
  const { ctx } = makeContext(adapter, credentials)
  await plugin.apply(ctx, {
    chain: [
      { provider: 'openai-codex', model: 'gpt-test' },
      { provider: 'next-provider', model: 'next-model' },
    ],
    notify: false,
  })
  await collect(ctx.llm.stream({ provider: 'openai-codex', model: 'gpt-test' }))
  assert.deepEqual(credentials.snapshot(), snapshot)
  // One Codex attempt, then straight to the next model.
  assert.equal(codexCalls, 1)
}

async function testBouncedBackAccountDoesNotLoop(plugin) {
  const credentials = makeCredentials()
  const calls = []
  let calls_seen = 0
  async function* adapter(options) {
    const active = credentials.snapshot().payload.activeId
    calls.push(`${options.provider}/${options.model}:${active}`)
    if (options.provider !== 'openai-codex') {
      yield { type: 'text-delta', index: 0, text: 'OK' }
      yield { type: 'finish', reason: { kind: 'stop' } }
      return
    }
    calls_seen += 1
    // First failure on A: another actor rotates to B. Second failure on B:
    // that actor rotates back to A — an account this request already burned.
    credentials.switchTo(calls_seen === 1 ? 'B' : 'A')
    yield finishError('QUOTA', 'quota')
  }

  const { ctx } = makeContext(adapter, credentials)
  await plugin.apply(ctx, {
    chain: [
      { provider: 'openai-codex', model: 'gpt-test' },
      { provider: 'next-provider', model: 'next-model' },
    ],
    notify: false,
  })

  const chunks = await collect(ctx.llm.stream({ provider: 'openai-codex', model: 'gpt-test' }))
  // A and B were burned by this request; the concurrent bounce back to A must
  // not retry it, so our own rotation moves on to the untried C.
  assert.deepEqual(calls, [
    'openai-codex/gpt-test:A',
    'openai-codex/gpt-test:B',
    'openai-codex/gpt-test:C',
    'next-provider/next-model:A',
  ])
  assert.equal(chunks.at(-1)?.reason?.kind, 'stop')
}

async function testSingleNodeCodexChainStillRotates(plugin) {
  const credentials = makeCredentials()
  const calls = []
  async function* adapter() {
    const active = credentials.snapshot().payload.activeId
    calls.push(active)
    if (active === 'C') {
      yield { type: 'text-delta', index: 0, text: 'OK' }
      yield { type: 'finish', reason: { kind: 'stop' } }
      return
    }
    yield finishError('QUOTA', `quota ${active}`)
  }

  const { ctx } = makeContext(adapter, credentials)
  await plugin.apply(ctx, {
    chain: [{ provider: 'openai-codex', model: 'gpt-test' }],
    notify: false,
  })

  const chunks = await collect(ctx.llm.stream({ provider: 'openai-codex', model: 'gpt-test' }))
  assert.deepEqual(calls, ['A', 'B', 'C'])
  assert.equal(chunks.at(-1)?.reason?.kind, 'stop')
}

async function testExhaustedAccountsSurfaceFailure(plugin) {
  const credentials = makeCredentials()
  async function* adapter() {
    yield finishError('QUOTA', 'quota')
  }
  const { ctx } = makeContext(adapter, credentials)
  await plugin.apply(ctx, {
    chain: [{ provider: 'openai-codex', model: 'gpt-test' }],
    notify: false,
  })

  const chunks = await collect(ctx.llm.stream({ provider: 'openai-codex', model: 'gpt-test' }))
  assert.equal(chunks.length, 1)
  assert.equal(chunks[0]?.reason?.failure?.code, 'QUOTA')
  // Every account was burned exactly once; nothing loops.
  assert.equal(credentials.snapshot().payload.activeId, 'C')
}

async function testOpaqueProviderErrorAfterReasoningFailsOver(plugin) {
  // The reported bug: WorkBuddy's upstream ended with `finish_reason: "error"`,
  // which dsh-llm-pi-ai cannot classify and reports as PI_AI_ERROR, after the
  // model had already streamed its first thinking token. Both details used to
  // block the failover, so the session was stranded on the exhausted model.
  const credentials = makeCredentials()
  const calls = []
  async function* adapter(options) {
    calls.push(`${options.provider}/${options.model}`)
    if (options.provider === 'workbuddy') {
      yield { type: 'block-start', index: 0, blockType: 'reasoning' }
      yield { type: 'reasoning-delta', index: 0, text: 'Let' }
      yield { type: 'block-end', index: 0, block: { type: 'reasoning', text: 'Let' } }
      yield { type: 'usage', usage: { inputTokens: 0, outputTokens: 2, totalTokens: 2 } }
      yield finishError('PI_AI_ERROR', 'Provider finish_reason: error')
      return
    }
    yield { type: 'text-delta', index: 0, text: 'OK' }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }

  const { ctx, handlers } = makeContext(adapter, credentials)
  await plugin.apply(ctx, {
    chain: [
      { provider: 'workbuddy', model: 'hy4flash-free' },
      { provider: 'trae', model: 'DeepSeek-V4-Pro-Official' },
    ],
    notify: false,
  })

  let selection = { provider: 'workbuddy', model: 'hy4flash-free' }
  handlers.get('agent/created')({
    agent: {
      session: { id: 'session-1' },
      model: {
        current: () => selection,
        select: (next) => { selection = next },
      },
    },
  })

  const chunks = await collect(ctx.llm.stream({
    provider: 'workbuddy',
    model: 'hy4flash-free',
    sessionId: 'session-1',
  }))

  assert.deepEqual(calls, ['workbuddy/hy4flash-free', 'trae/DeepSeek-V4-Pro-Official'])
  assert.deepEqual(selection, { provider: 'trae', model: 'DeepSeek-V4-Pro-Official' })
  // The dead attempt's reasoning must not reach the consumer: the harness keeps
  // one block per index, so leaked thinking would swallow the replacement answer.
  assert.equal(chunks.some((chunk) => chunk.type === 'reasoning-delta'), false)
  assert.equal(chunks.find((chunk) => chunk.type === 'text-delta')?.text, 'OK')
  assert.equal(chunks.at(-1)?.reason?.kind, 'stop')
}

async function testCommittedReasoningDoesNotFailOver(plugin) {
  // Past the reasoning grace window the thinking is already visible, so a later
  // failure must surface instead of silently replaying on another model.
  const credentials = makeCredentials()
  const calls = []
  async function* adapter() {
    calls.push('attempt')
    yield { type: 'block-start', index: 0, blockType: 'reasoning' }
    yield { type: 'reasoning-delta', index: 0, text: 'x'.repeat(64) }
    yield finishError('PI_AI_ERROR', 'Provider finish_reason: error')
  }
  const { ctx } = makeContext(adapter, credentials)
  await plugin.apply(ctx, {
    chain: [
      { provider: 'workbuddy', model: 'hy4flash-free' },
      { provider: 'trae', model: 'DeepSeek-V4-Pro-Official' },
    ],
    notify: false,
    reasoningGraceChars: 16,
  })

  const chunks = await collect(ctx.llm.stream({ provider: 'workbuddy', model: 'hy4flash-free' }))
  assert.deepEqual(calls, ['attempt'])
  assert.equal(chunks.some((chunk) => chunk.type === 'reasoning-delta'), true)
  assert.equal(chunks.at(-1)?.reason?.failure?.code, 'PI_AI_ERROR')
}

async function testTransientFailureRetriesWithoutBurningAccounts(plugin) {
  // The reported bug: Codex requests died while sending with no SSE event at all
  // ("events=0 ... failure=OTHER"), an opaque transport failure. Each one used to
  // burn an account until the whole vault looked exhausted and the chain moved on
  // to another model — even though the account still had quota.
  const credentials = makeCredentials()
  const calls = []
  let attempt = 0
  async function* adapter(options) {
    const active = credentials.snapshot().payload.activeId
    calls.push(`${options.provider}/${options.model}:${active}`)
    attempt += 1
    if (attempt <= 2) throw Object.assign(new Error('socket hang up'), { code: 'TRANSPORT' })
    yield { type: 'text-delta', index: 0, text: 'OK' }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }

  const { ctx } = makeContext(adapter, credentials)
  await plugin.apply(ctx, {
    chain: [
      { provider: 'openai-codex', model: 'gpt-test' },
      { provider: 'next-provider', model: 'next-model' },
    ],
    notify: false,
    transientRetryDelayMs: 0,
  })

  const chunks = await collect(ctx.llm.stream({ provider: 'openai-codex', model: 'gpt-test' }))
  // Same account every time, same model: no rotation, no chain advance.
  assert.deepEqual(calls, [
    'openai-codex/gpt-test:A',
    'openai-codex/gpt-test:A',
    'openai-codex/gpt-test:A',
  ])
  assert.equal(credentials.snapshot().payload.activeId, 'A')
  assert.equal(chunks.find((chunk) => chunk.type === 'text-delta')?.text, 'OK')
  assert.equal(chunks.at(-1)?.reason?.kind, 'stop')
}

async function testOpaqueSendingFailureDoesNotAdvanceChain(plugin) {
  // A PI_AI_ERROR that arrives as a thrown error (i.e. before any event) is a
  // network problem, not exhausted quota: it must not spend the last account and
  // must not hand the turn to the next model.
  const credentials = makeCredentials()
  const calls = []
  async function* adapter(options) {
    calls.push(`${options.provider}/${options.model}`)
    throw Object.assign(new Error('Provider finish_reason: error'), { code: 'PI_AI_ERROR' })
  }

  const { ctx } = makeContext(adapter, credentials)
  await plugin.apply(ctx, {
    chain: [
      { provider: 'openai-codex', model: 'gpt-test' },
      { provider: 'next-provider', model: 'next-model' },
    ],
    notify: false,
    transientRetries: 1,
    transientRetryDelayMs: 0,
  })

  await assert.rejects(() => collect(ctx.llm.stream({ provider: 'openai-codex', model: 'gpt-test' })))
  assert.deepEqual(calls, ['openai-codex/gpt-test', 'openai-codex/gpt-test'])
  assert.equal(credentials.snapshot().payload.activeId, 'A')
}

async function testTransientServerErrorKeepsModelAndDoesNotRotate(plugin) {
  // A terminal 5xx finish chunk says the upstream is unhealthy, not that this
  // account is spent. After the retries are used up the failure is surfaced so
  // the ordinary retry policy can back off, instead of migrating the session.
  const credentials = makeCredentials()
  const calls = []
  async function* adapter(options) {
    calls.push(`${options.provider}/${options.model}`)
    yield finishError('SERVER', 'server failure')
  }

  const { ctx } = makeContext(adapter, credentials)
  await plugin.apply(ctx, {
    chain: [
      { provider: 'openai-codex', model: 'gpt-test' },
      { provider: 'next-provider', model: 'next-model' },
    ],
    notify: false,
    transientRetries: 1,
    transientRetryDelayMs: 0,
  })

  const chunks = await collect(ctx.llm.stream({ provider: 'openai-codex', model: 'gpt-test' }))
  assert.deepEqual(calls, ['openai-codex/gpt-test', 'openai-codex/gpt-test'])
  assert.equal(credentials.snapshot().payload.activeId, 'A')
  assert.equal(chunks.at(-1)?.reason?.failure?.code, 'SERVER')
}

async function testNodeScopedAttachmentFailureSkipsBrokenAdapter(plugin) {
  // Reported bug: a session already carrying images falls back to qurwork, whose
  // outdated adapter builds an image request target DSH rejects with
  // INVALID_ATTACHMENT_REF before any network call. That error is not a spent
  // account (and not something a retry can fix), so the chain must move on to
  // qwenwork instead of dying on qurwork.
  const credentials = makeCredentials()
  const calls = []
  async function* adapter(options) {
    calls.push(`${options.provider}/${options.model}`)
    if (options.provider === 'qurwork') {
      yield finishError('INVALID_ATTACHMENT_REF', 'Image request maxImageBytes must be a positive integer.')
      return
    }
    yield finishError('QUOTA', 'quota exhausted')
  }

  const { ctx, handlers } = makeContext(adapter, credentials)
  await plugin.apply(ctx, {
    chain: [
      { provider: 'trae', model: 'DeepSeek-V4-Pro-Official' },
      { provider: 'qurwork', model: 'deepseek-flash' },
    ],
    notify: false,
    transientRetryDelayMs: 0,
  })

  let selection = { provider: 'trae', model: 'DeepSeek-V4-Pro-Official' }
  handlers.get('agent/created')({
    agent: {
      session: { id: 'session-1' },
      model: { current: () => selection, select: (next) => { selection = next } },
    },
  })

  // trae is treated as a spent account and advances to qurwork; qurwork then
  // fails with a node-scoped code. qurwork is the last node, so its failure must
  // surface unchanged — and qurwork must be tried exactly once (no retries).
  const chunks = await collect(ctx.llm.stream({
    provider: 'trae',
    model: 'DeepSeek-V4-Pro-Official',
    sessionId: 'session-1',
  }))
  assert.deepEqual(calls, ['trae/DeepSeek-V4-Pro-Official', 'qurwork/deepseek-flash'])
  assert.equal(chunks.at(-1)?.reason?.failure?.code, 'INVALID_ATTACHMENT_REF')
}

async function testNodeScopedFailureSkipsToNextModel(plugin) {
  // Same defect, but qurwork sits in the middle of the chain: the next node must
  // answer successfully without burning accounts or retrying the broken node.
  const credentials = makeCredentials()
  const calls = []
  async function* adapter(options) {
    calls.push(`${options.provider}/${options.model}`)
    if (options.provider === 'qurwork') {
      yield finishError('INVALID_ATTACHMENT_REF', 'Image request maxImageBytes must be a positive integer.')
      return
    }
    yield { type: 'text-delta', index: 0, text: 'OK' }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }

  const { ctx, handlers } = makeContext(adapter, credentials)
  await plugin.apply(ctx, {
    chain: [
      { provider: 'qurwork', model: 'deepseek-flash' },
      { provider: 'qwenwork', model: 'deepseek-flash' },
    ],
    notify: false,
    transientRetryDelayMs: 0,
  })

  let selection = { provider: 'qurwork', model: 'deepseek-flash' }
  handlers.get('agent/created')({
    agent: {
      session: { id: 'session-1' },
      model: { current: () => selection, select: (next) => { selection = next } },
    },
  })

  const chunks = await collect(ctx.llm.stream({
    provider: 'qurwork',
    model: 'deepseek-flash',
    sessionId: 'session-1',
  }))
  assert.deepEqual(calls, ['qurwork/deepseek-flash', 'qwenwork/deepseek-flash'])
  assert.deepEqual(selection, { provider: 'qwenwork', model: 'deepseek-flash' })
  assert.equal(chunks.find((chunk) => chunk.type === 'text-delta')?.text, 'OK')
  assert.equal(chunks.at(-1)?.reason?.kind, 'stop')
}

async function testNodeScopedFailureDoesNotSpendCodexAccounts(plugin) {
  // A node-scoped failure on the Codex node is the node's problem, not the
  // account's: account B must not be burned for it, so the chain moves straight
  // to the next model with account A still active.
  const credentials = makeCredentials()
  const calls = []
  async function* adapter(options) {
    calls.push(`${options.provider}/${options.model}`)
    if (options.provider === 'openai-codex') {
      throw Object.assign(new Error('Image request maxImageBytes must be a positive integer.'), { code: 'INVALID_ATTACHMENT_REF' })
    }
    yield { type: 'text-delta', index: 0, text: 'OK' }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }

  const { ctx } = makeContext(adapter, credentials)
  await plugin.apply(ctx, {
    chain: [
      { provider: 'openai-codex', model: 'gpt-test' },
      { provider: 'next-provider', model: 'next-model' },
    ],
    notify: false,
    transientRetryDelayMs: 0,
  })

  const chunks = await collect(ctx.llm.stream({ provider: 'openai-codex', model: 'gpt-test' }))
  assert.deepEqual(calls, ['openai-codex/gpt-test', 'next-provider/next-model'])
  assert.equal(credentials.snapshot().payload.activeId, 'A')
  assert.equal(chunks.find((chunk) => chunk.type === 'text-delta')?.text, 'OK')
  assert.equal(chunks.at(-1)?.reason?.kind, 'stop')
}

async function testNonSeamlessNodeScopedFailureSelectsNextModel(plugin) {
  // Non-seamless mode leaves llm/stream alone and only records the next node on
  // agent/request-error. A node-scoped failure recorded by the host must also
  // move the selection forward, not just account-scoped ones.
  const credentials = makeCredentials()
  const { ctx, handlers } = makeContext(async function* () {}, credentials)
  await plugin.apply(ctx, {
    chain: [
      { provider: 'qurwork', model: 'deepseek-flash' },
      { provider: 'qwenwork', model: 'deepseek-flash' },
    ],
    seamless: false,
    notify: false,
  })

  let selection = { provider: 'qurwork', model: 'deepseek-flash' }
  const agent = {
    session: { id: 'session-1' },
    model: { current: () => selection, select: (next) => { selection = next } },
  }
  let nextCalled = false
  await handlers.get('agent/request-error')({
    agent,
    provider: 'qurwork',
    failure: { code: 'INVALID_ATTACHMENT_REF', message: 'Image request maxImageBytes must be a positive integer.' },
  }, () => {
    nextCalled = true
  })
  assert.equal(nextCalled, true)
  assert.deepEqual(selection, { provider: 'qwenwork', model: 'deepseek-flash' })

  // A transient failure must not move the selection in non-seamless mode.
  await handlers.get('agent/request-error')({
    agent,
    provider: 'qwenwork',
    failure: { code: 'SERVER', message: 'server failure' },
  }, () => {})
  assert.deepEqual(selection, { provider: 'qwenwork', model: 'deepseek-flash' })
}

async function testSessionModelOutsideChainStillFailsOver(plugin) {
  // A session may keep an older model after the settings chain changes. The
  // session's actual request must still rotate its accounts and reach the
  // configured backups instead of being ignored just because its id is absent.
  const credentials = makeCredentials()
  const calls = []
  const codexEfforts = []
  async function* adapter(options) {
    if (options.provider === 'openai-codex') {
      const active = credentials.snapshot().payload.activeId
      calls.push(`${options.model}:${active}`)
      codexEfforts.push(options.reasoningEffort)
      // The real subscription quota exhaustion arrives as an opaque terminal
      // PI_AI_ERROR, not a friendly QUOTA code.
      yield finishError('PI_AI_ERROR', 'subscription quota exhausted')
      return
    }
    calls.push(`${options.provider}/${options.model}`)
    yield { type: 'text-delta', index: 0, text: 'OK' }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }

  const { ctx, handlers } = makeContext(adapter, credentials)
  await plugin.apply(ctx, {
    chain: [
      { provider: 'openai-codex', model: 'gpt-6.2-sol' },
      { provider: 'reserve', model: 'backup-model' },
    ],
    seamless: true,
    codexAccountRotation: true,
    notify: false,
  })

  let selection = { provider: 'openai-codex', model: 'gpt-6.1-sol', reasoningEffort: 'high' }
  handlers.get('agent/created')({
    agent: {
      session: { id: 'session-1' },
      model: { current: () => selection, select: (next) => { selection = next } },
    },
  })

  const chunks = await collect(ctx.llm.stream({
    provider: 'openai-codex',
    model: 'gpt-6.1-sol',
    reasoningEffort: 'high',
    sessionId: 'session-1',
  }))

  assert.deepEqual(calls, [
    'gpt-6.1-sol:A',
    'gpt-6.1-sol:B',
    'gpt-6.1-sol:C',
    'gpt-6.2-sol:C',
    'reserve/backup-model',
  ])
  // Retrying the implicit head after account rotation is the same request, so
  // its reasoning effort must not be dropped just because it is not a chain row.
  assert.deepEqual(codexEfforts, ['high', 'high', 'high', undefined])
  assert.equal(credentials.snapshot().payload.activeId, 'C')
  assert.deepEqual(selection, { provider: 'reserve', model: 'backup-model' })
  assert.equal(chunks.find((chunk) => chunk.type === 'text-delta')?.text, 'OK')
  assert.equal(chunks.at(-1)?.reason?.kind, 'stop')
}

async function testOutsideNonCodexModelWalksConfiguredChain(plugin) {
  const credentials = makeCredentials()
  const calls = []
  async function* adapter(options) {
    calls.push(`${options.provider}/${options.model}`)
    if (options.provider !== 'third-provider') {
      yield finishError('QUOTA', 'quota exhausted')
      return
    }
    yield { type: 'text-delta', index: 0, text: 'OK' }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }

  const { ctx, handlers } = makeContext(adapter, credentials)
  await plugin.apply(ctx, {
    chain: [
      { provider: 'second-provider', model: 'first-fallback' },
      { provider: 'third-provider', model: 'second-fallback', reasoningEffort: 'low' },
    ],
    notify: false,
  })

  let selection = { provider: 'first-provider', model: 'session-pinned-model' }
  handlers.get('agent/created')({
    agent: {
      session: { id: 'session-2' },
      model: { current: () => selection, select: (next) => { selection = next } },
    },
  })

  const chunks = await collect(ctx.llm.stream({
    provider: 'first-provider',
    model: 'session-pinned-model',
    sessionId: 'session-2',
  }))

  assert.deepEqual(calls, [
    'first-provider/session-pinned-model',
    'second-provider/first-fallback',
    'third-provider/second-fallback',
  ])
  assert.deepEqual(selection, { provider: 'third-provider', model: 'second-fallback' })
  assert.equal(credentials.snapshot().payload.activeId, 'A')
  assert.equal(chunks.find((chunk) => chunk.type === 'text-delta')?.text, 'OK')
}

async function testListedModelKeepsItsPositionInsteadOfRestarting(plugin) {
  const credentials = makeCredentials()
  const calls = []
  async function* adapter(options) {
    calls.push(`${options.provider}/${options.model}`)
    if (options.provider !== 'third-provider') {
      yield finishError('QUOTA', 'quota exhausted')
      return
    }
    yield { type: 'text-delta', index: 0, text: 'OK' }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }

  const { ctx, handlers } = makeContext(adapter, credentials)
  await plugin.apply(ctx, {
    chain: [
      { provider: 'first-provider', model: 'healthy-but-earlier' },
      { provider: 'second-provider', model: 'current-model' },
      { provider: 'third-provider', model: 'after-current' },
    ],
    notify: false,
  })

  let selection = { provider: 'second-provider', model: 'current-model' }
  handlers.get('agent/created')({
    agent: {
      session: { id: 'session-3' },
      model: { current: () => selection, select: (next) => { selection = next } },
    },
  })

  await collect(ctx.llm.stream({
    provider: 'second-provider',
    model: 'current-model',
    sessionId: 'session-3',
  }))

  assert.deepEqual(calls, ['second-provider/current-model', 'third-provider/after-current'])
  assert.deepEqual(selection, { provider: 'third-provider', model: 'after-current' })
}

async function testNonSeamlessOutsideModelSelectsFirstFallback(plugin) {
  const credentials = makeCredentials()
  const { ctx, handlers } = makeContext(async function* () {}, credentials)
  await plugin.apply(ctx, {
    chain: [
      { provider: 'second-provider', model: 'first-fallback' },
      { provider: 'third-provider', model: 'second-fallback' },
    ],
    seamless: false,
    notify: false,
  })

  let selection = { provider: 'first-provider', model: 'session-pinned-model' }
  const agent = {
    session: { id: 'session-4' },
    model: { current: () => selection, select: (next) => { selection = next } },
  }
  let nextCalled = false
  await handlers.get('agent/request-error')({
    agent,
    provider: 'first-provider',
    failure: { code: 'PI_AI_ERROR', message: 'subscription quota exhausted' },
  }, () => {
    nextCalled = true
  })
  assert.equal(nextCalled, true)
  assert.deepEqual(selection, { provider: 'second-provider', model: 'first-fallback' })

  // A transient failure still leaves the session on its current model.
  selection = { provider: 'first-provider', model: 'session-pinned-model' }
  await handlers.get('agent/request-error')({
    agent,
    provider: 'first-provider',
    failure: { code: 'SERVER', message: 'server failure' },
  }, () => {})
  assert.deepEqual(selection, { provider: 'first-provider', model: 'session-pinned-model' })
}

try {
  const plugin = await loadPlugin()
  const defaults = plugin.Config({})
  assert.equal(defaults.codexAccountRotation, true)
  // `chain` is volatile, so the parsed default is a live reference, not the array.
  const defaultChain = typeof defaults.chain.get === 'function' ? defaults.chain.get() : defaults.chain
  assert.equal(defaultChain[0].provider, 'openai-codex')
  // An opaque terminal provider error is how exhausted quota arrives, so it must
  // be part of the default failover set.
  assert.equal(defaults.failoverCodes.includes('PI_AI_ERROR'), true)
  assert.equal(defaults.reasoningGraceChars, 1200)
  assert.equal(defaults.reasoningGraceMs, 3000)
  assert.equal(defaults.transientRetries, 2)
  assert.equal(defaults.transientRetryDelayMs, 1500)
  assert.equal(defaults.advanceOnTransient, false)
  await testCodexAccountsThenNextModel(plugin)
  await testConcurrentRotationIsAdoptedNotSkipped(plugin)
  await testBouncedBackAccountDoesNotLoop(plugin)
  await testConcurrentTokenRefreshIsPreserved(plugin)
  await testUnknownVaultSchemaIsLeftUntouched(plugin)
  await testSingleNodeCodexChainStillRotates(plugin)
  await testExhaustedAccountsSurfaceFailure(plugin)
  await testNonFailoverFinishIsPreserved(plugin)
  await testThrownErrorIsPreserved(plugin)
  await testOpaqueProviderErrorAfterReasoningFailsOver(plugin)
  await testCommittedReasoningDoesNotFailOver(plugin)
  await testTransientFailureRetriesWithoutBurningAccounts(plugin)
  await testOpaqueSendingFailureDoesNotAdvanceChain(plugin)
  await testTransientServerErrorKeepsModelAndDoesNotRotate(plugin)
  await testNodeScopedAttachmentFailureSkipsBrokenAdapter(plugin)
  await testNodeScopedFailureSkipsToNextModel(plugin)
  await testNodeScopedFailureDoesNotSpendCodexAccounts(plugin)
  await testNonSeamlessNodeScopedFailureSelectsNextModel(plugin)
  await testSessionModelOutsideChainStillFailsOver(plugin)
  await testOutsideNonCodexModelWalksConfiguredChain(plugin)
  await testListedModelKeepsItsPositionInsteadOfRestarting(plugin)
  await testNonSeamlessOutsideModelSelectsFirstFallback(plugin)
  console.log('PASS: Codex A→B→C→next model, concurrent switch/refresh safety, schema fail-closed, error propagation, opaque provider error after reasoning, transient failures do not burn accounts, node-scoped failures skip to next model, session models outside the configured chain still fail over')
} finally {
  await rm(tempDir, { recursive: true, force: true })
}
