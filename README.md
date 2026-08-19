# SDE 翻译器

面向软件开发场景的中英双语翻译浮窗。始终置顶、贴靠屏幕右上角，左右两栏分别是中文和英文，调用 Kimi、Gemini 或 DeepSeek 的大模型输出符合**中国大陆**与**美国**常用技术表达的译文，而不是传统翻译 API 的字面结果。

- 代码块、标识符、命令、文件路径、版本号和占位符原样保留，不会被翻译。
- API Key 保存在系统钥匙串 / 凭据管理器，不写入配置文件或日志。
- 支持 macOS 与 Windows。

## 安装

### macOS

1. 下载 `SDE Translator_<版本>_aarch64.dmg`（Apple 芯片）或 `_x64.dmg`（Intel）。
2. 打开 dmg，把 **SDE Translator** 拖到「应用程序」。
3. 首次打开时，由于当前版本**未做代码签名与公证**，系统会提示「无法打开，因为无法验证开发者」。
   在「应用程序」中右键点击图标 → **打开** → 再次点击**打开**即可。之后可正常双击启动。

### Windows

1. 下载 `SDE Translator_<版本>_x64-setup.exe`（NSIS）或 `_x64_en-US.msi`。
2. 双击运行。当前版本未做代码签名，SmartScreen 可能提示「Windows 已保护你的电脑」，
   点击**更多信息** → **仍要运行**。
3. 按向导完成安装。

最低系统版本：macOS 12、Windows 10。

## 配置 API Key

应用不自带任何额度，需要你自备至少一家服务商的 Key。

| 服务商 | 申请地址 | 说明 |
| --- | --- | --- |
| DeepSeek | https://platform.deepseek.com/api_keys | 国内直连，默认选项 |
| Kimi（Moonshot） | https://platform.moonshot.cn/console/api-keys | 国内直连 |
| Gemini | https://aistudio.google.com/app/apikey | 需要能访问 Google 服务的网络环境 |

配置步骤：

1. 点击标题栏的**齿轮**图标打开设置。
2. 在「API Key」区域找到对应服务商，粘贴 Key 后点**保存**。
3. 回到「翻译模型」区域选择服务商与模型。
4. 点**返回翻译**。

已配置的 Key 只显示末 4 位掩码（如 `••••abcd`）。输入框永远从空开始：填入新 Key 即覆盖旧的，点**删除**即从系统凭据库移除。

## 使用

- 在任意一栏输入或粘贴文本，该栏即为原文，译文写入另一栏。
- 点**翻译**，或按 `⌘ + Enter`（Windows 为 `Ctrl + Enter`）。
- 把内容粘贴到语言不匹配的空栏时，会自动分流到正确的一侧。
- 底栏的**方向按钮**可手动切换翻译方向。
- 每栏右上角可**复制**或**清空**。
- 翻译进行中按钮变为**取消**，按 `Esc` 也可取消；取消或失败都不会清空你的文本。
- 单次上限 5000 字符。

### 窗口

标题栏从左到右依次是：置顶、设置、恢复默认大小、折叠、最小化、全屏、关闭。

- **置顶**默认开启，可在标题栏或设置中关闭。
- **折叠**把窗口压成一条标题栏，再次点击展开，内容不丢失。
- **恢复默认大小**把窗口放回屏幕右上角并恢复为屏幕 1/5 宽、1/4 高；双击标题栏等效。
- 拖动标题栏空白处可移动窗口；拖动窗口边缘可调整大小。
- 位置和尺寸会在退出时记住，下次启动恢复；若上次所在的显示器已断开，窗口会自动回到可见区域。

## 数据与隐私

- 点击翻译时，**待译文本**、所选模型名和生成参数会发送给你选择的服务商（DeepSeek / Moonshot / Google）。这些内容受该服务商的隐私政策与数据使用条款约束，请勿翻译不便外传的内容。
- API Key 保存在 macOS 钥匙串或 Windows 凭据管理器，仅在发起请求时由应用本体读取并注入请求头。Key 不会进入界面层、不写入配置文件、不出现在错误提示中。
- 请求只发往各服务商的官方域名，且该域名清单在应用内部固定（`api.deepseek.com`、`api.moonshot.cn` / `api.moonshot.ai`、`generativelanguage.googleapis.com`），无法被改写。
- 应用**不保存翻译历史**，文本只存在于当前窗口，关闭即消失。
- 本应用不做任何遥测、崩溃上报或使用统计，除上述翻译请求外不与任何服务器通信。
- 本地只写入一个配置文件（服务商 / 模型选择、主题、窗口位置），路径为：
  - macOS：`~/Library/Application Support/com.sdetranslator.desktop/state.json`
  - Windows：`%APPDATA%\com.sdetranslator.desktop\state.json`

## 故障排除

| 提示 | 原因与处理 |
| --- | --- |
| 尚未配置 API Key | 打开设置填写对应服务商的 Key。 |
| 鉴权失败 | Key 复制不完整、已过期或被禁用；重新生成后覆盖保存。 |
| 触发限流 | 短时间请求过多，稍等再试或换一家服务商 / 模型。 |
| 模型不可用 | 账号未开通该模型，或模型已下线；在设置中换一个模型。 |
| 请求超时 / 无法连接 | 检查网络、VPN 与代理；Gemini 需要能访问 Google 服务。长文本可分段翻译。 |
| 文本超出单次上限 | 单次最多 5000 字符，请分段。 |
| 系统凭据库访问失败 | macOS 钥匙串被锁定或权限被拒；解锁钥匙串后重启应用。 |

应用会把服务商返回的原始错误摘要显示在提示条里，便于自查；其中不含任何鉴权信息。

## 从源码构建

需要 Node.js 20+ 与 Rust stable。

```bash
npm install
npm run check        # lint + 类型检查 + 单元测试
npm run tauri:dev    # 开发模式
npm run tauri:build  # 生成当前平台安装包
```

安装包产物在 `src-tauri/target/release/bundle/`。macOS 与 Windows 的安装包必须**分别在对应系统上构建**，不支持交叉编译。

macOS 打 dmg 时，`create-dmg` 会用 AppleScript 调 Finder 排版图标窗口；在没有 Finder 自动化权限的环境（CI、远程 shell）里这一步会以 `AppleEvent 已超时 (-1712)` 失败。加 `CI=true` 可跳过排版，dmg 内容不受影响：

```bash
CI=true npm run tauri:build
```

排查窗口定位问题时可以打开原生层日志，它会打印显示器与可用区域的实际取值：

```bash
SDE_TRANSLATOR_DEBUG_WINDOW=1 ./src-tauri/target/release/sde-translator
```

翻译质量基准集在 `tests/fixtures/benchmark.ts`，可对真实模型跑回归：

```bash
DEEPSEEK_API_KEY=sk-xxx npx vitest run tests/benchmark.live.test.ts
```

未提供环境变量时该套件自动跳过。

## 已知限制

- 安装包未做代码签名与公证，首次启动需手动放行。
- 不保存翻译历史，也没有术语表自定义功能。
- 仅支持中英互译。
