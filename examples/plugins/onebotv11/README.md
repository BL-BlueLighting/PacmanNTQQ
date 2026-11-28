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

可手动编辑；设置页面保存也会写入这里。修改网络相关配置会立即重启四个传输；`reportSelfMessage`
和 `messageFormat` 对之后收到的消息生效。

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
    "debug": false
}
```

## 支持的 API

系统/查询：

`get_login_info`, `get_version_info`, `get_status`, `get_msg`, `delete_msg`,
`get_friend_list`, `get_group_list`, `get_group_member_list`, `get_group_member_info`,
`get_stranger_info`, `can_send_image`, `can_send_record`.

消息发送（支持文本/CQ、`at`、`face`、`reply`、`json`/ark）：

`send_private_msg`, `send_group_msg`, `send_msg`.

群管理：

`set_group_ban`, `set_group_whole_ban`, `set_group_kick`, `set_group_card`, `set_group_name`.

事件：

- `message.private` / `message.group`（以及可选的 `message_sent`）；
- `notice.friend_recall` / `notice.group_recall`；
- `meta_event.lifecycle` / `meta_event.heartbeat`。

## 限制

- 只实现了一个常用、可扩展的 OneBot v11 子集；没有实现频道、合并转发、文件上传/下载、
  图片/语音/视频发送、请求处理和全部群通知。
- 入站图片/文件/语音/视频元素会以 OneBot 段上报（图片包含 QQ 提供的路径/URL），但当前不支持
  **发送**媒体消息；发送会返回明确错误。需要这些能力时建议通过 PacmanNTQQ 插件 API 扩展。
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
