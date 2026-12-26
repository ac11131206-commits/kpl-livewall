# KPL直播墙（独立网站版）

点击选手上墙播放，只播画面、不进原站、不弹登录。任何人用浏览器打开链接就能用，不需要安装任何软件。

- 130 位选手目录（名字 / 战队 / 分路 / 平台 / 房间号）
- 平台：斗鱼、虎牙、抖音（点开查直播）、B站、快手；小红书暂时解析不出画面，会明确提示
- 手机上下竖排；平板/电脑可选自动、主副屏、单/双/三/四列布局
- 多路可同时出声（「众声齐鸣」），默认最轻画质起播防卡，换线只换同档或更轻
- 零依赖 Node 服务（Node ≥ 18）

## 本地运行

```bash
node server.js
# 打开 http://localhost:3000
```

## 部署到 Render（免费，生成 xxx.onrender.com 公开链接）

### 方法一：从 GitHub 部署（推荐，改代码自动更新）

1. 把这个文件夹上传到你的 GitHub 仓库（新建仓库，把里面所有文件传上去）。
2. 打开 https://render.com ，用 GitHub 账号登录。
3. 点 **New +** → **Web Service**，选择刚才的仓库。
4. Render 会自动读取 `render.yaml`；如果手动填：Runtime 选 **Node**，Build Command 留空，Start Command 填 `node server.js`，Plan 选 **Free**。
5. 点 **Create Web Service**，等几分钟部署完成，就会得到 `https://kpl-livewall.onrender.com` 这样的公开链接，发给谁谁都能打开。

### 方法二：Render Blueprint

1. 同样先把代码放 GitHub。
2. Render 里点 **New +** → **Blueprint**，选仓库，它会按 `render.yaml` 一键创建。

> 免费版说明：一段时间没人访问会休眠，下一个人打开时要等约 30–60 秒唤醒，属正常现象。

## 接口

- `GET /api/players` 选手目录
- `GET /api/status` 直播状态（缓存 2 分钟；抖音/小红书为点开查，不参与批量检测）
- `GET /api/resolve?platform=douyu&room=11739476` 解析直播流（最轻档优先）

## Vercel 免费部署（推荐，无需绑卡）
1. 打开 https://vercel.com/new ，用 GitHub 登录（Hobby 免费版，不用填信用卡）
2. Import 仓库 `kpl-livewall`，Framework 选 Other，其余默认，点 Deploy
3. 部署完得到 `kpl-livewall.vercel.app` 链接，谁都能打开；以后 GitHub 更新会自动重新部署

## 国内免 VPN 访问（重要）

`*.vercel.app` 在中国大陆被 DNS 污染，不开 VPN 打不开。下面两个方案国内可直接打开：

### 方案一：Netlify（免费，默认域名国内可达，推荐先试）
1. 打开 https://app.netlify.com ，点 **Sign up**，选 **GitHub** 登录授权（不用绑卡、不用实名）
2. 点 **Add new site → Import an existing project → GitHub**，选仓库 `kpl-livewall`
3. 构建设置不用改（仓库里 `netlify.toml` 已配好：发布目录 public、函数自动识别），点 **Deploy**
4. 部署完得到 `https://xxx.netlify.app` 链接，国内朋友不用 VPN 直接打开
- 免费额度：每月 300 credits（每次部署 15、流量和函数调用也扣），个人用足够；用完当月暂停、下月恢复，不会扣钱
- 注意：函数在美国机房，解析斗鱼/虎牙可能比香港节点慢一点

### 方案二：腾讯云 EdgeOne Makers（国内最稳，需绑自己的域名）
- 默认域名在大陆只能用 3 小时预览链接，**不能长期分享**；绑自定义域名才行
- 选「全球可用区（不含中国大陆）」绑域名**不用 ICP 备案**，节点含香港，国内打开快
1. 打开 https://console.cloud.tencent.com/edgeone/pages ，微信扫码登录腾讯云并实名认证（个人实名即可，不用绑卡开通免费版）
2. 点 **创建项目 → 导入 Git 仓库**，授权 GitHub，选 `kpl-livewall`
3. 加速区域选 **全球可用区（不含中国大陆）**，构建设置不用改（`edgeone.json` 已配好），点部署
4. 在域名注册商买个域名（.top/.xyz 首年约 10–30 元，如腾讯云 DNSPod/阿里云万网），项目里点 **域名管理 → 添加自定义域名**，按提示加一条 CNAME 解析，证书自动签发
5. 以后分享这个域名，国内不用 VPN、不用备案
- 免费版额度：构建 300 分钟/月、云函数 100 万次调用/月，个人用足够

### 方案三：Railway（免费，Netlify 额度用完时的替代，推荐先试这个）
- 免费档每月 $5 资源额度、不绑卡；闲置几分钟会休眠，下一个人打开自动唤醒
- 域名 `*.up.railway.app` 国内大多能直连（个别线路偶尔抽风，不保证 100%）
1. 打开 https://railway.com ，点 **Login**，选 **GitHub** 登录授权（不用绑卡）
2. 点 **New Project → Deploy from GitHub repo**，选仓库 `kpl-livewall`
3. 构建设置不用改（仓库里 `Dockerfile` + `railway.toml` 已配好），等部署变绿
4. 点服务卡片 → **Settings → Networking → Generate Domain**，得到 `https://xxx.up.railway.app` 链接，国内朋友不用 VPN 打开
- 注意：新号先有 30 天试用（一次性 $5），试用结束服务会停，要去 **Plans** 页切到 **Free** 档再重新部署一次，之后每月 $5 免费额度长期跑

### 方案四：单文件版（不用部署，发文件给朋友）
运行 `node tools/build-single.js` 生成 `kpl-livewall.html`（约 730KB），微信发给朋友，浏览器打开就能用：
- 虎牙可直接播（浏览器直连虎牙接口，无需服务器）
- 斗鱼/B站/抖音/快手接口不允许浏览器跨域，单文件版播不了，需用上面网站版

<!-- deploy trigger 2026-12-23: Netlify 未跟上 v04:45，触发重新部署 -->

<!-- deploy trigger 2026-12-25: Netlify 额度恢复检查，触发重新部署 -->

<!-- deploy trigger 2026-12-26: Netlify 额度恢复检查，触发重新部署 -->
