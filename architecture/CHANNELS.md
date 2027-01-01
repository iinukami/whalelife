# 渠道接口

本文说明现有渠道实现。主干整体状态及渠道职责偏厚的边界问题统一见 [STATUS.md](STATUS.md)。现有接口继续有效；文档整理未迁移或删除渠道代码，也不表示主干应继续增加平台业务。

通用渠道接收适配器提供的文字和可选临时图片，选择会话并将最终文本交给适配器发送。模型选择、工具权限、会话历史、独立事实、摘要、认知检索和 token 统计由 `Sessions` / Memory V2 处理。

## 插件接口

`Context.channels` 和 `Context.get('channels')` 返回同一个按完整插件 ID 绑定的接口。类型从 `core/context.ts` 导出。示例中的 transport 是插件自己实现和认证的传输层，不是核心内置服务：

```ts
import type { Context } from '../../core/context.ts';

export async function apply(ctx: Context) {
  const config = await ctx.config.read();
  const transport = ctx.get('my-authenticated-transport');
  const channel = ctx.channels.register({
    id: 'example',
    account: config.accountId,
    persona: config.personaId,
    permission: 'off',
    async send(message, { signal }) {
      // 只有传输层确认完成后才 resolve；失败必须 reject。
      // 若平台支持幂等键，使用稳定的 deliveryId。
      await transport.sendText({
        peer: message.peer,
        text: message.text,
        replyTo: message.replyTo,
        idempotencyKey: message.deliveryId,
        signal,
      });
    },
  });

  // 可选：在该路由首次使用前，按用户明确选择绑定已有会话。
  if (config.sharedSessionId)
    await channel.bind(config.peerId, config.sharedSessionId);

  ctx.effect(() => transport.onText(async (event) => {
    // transport 必须先验证事件来源、账号、目标会话及可接受的发送者。
    const result = await channel.receive({
      peer: event.conversationId,
      sender: event.senderId,
      messageId: event.stableMessageId,
      text: event.text,
    });
    if (result.status !== 'sent')
      ctx.logger.warn('渠道消息未完成', { status: result.status });
    // 不要再次发送 result.text；receive 已负责发送最终回复。
  }));

  // 同一 handle 也可被本插件工具调用；不会调用模型。
  async function sendApprovedText(peer: string, actionId: string, text: string) {
    return channel.send({ peer, messageId: actionId, text });
  }
  ctx.provide('example-send', sendApprovedText);
}
```

`register({id, name?, account, persona?, personaMode?, permission?, allowedTools?, receiveReplyReasoning?, send, describeImages?, describeDeliveries?})` 返回：

| 方法 | 行为 |
| --- | --- |
| `receive({peer,sender,messageId,text,images?}, {signal?}?)` | 生成并发送最终回复，返回带 sessionId/status/deliveryId 的结果 |
| `openTurn?({peer,sender,messageId,text,images?}, {signal?}?)` | 可选的轮内追加入口；返回 `Promise<ChannelTurn>`，本轮继续排队/生成，最终只投递一次回复 |
| `bind(peer, existingSessionId)` | 首次使用前绑定已有且未删除的会话；相同绑定可重复调用 |
| `rebind(peer,{expectedSessionId,sessionId?})` | 显式切换会话；expectedSessionId为预期旧绑定，null表示首次；省略sessionId则显式新建；在途时拒绝迁移 |
| `send({peer,messageId,text}, {signal?,confirmedText?,sanitizedErrors?}?)` | 直接发送文本并记录回执，确认成功后将完整正文保存为同会话助手历史，不生成模型回复 |
| `retry(peer,messageId,{direction?:'in'\|'out',signal?}?)` | 只重试已保存文本的投递；默认 in，对直接发送指定 out |
| `currentPersona?()` | 同步读取此渠道下一轮使用的人格 ID，无需传入会话或对话对象，也不会建立会话或绑定 |
| `context(peer)` | 获取该路由实际人格、历史范围和上下文/token 状态 |
| `dispose()` | 注销账号、取消生命周期信号；可重复调用 |

`ctx.channels.send({channel,account,peer,messageId,text}, options?)` 是同插件已注册账号的直接发送便捷入口。它不能使用其他插件的账号。`send` 不是授权机制：插件须在自己的工具权限与业务授权范围内调用。

### 临时任务中主动发给用户的话

普通发送仍然只传 `text`。如果插件只把指纹等描述传给主干，在适配器内用临时原文发送，可以在 `channel.supportsConfirmedText === true` 时额外传入 `confirmedText`。旧宿主沿用插件原先的发送方式。

```ts
const options = channel.supportsConfirmedText === true
  ? { signal, confirmedText: userFacingText }
  : { signal };
await channel.send({ peer, messageId, text: descriptor }, options);
```

