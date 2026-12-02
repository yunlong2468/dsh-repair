# 兜底修复插件（dsh-repair）

严格指令套件的救援插件。**单独一个包、不依赖 DSH 内部包、没有客户端半边**——套件坏到加载不了的时候，它还得能起来干活。

## 它修什么

按实际踩过的坑排序：

| 症状 | 根因 | 修法 |
|---|---|---|
| 套件的 UI 半边消失、插件页对这个包报错 | `package.json` 带了 BOM，DSH 用 `JSON.parse(readFileSync(...,'utf8'))` 读清单，直接抛 | `fix-encoding`：剥 BOM 重写为纯 UTF-8，正文逐字节不变，先备份 |
| 套件某行挂载失败 | 某个 `lib/*.js` 语法坏了 | `diagnose` 用 `node --check` 逐文件报出来，`restore-files` 用 git 丢弃改动 |
| 能加载但行为坏了（例如整段对话空白） | 代码逻辑错，磁盘上没有任何格式问题 | `snapshot` 先存档，再 `restore-snapshot` 回到已知good，或用 git 回退 |
| 套件把 DSH 拖到起不来 | 宿主行在启动时抛错 | `safe-mode-on`：从 profile 的组合包选择里移除套件（依赖保留），重启即干净启动；修好后 `safe-mode-off` |

## 怎么用：常驻入口

装好之后，任何面板（对话 / 轨迹 / 统计 / 设置）右下角都有一个 **⇧ 修复** 药丸按钮——它挂在 `shell.overlay` 这个框架级浮层上，不属于任何会话，所以换会话、换模式都在。

点开就是面板：

```
套件兜底修复                                    ×
┌──────────────────────────────────────────────┐
│ 套件状态正常                                  │   ← 绿/黄/红三种：正常 / 有问题 / 路由不可达
│ target  D:\…\dsh-kit                         │
│ package @local/dsh-kit 1.4.1                 │
│ git     44d6517（未提交 2 个文件）             │
├──────────────────────────────────────────────┤
│ [诊断] [去 BOM] [丢弃改动]                     │
│ 套件启用            ●━━━  已启用               │   ← 拉杆：关掉 = 安全模式
│ [备份备注（可空）      ] [备份] [备份历史]      │
│ [还原 20261128-150233 · 改 persona 前（48+2）] │   ← 历史，最多显示 5 条，点一下就还原
├──────────────────────────────────────────────┤
│ diagnose → { … 最近一次动作的完整返回 … }      │
└──────────────────────────────────────────────┘
```

## 备份里有什么

一次备份 = 一个目录 `~/.dsh/kit-backups/<时间戳>[-<备注>]/`：

```
backup.json        label / note / 时间 / 套件 git head 与未提交清单 / 文件数与字节数 / 备份了哪些 profile 文件
kit/…              套件整棵树（跳过 node_modules、.git、dist、debug.log）
profile/…          profile 的 package.json、cordis*.yml、compatibility.json
```

只备份这三类 profile 文件是有意的：`pnpm-lock.yaml`、历史 `.bak-*`、插件管理器自己的状态还原回去会连带**别的**工作一起回退。

还原（`restore-backup` / 面板上的「还原 …」）：

1. 先给**当前**状态做一份 `auto:before-restore` 备份；
2. 把 `kit/` 覆盖回套件目录，`profile/` 覆盖回 profile；
3. 目标里存在、备份里没有的文件**只报告不删除**。

历史与保留：手动备份永不自动删；`auto:` 开头的自动备份（`auto:fix-encoding`、`auto:restore-files`、`auto:before-restore`）最多留 20 份，超出按时间丢最旧。旧版「快照」目录（`~/.dsh/kit-snapshots`）仍会出现在同一份历史里，标为「旧快照」，一样可以还原。

同一秒内连点两次备份不会互相覆盖：目录会加 `-2`、`-3` 后缀。

**拉杆的语义**：`套件启用` 开 = profile 的组合包选择里保留 `@local/dsh-kit`；关 = 从选择里移除（依赖保留），即安全模式，重启生效，套件当前运行不受影响。拉杆位置不靠本地记忆，每次读 `/dsh-repair/health` 的 `safeMode.selected`，点一下先乐观翻转、由健康应答对账；profile 定位不到时整根拉杆禁用并显示原因。

## profile 从哪来

