# DSH 服务器（dsh-server-control）

在 DSH Web 界面的 **设置 → DSH 服务器** 中提供：

1. **一键重启 DSH 服务**：重启当前 `dsh web` 应用进程（不是重启设备或系统）。重启前弹出确认框；正在进行的生成、任务与终端会中断，会话记录保留；服务恢复后页面原地更新状态。
2. **固定登录 Token（可开关）**：开启后，`dsh web` 登录链接里的 `?token=…` 固定为指定值，重启后登录链接保持不变；关闭后，下次重启恢复为每次启动随机生成的 Token。

仅用于 Web profile；DSH Desktop 不支持从页面重启（页面会显示提示）。

## 安装

- 插件市场（dsh-market）搜索 `dsh-server-control` 安装；
- 或命令行：

```sh
dsh plugin --profile web add dsh-server-control
```

安装后在 **设置 → DSH 服务器** 中使用。升级 DSH 或插件后如页面提示补丁不可用，在插件页点击“修复补丁”即可重新应用。

## 重启方式（自动选择）

插件按运行环境选择重启策略，并可在 `cordis.patch.yml` 里用 `strategy` 覆盖：

| 环境 | 检测方式 | 行为 |
|---|---|---|
| systemd（system / user 单元） | `/proc/self/cgroup` 中的单元名 + `systemctl show -p Restart` | 按单元 `Restart=` 策略结束进程：`on-failure` 退出码 1；`always`/`on-success` 正常 SIGTERM 退出；`on-abnormal`/`on-abort` SIGKILL；`no`/`on-watchdog` 尝试 `systemctl --no-block restart <unit>`（需要权限，失败会报错） |
| 容器（PID 1） | `/.dockerenv`、`/run/.containerenv`、cgroup、`KUBERNETES_SERVICE_HOST` | 退出码 1，由容器重启策略拉起（策略为 `no` 时请改用 `strategy`） |
| pm2 / supervisord | `PM2_HOME`/`pm_id`、`SUPERVISOR_*` 环境变量 | 退出码 0，由进程管理器拉起 |
| 其他（终端、nohup 等） | 以上都不是 | 独立助手：等待端口释放后按相同命令/参数/环境重新启动 |

注意：

- 保持 systemd 的 `Restart=on-failure` 即可，不需要改成 `Restart=always`。
- 独立助手模式不捕获新进程的 stdout/stderr（DSH 启动时会打印带 Token 的登录 URL，避免写入日志）；新进程的日志请查看原启动方式（终端、systemd journal、pm2 logs 等）。
- 独立助手启动的新进程不再受原启动器托管；如果原启动器会自动拉起进程，请避免双重启动。
- systemd 单元 `Restart=no` 时插件无权直接重启系统单元，页面会显示失败原因；可改为 `on-failure`/`always`，或配置 `strategy: systemctl` 并授予权限。

## 固定登录 Token

- **默认关闭，不修改任何安装文件**；只有在页面开启固定 Token 时才给已安装的 `@deepseek-ai/dsh-host-authentication-token/lib/index.js` 注入一段带版本号的补丁（读取 `$DSH_HOME/server-control.fixed-token`）。
- 修改前自动备份为同目录的 `index.js.dsh-server-control.bak`（内容始终对应被修改前的原文件版本）；页面提供“恢复原始认证插件”按钮。
- 开启/修改 Token 后需要重启一次 DSH 服务才生效；生效后页面显示固定登录链接。
- **作用域是整个 `DSH_HOME`**：同一 home 下的多个 profile 共用同一份固定 Token 状态（不按 profile 隔离）。
- Token 必须是 43 位 base64url（字母、数字、`-`、`_`），默认沿用 `$DSH_HOME/web-token.env` 中已有的值，可重新生成或手动填写。

### 插件写入的文件

