# WhaleLife 社区 Vue 控制台（Beta）

默认主力是 `/` 下的经典控制台，使用原生 JavaScript 和 CSS。主干和经典界面保持零前端构建。社区版从 `/new` 进入，采用 Vue 3.6（Vapor 互操作）、Tailwind CSS v4 和 reka-ui，遵循[新版 UI 规范](../architecture/UI-SPEC.md)。由原贡献者和社区维护，主干新功能不强制双端同步。

从经典版「使用配置 → 人格配置下方 → 控制台界面」进入新版，从新版「系统设置 → 控制台访问 → 控制台界面」切回。两版共用宿主 API 和本地数据，沿用切换前的草稿确认，不向后端写入版本偏好。

首次打开默认进入经典版。通过切版按钮成功进入另一版后，当前浏览器会记住选择。下次打开 `/` 或 `/#overview` 时沿用该选择，重启宿主也有效。浏览器按协议、地址和端口分别保存。直访 `/new` 或经典版功能书签（例如 `/#bindings`）不修改偏好。若自动打开新版时中断，可以重试或选择「临时用经典版」（`/?classic`），下次默认入口仍打开新版。浏览器禁用存储时仍可手动切换。

切版时用一次性的 `#switch-console` 片段标记目标，目标页清除片段并核对同源来源页。进入新版后在 localStorage 写入 `whalelife.console=vue`，切回经典版时移除。若浏览器隐藏了来源页，仍可打开目标界面，但不会覆盖原偏好。

## 构建

仅维护新版时在 `frontend/` 执行以下命令。

```sh
pnpm install --frozen-lockfile
pnpm run typecheck   # vue-tsc --noEmit
pnpm run build       # 核对清单后复制到 ../core/ui
pnpm run build:check # CI 使用，只读比对 ../core/ui
```

Vite 每次在 `frontend/dist/` 生成产物。[清单检查](scripts/console-assets.mjs)拒绝缺项、额外文件和子目录。新版源码与产物一起提交，发行包和镜像直接使用已提交的静态文件。CI 的 `console` 作业只逐字节比对这六个文件，经典界面的改动不参与比较。

## 本地预览（不启动主干）

```sh
pnpm run build && node scripts/preview.mjs
# 浏览器打开 http://127.0.0.1:4180/ui/
```

`scripts/preview.mjs` 只读 `core/ui` 静态产物并返回固定的样例 API，用于视觉验收；它不参与生产托管，也不代表真实接口。
URL 加 `?theme=light|dark` 可强制主题，便于截图比对。

## 目录

- `src/components/ui/`：基础件（Button/Card/Badge/Input/Select/Textarea/Switch/Checkbox/Field/Alert/ConfirmBar/Icon）
- `src/components/layout/`：AppShell、侧边栏、顶栏、页头、统计卡、主题切换
- `src/views/`：概览、模型服务、使用配置、人格、对话、记忆、插件管理、插件商店、插件页面、运行日志、系统设置
- `src/lib/`：`api` 请求封装、hash 路由、主题、模型配置草稿工具
- `src/styles/main.css`：明暗色 Token 与 Tailwind v4 `@theme inline`

## 隔离与下线清单

### 日常复核

- 根包、锁文件和启动流程不引入 Vue、Vite、Tailwind 或打包步骤。新版工程与依赖只放在 `frontend/`。仅安装根目录 npm 依赖即可做主仓类型检查和测试，仓库中的对照测试可以读取无框架依赖的纯 TS 源码。
- `core/ui/` 仅接收新版的 **`console.html`、`console.js`、`style.css`、`theme-init.js`、`plugin-base.css`、`plugin-theme.js`**。经典版的 `index.html`、`app.js`、`styles.css` 等不参与打包。两版不互相导入模块、加载样式或挂载对方页面。
- 两版使用同一套授权和数据规则。待确认附件、补充消息、人格编辑锁等兼容约定独立于框架。插件 iframe 可选用后两个资源，资源缺失时仍须可用，见[插件 UI 规范](../architecture/PLUGIN-UI-SPEC.md)。

### 长期停更时下线

1. 删除 `frontend/` 及上列六个产物。保留经典入口和所有原生模块，尤其区分 `style.css` 与 `styles.css`。
2. 在 `core/web.ts` 移除 `/new`、`/new/` 和对应的 HTML 分支，并从 `assets` 删除其余五个文件。把 `isConsolePage` 收窄为仅接受同源 `/`，保留人格与商店的来源、标签页和单次授权检查。
3. 撤掉经典版切版卡片及其配套代码。`views.js` 移除右栏包装、链接和绑定，`styles.css` 移除对应样式，`app.js` 移除 `openPreferredConsole`、`start()` 中的自动跳转和等待提示分支，以及 `switchLoss` 至 `confirmSwitchConsole` 的切版专用方法。已有浏览器偏好将不再触发跳转。待旧标签页退出后再清理新版专属的临时草稿清除和 `persona-transfer.js` 刷新通知处理，保留原生编辑锁、附件恢复及跨窗口核对。
4. 删除 CI 的 `console` 作业及 `tests/console-ui-parity.test.ts`、`tests/console-log-lines.test.ts`。只清理 `bindings`、`console`、`persona-transfer-ui` 测试中涉及新版的部分。将 `marketplace`、`persona-transfer-integration` 中的新版来源用例改为验证拒绝，保留经典版成功及无效来源拦截。
5. 清理 README、开发约定、架构与插件说明、忽略规则和仅随新版分发的第三方说明。只装根包，复跑类型检查、经典版及权限测试，确认 `/` 可用、旧版原生资源正常、已撤的入口和文件不可访问。无需改动配置、会话、记忆或插件数据。
