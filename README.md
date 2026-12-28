# @local/dsh-model-failover

按用户自定义顺序，在模型额度耗尽时自动切换到下一个模型继续当前回合。

## 账号轮换（重要）

- **Codex 账号由本插件直接轮换**：`dsh-codex-subscription` 目前只有多账号库和手动选中账号，没有自动账号池。本插件检测到 `openai-codex` 的额度/认证终止错误后，会原子修改其账号库的 `activeId`，按账号库顺序重试同一个 Codex 模型；所有 Codex 账号都失败后才进入下一个模型。不会读取、输出或重写账号令牌。
- **WorkBuddy / Trae / Qoder 仍使用各自的账号池**：请在对应插件面板启用账号池并加入所有账号。只有当提供商插件把池内账号全部尝试完并抛出终止错误后，本插件才进入下一个模型。

需配置的提供商账号池：

- `dsh-connect-workbuddy`：开启 `regions.cn.pool.enabled`（国际账号用 `regions.global.pool.enabled`），把账号加入 `memberAccountIds`。
- `dsh-connect-trae`：开启 `regions.cn.pool.enabled`（或对应分区），加入所有账号。
- `@dmh2002/dsh-connect-qoder`：开启 `regions.global.pool.enabled`（或 `regions.cn.pool.enabled`），加入所有账号。

> Codex 轮换默认开启，依赖 `seamless: true`。可用 `codexAccountRotation: false` 禁用；禁用后 Codex 当前账号失败会直接进入下一个模型。

## 默认模型顺序

| 顺序 | provider | model | 说明 |
| --- | --- | --- | --- |
| 1 | `openai-codex` | `gpt-5.6-sol` | dsh-codex-subscription |
| 2 | `workbuddy` | `hy4flash-free` | WorkBuddy Hy4 flash |
| 3 | `trae` | `DeepSeek-V4-Pro-Official` | Trae DeepSeek V4 Pro |
| 4 | `qoder-global` | `dfmodel` | Qoder DeepSeek-Flash |
| 5 | `workbuddy` | `deepseek-v4.1-flash` | WorkBuddy DeepSeek V4.1 Flash |

> 用户描述的 "Hy4 falsh" 按实际 `hy4flash-free`（显示名 "Hy4 flash"）处理；"deepseek-flash" 按 Qoder 目录 id `dfmodel`（显示名 "DeepSeek-Flash"）处理。

## 工作原理

- **同回合无缝切换（默认开启）**：插件注册 `llm/stream` waterfall 监听器。当当前模型返回终止错误（`QUOTA` / `ACCOUNT_QUOTA` / `RATE_LIMIT` / `AUTH` / `PI_AI_ERROR` 等）且尚未开始输出正文时，监听器拦截整个流。Codex 会先切换账号并重试同一模型；账号全部失败后，再按链条改用下一个模型重新发起请求。切换过程对用户透明，当前回合继续。
- **会话模型不在链里也会降级**：`chain` 是备选顺序，不是允许列表。若当前会话使用的模型没有被配置成任何一个节点（例如链首已改成 `gpt-6.2-sol`，旧会话仍选着 `gpt-6.1-sol`），插件会把本次请求的模型当作临时链首：Codex 仍先轮换账号重试原模型并保留其推理强度，账号耗尽后从配置链的第一项继续，且不会改写配置。若当前模型本就在链中，则只使用它后面的节点，不会回头重试前面的模型；`seamless: false` 时对链外模型的失败也直接选中配置链的第一项。
- **思考过程也会等待**：模型先输出思考（reasoning）再失败，是额度耗尽最常见的形态（上游只回一句 `finish_reason: "error"`，DSH 归类为 `PI_AI_ERROR`）。因此思考内容会被短暂缓冲，正文或工具调用一开始就立刻放行；缓冲超过 `reasoningGraceChars`（默认 1200 字）或 `reasoningGraceMs`（默认 3 秒）后即视为已提交，不再降级。这样既能让"刚开始思考就断掉"的情况正常切模型，又不会把已经显示出来的思考内容重放一遍。
- **`PI_AI_ERROR` 视为额度类失败**：它是 DSH 对"上游终止但无法归类"的兜底码。上游以不透明方式报告额度/credit 耗尽时正是这个形状，所以默认触发降级。若你的上游会用这个码表示其他含义，可从 `failoverCodes` 里去掉。
- **Codex 凭据更新安全**：切换账号使用 DSH credentials 的原子 `modifyRecord()`，只修改账号库的 `activeId`，并基于修改瞬间的最新记录保留账号凭据和并发刷新令牌更新。
- **会话记录（默认开启）**：模型发生切换后，插件调用 `agent.model.select()`，把新模型写入会话的 `model/selection` 事件。Codex 仅切换账号时不会改变模型记录。由于 DSH 的步骤在 preStep 锁定模型，模型记录从下一步/下一回合生效；但同回合的实际请求已经使用新模型。当 `seamless: false` 时，改由 `agent/request-error` 监听器在步骤边界记录。
- **先分清「账号用完」和「这次请求没成功」**：只有账号级失败（额度、认证、凭据失效、以及默认计入 `failoverCodes` 的 429 限流）才会消耗账号、切换模型。网络中断、上游 5xx、超时、以及 `PI_AI_ERROR` 这类抛在发送阶段的错误属于「瞬时失败」，会先在**同一个模型、同一个账号**上重试 `transientRetries` 次（默认 2 次，间隔 `transientRetryDelayMs`），重试用尽后把错误原样抛出交给正常重试策略，**不会**切模型。这是为了避免一次网络抖动把健康账号一个个烧掉。
  - 关键区分：`PI_AI_ERROR` 作为**终止块**（`finish.reason.kind === 'error'`）出现时按额度类处理——上游不透明地耗尽额度就是这个形状；作为**抛出的异常**出现时（一个事件都没收到）按瞬时失败处理。