| 路径 | 内容 |
|---|---|
| `$DSH_HOME/web-token.env` | Token 值（`DSH_WEB_TOKEN=…`，保留其他行与 `export` 前缀，0600） |
| `$DSH_HOME/server-control.fixed-token` | 固定 Token 启用标记（内容即 Token，0600）；删除即关闭 |
| `$DSH_HOME/server-control.running.json` | 当前进程实际使用的固定 Token（补丁启动时写入，用于判断是否已生效） |
| `$DSH_HOME/server-control.last-restart.json` | 最近一次重启结果（成功/失败原因/子进程 PID/时间） |
| `$DSH_HOME/server-control.log` | 独立助手自身的事件日志（不含新进程输出） |
| `$DSH_HOME/server-control.restart-ack.json` | 独立助手的就绪确认（临时文件） |
| 已安装认证插件旁的 `index.js.dsh-server-control.bak` | 原始认证插件备份（仅启用固定 Token 时创建） |

## 配置

在 profile 的 `cordis.patch.yml` 中覆盖 `dsh-server-control` 行的 `config`（只需写要改的键）：

```yaml
- id: dsh-server-control
  config:
    strategy: auto        # auto | helper | exit-0 | exit-1 | systemd | systemctl
    ackTimeoutMs: 2500    # 旧进程等待助手就绪的时间
    waitMs: 20000         # 助手等待端口释放的时间
    startupMs: 2500       # 新进程需存活多久才算启动成功
    pollTimeoutMs: 90000  # 页面等待服务恢复的上限
    logMaxBytes: 1048576  # 助手日志上限（超出后截断）
    systemdCacheMs: 30000 # systemd 检测缓存时间
```

`strategy: helper` 可强制使用独立助手（例如容器里不想用退出码策略时）；`exit-0`/`exit-1` 强制以对应退出码结束；`systemd`/`systemctl` 只在检测到 systemd 单元时有效。

## 故障排查

- 重启后长时间未恢复：查看 `server-control.last-restart.json`、`server-control.log`；systemd 环境查看 `systemctl status <unit>` 与 `journalctl -u <unit>`；达到启动次数限制时执行 `systemctl reset-failed <unit>`。
- 页面显示“不支持的运行环境”：当前为 DSH Desktop（Electron）或强制策略未检测到 systemd 单元。
- 固定 Token 显示“不可用”：已安装的认证插件结构与预期不一致（DSH 版本变化）或找不到文件；升级插件后重试，或点击“修复补丁”。
- 卸载插件不会自动还原已应用的认证插件补丁；如已开启过固定 Token，请先在页面点击“恢复原始认证插件”，再卸载。

## 开发与测试

```sh
npm run check
npm test
```

测试覆盖：systemd cgroup/策略/时长解析、策略选择、入口分类、重启载荷（含 `--port 0` 与 `execArgv`）、路由与 Token/补丁流程、独立助手握手与重试、客户端字典键一致性与插槽注册。CI 在 Ubuntu / macOS / Windows + Node 24 上运行。

## 许可

MIT，见 [LICENSE](LICENSE)。

## English

**Settings → DSH server** provides two controls:

1. **Restart DSH service**: restarts the current `dsh web` app process after a confirmation box. In-progress generations, tasks and terminals are interrupted, session history is kept, and the page updates in place once the service is back. The device and operating system are not restarted. The restart method is chosen automatically: systemd (the unit's `Restart=` policy brings it back), container PID 1, pm2/supervisord, or a detached helper. Override it with `config.strategy`.
2. **Pin login token** (toggle, off by default): when on, the `?token=…` in the `dsh web` sign-in link stays fixed across restarts; when off, the next restart returns to a random token. Enabling it patches the installed `@deepseek-ai/dsh-host-authentication-token` (versioned, idempotent, backed up beside the file, restorable from the page). The state is shared across the whole `DSH_HOME` (all profiles), and takes effect after one restart.

Web profile only; DSH Desktop restart is not supported. Files written: `$DSH_HOME/web-token.env`, `server-control.fixed-token`, `server-control.running.json`, `server-control.last-restart.json`, `server-control.log`, `server-control.restart-ack.json`, and the backup beside the patched authentication plugin. The detached helper does not capture the replacement's stdout/stderr so the tokenized login URL is not persisted in a log.
