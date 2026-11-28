# OneBot v11 for PacmanNTQQ

把 PacmanNTQQ 托管的 QQNT 变成一个可被 Bot 框架访问的 OneBot v11 端点。插件会在 QQ 设置页面
添加一个 **PacmanNTQQ** navtab，显示运行时、QQ 登录状态、OneBot 传输连接和认证配置。

> 插件默认禁用。启用并重启 QQ 后才会加载；插件直接使用 QQ 自带的 wrapper 会话，需要与当前
> QQNT/Linux 版本兼容。不要与 NapCat 等其它注入 wrapper 的插件同时启用。

## 功能

- **正向 HTTP API**：Bot 框架 POST/GET 调用 `send_group_msg`、`get_group_list` 等动作。
- **正向 WebSocket**：Bot 框架连接插件，同时接收事件和发送动作。
- **反向 WebSocket**：插件主动连接 Bot 框架，接收动作、推送事件，断线自动重连。
- **反向 HTTP**：插件把事件 POST 到 Bot 框架；支持 `Authorization` 与 HMAC-SHA1 签名。
- **统一认证 Key**：所有入站 HTTP/WS 请求和反向连接都可使用同一个 access token。
- **设置页面**：实时状态、连接端点、认证 Key、端口/URL/心跳配置与热重载。
- **媒体与富消息**：发送图片、文件、商城表情；入站解析文本、@、表情、商城表情、图片、文件、
  语音、视频、回复、JSON/ark、合并转发、GIF、Markdown，以及未知元素的 `qq` 原始段。
- **事件与动作补全**：好友申请、群申请、群管理员变更、群成员增减、群文件上传、入站申请处理，
  以及群信息查询、设置管理员、退群/解散等动作。
- **原始透传兜底**：`emitRawEvents` 输出完整 QQ 原始消息事件；`qq_send_raw_msg`、`qq` 消息段和
  `qq_call` 可以直接读写 QQ wrapper 服务，覆盖尚未标准化的能力。
- **OneBot v11 消息/动作**：群聊/私聊消息、撤回通知、心跳、生命周期，以及常用消息/群组/查询 API。
- **自身上报可选**：`reportSelfMessage` 开关决定是否上报机器人自己发出的消息。

## 安装与启用

```bash
pacntqq install onebotv11 --yes
pacntqq enable onebotv11
pacntqq run
```

打开 QQ 设置，左侧会出现 **PacmanNTQQ**。页面顶部显示 PacmanNTQQ 正在运行；如果 QQ 尚未登录
或 wrapper 尚未就绪，会显示当前阶段。

默认网络配置：

| 传输 | 默认地址 | 方向 |
| --- | --- | --- |
| HTTP API | `http://127.0.0.1:3000` | Bot → QQ |
| WebSocket | `ws://127.0.0.1:3001` | 双向 |
| 反向 WebSocket | 关闭，示例 `ws://127.0.0.1:8080/onebot/v11/ws` | 插件 → Bot |
| 反向 HTTP 上报 | 关闭，示例 `http://127.0.0.1:8080/onebot/v11` | 插件 → Bot |

## 认证

设置页面中的 **认证 Key** 同时用于：

- HTTP 入站：`Authorization: Bearer <key>` 或 `?access_token=<key>`；
- WebSocket 入站：`Authorization: Bearer <key>` 或 `?access_token=<key>`；
- 反向 WebSocket / HTTP 上报：插件发出的 `Authorization: Bearer <key>`。

反向 HTTP 还支持 `secret`，对请求体计算 `X-Signature: sha1=<hmac-sha1-hex>`。

默认只监听 `127.0.0.1`。如果把 HTTP/WS 绑定到 `0.0.0.0` 或公网地址，**务必设置认证 Key**。

## 配置文件

配置文件位于：

```text
$PACNTQQ_ROOT/plugin-data/onebotv11/config.json
```

可手动编辑；设置页面保存也会写入这里。修改网络相关配置会立即重启四个传输；`reportSelfMessage`、
`messageFormat` 和 `emitRawEvents` 对之后收到的消息生效。

```json
{
    "accessToken": "",
    "http": { "enabled": true, "host": "127.0.0.1", "port": 3000 },
    "ws": { "enabled": true, "host": "127.0.0.1", "port": 3001 },
    "reverseWs": {
        "enabled": false,
        "url": "ws://127.0.0.1:8080/onebot/v11/ws",
        "reconnectInterval": 5000
    },
    "reverseHttp": {
        "enabled": false,
        "url": "http://127.0.0.1:8080/onebot/v11",
        "secret": ""
    },
    "heartbeatInterval": 30000,
    "reportSelfMessage": false,
    "messageFormat": "array",
    "emitRawEvents": false,
    "debug": false
}
```

