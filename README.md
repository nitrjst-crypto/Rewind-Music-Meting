# REWIND Local Music 1.2.0 · 扫码试用版

适用于标准 SillyTavern 和 Luker 的服务端插件。运行需要 Node.js 18.18 或更高版本，并以酒馆自身版本要求为准。使用宿主的登录会话和端口，不开放新服务。无 npm 安装步骤。管理页为同源的 /api/plugins/rewind-music/panel 。

## 已有 v1.3.9 整合卡

角色卡沿用原来的安装入口。已安装旧插件的玩家，可在 Luker 管理员面板的服务端插件列表中更新 REWIND，然后完整重启。进入「小手机 → 音像店 → 设置 → 本地音乐 · 安装与管理」，顶部应显示「已连接 · v1.2.0」。看到 v1.0.0 表示旧服务仍在运行。无需再装全局脚本或 APK。

## 账号和歌单

1. 展开「音乐账号」中的平台，点「扫码登录」。用对应的网易云音乐或 QQ 音乐 App 扫码，核对授权信息后在手机上确认。二维码最多保留两分钟，请勿分享。关闭扫码、折叠账号或离开面板会停止等待。已经在手机上确认的授权可能需要在平台端撤销。
2. 只有在平台确认身份后插件才保存扫码会话。打开面板时自动复查已保存的会话。断网时可以稍后点「验证」。平台会话过期后请重新授权，插件不会自动续期。
3. 从整合卡进入面板，点账号下的「我的歌单」，再点歌单旁的「导入」。每次读取最多 100 个歌单，每单最多导入平台返回的前 200 首。QQ 音乐优先读取自建歌单。卡片按歌曲编号去重，只加入曲目资料。清除账号不会删除曲库，重复导入也不会同步删除曲目。
4. 无法连接时仍可切换到「手动授权」，也可以不登录，按歌单编号查找公开内容。扫码和音乐接口均可能随平台调整而不可用。登录成功不代表所有歌曲都可播放。

## 验证范围

在 Luker 2.10.0 和 SillyTavern 1.19.1 使用浏览器测试页加载整合卡，确认网易云真实二维码可显示、等待和取消。QQ 音乐已取到平台返回的二维码，但测试网络的实时连接没有接通。插件需要宿主的 ws 模块并能直连 QQ 音乐的实时服务，实时订阅失败时面板会提示，避免展示无法接收确认的二维码。账号确认、加密保存、恢复和歌单去重使用模拟数据测试。未验证真人扫码、会员播放和实体安卓设备。

## 在 Luker 安装独立面板（可选）

从本仓库下载 [REWIND-Luker-1.1.json](./REWIND-Luker-1.1.json) 的原始文件，导入酒馆助手的全局脚本。如果已装 1.0 面板脚本，请先停用旧版。玩家不需要安装额外 APK。

1. 选择「扩展设置 → REWIND · 音乐服务与安装」或使用脚本按钮「REWIND 音乐服务」。在 Luker 本机版使用管理员账号。
2. 如果地址栏为空，复制本仓库的 GitHub 首页地址填入。检查代码和仓库来源，确认信任后再安装。服务端插件与宿主权限相同，可能随宿主自动更新。
3. 在「管理员面板 → 服务器 → 配置」确认 enableServerPlugins 为 true。安装完成后完整重启 Luker，再打开同一个按钮。已安装的服务会直接打开面板。通过配套卡的音像店设置进入，可将歌曲加入角色卡曲库。
4. Luker Lite 和远程模式请由服务端管理员安装。原版 SillyTavern 使用其标准服务端插件安装方式。服务端插件不依赖酒馆助手。

请勿在 GitHub 或聊天中提交登录会话。脚本只调用宿主的插件列表、安装和音乐服务接口，不会读取或写入整个酒馆配置。账号授权、歌单和音频可用性受平台与地区限制。

## 提供给其他角色卡的接口

使用酒馆主窗口的同源 fetch。访问路径以 /api/plugins/rewind-music/ 开头。查询参数 server 取 netease 或 tencent。网易云使用数字歌曲编号，QQ 音乐用歌曲 MID，两个平台的歌单均用歌单编号。

| GET 路径 | 功能 |
| --- | --- |
| status | 检查 plugin、protocol、mode、quality、configured 等非敏感字段 |
| music?server=netease&type=search&id=海阔天空&limit=15 | 曲目数组，上限 40 条 |
| music?server=tencent&type=details&id=001yS0N33yPm1B | 读取一首歌的元数据 |
| music?server=netease&type=playlist&id=123 | 读取歌单，默认 100 首，limit 上限 200 首 |
| music?server=netease&type=lyric&id=123 | 返回 lyric 与 tlyric |
| music?server=netease&type=pic&id=123 | 用 pic_id 读取封面地址 |
| music?server=netease&type=url&id=123 | 请求当前平台允许播放的临时地址，只应短期用于播放 |
| play?server=netease&id=123 | 同源转发允许播放的音频，支持单个 Range 请求。不会向 CDN 传递账号信息 |

也支持 search、song、url、lyric、picture、playlist 作为路由名，参数沿用 server 和 id。返回为本插件定义的 JSON，未保证完全兼容每种第三方 Meting 服务。管理用的 POST 只由设置面板调用，沿用酒馆 CSRF 令牌。账号凭据只能改写或清除，没有读出接口。出现 403 时请停止重试，不能据此判断是否拥有版权或会员资格。429 请等待一分钟。502/504 表示上游请求失败或超时。

```js
const host = window.parent;
const root = '/api/plugins/rewind-music/';
const r = await host.fetch(root + 'status', { cache:'no-store' });
if (!r.ok || (await r.json()).protocol !== 1) throw Error('本地音乐不可用');
const p = new URLSearchParams({ server:'netease', type:'search', id:'海阔天空' });
const songs = await host.fetch(root+'music?'+p);
if (songs.ok) console.log((await songs.json()).map(track=>track.name));
```

## 信任范围

仅在可信的个人酒馆上配置。密文位于酒馆用户目录，随机密钥单独存于同一设备的数据根目录。密钥和密文一起泄露时无法防护。服务端管理员、同进程插件具有高权限。同源脚本可代表当前用户调用接口，也可能访问正在输入的内容。请先检查扩展和角色卡来源，勿在共享酒馆或公共镜像输入凭据。账号管理仅开放给本机回环，或直连 HTTPS 且个人账号有密码的酒馆。未配置凭据可游客使用。卸载前在面板里清除凭据。除了清除本地凭据，必要时还应在平台撤销会话。

## 来源

内置 metowolf/Meting 的 Node.js 版 1.6.2 源码子集，保留 MIT 许可证于 vendor/LICENSE。仅保留两家平台，移除了原生网络请求实现，改为固定域名的 HTTPS 传输，调整了歌词、曲目字段和异常处理。未使用第三方音乐镜像处理账号。line.mp3 取自本项目《街角放映机》开头，用于本机试听。


扫码二维码使用 qrcode-generator 2.0.4 在本机生成或由对应平台直接提供。QQ 音乐的实时通知使用宿主 ws 和 mqtt-packet 9.0.2。打包时使用 Node 内置流并关闭调试输出，许可证见 NOTICES.txt。二维码和实时通知模块在扫码时才加载。平台协议兼容性参考 [QQMusicApi](https://github.com/l-1124/QQMusicApi) 和 [NeteaseCloudMusicApi](https://github.com/Binaryify/NeteaseCloudMusicApi)。本插件由社区独立开发。