- `confirmedText` 只接受要发给用户的完整非空正文，最多 32000 个 Unicode 码点。插件负责保证描述与实际正文一一对应，排除工具参数、浏览材料、思考和任务报告。请勿把临时原文同时填进 `text`，该字段在发送前就会保存。
- 适配器必须等全部分段确认后才能成功返回。主干此时才将正文写入原会话的成功回执和助手历史，按投递 ID 只展示一次。投递参数、返回值和独立去重索引仍用原描述。旧回执不会从新请求补写正文。
- 使用 `confirmedText` 时，主干先把确认的正文存入原会话，再将去重索引标为 `sent`。后续成功回执不会改变已显示消息的时间线位置。取消排队中的重试不会覆盖另一次投递的成功状态。若送达后本机无法保存确认结果，重启后须核对投递情况，主干不会自动重发。
- 成功回执和正文均已保存时，先派发成功回执的 `memory/recorded`，再派发正文的 `memory/recorded` 和 `channel/reply`。正文写入后紧接着保存的同会话消息按历史顺序随后派发。期间不阻塞会话写入或其他会话的通知，也不等待订阅者处理完成。保存失败时只派发已提交记录的通知，不补造缺失的回执或消息。
- 失败、部分发送或结果未知时，适配器须抛错。主干不保存草稿，也不允许通过 `retry` 重发描述。错误默认隐藏。只有适配器保证错误消息仅包含已脱敏的投递统计时，才可以一并传 `sanitizedErrors: true` 保留统计。涉及外部操作的续发判断由插件负责。

### 展示模型思考

用户在主干开启渠道思考显示（`channel_reasoning_visible`，默认关闭），且适配器注册时设定 `receiveReplyReasoning: true` 后，普通入站回复首次调用 `send` 时，可以收到可选的 `message.reasoning`。它是模型在生成最终答复时返回的思考文本。适配器可提供本地开关，单独显示这段文字。`message.text` 始终是最终答复。

模型没有返回思考、渠道输入含图、使用了临时工具或模型请求带过插件临时参考资料时，宿主省略 `message.reasoning`，即使未订阅进度也一样。仅注册资料提供者、返回空白或在首次请求前因预算移除资料，不影响普通显示。资料一旦进入请求，即使后续被工具结果挤出上下文，本轮也不恢复思考投递。旧宿主的保护范围可能不同。

`receive` 和 `openTurn` 共用此行为。工具调用、因补充输入而作废的候选及同一轮的其他模型请求不通过这个最终投递字段传递思考。该字段仅在首次投递期间经内存传给注册账号，主干的渠道结果、回执、聊天历史和重试只含最终答复；开启完整诊断时，模型原始响应仍按既有诊断设置记录。插件应将思考与原有正文的发送确认分开，避免把思考写进其消息台账或因展示失败重发已确认的正文。

### 渠道回合实时进度

`handle.supportsProgress === true` 时，`receive` 和 `openTurn` 的第二个参数可传 `onProgress(events)`。宿主只回调首次发起这轮入站的插件。每次调用用独立的预览区，避免同一会话的不同渠道共用预览。没有回调时沿用原有流程。重复入站、直接发送和投递重试都不订阅或回放进度。

需要在等待时提示用户，可检测 `handle.supportsProgressStatus === true`，改传 `onProgressWithStatus(events)`。它沿用同一条批量回调，额外提供预览状态和工具耗时。两个回调同时传入时，新宿主只调用后者。原 `onProgress` 的事件种类和字段保持不变。

**最小接入示例**。下方的 `draw` 由插件实现，只更新当前界面的临时显示。收到 `preview` 时可以显示「正在生成，完成后显示回复」，收到 `end` 或调用结束时清理提示。正式消息仍由已注册适配器的 `send` 处理。需要轮内补充时可把同一组选项交给 `openTurn`，通过返回的句柄追加消息并等待 `turn.result()`。

```ts
import type { ChannelHandle, ChannelInputOptions, ChannelProgressUpdate, IncomingMessageData } from "whalelife";

export async function receiveWithPreview(
  handle: ChannelHandle, message: IncomingMessageData,
  draw: (event: ChannelProgressUpdate) => void, showReasoning = false,
) {
  if (!handle.supportsProgress) return handle.receive(message);
  let closed = false;
  const display = (events: ChannelProgressUpdate[]) => {
    if (!closed) for (const event of events) draw(event);
  };
  const options: ChannelInputOptions = {
    includeReasoning: showReasoning,
    ...(handle.supportsProgressStatus ? { onProgressWithStatus: display } : { onProgress: display }),
  };
  try {
    return await handle.receive(message, options);
  } finally {
    closed = true;
    try { draw({ type: "reset" }); } catch { /* 界面已关闭，仍返回真实投递结果。 */ }
  }
}
```

