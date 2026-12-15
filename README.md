# REWIND Local Music 1.0.0

适用于标准 SillyTavern 和 Luker 的服务端插件。运行需要 Node.js 18.18 或更高版本，并以酒馆自身版本要求为准。使用宿主的登录会话和端口，不开放新服务。无 npm 安装步骤。管理页为同源的 /api/plugins/rewind-music/panel 。

## 在 Luker 安装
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