- **节点自身不能服务该请求时直接跳到下一个模型**：适配器与当前 DSH 不兼容、缺少凭据、模型不存在或不支持所请求的选项/内容、`INVALID_ATTACHMENT_REF` 等失败码属于「节点级失败」——重试或轮换账号都会原样失败。插件会**不重试、不消耗 Codex 账号**，直接切到链上的下一个模型，并更新会话模型选择（`seamless: false` 时同样会记录下一步的模型）。典型场景：某个旧适配器的图片请求受限，所有带图会话在它这里必然报 `INVALID_ATTACHMENT_REF`，以前会停在这个节点，现在会继续走到下一个模型。
- **不干扰非额度错误**：上下文窗口超限、模型切换压缩失败永不触发降级；网络/超时/5xx 只在 `advanceOnTransient: true` 且瞬时重试耗尽后才允许降级（默认关闭）。
- **不会递归**：插件通过 `WeakSet` 标记自己发起的 fallback 请求，避免被自身监听器重复拦截。

## 图形界面

安装并重启 DSH 后，打开「设置」→ 左侧导航中的「模型故障转移」即可可视化编辑模型顺序：

- 列表按降级顺序显示，每条可上移、下移或删除。点「添加模型」或某行的「编辑」，再选择模型、推理强度或填写显示名称。
- 设置页与会话里的模型选择器共用 DSH 的实时模型目录。服务商登录、模型启用等变化由宿主自动同步，设置页不会再把隐藏或停用的模型从内置列表加回来。「会话模型」下拉内可直接搜索模型或服务商，已在降级链中的其他模型会标记为「已添加」且不可重复选择。
- 下拉列表在固定高度内滚动，不会溢出遮住下方的降级顺序；键盘上下键会自动把高亮项滚动到可见区域。
- 目录外的已保存条目会原样保留；如需配置目录未收录的路线，可单独选择「手动输入 ID」。
- 编辑一条规则后点「完成」加入草稿，再点「保存」。保存写入 profile 的 Cordis patch；`chain` 是 `volatile()` 字段，**不需要重启插件或 DSH**，下一次请求就按新顺序执行。正在进行的请求仍按它开始时的顺序跑完。

> 界面保存会在 profile patch 中为本插件写入一条 `config:` 记录（首次保存时创建）。这只影响本插件的 `chain` 字段，不会改动其他插件的配置。

页面有三种状态：读写就绪、`正在读取配置…`、以及「此环境无法编辑」（宿主没有配置表单服务，或本插件的配置条目没有被挂载）。最后一种只显示说明文字，不会一直转圈，也不会让左侧导航项消失。