| 事件 `type` | 界面处理 |
| --- | --- |
| `chunk` | 按从 1 开始的模型请求序号 `round` 追加 `text`。不要将工具前的文字拼进最终答复。 |
| `reasoning` | 按 `round` 分开显示。通常追加 `text`，遇到 `replace: true` 则整段替换，空字符串也有效。 |
| `preview` | 仅新回调。首次限制预览时最多通知一次，`mode: "final_only"` 和 `round` 表示从第几次请求起只等最终答复。仍可更新工具状态。`reset` 不解除限制。事件不含原因或资料来源。 |
| `tool` | 以本轮内的 `stepId` 更新同一步，显示 `name` 和可选的注册动作名 `label`。状态为 `started`、`completed`、`failed` 或 `skipped`。跳过可直接出现。完成只表示调用返回成功，业务结果由工具负责。 |
| `reset` | 清掉失效的候选正文和思考，保留已发生的动作。补充消息可能使旧候选作废。 |
| `end` | `completed`、`failed` 或 `cancelled` 表示生成结束。实际送达状态以 `receive` 或 `turn.result()` 为准。 |

新回调的 `tool` 事件在 `completed` 或 `failed` 时带有 `durationMs`，表示该步骤从开始到返回的耗时，取整到毫秒，可能为 0。`started` 和 `skipped` 不含耗时。没有额外的计时推送。

**隐私与投递**

- 思考预览需要同时满足用户开启主干的渠道思考显示、适配器声明 `receiveReplyReasoning: true`、本次传入 `includeReasoning: true`。默认不订阅思考。只展示模型实际返回的文本。实时预览可能早于工具选择或用户补充，已交给界面的片段不能收回。关闭开关会阻止后续思考推送，界面应清空原预览。原有首次投递的 `message.reasoning` 仍按上一节处理。
- 带渠道图片、实际引入插件临时参考资料或使用临时工具后，后续模型请求不再展示正文和思考增量。工具只展示本轮步骤及注册信息。主干不提供参数、搜索词、网址、工具原文、原始调用 ID 或错误详情，未知工具名用占位符。原 `tool/called` 事件、临时回执和历史记录的 ID 不变。
- 进度可能被替换、撤回或省略。不要外发、记入日志、存到插件公开服务属性、聊天记录或记忆，也不要据此触发工具、投递、重试或生成第二个请求。主干不把进度另存到历史或档案，既有模型诊断设置保持原样。

**通信与失败处理**。宿主按顺序合并相邻片段，通常约每 80 毫秒发送一批，收尾时可立即推送。同轮最多一个展示回调在途。回调应快速返回，耗时渲染自行排队。待发超过 65,536 个 UTF-16 代码单元或 256 个事件时，宿主清空积压、发出 `reset` 并停止增量，正式回复仍照常投递。展示回调抛错、拒绝或长时间不返回时可停止展示。排队取消、重复请求、插件停用等情况可能没有 `end`。插件应在取到正式结果、请求失败或界面关闭时自行结束预览，忽略迟到批次。

### 临时出站回执的展示

记忆检索把已确认出站消息中独立成条的「正文不留存」指纹回执折叠到投递详情。渠道可以实现只读的 `describeDeliveries(entries, { signal })`，让旧回执也能显示动作和实际发送段数。

每项输入包含 `sessionId`、`peer`、`messageId` 和 `deliveryId`。主干只将当前页、本会话、同一插件和注册账号的投递交给该适配器。适配器按投递 ID 核对自己的台账，返回形如 `[{ deliveryId, action: "接话", sentParts: 2 }]` 的数组。`action` 为简短动作名，`sentParts` 为已确认完整发送的段数。两项均可省略，缺少可靠关联时跳过该投递。查询只读取已有记录，不发送消息、不补写历史，也不调用模型。

插件停用、查询超时或缺少这个回调时，页面仍显示主干已保存的发送状态和指纹详情。其他会话分享的记录也只显示已有信息。

## 渠道工具白名单

希望群聊只开放搜索和阅读时，先检查宿主能力，再把完整工具名放在入站选项里。选项由插件根据已认证的路由和用户设置构造，不能取自消息正文或发送者自报的字段。

```ts
if (handle.supportsToolAllowlist !== true)
  throw Error("此群聊需要支持渠道工具白名单的宿主");
const result = await handle.receive(message, {
  allowedTools: ['surf_search', 'surf_read'],
});
```

- 宿主配置 `channels[id].allowedTools`、`channels[id].accounts[account].allowedTools`、`register({ allowedTools })` 和本次 `receive` 或 `openTurn` 的选项逐层取交集。未设的一层不加限制，全部省略时沿用原行为。账号只设置名单时仍沿用渠道的人格和权限。旧宿主可能忽略新字段，必须限制的场景应停止接收或使用禁用工具的独立适配器。
- `[]` 或无匹配项表示本轮没有工具。最多 128 项，每项为 1 到 128 个字符，区分大小写，不接受空白、控制字符或 `*`。重复项合并，未知名称不生效。工具仍受原权限、单工具设置和生命周期约束，白名单不授予权限。
- 主干同时限制模型能看到和实际能调用的工具，当前工具链内的委托调用也受限。追加、重复入站沿用首条请求的范围，工具被停用或重载后，旧轮不能调用替代实例。新一轮重新确定范围。该限制不改变网页聊天、独立后台任务、普通发信或投递重试，也不替代插件本身的权限控制。