`emitRawEvents` 或设置页的 **上报原始 QQ 事件** 复选框开启后，每条消息会额外产生
`post_type: "qq_raw"` 事件；未识别的群通知也会以 `notice.group_notify` 上报。

## 支持的动作

系统/查询：

`get_login_info`, `get_version_info`, `get_status`, `get_msg`, `delete_msg`,
`get_friend_list`, `get_group_list`, `get_group_info`, `get_group_member_list`,
`get_group_member_info`, `get_stranger_info`, `can_send_image`, `can_send_record`,
`qq_services`.

消息发送（支持文本/CQ、`at`、`face`、`reply`、`json`/ark、`image`、`file`、`mface`、`qq`）：

`send_private_msg`, `send_group_msg`, `send_msg`, `qq_send_raw_msg`.

群管理 / 请求处理：

`set_group_ban`, `set_group_whole_ban`, `set_group_kick`, `set_group_card`,
`set_group_name`, `set_group_admin`, `set_group_leave`,
`set_friend_add_request`, `set_group_add_request`.

原始调用：

`qq_call`（调用任意 QQ wrapper 服务方法）、`qq_services`（列出当前会话可用的服务与方法）。

## 支持的事件

- `message.private` / `message.group`（以及可选的 `message_sent`）；
- `request.friend`（好友申请）、`request.group`（`invite` / `add` 群申请）；
- `notice.friend_recall` / `notice.group_recall`；
- `notice.group_admin`（`set` / `unset`）；
- `notice.group_increase`（`approve`）；
- `notice.group_decrease`（`kick` / `leave`）；
- `notice.group_upload`（群文件上传，附带文件 id/name/size/path）；
- `notice.group_notify`（未映射的群通知，仅在 `emitRawEvents` 开启时）；
- `qq_raw`（`emitRawEvents` 开启时，包含完整原始消息，`sub_type` 为 `message` 或
  `message_sent`）；
- `meta_event.lifecycle` / `meta_event.heartbeat`。

好友/群申请事件的 `flag` 可直接传给 `set_friend_add_request` / `set_group_add_request`。
申请需要先被插件捕获；插件启动前的历史申请不会重放，可通过 `qq_call` 调用
`buddy.getBuddyReq` 或 `group` 服务的通知/请求接口自行读取。

## 媒体与富消息

### 发送图片

```json
{ "type": "image", "data": { "file": "https://example.com/a.png", "summary": "图片" } }
```

`file`（或 `url`）支持：

- `http://` / `https://` URL（20 秒超时，最大 50 MiB）；
- `base64://<base64>` 或 `data:image/...;base64,<base64>`；
- `file://` URL；
- 绝对本地文件路径。

支持 PNG/APNG/JPEG/GIF/WebP/BMP，会读取图片头得到尺寸与 `PicType`。其他格式返回明确错误。
可选字段：`summary`、`sub_type`、`name`。

> 本地路径必须位于托管运行时允许的目录内，否则可能触发 PacmanNTQQ 隐私守卫。优先使用 URL、
> `base64://` 或通过 `qq_call` 上传后得到的 QQ 媒体路径。

### 发送文件

```json
{ "type": "file", "data": { "file": "/path/to/report.pdf", "name": "report.pdf" } }
```

来源解析与图片相同；`name` 可覆盖展示文件名，`folder_id` 可指定群文件夹。文件会先通过
`getRichMediaFilePathForGuild` 落到 QQ 媒体目录再发送。群聊和私聊使用同一路径；部分 QQ 版本
的群文件夹/秒传语义可能不同，必要时用 `qq` 原始元素或 `qq_call`。

### 发送商城表情

```json
{ "type": "mface", "data": {
  "emoji_package_id": "1", "emoji_id": "abc", "key": "...", "summary": "[商城表情]"
} }
```

### 入站消息段

