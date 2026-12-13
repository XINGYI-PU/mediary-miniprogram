<p align="center">
  <img src="docs/miniprogram/readme/wordmark.svg" width="320" alt="Medic Diary" />
</p>

<h3 align="center">Medic日记 · 微信小程序</h3>

<p align="center">按时段查看今天的用药计划，一次记录同一时间的多种药品。</p>

<p align="center">
  <a href="#微信访问"><strong>微信访问</strong></a> · <a href="#功能">功能</a> · <a href="#android-下载">Android 下载</a> · <a href="#本地演示">本地演示</a> · <a href="#云端部署">云端部署</a> · <a href="#许可">许可</a>
</p>

<p align="center">
  <a href="https://github.com/XINGYI-PU/mediary-miniprogram/releases/tag/v1.1.1"><img src="docs/miniprogram/readme/wechat.svg" alt="WeChat · v1.1.1" /></a>
  <a href="LICENSE"><img src="docs/miniprogram/readme/license.svg" alt="License · MIT" /></a>
  <a href="https://github.com/XINGYI-PU/mediary-miniprogram/releases/tag/android-v0.3.0-preview"><img src="docs/miniprogram/readme/apk.svg" alt="APK · 0.3.0 preview" /></a>
</p>

<p align="center"><a href="README.md">English</a> · <strong>简体中文</strong></p>

**今天要吃哪些药？** 打开「今日」，按时间查看药名和剂量。点「已服用」或「跳过」后，可在「记录」中按日期回看。无需安装 Android 应用即可使用微信小程序。

## 微信访问

<p align="center">
  <a href="docs/miniprogram/wechat-code.jpg"><img src="docs/miniprogram/wechat-code.jpg" width="210" alt="Medic日记微信小程序码" /></a>
</p>

用微信「扫一扫」打开 **Medic日记**。在手机上浏览时，先[保存小程序码](docs/miniprogram/wechat-code.jpg)，再打开微信「扫一扫」，从相册选取图片。

## 功能

<details>
<summary><strong>按时段添加与记录</strong></summary>

在「计划」中选择时间，添加一种或多种药品，分别填写剂量，可共用疗程日期和备注。在「今日」点「已服用」或「跳过」，只会更新这个时段尚未记录的药品。删除一个时段会保留其他时间和已有记录。修改药品详情会影响该药品的完整计划。整组修改会一起保存。若暂时无法确认保存结果，草稿会保留并锁定，直到操作结果明确。

</details>

<details>
<summary><strong>查看历史与切换语言</strong></summary>

「记录」保留当时的药名、剂量、备注和本地记录时间。最多保存 20 项计划，每种药品每天最多 6 个时点。历史记录限最近 90 天、最多 1,500 条。界面默认跟随微信语言，也可在「我的」选择中文、英文或韩文。

</details>

<details>
<summary><strong>订阅下一次提醒</strong></summary>

默认使用一次性订阅。每次授权对应一条微信服务通知，按手机本地时间安排。记录成功后，如果没有待发送或发送中的提醒，可再次订阅。送达取决于微信授权和设备设置。只有获批适用的长期模板后才能启用长期订阅。

</details>

<details>
<summary><strong>与家人共享今天的安排</strong></summary>

邀请在 24 小时后失效。本人确认关系后，家人只能查看当天安排和记录，无法修改计划或查看历史。删除用药数据会同时清除计划、记录、提醒和当前共享关系。语言偏好及配额计数另行管理。

</details>

<details>
<summary><strong>从处方图片导入计划</strong></summary>

选择图片并同意后，腾讯云 OCR 提取文字。核对文字并再次同意后，混元按时段整理候选项。逐项核对药名、剂量和时间，确认后才会导入。应用不在数据库或业务日志中保存处方原图、识别文字或模型输出。服务商另有数据保留规则。

</details>

## Android 下载

**[下载 Mediary 0.3.0 体验版 APK](https://github.com/XINGYI-PU/mediary-miniprogram/releases/download/android-v0.3.0-preview/Mediary-0.3.0-preview.apk)** · 65.3 MiB · [版本说明](https://github.com/XINGYI-PU/mediary-miniprogram/releases/tag/android-v0.3.0-preview) · [SHA-256 校验文件](https://github.com/XINGYI-PU/mediary-miniprogram/releases/download/android-v0.3.0-preview/SHA256SUMS.txt)

适用于 Android 7.0 及以上版本，支持 `arm64-v8a` 和 `x86_64`。此体验版于 2026-10-30 构建，使用开发签名。请选择 `.apk` 文件。GitHub 自动生成的源码压缩包包含微信小程序源码。

<details>
<summary><strong>如何校验安装包？</strong></summary>

在下载目录中打开 PowerShell，运行以下命令。将结果与下方的 SHA-256 比对，忽略字母大小写。如果不一致，请勿安装。

```powershell
Get-FileHash .\Mediary-0.3.0-preview.apk -Algorithm SHA256
```

```text
2a77fa47b9807d62dc646d912ccab2572d20452fec970db5b58aa86d6eeb8876
```

</details>

## 本地演示

安装 Node.js 20 或更高版本和微信开发者工具。在仓库根目录运行以下命令。

```sh
npm ci --ignore-scripts
node scripts/setup-demo.js
npm run build
```

在微信开发者工具中导入仓库根目录。脚本仅在文件缺失时创建 `project.config.json` 和 `miniprogram/config.js`。示例使用 `touristappid`，如开发者工具要求，可换成自己的测试 AppID。

演示数据只保存在本机，不自动迁移至云端。演示模式不发送提醒。家人共享和处方识别需要云服务。

<details>
<summary><strong>修改源码、构建与测试</strong></summary>

修改 `miniprogram/` 或本地配置后，运行 `npm run build`。开发者工具读取生成的 `miniprogram-build/`。构建会将 JavaScript 转换为带内联辅助函数的 ES5。保留组件按需加载，关闭开发者工具的 ES6 转换和增强编译。

```sh
npm test
npm run check
npm run format:check
```

在 `cloudfunctions/api/domain.js` 修改共享规则，执行 `npm run sync:domain` 同步两份副本，再重新构建。测试使用模拟服务，实际推送和真机界面需另行验证。

</details>

## 云端部署

1. 按[部署指南](docs/miniprogram/DEPLOYMENT.md)填写本地 AppID、云环境 ID 和已获批的订阅模板 ID。API 密钥只放在云函数环境变量中。
2. 建立数据库集合，关闭客户端直接读写。使用微信开发者工具在云端安装依赖并部署 `api`、`remind` 和 `prescription`。
3. 重新构建客户端。提交前按[真机检查清单](docs/miniprogram/TESTING.md)验证定时器、通知、账号隔离和处方导入，核对运营主体、隐私说明及依赖告警。

[项目架构](docs/miniprogram/ARCHITECTURE.md) · [更新记录](CHANGELOG.md) · [源码版本 1.1.1](https://github.com/XINGYI-PU/mediary-miniprogram/releases/tag/v1.1.1)

## 许可

微信小程序、配套云函数、测试和构建工具采用 [MIT 许可证](LICENSE)。[Mediary Android 仓库](https://github.com/XINGYI-PU/mediary-android)中的客户端、账号服务和数据库部署模板也采用 [MIT 许可证](https://github.com/XINGYI-PU/mediary-android/blob/main/LICENSE) 开源。