## 工具已送达本轮回复

有些工具通过渠道自己的媒体接口直接把完整答复送给了提问者。若用户已选择只接收这类回复，渠道可在平台确认后、工具返回之前，使用接收本轮消息的同一个 handle 登记回执。普通工具、给其他人代发、发送进度提示和已通过 `handle.send` 记录的主动消息都不应走此接口。

```ts
// ack 来自渠道自己核实的平台投递结果，目标和会话来自实际发送路由。
if (onlyMedia && ack.status === 'sent' && ack.confirmed === true && ack.duplicate === false) {
  await handle.confirmToolReply?.({
    sessionId, peer, toolName: 'speak', deliveryId: ack.deliveryId,
    status: 'sent', confirmed: true, duplicate: false,
  });
}
```

渠道需要自行核实本次投递、目标和幂等性，不能依据模型参数、工具返回的成功字样或旧回执确认。`toolName` 填实际注册的顶层工具名，`deliveryId` 为非空投递标识，最长 200 个字符，不放正文、凭据或路径。只有正在执行的单个工具、同一渠道账号实例、会话和收件人可以确认。超时、状态不明、重复投递均不确认。旧宿主没有此方法时沿用文字回复流程。

返回 `true` 表示主干已接收候选回执。工具须正常完成，且没有待处理的补充输入或需要模型继续读取的多模态结果，主干才结束本轮，省去下一次模型请求和文字投递。若用户追加了问题，主干会继续处理。不得因返回 `false`、异常或未采用回执而重发媒体。

最终以 `receive` 或 `turn.result()` 为准。采用时返回 `status: 'sent'` 和 `toolDeliveryId`，不返回 `text`，原 `deliveryId` 仍用于入站去重。重复收件和手动重试不会重新执行工具。确认送达后，若会话记录或本地回执保存异常，本次结果仍为 `sent` 并带有 `error` 提示，须人工核对，勿重复发送。可选 `historyText` 只填实际送达且允许留存的公开文字（1 到 32000 个字符）。没有文字、涉及临时资料或图片时，主干只记工具送达标记，不从工具参数或结果猜测正文。

## 入站临时图片

注册适配器后检查 `channel.supportsImageInput === true`。支持时，`receive`、`openTurn` 和 `turn.append` 都接受 `images?: ChannelImage[]`。每张图提供 `type: "image"`、`mimeType`、`data: Uint8Array` 及可选的 `detail: "auto" | "low" | "high"`。格式限 PNG、JPEG、WebP，字节签名须匹配。单张最大 4 MiB，一轮渠道来信合计最多 16 张、16 MiB。图片由渠道取得并校验来源，动图由渠道选帧转码。纯图片消息传 `text: ""`。

适配器可在注册时提供 `describeImages`。主模型先直接接收本条发言和图片。仅当模型服务明确拒绝图片输入时，主干才按消息调用该回调，使用它返回的简短描述在原轮继续回复。主模型可以看图时，回调调用次数为零。适配器可以这样接入：

```ts
const channel = ctx.channels.register({
  id: "example", account: "personal",
  async send(message, { signal }) {
    await transport.sendText(message.peer, message.text, { signal, id: message.deliveryId });
  },
  async describeImages({ images }, { signal }) {
    return await describeWithConfiguredModel(images, { signal });
  },
});

if (channel.supportsImageInput === true) {
  await channel.receive({
    peer, sender, messageId, text: caption,
    images: [{ type: "image", mimeType: "image/png", data: pngBytes }],
  });
}
```

`transport` 和 `describeWithConfiguredModel` 由插件提供。回调收到当前消息的 `peer`、`messageId` 和图片，以及本轮的取消信号。插件应传递 `signal`，返回 1 至 8192 个 UTF-16 代码单元的非空白描述，禁止回显原图，并将辅助请求的失败作为异常抛出。回调缺失、失败或描述无效时，该轮生成失败。鉴权、限流、网络、图片损坏、超时和取消均不触发辅助识图。若同一请求还含工具返回的图片，主干无法确定拒绝来自哪张图，按模型错误结束。回退保留已执行工具的结果，仍只发送一次最终回复。

图片字节及辅助描述只用于当轮推理。用户文字和最终发出的回复按原渠道规则记入会话，纯图片消息在历史中保留占位。插件自己发起的 HTTP、日志和存储由插件负责保护。旧宿主缺少能力标识时，插件可以沿用已有的文字描述路径，或向用户说明该版本尚不能收图。省略图片的旧调用继续工作。

## 入站发言人

注册账号后检测 `channel.supportsSenderProfile === true`。支持时，`receive`、`openTurn` 和轮次的 `append` 都接受同一个可选字段：

