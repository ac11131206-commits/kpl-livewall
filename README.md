# KPL直播墙（独立网站版）

点击选手上墙播放，只播画面、不进原站、不弹登录。任何人用浏览器打开链接就能用，不需要安装任何软件。

- 130 位选手目录（名字 / 战队 / 分路 / 平台 / 房间号）
- 平台：斗鱼、虎牙、抖音（点开查直播）、B站、快手；小红书暂时解析不出画面，会明确提示
- 手机上下竖排；平板/电脑可选自动、主副屏、单/双/三/四列布局
- 多路可同时出声（「全部开声」），默认最轻画质起播防卡，换线只换同档或更轻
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
