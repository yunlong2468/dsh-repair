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
