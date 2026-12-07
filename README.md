# Hand Gesture Control Christmas Tree

English · [简体中文](README.zh-CN.md)

An interactive 3D Christmas tree and shared photo album. Open your palm to unfold the tree into a stream of photos, point at a card to enlarge it, or submit a photo for the album owner to review. The scene also works with mouse and touch controls.

This project extends [SUertee/3d-interactive-christmas-tree](https://github.com/SUertee/3d-interactive-christmas-tree) by Harry Xu. It builds on the original particle tree, camera gestures, first-person ride, and wish effects.

![The Christmas tree homepage with photos hanging among the ornaments](screenshots/tree-overview.png)

## Features

- **Photo flow.** The tree automatically enters photo flow at about 75% expansion. Each round shuffles the photos, and up to three cards spiral counterclockwise toward the center at a time. The remaining cards orbit in the background. Tree positions are redistributed when the tree gathers again.
- **Photo controls.** Left-click or tap a photo to enlarge it. In photo flow, pointing at the same card with one extended index finger for about 0.35 seconds also enlarges it. Full-size display images load on demand.
- **Camera and touch controls.** An open palm expands the tree and a fist gathers it. A V sign locks the tree shape and an OK sign unlocks it. Move an open palm to steer the photo flow, or pinch with the remaining fingers bent to close a focused photo. The homepage includes an illustrated [gesture guide](public/gesture-guide.png). On phones, swipe up to expand or down to gather. Landscape mode uses a compact layout and a collapsible wish form.
- **Shared album and moderation.** Visitors submit photos without an invitation code. Submissions appear in the pending list until an administrator publishes them. The admin page supports previews, selection, ordering, removal, and refreshing submissions without signing in again. Flow speed, card size, and the initial view can be saved as a draft and published.
- **Persistent storage and quotas.** SQLite stores photo variants, album settings, and submission ownership on the server. The administrator can change the album-wide and per-visitor limits, which default to 120 and five photos. Pending and published photos both count. Guest limits are tied to browser storage, so another browser or a cleared site profile is treated as a new visitor.
- **Photo processing.** Each source photo can be up to 20 MB. The browser generates a thumbnail and a display image with long edges of up to 480 px and 1600 px, respectively. It uses WebP or falls back to JPEG, reducing quality or dimensions as needed to fit the combined 920 KB limit. The server stores the processed copies.

## Screenshots

| Photos on the tree | Enlarged photo in the photo flow |
| --- | --- |
| [![Close-up of photo cards among lights and ornaments](screenshots/tree-photo-detail.png)](screenshots/tree-photo-detail.png) | [![An enlarged cat photo in front of the photo flow](screenshots/photo-focus.png)](screenshots/photo-focus.png) |

## Pages

| Route | Purpose |
| --- | --- |
| `/` | Watch the tree and browse the published album |
| `/upload` | Submit photos and check their publication status |
| `/admin` | Sign in, review submissions, set quotas, and publish |

## Run locally

Install Node.js 24 or later. Clone the repository and install its dependencies.

```sh
git clone https://github.com/Zjylele/hand-gesture-control-christmas-tree.git
cd hand-gesture-control-christmas-tree
npm ci
```

To try the tree and its controls, run `npm run dev` and open [http://localhost:5186/](http://localhost:5186/). Use the **Christmas Tree** (`圣诞树`) and **Photo Flow** (`照片流`) buttons to switch scenes. For hand tracking, choose **Enable Camera** (`启用摄像头`) and grant browser permission. Camera frames are processed in the browser. The camera works on `localhost` or HTTPS, and MediaPipe loads its runtime and model from jsDelivr and Google Cloud Storage.

### Try the shared album

Keep `npm run dev` running. Create the `album-data/` directory if needed, then create `album-data/admin.env` with the following setting. Replace the example with a password of at least 12 characters. Git ignores this directory, which also holds the local SQLite database.

```dotenv
ALBUM_ADMIN_PASSWORD=replace-with-your-own-password
```

Run the album backend in a second terminal from the project directory.

```sh
npm run album
```

Vite forwards `/api/album` requests from port `5186` to the backend on port `5187`. A fresh album starts empty. Submit a test photo at `/upload`, then sign in at `/admin` with the configured password. Check **Include in next publication** (`纳入下次发布`), click **Publish album** (`发布相册`), and reload `/` to see the photo on the tree. Publishing makes the selected photos visible to site visitors.

### Try the wish wall

The same Node.js service stores shared wishes. Submit a wish on the homepage, then open the wish wall in another browser to see it. Each new wish appears immediately in the sender's live chat at the bottom left, then joins the randomized rotation of all public wishes. Desktop shows up to eight messages, and visitors can turn the chat off on the page. Sign in at `/admin` and open wish management to hide, restore, or permanently delete a wish. The public wall and chat refresh about every five seconds.

Run `node --test server/wishes.test.mjs` to verify the API, SQLite persistence, and administrator permissions against an isolated temporary database.

## Deploy on Ubuntu

1. Run `npm ci` and `npm run build`. Serve `dist/` through Nginx. Configure fallback to `index.html` for routes such as `/admin` and `/upload`.
2. Run `node server/album.mjs` under systemd using a dedicated service account. Set `ALBUM_ADMIN_PASSWORD` in a protected environment file and give the service account write access to the directory specified by `ALBUM_DATA_DIR`, such as `/var/lib/christmas-tree`.
3. Proxy `/api/album` and `/api/wishes` to `http://127.0.0.1:5187`, preserving the request paths. Set `client_max_body_size 2m` in the album API location for Base64-encoded photo uploads. Enable HTTPS so browsers can request camera access and visitors can submit content securely.
4. Keep the SQLite data directory separate from application releases. Use SQLite's online backup mechanism, or stop the album service before copying its database.

For an existing deployment, add the Nginx location below, run `sudo nginx -t`, and reload Nginx. Restart the existing Node.js service to create the wish tables in the existing SQLite database. Verify that the site's `/api/wishes` returns JSON with an `items` array.

```nginx
location /api/wishes {
    proxy_pass http://127.0.0.1:5187;
}
```

The shared album and wishes require the Node.js backend. GitHub Pages can host the static frontend.

## Credits and license

Original project by Harry Xu. Distributed under the [MIT License](LICENSE).