宿主侧解析顺序：`config.profile` → **`ctx.profileContext.dir`（启动器提供的纯数据服务，运行时的权威来源）** → `process.env.DSH_PROFILE_DIR`。第三项只对启动器的子进程生效，在应用进程里通常为空——第一版只读环境变量，于是安全模式请求全都以 `no profile directory` 失败。

按钮都不弹确认框，但每个写操作宿主侧都先备份（`.bak-<时间戳>`），profile 清单也一样；「丢弃改动」走 `git checkout --`，只丢未提交改动。

面板每打开一次读一次 `/dsh-repair/health`，所以按钮旁边的状态就是当下的真相；点任意动作后会自动刷新状态。

## 它自己怎么自证

客户端加载时会向宿主 ping 一次，宿主把它记在 `dsh-repair/debug.log`：

```json
{"at":1795847746954,"href":"dsh-app://app/"}
```

看到这行 = 「面板已经在页面里跑起来了」；看不到 = 「页面还没重载」，而不是「插件坏了」。客户端改动要刷新页面（Ctrl+R）才生效，宿主改动由组合包重载生效。

## 三个入口，同一份核心

- **对话里**：`GET /dsh-repair/health`、`POST /dsh-repair/run`（`{action,args}`，需 `x-dsh-repair: 1` 头）；
- **命令行**（DSH 起不来时）：`node bin/kit-repair.mjs <command>`；
- 两者都调用 `lib/core.js`，所以"坏了"的判定一致。

## 命令

```powershell
cd 'D:\上班的文件\科能未来金刚\普通需求专用\无限制模式\dsh-repair'

node bin/kit-repair.mjs diagnose            # 清单/编码/语法/客户端 bundle/git 一次看完
node bin/kit-repair.mjs fix-encoding        # 去 BOM（唯一会写文件的修复，且带备份）
node bin/kit-repair.mjs snapshot            # 快照到 ~/.dsh/kit-snapshots/<时间戳>
node bin/kit-repair.mjs snapshots           # 列出快照
node bin/kit-repair.mjs restore-snapshot <dir>   # 还原（先自动 pre-restore 快照）
node bin/kit-repair.mjs restore-files [file]     # git checkout -- 丢弃改动
node bin/kit-repair.mjs safe-mode-on|off    # 组合包选择开关（重启生效）
```

通用参数：`--target <目录>`（默认取同级 `dsh-kit`）、`--profile <目录>`（默认 `$DSH_PROFILE_DIR`）、`--snapshots <目录>`、`--json`。

## 边界

- 不猜业务语义：它只做「编码、语法、快照、回滚、启停」这五类确定的事；"这段代码逻辑对不对"仍要看测试和提交历史。
- 不删文件：还原快照时，只存在于目标目录的新文件会被**报出来但保留**，不留垃圾也不毁证据。
- 不改依赖：`safe-mode` 只动 `dsh.profile.bundles`，`dependencies` 原样保留，随时可以再打开。
- 每次写盘都有备份（`.bak-<时间戳>`），profile 清单也一样。

## 装法

它必须是一个**独立的组合包**（不是套件里的一个行），否则套件坏的时候它跟着坏。装进 profile 后，`dsh.profile.bundles` 里会多一条 `@local/dsh-repair`，且必须排在 `@local/dsh-kit` 之后（同层里后加载的行最后生效，救援行要能接管）。
## 修复药丸：只在会话里出现，可拖拽贴边、可收纳（0.4.0）

- **界面检测**：只有页面上存在 `[data-conversation-session]`（会话视图根节点）时才渲染药丸；
  首页、设置页等没有会话的地方不显示。用 `MutationObserver` 跟随视图切换，切换后自动出现/消失。
- **拖拽**：按住药丸拖动（位移超过 4px 才算拖，单击仍是开合面板）；拖动时 `cursor: grabbing`，
  `touch-action: none` 保证触屏也能拖。
- **贴边**：松手后若距离窗口任一边 ≤ 48px 就吸附到该边，位置记在 `localStorage['dsh-repair.pill']`，
  刷新后回到原处；窗口缩放时自动夹回可视区。
- **收纳**：双击药丸或点面板右上角「–」收成 30px 小圆点（内容只显示 ⇧）；再双击/单击展开。
  收纳状态也存在同一个键里。
- **面板定位**：跟随药丸所在侧（右半边靠右、左半边靠左），下方空间不足时自动翻到上方。

几何计算都是纯函数（`inSessionView` / `clampPlace` / `snapToEdge` / `defaultPlace` /
`loadPlacement` / `savePlacement` / `panelPlacement`），由 `test/placement.test.mjs` 覆盖（6 组）。