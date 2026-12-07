# 手势控制互动圣诞树

[English](README.md) · 简体中文

一个支持摄像头手势的 3D 圣诞树和共享相册。张开手掌展开圣诞树，进入照片流，用食指指向照片即可放大。也可以使用鼠标或触屏操作，或投稿照片，交由相册管理员审核发布。

本项目基于 Harry Xu 的 [SUertee/3d-interactive-christmas-tree](https://github.com/SUertee/3d-interactive-christmas-tree) 二次开发，沿用原项目的粒子圣诞树、摄像头手势、第一人称漫游和许愿特效。

![圣诞树首页，照片卡片与装饰一起挂在树上](screenshots/tree-overview.png)

## 项目功能

- **照片流。** 树形扩散约 75% 时自动进入照片流。每轮随机打乱照片顺序，前景最多 3 张照片逆时针向中央飘入，其余照片在后方旋转。树形收拢时，照片会重新分配在树上的位置。
- **查看照片。** 鼠标左键或触屏点按可放大照片。在照片流中，单独伸出食指持续指向同一张照片约 0.35 秒也可放大。清晰图在放大时按需加载。
- **摄像头与触屏。** 张掌展开、握拳收拢、剪刀手锁定树形、OK 解锁。移动手掌可改变流向，拇指与食指捏合且其余手指弯曲时可关闭放大图。首页提供图文[手势指南](public/gesture-guide.png)。手机上滑展开、下滑收拢，横屏界面使用紧凑布局和可收起的许愿框。
- **共享投稿与审核。** 访客无需邀请码即可投稿，提交的照片进入待发布列表，由管理员审核后发布。管理页支持预览、勾选、排序、移除，也可以刷新投稿列表而无需重新登录。照片流速度、卡片大小和初始场景支持保存草稿与发布。
- **持久化与额度。** 照片、相册设置和投稿归属保存在服务器的 SQLite 中。管理员可调整相册总上限及每位访客的投稿上限，默认分别为 120 张和 5 张。待发布与已发布照片均计入额度。访客通过浏览器存储识别，更换浏览器或清除站点数据后会被视为新访客。
- **图片处理。** 每张原图最多 20 MB。浏览器生成缩略图和清晰图，最长边分别为 480 和 1600 像素，优先使用 WebP，无法编码时改用 JPEG。浏览器按需降低画质或缩小尺寸，使两档合计不超过 920 KB。服务器保存处理后的副本。

## 场景截图

| 树上照片特写 | 照片流中的放大效果 |
| --- | --- |
| [![彩灯和装饰之间的照片卡片特写](screenshots/tree-photo-detail.png)](screenshots/tree-photo-detail.png) | [![照片流前方放大的猫咪照片](screenshots/photo-focus.png)](screenshots/photo-focus.png) |

## 页面入口

| 路径 | 用途 |
| --- | --- |
| `/` | 观看圣诞树和已发布相册 |
| `/upload` | 投稿并查看自己的照片状态 |
| `/admin` | 登录管理相册、审核投稿、设置额度和发布 |

## 本地运行

安装 Node.js 24 或更新版本，然后克隆仓库并安装依赖。

```sh
git clone https://github.com/Zjylele/hand-gesture-control-christmas-tree.git
cd hand-gesture-control-christmas-tree
npm ci
```

执行 `npm run dev`，然后打开 [http://localhost:5186/](http://localhost:5186/)。点击底部的「圣诞树」和「照片流」可切换场景。要体验手势，点击「启用摄像头」并授权。摄像头画面在浏览器内处理。摄像头功能需要使用 `localhost` 或 HTTPS 访问，MediaPipe 的运行库和模型需从 jsDelivr 和 Google Cloud Storage 加载。

### 试用共享相册

保持 `npm run dev` 运行。如目录尚不存在，先创建 `album-data/`，再在其中创建 `admin.env`。将下方示例值换成至少 12 个字符的密码。SQLite 数据库也保存在该目录中，整个目录已由 Git 忽略。

```dotenv
ALBUM_ADMIN_PASSWORD=replace-with-your-own-password
```

在另一个终端进入项目目录，启动相册后端。

```sh
npm run album
```

Vite 会将 `5186` 端口上的 `/api/album` 请求转发到 `5187` 端口的相册后端。新相册默认为空。在 `/upload` 投稿一张测试照片，用配置的密码登录 `/admin`，勾选「纳入下次发布」并点击「发布相册」。重新打开首页即可看到照片。发布后，所选照片对网站访客可见。

### 试用愿望墙

共享愿望使用同一个 Node.js 服务。在首页发布匿名或署名愿望后，用另一个浏览器打开「愿望墙」即可看到记录。新愿望会立刻出现在发送者页面左下角的聊天弹幕，随后和其他公开愿望一起随机轮播。桌面最多展示 8 条，可以在页面上切换弹幕开关。登录 `/admin` 后进入「愿望管理」，可隐藏、恢复显示或永久删除愿望。愿望墙和弹幕约每 5 秒同步一次。

运行 `node --test server/wishes.test.mjs` 可验证愿望接口、SQLite 持久化和管理员权限。测试使用独立的临时数据库。

## 部署到 Ubuntu

1. 执行 `npm ci` 和 `npm run build`，通过 Nginx 提供 `dist/` 中的静态文件。让 `/admin`、`/upload` 等前端路由回退到 `index.html`。
2. 用独立的服务账号通过 systemd 运行 `node server/album.mjs`。在受保护的环境文件中设置 `ALBUM_ADMIN_PASSWORD`，并让服务账号能够写入 `ALBUM_DATA_DIR` 指定的目录，例如 `/var/lib/christmas-tree`。
3. 将 `/api/album` 和 `/api/wishes` 反向代理至 `http://127.0.0.1:5187`，保留原始请求路径。在相册 API 的 `location` 中配置 `client_max_body_size 2m`，以容纳 Base64 编码后的图片上传请求。配置 HTTPS，以便浏览器请求摄像头权限和安全提交内容。
4. SQLite 数据目录与网页部署目录分开。备份时使用 SQLite 在线备份，或先停止相册服务再复制数据库。

升级已有部署时，增加下面的 Nginx 路由，执行 `sudo nginx -t` 并重新加载 Nginx。重启现有 Node.js 服务后，它会在现有的 SQLite 数据库中创建愿望表。访问站点的 `/api/wishes` 应返回包含 `items` 的 JSON。

```nginx
location /api/wishes {
    proxy_pass http://127.0.0.1:5187;
}
```

共享相册和愿望需要运行 Node.js 后端。GitHub Pages 可以托管前端静态文件。

## 致谢与许可证

原项目作者为 Harry Xu。本项目采用 [MIT License](LICENSE)。
