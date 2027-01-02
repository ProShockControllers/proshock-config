# ProShock Config

ProShock 4 的浏览器 WebHID 配置工具。它通过固定 63 字节 V2 WebHID
数据包配置手柄 profile、摇杆与扳机校准、输入映射及轮询率。

新固件同时暴露 DS4（interface 0）和标准键盘（interface 1）；仍只有一个顶层 Game Pad Collection。
配置协议使用该 Collection 内的 vendor Feature Report `0xF0`，不会创建第二个
Windows 游戏控制器，也没有临时 Configuration Mode。点击连接只会打开浏览器的
WebHID handle；连接、断开和关闭页面都不会让 USB 重新枚举或中断游戏手柄上报。

Portal 通过 `sendFeatureReport(0xF0, ...)` 发送固定 63 字节协议包；加上 Report ID
后 EP0 数据阶段正好为 64 字节。Portal 通过
`receiveFeatureReport(0xF0)` 轮询响应。固件服务任务尚未完成时会返回 BUSY，Portal
使用 transaction ID 排空旧响应并幂等重试。常驻实时预览以 20 Hz 通过 Feature
命令读取 raw input 与 firmware analog snapshot；固件在完整 EP0 控制事务期间暂停
周期 interrupt IN，完成 status stage 后恢复，允许 8 kHz 报告牺牲少量帧而不让配置、
认证或预览事务饥饿。

## 固件升级与恢复

Portal 连接手柄和打开更新页时，从本站读取 [正式版清单](public/firmware/releases.json)。
各硬件版本独立维护，按构建号从新到旧排列。仅当同一硬件的最新正式构建号大于手柄上报值时，
导航栏才显示红点。旧固件明确返回不支持硬件查询时按 A 版处理，通信失败或版本未知时不推测更新。
比较在浏览器本地完成，测试包不加入清单。

发布时将正式签名包放在 `public/firmware/A/`（按实际硬件替换 A），在对应列表头部添加
`version`、`build` 和站内路径 `url`，例如 `/firmware/A/proshock4-0.8.0.ps4fw`。
尚无站内文件时保留 `url: null`，仍可提示更新。不要填写测试包、外站或临时下载地址。
进入 IAP 后，点击左侧按钮下载对应硬件的最新正式版，页面会自动载入并验签。若最新版尚未提供下载，
不会回退到旧版。右侧可选择或拖入本地包，包括历史版本。直接连接 IAP 时无法判定硬件，
只有清单中仅有一种硬件时才提供手动下载。多种硬件并存时请从正常模式进入 IAP，或选择匹配的
本地包。每次选包都会重新验签，只有点击对应的安装按钮才会写入固件。

正常连接手柄后，可在右上角 **⋯ → 诊断 → 设备信息** 查看固件构建号，无需进入 IAP。
测试包可能沿用正式版的构建号。要区分这些包，可用固件维护工具的 `status` 读取测试 UUID 和提交号。

在导航栏的 **更新（Update）** 页面连接 IAP 后，选择 `.ps4fw` 文件。浏览器会在本地验证
Ed25519 签名、CRC32、SHA-512、目标主控和解密结果，通过后才允许擦除应用分区。
传输支持相同 sequence 最多三次重试、32 字节乱序块、4 KiB 页重试以及 bitmap
缺块补传。签名有效的旧版本允许刷入，但页面会明确提示降级风险并要求确认。
IAP 设备继续使用独立的 64 字节中断 IN/OUT 包，不与 63 字节配置协议共享包长。

断电后按住 **PS + Options** 再接通电源，可在应用损坏或升级中断时强制进入
`ProShock 4 IAP`。旧设备第一次安装 bootloader 仍必须使用 WCH-Link；网页无法从
地址 0 的旧固件安全自举。页面中的 Factory Reset 会经过两次用户确认和设备 challenge，
只擦除 Config A/B，不删除固件。

签名打包、离线检查和 WCH-Link factory HEX 命令见主仓库的
[`docs/iap-firmware.md`](../../docs/iap-firmware.md)。

主站 <https://dash.proshock.pro/> 和 [GitHub Pages 镜像](https://proshockcontrollers.github.io/proshock-config/) 都可直接使用。
首次在另一个域名连接时，请重新选择手柄。语言和主题偏好由浏览器分站保存。
从镜像复制的 Profile 分享链接使用镜像地址，固件目录与签名包也从镜像下载。

