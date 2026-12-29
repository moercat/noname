# Android 可选资源包

安卓发行包支持在“资源中心”按模式、武将包、语音、音乐、外观和扩展选择内容。原图、原音和已有资源路径保持不变；下载不会在图片请求或技能结算中触发。

## 分包与基础内容

- 基础包包含引擎、现有模式和武将技能代码、卡牌、字体、界面、标准及神话再临原图，以及酒馆战棋使用的少量额外立绘。身份、海克斯试炼和酒馆战棋默认可用。
- 其他武将包安装对应原图后进入可选武将列表；语音独立选择，未安装语音不阻止对局。
- 模式包按专属图片目录组织，并通过显式依赖清单关联基础包或其他模式。没有额外素材的模式只需启用，不发起网络请求。
- 音乐按曲目分包；未归入具体武将包的图片和语音保留在“其他”包中。基础包的默认背景音乐关闭。
- 第三方扩展按完整扩展目录分包，保留原始内容和许可文件；用户安装后下次启动通过现有扩展加载器启用。
- 同一资源可能被多个包引用。下载归档允许包含重复引用，手机安装时按文件摘要共享存储；移除单个包不立即删除本局或其他已安装包仍需要的文件。

分类规则入口为 `apps/core/game/resource-packs.json`。生成器还读取上游 `game/package.js`、各武将包的纯数据 `character.js`、语音键和静态资源引用，不按文件名前缀猜测武将归属。静态分析无法推断所有运行时拼接路径，因此保留未匹配资源包，升级上游时仍需验证对应玩法及跨包资源引用。

## 下载、安装和生效

1. 选择资源后显示大小及递归依赖；后台按依赖顺序处理队列。
2. 支持暂停与 HTTP Range 续传；中断后的临时文件保留。任务状态不会阻塞游戏事件队列。
3. 下载完成后核对归档 SHA-256，再核对每个解压文件的路径、大小和 SHA-256。全部成功后才写入安装状态。
4. 已下载内容标记“重启后启用”。当前会话保持原有资源视图，重启时才切换。
5. 移除同样在下次启动生效。启动时清理没有任何已安装包引用的资源对象，不触碰 SAF 目录与存档。

版本清单随 APK 固定，不从下载站拉取任意新规则。新引擎版本重新生成清单；内容摘要相同的文件可以继续复用。安装状态使用原子替换写入，下载归档和未完成安装不会作为已启用资源暴露。

## 构建与下载站

在项目根目录执行：

```sh
pnpm build
pnpm -F @noname/mobile sync:android
ANDROID_HOME="$HOME/Library/Android/sdk" pnpm -F @noname/mobile build:android --skip-web-build
```

输出：

- `apps/mobile/build/resource-web/`：基础网页内容。
- `apps/mobile/build/resource-packs/v<Android versionName>/`：独立 ZIP 和 `resource-packs.json`。
- `apps/mobile/native/android/app/build/outputs/apk/release/app-release.apk`：可安装 APK。

默认下载源由 `resource-packs.json` 中的 `releaseBaseUrl` 和 Android 版本号生成，指向 `moercat/noname` 的对应 GitHub Release。发布时必须同时上传全部资源归档，确认附件完整后再公开 Release。也可以在构建时设置 `NONAME_PACK_SOURCE=https://资源站/对应版本/` 覆盖默认地址，显式设为空字符串则禁用默认在线源。游戏内可更换归档所在目录，或通过各卡片的“导入”离线安装对应 ZIP；无需重新生成资源归档。发布地址必须提供清单中不改名的 ZIP 文件；续传需要支持 Range。

保留完整离线 APK 的构建方式：`NONAME_FULL_ASSETS=1 pnpm -F @noname/mobile build:android --skip-web-build`。iOS 和普通网页构建继续使用完整 `dist/`。

局域网调试：

```sh
python3 apps/mobile/scripts/serve-resource-packs.py --host 0.0.0.0 --port 8791
```

安卓模拟器可在调试包里配置 `http://10.0.2.2:8791/`。HTTP 仅用于调试包的局域网验证，正式版使用 HTTPS 或离线导入。服务启动前核对版本参数 `--version`；默认监听本机，只有显式指定 `--host 0.0.0.0` 才对局域网开放。

## 上游兼容边界

平台逻辑集中在 `apps/mobile`。核心只增加一个可选的 `window.nonamePlatformContent.configure(config)` 启动接口，位于配置读取后、扩展导入前；无此接口的平台不执行额外逻辑。接口声明位于 `apps/core/noname/util/platform-content.ts`。模式和武将技能无需感知资源包的存储位置。

文件读取顺序继续优先用户的 SAF 覆盖文件，其次 APK 内置文件，再到当前会话已启用的资源包。下载失败不会自动联网补图，也不会删除现有内容。

## 验证

安卓调试验证使用 `:app:assembleDebug -PbundledDebug=true`，使调试容器加载 APK 内资源而非开发服务器。安装到模拟器、完成目录授权后，运行：

```sh
node apps/mobile/scripts/playtest-resource-packs.js
```

脚本只允许安卓模拟器，使用本机 8792 端口的真实归档，覆盖资源分类/搜索/居中布局、依赖顺序、损坏归档拒装、重试、暂停续传、重启启用、原始路径读取、延迟移除。结果及截图写入本项目 `apps/mobile/build/`。离线导入和第三方扩展启动另通过实际系统文件选择器与游戏界面验证。完整上游玩法和所有语音组合尚未逐一回归。