| 段 | 说明 |
| --- | --- |
| `text` | 文本 |
| `at` | `qq` 为 QQ 号；全体为 `all` |
| `face` | QQ 内置表情 ID |
| `mface` | 商城表情（package/emoji/key/summary） |
| `image` | `file`、`url`（QQ 提供的原始 URL/路径）、`file_size`、`summary` |
| `file` | `file`、`file_size`、`path`、`file_id` |
| `record` / `video` | `file`，如 QQ 提供则含 `path` |
| `reply` | 回复消息的 OneBot 短 ID（未见过则为 0） |
| `json` | ark 的 `bytesData` |
| `forward` | `id`、`res_id`、`summary`（不展开聊天记录内容） |
| `gif` | `id`、`width`、`height` |
| `markdown` | `content` |
| `qq` | 未知/未映射元素的完整 JSON（见下） |

## 原始透传兜底

### `qq` 消息段

入站无法识别（或当前仅需透传）的元素会变成：

```json
{ "type": "qq", "data": { "element": { "elementType": 8, "elementId": "", "...": "..." } } }
```

发送时把同样的段传回即可（字段名也可以是 `data` 直接作为元素对象）。元素必须包含数字
`elementType`。CQ 字符串格式中该段编码为占位符 `[CQ:qq]`，完整内容只存在于数组格式和
`qq_raw` 事件中。

### `qq_send_raw_msg`

```json
{
  "action": "qq_send_raw_msg",
  "params": {
    "message_type": "group",
    "group_id": 123456,
    "elements": [ { "elementType": 1, "elementId": "", "textElement": { "...": "..." } } ]
  }
}
```

`elements` 是原始 QQ 元素数组，等价于 `send_msg` 中的 `qq` 段，但可以一次发送多个不需要包装的
元素。支持 `message_type`/`user_id`/`group_id` 选择会话。

### `qq_call`

```json
{
  "action": "qq_call",
  "params": { "service": "msg", "method": "getRichMediaFilePathForGuild", "args": [ { "...": "..." } ] }
}
```

- `service` 可写 `msg`、`group`、`buddy`、`profile`、`uix`、`richmedia`、`msf`、`recent`、
  `file`、`online` 等别名，也可写完整的 `getXxxService`；
- `method` 是服务实例上的方法名；
- `args` 会先按下方约定还原，再以服务实例为 `this` 调用；
- 返回值会转换为 JSON 安全结构。

注意：这相当于把 QQ wrapper 的任意服务方法暴露给 Bot 框架。只连接可信的 Bot；错误的方法/参数
可能导致发送失败甚至 QQ 崩溃。

### JSON 约定

为通过 JSON 传输 Map/Set/Buffer/BigInt 等值：

| 运行时值 | JSON 表示 |
| --- | --- |
| `Map` | `{ "$map": [[key, value], ...] }` |
| `Set` | `{ "$set": [value, ...] }` |
| `Buffer` / `Uint8Array` | `{ "$buffer": "<base64>" }` |
| `BigInt` | `{ "$bigint": "123" }` |

循环引用、超深结构和超大数组在输出时会被截断/标记；`qq_call` 的 `args` 可通过同一约定还原。

## 限制

- 标准 OneBot `record` / `video` / `forward` **发送**尚未实现，会返回明确错误。可先用
  `qq_call` 调用 QQ 上传/构造接口，再通过 `qq` 段或 `qq_send_raw_msg` 发送原始元素。
- 合并转发只上报摘要段，不展开聊天记录；群文件下载、频道、部分富媒体协议未实现。
- 群文件发送使用通用富媒体路径；不同 QQ 版本的群文件夹、秒传行为可能不同。
- 申请事件依赖 QQ 的通知推送；插件启动前的历史申请不会重放。`flag` 会随申请状态变化而失效。
- 图片下载和 base64 临时文件位于插件数据目录；发送后会删除临时文件。本地文件路径可能触发
  隐私守卫，建议使用 URL/base64 或允许目录。
- QQ 的 wrapper/消息结构不是稳定公开 API；QQ 更新可能需要适配。
- 插件通过 `process.dlopen("wrapper.node")` 捕获 QQ 现有会话。无法捕获时：
  - 设置页面显示 `waiting-wrapper` / `waiting-login`；
  - OneBot 服务仍会启动并支持 `get_version_info/get_status`，但依赖 QQ 的动作会返回
    “QQ 会话尚未就绪”。
- 不建议与其它同时 hook `wrapper.node` 的插件共用。

## 安全

- 只把端口暴露给信任的 Bot 框架；本插件不做 TLS。
- 认证 Key 与配置保存在 PacmanNTQQ 的插件数据目录，权限由 PacmanNTQQ 管理。
- QQ 账号/客户端修改风险详见 PacmanNTQQ 主 README。请用测试账号。