WebHID 需要安全上下文和 Chromium 系浏览器。在线页面使用 HTTPS；本地开发请通过
Vite 提供的 localhost 地址访问，不要直接打开 `file://` 文件。

## 网页皮肤

右上角的调色板按钮可以选择「跟随节日」「经典」或「圣诞特别版」。默认跟随节日，
按浏览器本地时间从每年 12 月 1 日到次年 1 月 1 日（含）启用圣诞皮肤。
手动选择会保存在当前浏览器中，独立于深浅模式和手柄配置。系统开启「减少动态效果」时默认暂停飘雪。

圣诞特别版中，雪会在外层卡片和底栏堆积。系统设置页只在底栏积雪，顶部导航、标签栏和
分组横线保持干净。右上角的暂停按钮可随时暂停或继续飘雪。暂停时隐藏空中的飘雪，
保留已有积雪，仍然可以铲雪。当前标签页刷新或切换页面后仍会记住暂停状态。
点击右上角的铲子，按住鼠标左键
拖过积雪，铲子会从空铲变成半铲、满铲。继续横向拖动可以推雪，推过边缘的雪会落到下层。
朝想抛的方向一甩并松开就能扬雪。按 Esc、点右键或再次点击铲子退出。右上角的清屏
按钮可清除飘雪和积雪。没有设置底栏的普通页面会显示一个可暂停或恢复飘雪的小菜单。
要让新控件的上边缘接雪，给容器加上 `snow-ledge` 类即可。嵌套时只有最外层的接雪容器生效。

新增配色时，在 `src/theme.js` 的 `skins` 中添加唯一的 `id` 和英文 `label`，
在 `src/locales/zh-CN.js` 和 `src/locales/ja-JP.js` 添加译文，在 `src/skins.css` 中按 `data-skin` 和
`data-theme` 设置两套颜色变量，用 `data-swatch` 设置菜单色样。
仅节日皮肤需要提供 `inSeason(date)`，日期重叠时采用列表中第一个匹配项。

## 界面语言

Portal 支持 English、中文和日本語。右上角的语言菜单默认跟随浏览器，手动选择会在当前站点记住。
选择「跟随浏览器」可清除手动选择。日本語界面中的产品手册链接标明了当前可用的英文版。

语言入口和手册链接在 `src/locales/index.js`。页面使用英文原文作为键，帮助气泡的原文按控件编号放在
`src/locales/en.js`。新增文案时同步更新中日文词表，保留所有 `{name}` 形式的变量。原生确认框、
图表和独立生成的提示用 `translate()` 获取译文。用户输入的名称、文件名和手柄实体按键名用
`data-i18n-ignore` 保留原样。`npm test` 会检查词条、变量、帮助内容和固件更新说明。

## 本地开发

```sh
npm install
npm run dev
```

然后打开 Vite 输出的地址，默认是 <http://127.0.0.1:5173/proshock-config/>。

## 测试与构建

```sh
npm test
npm run build
# 显式开发模式构建（允许手动关闭连接遮罩）
npm run build:dev
```

推送到 `dev`、向 `main` 提交 PR 或更新 `main` 时，GitHub Actions 使用 Node.js 24
运行 `npm ci`、`npm test`、`npm run build -- --base /proshock-config/` 和
`node scripts/check-pages-build.mjs`。只有 `main` 通过检查后才会将 `dist/` 部署到 GitHub Pages。
也可在 Actions 中选择 `main` 手动重新部署。

Vercel 主站单独使用 `npm run build -- --base /` 构建和发布。两种构建都写入 `dist/`，
发布前要按目标站点重新构建。不要发布 `build:dev` 的输出到任何正式入口。

## 配置语义

- `Apply calibration` 只更新设备 RAM shadow，不修改 profile deadzone 或 curve。
- `Apply response` 只更新当前 profile。
- `Save` 才触发固件的 A/B flash fail-safe 保存路径。
- “配置 → 系统 → 按键消抖”可按每个 Profile 设置 1～32 个固定 8 kHz 输入样本的消抖窗口，即
  0.125～4 ms；默认 8 个样本（1 ms），修改后同样需要依次 `Apply`、`Save`。
- 校验页面使用固件返回的真实 Q15/HID 输出，不以浏览器预览代替设备结果。
- `Analog Calibration` 每次默认使用快速模式，在摇杆保持居中时采集单个中心窗口；
  标准模式会自动识别左上、右下、右上、左下四次推满与释放，不需要逐次确认。
- 两种模式只改变回中采集方式。回中噪声作为 Review warning 展示，不会被误报为
  外圈圆度失败，也不会阻止后续 Apply。
