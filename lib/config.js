import z from '@deepseek-ai/schemastery'

/** Shape of one route in the ordered failover chain. */
export const ChainNode = z.object({
  /** Provider route name (e.g. `openai-codex`, `workbuddy`). */
  provider: z.string().min(1),
  /** Provider-owned model id (e.g. `gpt-5.6-sol`). */
  model: z.string().min(1),
  /** Optional reasoning effort forwarded to the adapter. */
  reasoningEffort: z.string().description('Reasoning effort forwarded to the adapter.'),
  /** Human-readable label used in logs. */
  label: z.string().description('Human-readable label used in logs.'),
})

export const DEFAULT_CHAIN = [
  { provider: 'openai-codex', model: 'gpt-5.6-sol', label: 'Codex GPT-5.6 sol' },
  { provider: 'workbuddy', model: 'hy4flash-free', label: 'WorkBuddy Hy4 flash' },
  { provider: 'trae', model: 'DeepSeek-V4-Pro-Official', label: 'Trae DeepSeek V4 Pro' },
  { provider: 'qoder-global', model: 'dfmodel', label: 'Qoder DeepSeek Flash' },
  { provider: 'workbuddy', model: 'deepseek-v4.1-flash', label: 'WorkBuddy DeepSeek V4.1 Flash' },
]

export const Config = z.object({
  /**
   * Ordered provider/model chain.
   *
   * `volatile()` is what makes this field editable from the Web UI without a
   * plugin restart: the settings service only serves fields that live under a
   * volatile node, and a volatile-only change re-resolves the value in place
   * instead of re-running `apply`. The plugin therefore reads the chain through
   * `config.chain.get()` at use time — never once at startup.
   */
  chain: z.array(ChainNode).default(DEFAULT_CHAIN).volatile()
    .description('Ordered model chain. Each node is {provider, model, reasoningEffort?, label?}.'),
  /** Intercept llm/stream for same-turn seamless failover. */
  seamless: z.boolean().default(true)
    .description('Seamlessly continue the same turn on the next model when quota is exhausted.'),
  /**
   * How much reasoning to hold back before committing an attempt.
   *
   * A provider can die right after the first thinking token — the usual shape of
   * a quota exhaustion — so reasoning may not immediately rule out a failover.
   * Held reasoning is flushed as soon as the answer starts, or once it exceeds
   * this many characters; 0 holds it until the answer starts. Set it low for
   * snappier thinking display, high to fail over later.
   */
  reasoningGraceChars: z.number().default(1200)
    .description('Reasoning characters to buffer before committing the attempt (0 = until the answer starts).'),
  /** How long reasoning may stay buffered before the attempt is committed. */
  reasoningGraceMs: z.number().default(3000)
    .description('Milliseconds reasoning may be buffered before committing the attempt (0 = no time limit).'),
  /**
   * How many times a transient failure may be retried on the same model/account.
   *
   * Transient means the request failed, not the account: a dropped connection, an
   * upstream 5xx, an unclassifiable provider error thrown before any output. These
   * are retried here before spending an account or skipping a model, because a
   * network blip used to burn healthy accounts (and could exhaust the whole
   * chain while one account still had quota).
   */
  transientRetries: z.number().default(2)
    .description('Retries on the same model for transient failures before rotating or advancing (0 = disabled).'),
  /** Delay before a transient retry. */
  transientRetryDelayMs: z.number().default(1500)
    .description('Milliseconds to wait before retrying a transient failure.'),
  /** Advance the chain once transient retries are used up as well. */
  advanceOnTransient: z.boolean().default(false)
    .description('Also switch models when transient retries are exhausted (off: keep the model and surface the error).'),
  /** Rotate dsh-codex-subscription accounts before advancing the model chain. */
  codexAccountRotation: z.boolean().default(true)
    .description('Rotate through all dsh-codex-subscription accounts before advancing past openai-codex.'),
  /** Record the selected model into the session log on failover. */
  recordSelection: z.boolean().default(true)
    .description('Call agent.model.select() on failover so the session log reflects the new model.'),
  /** Failure codes that trigger a chain advance. */
  failoverCodes: z.array(z.string()).default([
    'QUOTA', 'ACCOUNT_QUOTA', 'RATE_LIMIT', 'AUTH',
    'ACCOUNT_TOKEN_INVALID', 'INVALID_CREDENTIAL',
    'quota_exceeded', 'hard_credit', 'soft_rate',
    // Unclassified terminal provider failure; how an opaque upstream reports
    // exhausted quota or credit.
    'PI_AI_ERROR',
  ]).description('Failure codes that treat the node as spent (rotate its accounts, then advance). Codes left out fall back to the built-in classification.'),
  /** Extra message substrings that trigger failover (case-insensitive). */
  failoverMessagePatterns: z.array(z.string()).default([
    'insufficient quota', 'insufficient balance', 'insufficient credit',
    'quota exceeded', 'quota exhausted', 'usage limit',
    'you have hit your chatgpt usage limit',
  ]).description('Message substrings that trigger failover.'),
  /** Emit a user-visible notice when the chain node changes. */
  notify: z.boolean().default(true)
    .description('Emit a logger notice on failover.'),
})
