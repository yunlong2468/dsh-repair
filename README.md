# DSH Repair · 兜底修复插件

[DSH Kit](https://github.com/yunlong2468/dsh-kit) 的救援插件：**单独一个包、不依赖 DSH 内部包、没有客户端半边** —— 套件坏到加载不了的时候，它还得能起来干活。

## 它做什么

- **常驻「🔧 修复」药丸**：挂在 `shell.overlay` 框架级浮层上，任何面板（对话 / 轨迹 / 统计 / 设置）右下角都有；换会话、换模式都在，可拖拽贴边、贴边自动收成小圆点。
- **面板**：
  - 套件状态（绿 / 黄 / 红：正常 / 有问题 / 路由不可达），显示 target、包版本、git 提交与未提交文件数；
  - `诊断`：用 `node --check` 找语法坏掉的 `lib/*.js`；
  - `去 BOM`：`package.json` 带 UTF-8 BOM 会让宿主 `JSON.parse` 抛错 —— 按字节剥掉 BOM 重写，先备份，正文不变；
  - `丢弃改动`：git 丢弃套件的未提交改动；
  - `备份` / `还原` / 历史：快照存档与回到已知 good；
  - **套件启用拉杆 = 安全模式**：从 profile 的组合包选择里移除套件（依赖保留），重启干净启动；修好后拉回来。
- 单独的 CLI：`bin/kit-repair.mjs`。

## 安装

- 用 DSH Kit 的 [Releases](https://github.com/yunlong2468/dsh-kit/releases) 里的 `dsh-suite-<版本>.zip` 一键安装（会同时带上本插件）；或
- 打开 DSH →「插件」→「添加插件」→ 填本目录的**绝对路径** → 重启 DSH。

## 自检

```powershell
node test/run.mjs        # 35 项（core / panel / placement）
```

## 许可

MIT。见 [LICENSE](LICENSE)。
