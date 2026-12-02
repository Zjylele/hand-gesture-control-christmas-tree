import React, { Suspense, useEffect } from "react";
import Scene from "./components/Scene";
import UI from "./components/UI";

import AlbumManagement, { albumRequest, type AlbumSettings } from "./components/AlbumManagement";
import { useStore } from "./store";

function LandscapePrompt() {
  const [dismissed, setDismissed] = React.useState(false);
  const [message, setMessage] = React.useState("请将手机横过来，获得更宽的照片展示空间。");
  const orientation = screen.orientation as (ScreenOrientation & {
    lock?: (value: "landscape") => Promise<void>;
  }) | undefined;
  const canSwitch = Boolean(orientation?.lock && document.fullscreenEnabled);

  async function switchToLandscape() {
    const alreadyFullscreen = Boolean(document.fullscreenElement);
    try {
      if (!alreadyFullscreen) await document.documentElement.requestFullscreen();
      await orientation?.lock?.("landscape");
    } catch {
      if (!alreadyFullscreen && document.fullscreenElement) await document.exitFullscreen().catch(() => {});
      setMessage("请关闭系统方向锁定，再将手机横过来。");
    }
  }

  if (dismissed) return null;
  return (
    <div className="fixed inset-0 z-40 hidden items-center justify-center bg-black/75 p-5 text-center text-white portrait:flex">
      <section className="max-w-sm rounded-xl border border-amber-200/30 bg-black/90 p-6">
        <h2 className="text-lg font-semibold text-amber-100">横屏观看</h2>
        <p className="mt-3 text-sm text-white/85" role="status">{message}</p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          {canSwitch && <button type="button" className="rounded bg-amber-100 px-4 py-2 text-black"
            onClick={() => void switchToLandscape()}>切换横屏</button>}
          <button type="button" className="rounded border border-white/35 px-4 py-2"
            onClick={() => setDismissed(true)}>继续竖屏</button>
        </div>
      </section>
    </div>
  );
}

const App: React.FC = () => {
  const [touchDevice, setTouchDevice] = React.useState(() => window.matchMedia("(pointer: coarse)").matches);
  const path = window.location.pathname.replace(/\/$/, "");
  const managing = path === "/admin" || path === "/upload";

  useEffect(() => {
    const media = window.matchMedia("(pointer: coarse)");
    const update = () => setTouchDevice(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    if (managing) return;
    let active = true;
    albumRequest<{ photos: { url: string }[]; settings: AlbumSettings }>()
      .then(({ photos, settings }) => {
        if (!active) return;
        useStore.setState({
          photoSpeed: settings.photoSpeed,
          photoSize: settings.photoSize,
          publishedPhotoUrls: photos.map((photo) => photo.url),
        });
        if (settings.photoFlow) useStore.getState().setMorphProgress(0);
      })
      .catch(() => {});
    return () => { active = false; };
  }, [managing]);

  if (managing) return <AlbumManagement adminPage={path === "/admin"} />;

  return (
    <div className="relative w-full h-full bg-black">
      <UI touchDevice={touchDevice} />
      {touchDevice && <LandscapePrompt />}
      <Suspense
        fallback={
          <div className="absolute inset-0 flex items-center justify-center text-white/50 tracking-widest text-xs uppercase">
            场景加载中…
          </div>
        }
      >
        <Scene touchDevice={touchDevice} />
      </Suspense>
    </div>
  );
};

export default App;