- 贴着外圈缓慢转动两个摇杆，每个方向至少采集 8 个不同序号的读数。校准在每个
  22.5° 扇区内细分 9 个角度，按靠近目标方向的外沿估计边界，再用固件插值规则
  检查相邻方向之间的行程。局部插值补偿最多为单位半径的 1.5%，另留约一个 ADC
  计数的舍入余量。覆盖不足时继续采集，不会修改槽位的外死区。
- 自动或摇杆校准通过 Apply 校验后，保存前即可点击“测试圆度”复测。图表使用
  固件输出的 Q15 坐标，最多绘制 128 个实测外沿点，覆盖率和误差仍按 16 个方向统计。
  正圆测试需使用正圆形状和 100% 曲线终点。实际输出包含当前槽位的曲线、形状和滤波。
  已有校准需重新采集才能得到新的角度拟合。HID 读数仍按 0、128、255 显示两端和中心。
- 摇杆先完成物理圆度校准，再按内死区或中心增益、九点响应曲线和外死区平台计算输出幅度。
  曲线横轴为校准后行程，纵轴为形状缩放前的响应。外死区保持曲线末端的输出值。
- 形状编辑器的 16 个 Q1.15 扇区与物理校准分开保存。正方向固定为 32768，斜向可从
  单位圆向外扩展至方形，45° 上限为 46341。选择方形后，满行程、满响应时对角可达
  (±1, ±1)。实测按采样角度及实际曲线终点判断误差。
- 精确匹配旧版内接预设的形状按新版同名预设显示，其他旧值按方向限幅。读取不会改写
  原始配置，首次编辑该摇杆形状时才将有效值写入草稿。修改后依次使用 Apply、Save。
  请搭配先计算曲线再应用形状的固件，旧固件对扩展预设的死区和曲线处理不同。

“配置 → 摇杆”左侧从上到下依次是响应曲线、形状和 RC 滤波，左右摇杆独立调节。
实时预览固定在右侧，窄屏下双杆预览固定在调节区上方。
悬停或聚焦内外死区时，曲线图高亮对应区间。曲线下方的九个数值是输出百分比，
点按或聚焦可查看对应的输入百分比。曲线右上角的复制和粘贴包含反死区，重置 RC 滤波会保留反死区。

四个形状预设的图表下方都有“溢出比例”滑块。
0% 为正圆，100% 为方形。百分比表示各方向超出单位圆的半径总和占方形最大扩展量的比例。
从预设位置向左调节时，各点按比例靠近正圆，向右调节时按比例靠近方形边界。
调节滑块后可从下拉菜单选择“恢复预设”。选择“自定义”会保留当前形状并隐藏滑块。
拖动单点或修改“扇区数值”表格里的数值也会进入自定义模式。表格按方向对齐左右两杆。

在实时预览里点击“测试圆度”同时采集左右摇杆，停止后点击“测试详情”查看两侧结果。
圆度误差对照单位圆，处理后输入另有形状误差，对照已应用的形状和曲线终点。
原始与处理后输入各保留一份记录。切换输入源或配置子页会停止采集并保留已测数据。
修改摇杆设置会清除处理后的记录，应用后可重测。切换槽位、断开连接或离开配置页会清空记录。

“配置 → 扳机”可分别调整 L2 和 R2 的内外死区及九点曲线。用曲线右上角的复制和粘贴在两侧传递设置。
实时预览中的两条压力条使用相同的 0–100% 刻度。“原始”显示按校准范围换算的行程，
“处理后”显示固件实际输出。未应用的曲线草稿不会改变这两项读数。

设备级 ADC 上下界位于“校准 → 手动边界”，与自动校准并列，影响所有 Profile。
所有已连接的配置页面统一使用固定页脚，左侧显示槽位/设备及当前状态，右侧只有一个操作按钮：
有草稿时显示 Apply，应用成功后显示 Save，持久化成功后显示不可点击的 Saved。
修改已应用设置后回到 Apply；校验失败、设备操作中或离线时不可提交。页头只保留连接相关操作。
自动校准使用同一页脚组件，步骤动作、返回和取消都位于底部；校准应用仍先验证运行代数、ADC
运行状态与各槽位响应参数，再开放 Save。应用/保存进行中不可重复提交，完成后显示 Saved。
提示消息显示在页面右上方，限制尺寸并允许长内容滚动，不遮挡固定页脚。