## 配置示例

插件条目由包内 `cordis.patch.yml` 自动插入，默认配置等价于下面的内容。除界面外也可以手工编辑：在 profile 的 patch 层（`$DSH_HOME/profiles/desktop/cordis.patch.yml`，它在本插件之后应用）用同 id 覆盖即可：

```yaml
- id: dsh-model-failover
  name: '@local/dsh-model-failover'
  config:
    seamless: true
    codexAccountRotation: true
    recordSelection: true
    notify: true
    chain:
      - provider: openai-codex
        model: gpt-5.6-sol
        label: Codex GPT-5.6 sol
      - provider: workbuddy
        model: hy4flash-free
        label: WorkBuddy Hy4 flash
      - provider: trae
        model: DeepSeek-V4-Pro-Official
        label: Trae DeepSeek V4 Pro
      - provider: qoder-global
        model: dfmodel
        label: Qoder DeepSeek Flash
      - provider: workbuddy
        model: deepseek-v4.1-flash
        label: WorkBuddy DeepSeek V4.1 Flash
```

可选项：

- `seamless`（默认 `true`）：关闭后只在步骤边界切换（`agent.model.select()` 记录的模型从下一步生效），Codex 同回合账号轮换也会停用。
- `reasoningGraceChars`（默认 `1200`）：失败前最多缓冲多少字的思考内容再提交本次尝试；`0` 表示一直缓冲到正文开始。
- `reasoningGraceMs`（默认 `3000`）：思考内容最多缓冲多少毫秒；`0` 表示不设时间上限。
- `transientRetries`（默认 `2`）：瞬时失败（网络中断、上游 5xx、发送阶段抛出的 `PI_AI_ERROR`）在同一模型/同一账号上的重试次数；`0` 表示不重试，直接交给宿主重试策略。
- `transientRetryDelayMs`（默认 `1500`）：每次瞬时重试前的等待毫秒数。
- `advanceOnTransient`（默认 `false`）：瞬时重试也用尽后是否继续切下一个模型。默认关闭——保持当前模型并把错误抛出去，让 `llm-retry` 之类的退避机制接手，避免一次网络抖动跳过还有额度的模型。
- `codexAccountRotation`（默认 `true`）：在 `seamless` 模式下，是否先尝试账号库内所有 Codex 账号再切模型。
- `recordSelection`（默认 `true`）：是否在切换模型时记录会话模型选择。
- `notify`（默认 `true`）：是否在日志中输出切换提示。
- `failoverCodes`（默认含 `QUOTA`/`ACCOUNT_QUOTA`/`RATE_LIMIT`/`AUTH`/`ACCOUNT_TOKEN_INVALID`/`INVALID_CREDENTIAL`/`quota_exceeded`/`hard_credit`/`soft_rate`/`PI_AI_ERROR`）：列入这里的失败码按「账号已用尽」处理——先轮换账号，账号耗尽再切模型。想追加自定义失败码就加进来。
- `failoverMessagePatterns`：追加按消息子串判定为额度类失败的模式（大小写不敏感）。

## 测试

```bash
node test/integration.mjs   # 降级与 Codex 账号轮换逻辑
node test/client.mjs        # 设置页在浏览器端的注册与卸载
```

`integration.mjs` 覆盖：Codex 账号按 A→B→C 轮换后才切换下一个模型、单节点 Codex 链也能轮换账号、全部账号耗尽后只把终止错误呈现一次（不循环）、账号库其余字段与令牌不被改写、并发 token 刷新不丢失、并发切号时只采纳不跳号、回跳到已试账号不会死循环、未知版本账号库直接放弃改写（fail closed）、非额度错误与抛出的异常原样透传、以及「已输出思考后收到上游 `PI_AI_ERROR`」仍会切到下一个模型（并保证失败尝试的思考不泄漏给调用方）、思考超过宽限阈值后则不再切换而是原样报错；瞬时发送失败不消耗账号、不跳模型（同一账号重试到成功）、发送阶段抛出的 `PI_AI_ERROR` 不会把链推进到下一个模型、终止块形式的 5xx 同样只在同模型重试后原样报错；**节点级失败不重试、不烧账号、直接切下一个模型**（`INVALID_ATTACHMENT_REF` 中间节点链、最后一个节点原样呈现错误、Codex 节点失败不轮换账号、非无缝模式记录下一步选择）；以及**会话当前模型不在配置链中时仍以它为临时起点降级**（链外 Codex 模型保留推理强度并先轮换账号、链外普通模型从配置链第一项继续、已在链中的模型不回头重跑、非无缝模式选中第一备选而瞬时错误不切换）。