```ts
await channel.receive({
  peer: event.conversationId,
  sender: event.senderId,
  messageId: event.stableMessageId,
  text: event.text,
  ...(channel.supportsSenderProfile === true && {
    senderProfile: { nickname: event.nickname, remark: event.contactRemark },
  }),
});
```

`sender` 是适配器验证过的平台账号 ID。`nickname` 是对方当时的昵称，`remark` 是联系人备注，称呼优先取备注，其次昵称，最后取发言人 ID。两项都可省略。主干将每个显示字段规整为单行、最多 64 个 Unicode 码点。适配器负责取得资料，查不到时照常接收消息。显示资料只帮助模型区分和称呼发言人，账号验证和白名单仍由适配器完成。

每条被接纳的来信保留自己的快照。换昵称、改备注从下一条新消息起生效；同一消息重投沿用首次记录。同一个人在一轮里补充消息时也可提供新快照。消息正文原样保存。共用 WhaleLife 会话时，模型能按注册渠道、账号、对话对象及发言人区分历史来信；相同昵称没有跨账号或跨平台关联含义。旧记录可用其已存的账号 ID，未提供的历史称呼留空。旧宿主没有能力标识时，插件仍可沿用原有入站调用。

## 轮内追加输入（2026-11-08兼容新增）

插件显式使用 `channel.openTurn(message, {signal?})`，才会得到允许后续真人消息加入的轮次。`receive` 仍是一条入站对应一次独立生成；`sessions.run/runTransient/enqueue/enqueueTransient` 的忙碌、排队、保存和返回语义不变。主干不会按文本、平台或时间间隔猜测哪些消息应合并，插件负责决定何时使用同一个轮次。

`openTurn` 在首条输入回执持久化、任务交给主干后返回，不等待最终生成和投递。返回的 `ChannelTurn` 包含：

| 字段或方法 | 行为 |
| --- | --- |
| `id` / `sessionId` | 本轮标识及已固定的目标会话 |
| `duplicate?` | 已存在的相同首条消息返回 `true`；不重新生成或发送 |
| `append({peer,sender,messageId,text})` | 返回 `Promise<{status,messageId}>`；接纳后参与本轮下一次模型判断 |
| `closeInput()` | 返回 `Promise<void>`；显式拒绝新的消息，已接纳的补充仍处理；不取消任务、不立即投递 |
| `result()` | 返回 `Promise<ChannelResult>`，等待本轮唯一最终生成/投递结果；重复调用等待同一个结果，不封口、不触发重跑 |

轮次固定在创建它的插件注册、渠道、账号、`peer` 和 `sender`。补充必须来自相同 `peer` 和 `sender`，不能借共享会话跨发送者追加。每条消息保留自己的稳定 `messageId`、主干实际接收时间和时区，不继承首条消息的ID或到达时间；来源、人格和权限沿用本轮固定路由。相同ID和正文重复提交不重复保存，相同ID而正文或发送者不同会拒绝；已被另一轮接纳的消息不能再次加入。

`append` 的回执仅表示输入接纳状态，不代表最终回复已生成或已送达：

| status | 含义 |
| --- | --- |
| `accepted` | 已持久保存输入回执并加入本轮，随后由会话消费 |
| `duplicate` | 同一条已见消息，不再次加入；原保存还在进行时先等待该保存完成 |
| `closed` | 本轮已封口；这条新消息未被接纳，需要由插件作为新一轮提交 |
| `full` | 本轮容量已满；这条消息未被接纳，插件须明确保留并处理，不能当作成功丢弃 |
| `cancelled` | 本轮取消信号已生效；这条消息未被接纳 |

格式错误、归属冲突或持久化失败会拒绝Promise，不伪装成 `accepted`。每轮最多128条消息、合计128000字符，每条1–16000字符，均包含首条和已消费的消息；重复消息不占新额度。正在保存的补充先同步占位，最终回复不能越过它完成封口。以上容量独立于会话等待队列及模型上下文预算，新增正文仍受实际模型窗口限制。

轮次在等待会话执行位、模型生成或工具执行期间均可追加。模型返回时若有补充，未发送的最终候选会被丢弃，读取补充后继续判断；不会把候选保存成助手历史或另发一条回复。工具批次中已经开始的动作照常等待结果，不撤回、不重放；尚未开始的剩余调用补齐明确“未执行，需结合用户补充重新判断”的工具结果。整批工具结果与附件配对完成后才加入补充，保留思考字段和多模态协议顺序。

没有待消费或正在保存的补充时，主干在采用最终候选前原子封口。之后的消息返回 `closed`，即使本轮还在保存最终回复或投递，也必须进入新一轮。调用 `result()` 不需要先 `closeInput()`；平台提前确认收件、插件回复“已收到”等行为，也不应顺带关闭追加入口。插件自行发送正式文字或媒体结果时，应在正式提交前调用 `closeInput()`；提前接话与正式结果的分类由插件明确决定，主干不按文字猜测。