除 Home 和固件升级页外，正式构建未连接时显示不可关闭的连接遮罩；附件中心也需连接手柄，固件页可直接连接 IAP 恢复。
开发服务和 `npm run build:dev` 允许手动关闭遮罩，刷新后恢复；仅供查看和编辑本地草稿，
实际采集、Apply、Save 和固件写入仍需设备连接。
首次点击自动校准的开始按钮时，会弹出 HML/第三方排线、TMR 摇杆方向和供电电阻跳线
安全提示；取消不启动采集，确认后继续。勾选“不再提示”后，当前浏览器会记住此选择。
仅调试版本在自动校准页提供“预览步骤”，可手动切换到中心、范围、扳机、应用、保存及完成页。
预览状态与真实校准事务独立，预览页的应用/保存不可点击；退出预览恢复真实步骤。正式版隐藏此入口。

说明书用的开发预览部署在 [proshock-config-dev.vercel.app](https://proshock-config-dev.vercel.app/)。
Vercel 项目为 `proshock-config-dev`；部署静态开发构建时使用 `npm run build:dev -- --base /`，
将输出静态文件发布到该独立项目。

## 附件中心

导航栏的“附件”展示嘉立创 EDA 导出的主板 3D 模型；公开模型只包含板形、器件与丝印，
不包含信号层走线。主板在空闲时轻微悬浮；点击接口标签或模型热点后，主板侧移、侧旋，
引导线连接热点与对应侧的功能面板。可拖动旋转、滚轮缩放。FPC2（16 针）直接编辑原装/HML 排线模式与 L2/R2 反转，
仍使用统一页脚的 Apply/Save。FPC4（6 针）列出无、OLED、外置 ADC；U18 为“板载扩展”，可选无、体感传感器、外置 ADC（后续开放）。
尚无驱动的选项置灰，不会写入一个虚假的设备配置。右侧 FPC3 扩展按键接口与 K1–K8 焊盘可直接
跳转到“配置 → 按键”。附件中心需要先连接手柄；连接后才能查看模型并编辑设备设置。
模型来源和缺失的器件占位体见 `src/assets/README.md`。

点击右上角三点菜单中的“诊断”，默认打开“设备信息”。其中配置 schema 是配置格式版本，不能作为固件构建号。
新固件通过 WebHID `GET_BUILD_INFO (0x14)` 返回一个 32 位小端整数构建号，格式为
`YYYYMMDDNN`，可直接按整数比较以做功能分层；示例 `2026093001`。旧固件不支持该命令时
页面显示“更新固件以读取构建版本”，不会拿 schema 或 IAP 版本替代。IAP 的 `GET_INFO`
仍用于升级页的已安装固件版本。

## ADC 来源与采样深度

“配置 → 系统 → ADC 采样”提供内置/外置来源展示以及 8、10、12、14、16、18 位档位。
内置 ADC 可选择 8/10/12/14 位，默认 12 位；14 位按每路四次 12 位采样累加实现，
采样触发为 32 kHz，输入更新保持 8 kHz。外置 ADC 的 14/16/18 位暂未开放，来源按钮
与 16/18 位选项置灰，并显示“后续固件更新开放”。

采样深度使用带档位圆点的滑条，可拖动、点击位数或使用方向键切换，右侧展示“更低延迟”或
“更高精度”和当前位数。恢复按钮返回默认 12 位；16/18 位仍置灰。

设置影响全部槽位，仍需 Apply、Save。raw 读数、方向预览及校准保持 0～4095 的原始域，
14 位累加的分数保留在固件内部处理链路。固件未声明 GET_CONFIG_INFO byte 55 bit 1
能力时，深度只读；修改深度时保留排线模式及其他 feature bits。

## 排线模式

在“配置 → 系统 → 设备设置 → 排线模式”选择 **原装** 或 **HML**，影响全部槽位。
原装模式为 L1/R1 弱上拉、低电平按下；HML 模式适配 L1v/R1v 公共端接 VCC 的接法，
采用弱下拉、高电平按下。两种模式输出相同的按钮按下语义，其他按钮和 ADC 不变。

依次 Apply、Save，断电重启后会恢复保存的模式。模式使用设备 feature_flags 的 bit 0，
修改时保留其他 feature bits；支持能力由 GET_CONFIG_INFO byte 55 bit 0 声明。
旧固件未声明能力时，选项只读并提示更新固件。

## 硬件方向与校准坐标

“配置 → 系统 → 硬件方向”和“校准 → 手动设置”可配置 LX、LY、RX、RY、L2、R2
六路方向。向右/向下移动摇杆、按下扳机，如果预览方向相反，开启该轴或扳机的“反转”开关。
四行摇杆设置右侧复用摇杆页的双圆预览，两个扳机设置右侧显示进度条。方向预览直接从
原始 ADC 按草稿校准边界与方向归一化，不读取固件处理输出，也不经过 RC、形状或曲线。

- 原始 ADC 数值与通道顺序保持硬件读数。归一化输出固定为右/X+、下/Y+、松开 0、按下 1。
- 方向是设备级配置，全部槽位共用。先 Apply 方向，再自动校准，最后 Save 持久化。
- 摇杆边界始终是数值 min < center < max；反向扳机允许 pressed < released。
- 切换方向时只重排一次物理圆度扇区；Profile 形状保持固定输出坐标。写入、重新加载和
  备份导出不再次翻转。扳机翻向交换端点角色，ADC 数值不取补数。
- 校准 V2 的 116 字节载荷中，byte 108 保存六路 direction mask。协议包长和 Profile 格式不变。
  Schema 11 固件会迁移旧校准；旧固件仍按 V1 写入校准，其方向控件为只读。
- `GET_CONFIG_INFO` 仍为 56 字节：byte 52 为四轴运行时 flip，byte 53 为已应用六路 mask，
  byte 54 为校准版本。52 字节旧响应仍回退到原型板的四轴不 flip。

完整坐标与存储约定见主仓库 README 的 **Analog direction and calibration coordinate contract**。

界面使用的 DualShock 图形资源及其授权信息见
[`src/assets/dualshock-tools-LICENSE.txt`](src/assets/dualshock-tools-LICENSE.txt)。

## 宏录制与编辑

在 Configurator → Buttons → Macros 选择槽位。已有宏直接进入编辑，可以
添加按键/暂停、复制、插入或上下移动步骤。正式构建须连接手柄后进入配置。四个槽位共享十步容量，每步为
4–1020ms，按 4ms 量化；非整步输入显示实际存储时长，空值或越界阻止完成编辑。
编辑器显示步骤总时长，重新录制期间显示录制计时。

Trigger mode、Loop sequence 和 Hold last step 分别设置触发与结束行为。
While held 松开触发键即停止；Toggle 再次按键可关闭尚在播放的序列；循环需单独开启。
Once 不允许 Hold last step。Loop 与 Hold last 同时启用时，固件优先循环。
仅修改步骤时长或输出不会改变其他播放参数。暂停步骤释放该宏的输出，不会屏蔽其他输入。

实时录制需要已连接的手柄；断连保留已捕获步骤并停止录制，容量耗尽自动停止并提示截断。
First input 排除首次按键之前的空闲等待，仅影响下一次录制。
当前录制读取约 50ms 一次的预览快照，可能漏掉短促输入；4ms 是存储精度，不能当作录制精度。

Complete editing 只更新当前 Profile 草稿；Apply 写入设备 RAM，Save 才持久化。
Cancel / Escape 关闭对话框并丢弃本次弹窗修改。清除槽位会将后续宏前移并修正映射引用。

## MPU-6050（0.5.3 / 构建 2026100301）

附件中心 03 / U18 是“板载扩展”，选择无、体感传感器或后续推出的外置 ADC。
目前外置 ADC 置灰；选择体感传感器后显示 MPU-6050 参数，选择无则停用采样并保留参数。只有读取到构建号
`2026100301` 或更高时才能编辑；旧固件和未知构建只显示升级提示。
提供附件选择、硬件低通（加速度/陀螺仪带宽）、额外的软件平滑截止频率和原生轴
零偏补偿。滤波、手动零偏和传感器诊断默认折叠。
点击「校准陀螺仪」后，按提示放稳手柄，等待 3 秒准备倒计时，再进行约 3 秒静置采样。
校准从现有体感遥测恢复原生轴零偏，只更新草稿，仍需 Apply → Save。
移动、传感器故障、数据停滞、断连或取消时不覆盖原校准；离开面板会取消采样。
此流程无需更新固件，也不会临时修改传感器滤波。安装固定为手柄底面、MPU 引脚面向上、VCC 朝右侧，无旋转配置。

默认不开启传感器。硬件 DLPF 默认 44/42 Hz，软件平滑默认陀螺仪 80 Hz、
加速度 40 Hz；软件截止频率设 0 可旁路。降低截止频率会增加平滑和延迟。
参数使用共享 Apply → Save 流程，支持未保存提示、撤销、掉线重连冲突检查；
编辑单个字段保留剩余预留字节。完整设备备份包含 motion_bytes。

刷新状态可查看启动/采样/故障状态、样本和错误计数，以及后台服务最长耗时。
1 kHz 体感采样独立于 8 kHz USB 回报；是否达到实际时序预算需要上板测量。
新命令为 `0x15 GET_MOTION` 和 `0x16 SET_MOTION`，通过既有 Feature 0xF0 传输，
不增加 HID 接口或重新枚举。

## 基础键盘映射（schema 12 / Resolver v2）

基础映射新增“键盘”分类与搜索，支持常用键、F1–F24 和左右 Ctrl/Shift/Alt/GUI。
一个物理按钮对应一个动作；多个按钮可共同组成快捷键。L2/R2、未接入的 K9/K10
不能映射键盘，层和组合键的输出选项、宏编辑器保持原有能力。层覆盖和组合键消费
仍会影响基础映射。最多同时输出六个普通键，修饰键独立计数；超出时报告 rollover。

新增键盘固定使用 `0x81 IN`，DS4 和配置 Feature Report `0xF0` 保持原位置。
本版没有鼠标接口、独立配置 HID、多 backend 或重新枚举功能。
Apply 更新 RAM，Save 才写入闪存；映射生效和 Profile 切换会释放旧按键，
当时仍按住的按钮须松开后重新按下。键盘队列溢出诊断位为模拟快照 validation_flags 的 bit 7。

Profile 仍为 384 字节、版本 7，Resolver 仍为 148 字节。工具兼容 Resolver v1/v2，
仅在 v2 显示键盘选项。导入时匹配目标设备版本；带键盘映射的 Profile 不能写入旧固件。
USB 身份仍为 Sony VID/PID，首版以 Windows/macOS 实机为验收目标，Linux 驱动绑定
和 PS4 真机兼容另行记录，不以编译通过代替硬件验证。

## 陀螺仪输出切换（构建 2026100902 起）

Button Mapping 的“体感 → 切换陀螺仪输出”可绑定普通按键、层覆盖或 Combo。
传感器未在附件设置中启用时，该动作无操作；启用后每次按下切换一次三轴陀螺仪
输出屏蔽，按住不会重复。屏蔽时 DS4 gyro X/Y/Z 为零，加速度、采样、滤波及诊断/
校准数据继续更新。多个来源同一帧触发合并为一次切换。

动作编号 `0x46`，沿用 schema 12 / Resolver v2 和现有配置大小；映射照常 Apply/Save，
屏蔽状态本身仅保存在 RAM，不写 flash。重启或停用传感器清除屏蔽；普通 Profile
切换及滤波设置调整保留当前屏蔽状态。旧构建不显示该动作，写入旧固件时明确拒绝。

## 网页主题

顶栏的太阳/月亮按钮可切换浅色和深色模式，连接提示页右上角也可切换。默认保留深色，选择自动保存在当前浏览器，刷新后恢复；仅影响网页外观，不修改手柄配置。

## 关于与社区

导航栏的 About / 关于页面（`#/about`）无需连接设备即可访问，提供 Discord 邀请二维码与链接，以及 QQ 群二维码（群号 741214243）。社区图片位于 `public/community/`；QQ 原图保留，点击可查看完整二维码。Discord 二维码编码固定邀请链接 `https://discord.gg/WTVMsfuzG`。

## K1–K8 实时显示

首页和 Button Mapping 在手柄缩略图下方常驻显示 K1–K8。按下实体按键时高亮，松开后恢复；映射页可点击选择按键并编辑动作。反馈使用 `GET_DIGITAL_INPUT` 的物理输入位，不受映射输出影响；不支持该命令的旧固件仍显示按键，但无法提供 K1–K8 实时状态。

## 独立摇杆与扳机校准

校准页依次提供自动校准、摇杆校准、扳机校准和手动配置。摇杆校准仅采集中心、范围与圆度，保留扳机参数；扳机校准仅采集释放点与五次按压/释放循环，保留摇杆参数。两种独立流程均经过验证、Apply 和 Save，采集期间切换标签受保护，取消会沿用已有的回退流程。

### Anti-deadzone (firmware schema 13)

Each stick has an independent toggle beside inner deadzone and a 0–5× gain
(default 2×, step 0.1×). Inner deadzone 0% ignores the setting. The plot now uses
physical response input 0–100%: gray proportional deadzone bands, an orange
center-gain band when enabled, and a continuous final-output curve. Its first
editable node sits at the inner boundary and adjusts gain in both directions;
Dragging it upward enables anti-deadzone; dragging its output to zero disables it. Intermediate
nodes preserve the normalized base curve, including when toggling off again.

Schema 13 consumes bytes 10/11 of each 32-byte stick RC block for enable and gain
in tenths (zero disables anti-deadzone). Profile/Resolver sizes remain 384/148 bytes.
Unknown remaining bytes are preserved by the encoder. Old firmware disables
this feature; Apply rejects profiles containing these parameters on schema <13.
Apply/Save, profile import/export, copy and reset retain their existing flow.
No website deployment is needed for local tests: `npm test`, `npm run build -- --base /`.

### Curve drag preview

Dragging an interior node past its original successor previews subsequent nodes
as translucent ghosts against its gesture-start curve. Below that threshold,
only the selected node moves; returning below it immediately restores the tail. Raising the selected node from `y` to `y'` previews
`yi' = 1 - (1 - yi) * (1 - y') / (1 - y)` for later nodes. The profile draft is
updated only on release: the tail is committed only if the final selected value
exceeds its original next node. Crossing that node and returning before release
keeps all original tail values. Downward movement remains bounded by the previous
node. Escape, pointer cancellation and capture loss discard the preview. Keyboard
and numeric edits apply the same release rule immediately. The anti-deadzone
boundary node continues to adjust gain independently.


Both curve endpoints now support two-axis dragging. Horizontal movement adjusts
inner/outer deadzone within the existing 0–40% range. The left endpoint auto-enables
anti-deadzone for positive output and clamps gain to 0–5×; zero output disables it.
Raising it from zero inner deadzone first seeds a 0.1% inner range. The right
endpoint can lower the final output (bounded below by its preceding node), and
the outer-deadzone plateau follows that output. Firmware schema 13 validation
accepts these monotonic reduced-endpoint curves; older firmware cannot apply them.


### Firmware 0.5.3 compatibility

The Portal continues to support release 0.5.3 (build 2026100301, schema 11,
Resolver v1). Ordinary mappings, deadzones and response curves retain the
384-byte Profile layout and the explicit Apply then Save flow. Writes select
the Resolver version reported by the connected firmware. Keyboard mappings
require schema 12 / Resolver v2; gyro-toggle mappings also require build
2026100902 or later. Anti-deadzone and reduced curve endpoints require schema
13. Unsupported controls are disabled and incompatible imported drafts are
rejected before sending a Profile write. Compatibility is covered by automated
protocol/UI tests; controller hardware validation remains separate.

## 开机手柄模式（dev/xinput）

选择 Xbox 或 PS4 后，在弹窗中选择保存之前的改动、丢弃之前的改动，或取消。
前两项完成后重启 USB 连接。手动重新选择手柄后，支持开机模式配置的固件会询问
是否把当前模式用于下次开机。暂不保存仅使用这次的模式。连接前已存在的 RAM
改动无法通过现有协议读取其闪存原值，此时页面会说明为何无法丢弃。

### OLED development firmware

The extended OLED implementation is on `feat/oled`. Its Portal settings use
the existing global Apply → Save flow. Capability byte 55 must advertise both
`0x10` (OLED) and `0x20` (multiple modes) before the new controls are exposed.
The matching firmware implements these modes and the `0x1A` media upload protocol;
older controllers retain their original animation-only controls.

The shared contract is:

- Feature bit 6 retains OLED enable; clearing it selects Off.
- Feature bits 8–9 select default logo (0), user animation (1), user image (2),
  or devil eyes (3 on firmware advertising capability bit 6). Disabling preserves the last content choice.
- Feature bits 10–11 select yellow status (0), decoration (1), or hidden (2);
  value 3 is reserved. In current devil-eyes firmware, decoration means yellow
  eyebrows. Status shows sampling rate, active Profile and ADC depth.
- Feature bit 12 (`0x1000`) stores Eye behavior: zero = right stick + L1/R1;
  set = automatic. It joins global Apply/Save/rollback without changing schema
  or profile sizes. Capability byte 55 bit 7 gates this new control.
- Media covers only the lower 128 × 48 blue pixels: six page-major blocks of
  128 bytes, with the low bit at the top of each eight-pixel page. Yellow pixels
  are never part of a media payload.
- Animation is at most 3 seconds at 15 fps (45 frames, 34,560 bytes). A still
  image is 768 bytes. Browser conversion preserves aspect ratio with black bars,
  uses a monochrome threshold, and checks the asset with CRC32/ISO-HDLC.
- `oled-media.js` and `OledMediaPreview.vue` provide conversion and a yellow/blue
  pixel preview in Accessory Center. `services/oled-uploader.js` sends 44-byte
  chunks through the shared command scheduler, polls erase/write/verify progress,
  supports cancellation, and checks committed metadata. Upload stores media;
  Apply/Save selects its mode. Flash maintenance temporarily pauses gamepad and
  keyboard reports. Keep the controller connected until verification completes.
- Animation and still image each have independent A/B slots in extra flash;
  interrupted replacement retains the previous committed media. USB reset or
  ten seconds without transfer progress releases firmware maintenance. If the
  final commit already completed, cancellation does not revert it.
- Devil eyes now have rounded outer corners, a solid blue body and small black
  pupils. In follow mode, both pupils share RX/RY with the same screen-space
  sign; LX/LY is ignored. L1/R1 trigger single left/right blinks, with no repeat
  while held. In automatic mode, a 12-second pose/blink sequence ignores all
  controller input. Travel remains ±8/±4 pixels, clipped to each aperture.
- Choosing devil eyes initially selects yellow eyebrows; status or hidden can
  still be selected. Eyebrows stay lit rather than flashing. Capability bit 6
  retains the “Devil eyes” label, and bit 7 identifies this current revision.
  Older eyes firmware keeps its independent-stick description; older ripple
  firmware keeps the “Button ripples” label. Unadvertised flag bits are retained.
- Uploading media leaves profiles and calibration unchanged.

On the original OLED firmware, Accessory Center → 6-pin → OLED enables the
SSD1315 ProShock animation and the content selector has only **ProShock animation**. Apply changes
RAM and Save persists the enable setting. Firmware capability byte 55 bit 4
must be present; older firmware keeps its settings unchanged and the control
is disabled. Enable is global feature bit 6 (`0x40`); no new persisted payload
size or schema is required. This dev implementation uses four-wire SPI on
PB13 (SCLK), PB14 (D/C), PB15 (SDIN), with CS grounded, not the Arduino demo's I²C transport.

Firmware **0.7.0b / build 2026102403** adds an OLED contrast slider (0–255,
default 255) in Accessory Center. Zero is minimum contrast, not display off.
Apply previews changes; Save persists them through normal configuration storage.
The control is hidden on older firmware. Reserved global feature bits 16–23
hold contrast, bit 24 marks an explicit value; unrelated and unknown flags are
preserved. Unchanged legacy defaults do not mark the Portal draft dirty.
The previous test-only automatic-eyes boot override is removed: saved OLED mode,
eye behavior and contrast are used at boot; factory defaults leave OLED off.
Firmware performs bounded transfer-fault recovery and periodic settings refresh;
this does not guarantee recovery from hardware power faults or SPI bit slip.
The package filename uses 0.7.0b; IAP's numeric manifest displays 0.7.0.


OLED media conversion now offers a local image crop editor. The initial crop is
centered at **8:3 (128:48)**, with drag/position controls, 1–4× crop zoom and
original/1:1/16:9 alternatives. Turning crop off fits the complete image with
black bars. Videos fit their complete frames by default. Enable **Crop video** to position one crop on the first frame and apply it to every animation frame. Videos retain the 3-second,
15-fps/45-frame limit.

Both media types offer target-resolution unsharp masking (0–200%, neutral 0%)
and monochrome threshold/tolerance (0–255, default 128). Lower thresholds light
more nonblack pixels; higher values retain brighter details. Processing stays
local to the browser. Video is decoded once into at most 45 small RGBA frames;
slider changes reuse the cache. Preview and upload use the exact same packed
bytes and CRC. Edits block upload until regeneration finishes; file/type changes
cancel obsolete decoding and release retained pixels. No asset protocol change.

### Profile 名称（schema 14）

将鼠标移到首页槽位或顶部的配置名称上，点击铅笔修改名称。名称最多可用 63 字节
UTF-8，清空后显示槽位编号。可在首页连续修改多个槽位的名称，当前使用的配置保持不变。
改完后点一次 Apply 将所有修改应用到 RAM，再点一次 Save 保存到手柄。
文件和分享链接默认包含名称。导入窗口显示来源名称，取消勾选“配置名称”可保留
目标槽名称。旧文件没有名称字段，旧固件仍按 384 字节读写。
