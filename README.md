# 屏幕翻译（MVP）

一键全屏英 → 简体中文桌面翻译，透明叠字学习 + 本地单词本。  
首期面向 Windows；本仓库用 Electron，可在 Linux / macOS 上开发演示。

## 功能

- **翻译全屏**：截取当前屏幕一次（非连续实时）→ OCR 英文与位置 → 批量译成简体中文
- **选择区域翻译**：全屏半透明遮罩上拖拽框选矩形，只截取并翻译该区域；叠层只覆盖选区。会记住上次选区，可一键「翻译上次区域」
- **学习叠层**：原文浅灰略小，译文加粗黑色，显示在英文一侧空白处（风格见产品示意）
- **单词本**：点击叠层译文加入 **英–中词条**（英文为主、中文为辅）；主窗口可浏览 / 删除
- **OCR**：多 PSM + 灰度对比度预处理，减少侧栏短英文漏检
- **可插拔翻译**：默认 MyMemory（免费、无需 Key）；可改 LibreTranslate / 自定义接口

## 依赖

### Node

- Node.js 18+（推荐 20/22）
- `npm install` 后即可启动

### OCR（必需）

本应用调用本机 **Tesseract OCR**：

| 系统 | 安装 |
|------|------|
| Windows | 安装 [Tesseract](https://github.com/UB-Mannheim/tesseract/wiki)，勾选 English，并把安装目录加入 PATH；或设置环境变量 `TESSERACT_PATH` 指向 `tesseract.exe` |
| Ubuntu / Debian | `sudo apt install tesseract-ocr tesseract-ocr-eng` |
| macOS | `brew install tesseract` |

验证：`tesseract --version`

## 运行

```bash
cd screen-translator
npm install
npm start
```

Linux 容器若 Chrome 沙箱受限，主进程已加 `--no-sandbox`。仍失败时可试：

```bash
npx electron . --no-sandbox
```

### 打包 Windows（在可交叉编译环境）

```bash
npm run pack:win
```

产物在 `dist/`。目标机仍需安装 Tesseract（或自行把 OCR 引擎打进安装包——后续优化）。

## 使用

1. 打开含英文 UI 的窗口
2. 点击 **「翻译全屏」**（或热键 **Ctrl+Shift+T**），或点 **「选择区域翻译」** 后拖拽框选
3. 稍候出现透明叠层：英文旁显示中文（区域模式叠层仅盖住选区）
4. **点击中文** → 加入单词本；**Esc** 或右下角按钮关闭叠层
5. 若已框选过，可用 **「翻译上次区域」** 重复同一范围
6. 「单词本」页可查看 / 删除；「设置」页可改热键与翻译接口

## 设置说明

| 项 | 说明 |
|----|------|
| 翻译服务 · MyMemory | 默认；无需 Key，有公开频率限制 |
| LibreTranslate | 填写自建或公共实例根地址，如 `https://libretranslate.com` |
| 自定义 | POST JSON `{ text, source, target }`，或 GET URL 含 `{text}` / `{key}` 占位符 |
| API Key | 可选；按服务商要求填写 |

翻译失败时，主窗口会显示**中文错误信息**（网络、限流、未配置接口等）。

## 已知限制（MVP）

- 仅英 → 简中；不做连续实时跟踪
- OCR 依赖本机 Tesseract 与屏幕清晰度；复杂背景 / 艺术字可能漏检
- 免费翻译有配额；大量文本时较慢（相同字符串会本地缓存）
- 叠层为「一次快照」定位，目标窗口移动后不会跟随
- 截屏瞬间主窗口会短暂隐藏，以减少自身进 OCR

## 目录

```
src/main/       Electron 主进程：截屏 / OCR / 翻译 / 叠层窗口
src/renderer/   中文控制面板
src/overlay/    透明学习叠层
src/preload/    安全桥
```