`client.mjs` 检查浏览器模块注册、设置表单状态、实时模型目录更新、折叠编辑流程和卸载；不依赖真正的 DSH 浏览器实例。

## 发布

**每次发布新版本都必须新建对应的 `v<version>` release tag 并推送到远端，同时创建 GitHub Release**；只改 `package.json` 版本号或只推送 commit 不算完成发布。

推荐用发布脚本一次完成「测试 → 升版本 → 提交 → 打 tag → 推送 → 建 GitHub Release」：

```bash
node scripts/release.mjs            # 默认 patch 版本 +1
node scripts/release.mjs 0.3.0      # 指定版本
node scripts/release.mjs 0.3.0 --notes "本次更新说明"
```

脚本要求工作区干净、位于 `main`、远端尚无同名 tag，并已安装且登录 `gh` CLI。手工发布时也要按同样顺序执行，并确认 `git ls-remote --tags origin` 与 `gh release view v<version>` 均存在。

## 安装

```js
await plugin_manager.install_bundle({ target: 'C:\\Users\\callmesoul\\code\\dsh-model-failover' })
```

或在 DSH Web GUI 的「插件」页选择「添加本地插件」并指向项目目录。

> 浏览器端模块清单由 Host 加载。首次安装或更新插件的客户端清单后，**完全重启 DSH**，再打开设置页。

## 已知限制

- DSH 的 agent loop 在 preStep 锁定模型选择。本插件的无缝切换通过 `llm/stream` 拦截器实现，绕过了 `agent/request-error` 的 preparedCall；但会话日志中的请求头仍来自最初选择的模型，直到 `agent.model.select()` 在下一步生效。
- 同回合切换的边界是"正文/工具调用尚未开始"。失败前若已输出正文，插件不会重放，避免重复内容；只输出了思考时仍会切换，但思考被限制在 `reasoningGraceChars` / `reasoningGraceMs` 的宽限窗口内。
- 瞬时失败（网络中断、5xx、发送阶段抛错）默认不会切换模型，只会在同一模型/账号上重试 `transientRetries` 次；如果某个上游长期只以这类错误回应（例如整个节点不可用），会话会停在当前模型并显示错误，需要手动切换或把 `advanceOnTransient` 设为 `true`。
- 「额度用完」只能由上游报告的失败码/文案判断。若某个服务商在额度耗尽时返回的是**被归类为瞬时错误**的响应（例如纯网络断连），插件会按瞬时失败处理而不会切模型——这是刻意的取舍：烧掉健康账号的代价更高。
- Codex 的 `activeId` 是进程级共享选择；并发运行多个 Codex 会话时，另一个会话或手动切号可能改变下一次请求实际使用的账号。插件的原子更新不会损坏凭据，但无法提供每会话独立账号隔离。
- 直接改写 `dsh-codex-subscription` 的账号库属于跨插件兼容层：DSH 把凭据记录的 payload 定义为持有者私有的不透明数据，账号库 schema 升级（`version` 变化）时插件会拒绝改写并直接跳到下一个模型。GUI 手动切号还会刷新该账号的模型目录，本插件改 `activeId` 后不会刷新，账号专属模型元数据可能短暂沿用上一个账号。
- 当所有账号及模型都耗尽时，最后一个模型的终止错误会正常呈现给用户，不会循环。
- 设置页只编辑 `chain`。`seamless`、`codexAccountRotation`、`recordSelection`、`notify`、`failoverCodes` 等仍是普通配置字段，只能在 profile patch 里改；它们不属于 volatile 字段，改了会重启插件（当前请求会中断，但不会丢会话）。
- 设置页的命名空间取 profile 里本插件的 loader 条目 id。插件依次尝试 `dsh-model-failover`、`include:dsh-model-failover`、`@local/dsh-model-failover`；如果手工把 patch 里的 `id` 改成别的名字，页面会退化成"无法编辑"的只读提示（不会崩）。