使用前检测 `typeof channel.openTurn === "function"`。旧宿主可降级为每条消息独立调用原 `receive`，并明确不支持轮内追加；若业务必须依赖追加，则提示宿主缺少能力。不能把旧 `receive` 的独立回复当成同轮结果，也不要为降级修改旧插件行为。示意调用：

```ts
if (typeof channel.openTurn !== "function") {
  await channel.receive(first, { signal }); // 旧宿主按原方式逐条处理
  await channel.receive(followup, { signal });
} else {
  const turn = await channel.openTurn(first, { signal });
  // 插件保留turn；随后同peer、sender的外部事件调用：
  const added = await turn.append(followup);
  if (added.status !== "accepted" && added.status !== "duplicate")
    throw Error(`补充未接纳：${added.status}`); // closed需新建轮；其余状态明确处理
  const result = await turn.result(); // 不先closeInput，不再次发送result.text
}
```

首条及补充成员共享一个 `deliveryId`。按任一成员消息ID查询重复入站或显式 `retry(peer,messageId)`，都关联同一最终结果；retry只投递已保存的最终正文，不重新运行模型或工具，不为每条补充制造独立回复。仍须遵守下文“不保证跨平台恰好一次投递”的边界。

首条和补充的原始文本先保留在各自的pending回执中，作为取消、等待中断或进程崩溃时的核对依据；会话消费后，每条只追加一次真实user历史，即使本轮调用过临时工具也不丢失真人消息。技术回执不参与历史或召回，执行档案只记录补充ID和时间，不复制补充正文。取消/停用保留已产生的动作和回执；重启后的pending或不确定结果不会自动恢复追加句柄、重放输入、工具或投递。插件需核对实际结果，再按用户授权发起新的工作。

## 跟随当前人格

插件在注册前检查 `ctx.channels.supportsActivePersona === true`。用户选择「跟随主干」时传入 `personaMode: "active"`，指定固定人格时只传 `persona`。两者互斥。旧宿主缺少能力标记时，可继续使用固定人格，并提示用户跟随功能需要新版宿主。

跟随模式在每个新轮次接收时读取「使用配置」选中的人格，排队中的轮次保留接收时的选择。切换人格沿用已有会话及其历史范围，权限继续按本渠道原有规则计算。原轮继续完成已接纳的输入和投递。切换后向原轮补充一条新消息会返回 `closed`，插件可用同一个 `messageId` 开新轮。已接纳的消息重复提交仍按原规则去重。入站回执的 `persona_id` 记录受理该消息的人格，重试只投递先前生成的回复。

## 路由、人格与信任

渠道由插件注册，不在核心维护平台枚举或按平台名称分支。`id` 是稳定渠道标识，`name` 是可选的平台显示名（1–32 个 Unicode 码点、不含控制字符），未填时显示 `id`。核心绑定实际插件归属，将平台来源写入每条消息并传给模型。来源来自注册信息，外部入站消息不能指定 `origin/platform/action` 或路由策略。显示名只是资料，不是提示词指令。

例如插件注册 `{id:'nebula',name:'星港交流',account:'main',persona:'a',send}` 即可接入一个核心从未见过的平台，无需改主干。平台适配、业务动作和配置属于插件；核心只校验通用接口和统一处理会话、记忆及回执。业务经历的扩展方式见 [MEMORY.md](MEMORY.md)。

路由键为 `(channel, account, peer)`；`sender` 不拆分群聊会话。平台插件必须使用不会相互冲突的 peer 命名，例如 `direct:123`、`group:123`。不同 channel、不同登录账号或不同 peer 默认得到不同 `ch_<hash>` 会话；同一路由重启后仍使用原会话。显式绑定让多个渠道共享一个已有会话及其上下文，且不会重置历史。

首次 receive、send 或 context 会建立默认绑定；如需共享上下文，先 bind。已有绑定通过 rebind 显式迁移，须提供预期旧会话ID防止覆盖并发修改。在途收发、上下文查询或会话维护期间拒绝迁移。删除目标会话后不会自动复活；可通过 rebind 选择已有会话或显式新建，旧会话及去重回执保留。历史旧版已删除、且没有独立回执的路由不能猜测恢复，需先取得完整备份。

主干另提供 `ctx.sessions.current()` 获取与Web共用的当前会话，`sessions.run`省略sessionId时直接使用它，规则见[PLUGINS.md](PLUGINS.md)。这不改变现有渠道的持久绑定：渠道插件若按用户选择跟随当前会话，应先读取该ID，再用既有bind/rebind接口管理绑定，并处理在途冲突；不能认为Web切换会自动迁移所有旧渠道，也不能绕开独立回执重放消息。本轮不修改已有平台插件。

固定人格与权限来源于可信注册参数，未传时读取主配置 `channels[id].accounts[account]`（存在时）或 `channels[id]`，权限再回退到人格配置，最后为 off。人格必须存在，权限只能是 off/ask/full。注册值固定在实例中；未覆盖的主配置在调用时读取。收件消息不得指定 persona、permission、session、sessionId、channel、account 或 owner。适配器负责验证外部事件，核心不会把事件中自称的账号、发送者或管理员身份当作授权。

安装插件在独立进程执行，但仍属于受信任代码；这些门面提供归属和生命周期约束，不是恶意代码安全沙箱。插件停止、加载失败或父插件卸载时，注册自动清理，旧门面及旧 handle 拒绝新调用。相同账号只能有一个活动注册，持久绑定也保存原插件归属。

Web 的 `/ws/chat` 通过同一可信生成入口进入 Sessions，保留显式 session、chunk/context/done 流式协议与 expectedPersona 冲突检查。切换或编辑人格不会改变 Web session。Web 没有平台稳定消息 ID，因此不采用外部消息回执去重；默认历史范围仍是 session，显式 persona 隔离仍然可用。

## 去重与失败边界

同一 `(channel,account,peer,direction,messageId)` 的并发重复请求共用在途结果。messageId 必须由适配器提供稳定值，重复 ID 的 sender/text 必须一致。入站与直接出站分开去重。不同入站消息按解析后的会话进入Sessions统一队列，与Web及插件enqueue系列共用执行位；显式共享会话也遵守这一顺序，不再因另一入口正在回复立即报忙。真人消息同优先级按入队顺序保留，主干接收时间在等待前固定，来源/人格/权限也不随等待期间配置变化漂移。直接出站与生成队列分离，工具可以等待当前会话的直接发送；传输按会话串行。队列取消、容量和兼容策略见[PLUGINS.md](PLUGINS.md#统一会话队列)。

| status | 意义与处理 |
| --- | --- |
| sent | 适配器已确认发送完成；若落盘失败会附error说明，不能把真实成功改成发送失败 |
| generated | 最终文本已持久化，但还没有成功投递回执；可显式 retry |
| delivery_failed | 投递未完成或结果不确定；检查 error，可显式 retry 缓存文本 |
| generation_failed | 模型/工具阶段失败；重复收件不会重跑，retry 也拒绝生成 |
| uncertain | 上次进程中断或回执存储失败；需人工核对，不自动重跑模型/工具 |

生成前先写 pending 回执，常规文字发送前先写 delivering。重启遇到 pending/delivering 时返回 uncertain；即使模型可能只执行了一部分，也不会通过重复消息重放工具。完成生成后先保存最终文本再调用 transport。投递失败不会重新调用模型或工具；retry 沿用原 deliveryId。成功回执持久化后不会因为同 ID 重投而再次发送。

本协议**不保证跨平台恰好一次投递**。平台已接收但调用超时、进程在发送后回执落盘前退出、恢复到较早备份，都可能让投递结果不确定。需要平台幂等键或人工核对；不要对失败结果盲目循环 retry。确认业务结果后如需重新生成，应由操作者明确发起新消息 ID，并承担已有动作可能已完成的事实。

取消与卸载会阻止新操作，并把 AbortSignal 传给适配器、模型HTTP、模型窗口查询、摘要和工具的 session.signal；核心无法撤回已提交的外部发送。忽略signal的工具或适配器需要自行清理，核心关闭会等待实际结束。适配器返回成功时仍记录真实投递结果，不把成功伪装成取消。

## 存储与记忆

普通渠道回复是聊天正文：即使生成过程中使用临时工具，也保存完整最终答复及投递回执，保留下一句交流所需的提问和约定，不因工具标记而设为transient。工具临时原文和后续参数仍隔离，自动工具明细不作日常召回。显式投递重试只使用已生成正文，不重新执行模型或工具；旧的临时回执没有正文时继续拒绝重试，不能恢复已丢失内容。

绑定保存在 `memory/index.json` 的 `channel_routes`。会话元数据 `channel_bindings` 与 `sessions/<id>/session.json` 为投影。渠道路由及其回执的紧凑 JSON 合计超过 512 KiB 时，主干按消息键首字节把去重回执拆到 `memory/channel-receipts/`，所有渠道共用最多 256 个有效分片。索引内的 `channel_receipts` 保存分片摘要和校验信息。小索引仍可内联保存回执。此格式由主干维护，插件继续通过渠道接口接入。

读写使用 Memory 队列。普通收发只需访问对应分片，补充消息还会读取首条消息所在的分片。主干写入并校验新分片后原子替换索引，同时提交绑定与回执。切换成功后才清理被替换的分片。异常退出可能留下未引用文件，主干只认索引指定的版本。缺失或损坏的分片会阻止对应的消息处理。备份时核对分片摘要，恢复时校验两边的回执并保留备份之后已确认的发送。

使用 `openTurn` 或 `append` 接收图片时，分组回执会附带图片摘要，恢复时据此核对发送者、正文和图片的组合指纹，不保存图片原始编码。旧版带图回执缺少单独的图片摘要，首次核验时需要原会话中匹配的 `channel_receipt` 记录。若旧版在写完索引、追加流水前创建备份，可以用本机已核验的同一条输入佐证，须匹配会话、渠道、消息、分组、发送者、正文、接收时间和指纹。仅两份索引一致仍不足以核验。核对通过后，保留输入校验值，便于恢复到收图前的备份后再次核验。缺失佐证或内容不一致时会中止恢复，保留现有记忆。

每条回执保留原 sessionId，重绑后旧消息返回原回执，新消息进入新会话。未完成的旧回执不支持跨会话重试。技术审计同时写入会话 episodes，类型为 `channel_receipt`。技术回执本身不作为对话历史、persona 分段边界或知识召回片段。已确认直接出站的正文按下述规则成为助手历史。入站消息、工具结果、模型最终回复继续使用原聊天事件及记忆提炼流程。

确认成功的直接出站将完整正文追加为原会话的 `type: message`、`role: assistant` 历史，按稳定 deliveryId 派生的消息ID去重，保留发送时间、来源及可确认的人格版本。新发送在首次尝试前捕获人格归属，重试和补记沿用原记录，不用当前人格替代。入站已有模型最终回复，不再制造第二条助手消息。直接发送和历史补记不调用模型、不新增模型用量，也不覆盖最近一次模型回复的用量展示。

模型调用工具时，工具直接发送或经插件服务代发到本会话的消息，采用发起调用的人格及版本。工具向其他会话发送、插件独立发送、事件订阅回调发送，以及工具返回后才发起的后台发送，均按目标渠道的固定人格或跟随设置确定归属。即使同一会话正在生成回复，也不借用该轮人格。以发起发送时的调用关系为准，排队和送达时间不改变归属。既有记录不重新归类。

旧档案中有完整正文、非transient且状态为sent的直接出站回执，通过只读投影进入同会话历史；已有实体消息优先，同一deliveryId只出现一次，读取不迁移文件或重发消息。旧记录缺少可信人格版本时只进入session范围，不混入persona范围，也不截断已有的人格历史。失败、未确认及旧临时回执不投影为已发正文，不恢复从未保存的内容。显式runTransient/enqueueTransient的临时输入与临时工具原文、后续参数继续隔离；其中明确调用渠道发送且已确认的对外正文按实际交流保存。

通用experience仍按原来源 `channel:<plugin-id>`、deliveryId和succeeded结果保存有限预览；同一通信已有完整助手历史时，短预览不再重复参与召回。确认成功后，聊天记录或经历投影保存失败只记录日志，不把真实成功变成发送失败或触发重发；相同ID的后续调用可补记缺失聊天记录，仍返回已有投递结果。失败/不确定的投递只留技术回执，不声称动作成功。

绑定和回执随记忆备份保存；删除会话仍保留独立去重回执和绑定墓碑。活动渠道任务阻止相关删除与全局恢复。恢复旧备份会合并当前已经发生的渠道回执，不把已执行的消息变回未执行；备份里不存在的现有路由保留回执，缺少会话时补墓碑并要求显式重绑。原子提交失败保持旧绑定，冲突或损坏数据拒绝恢复。

主干支持文字、入站临时图片、稳定路由、失败分类和插件生命周期。平台连接、认证、媒体读取与转码、自动重试和业务限流归渠道插件负责。外部消息 ID 和独立回执索引随路由消息量增长，高吞吐部署需规划存储容量。

## 本地验证

2026-11-14直接出站历史修复已通过14项专项回归及7项QQ→Web模拟链路验证，覆盖全文衔接、旧回执兼容、去重/失败、人格范围、临时资料隔离及用量保持。验证使用隔离数据、模拟模型和传输，不代表真实平台投递验收；本轮全量、独立兼容和正式部署的完成情况统一见[STATUS.md第6节](STATUS.md#6-现有验证与证据边界)。

使用 Node 24 执行 `tests/channels.test.ts`、`tests/channel-rebinding.test.ts`、`tests/plugin-cancellation.test.ts` 以及 `web/core/persona-context` 相关测试，全部使用临时记忆目录、假模型与内存 transport，不访问实际平台或真实模型。专项覆盖路由隔离、跨渠道共享、重启与备份恢复、墓碑、在途去重、投递重试、取消/卸载、归属隔离、persona 历史、工具内发送及记忆/用量路径。

轮内追加的专项入口为 `tests/turn-input.test.ts`、`tests/channel-turn.test.ts` 和 `tests/channel-turn-backup.test.ts`：使用纯内存单元测试或项目内自动清理的临时目录、模拟模型/工具/传输及隔离插件进程，检查保存与封口竞态、追加去重和容量、工具批次、单次最终投递、回执与取消、备份恢复后不重放及组关联损坏拒绝等边界。该验证不代表真实平台插件已经接入或完成供应商联调。
