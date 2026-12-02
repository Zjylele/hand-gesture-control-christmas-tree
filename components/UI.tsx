import React, { useRef, useState } from "react";
import { useStore } from "../store";
import { TreeMorphState } from "../types";
import GestureController from "./GestureController";
import { saveWish } from "../utils/wishes";
import { STATIC_PHOTO_FILES } from "../constants";

const UI: React.FC<{ touchDevice: boolean }> = ({ touchDevice }) => {
  const {
    isCameraEnabled,
    setCameraEnabled,
    triggerWish,
    isFlyingWish,
    morphProgress,
    treeState,
    photoFlow,
    photoSpeed,
    photoSize,
    gestureSensitivity,
    economyGraphics,
    showStats,
    renderStats,
    focusedPhoto,
    focusPhoto,
    isHandDetected,
    treeMorphLocked,
    startRide,
    exitRide,
  } = useStore((state) => state);

  const guideRef = useRef<HTMLDialogElement>(null);
  const [guideOpened, setGuideOpened] = useState(false);
  const [wishOpen, setWishOpen] = useState(false);
  const [wishText, setWishText] = useState("");
  const isStaticPhotoMode = STATIC_PHOTO_FILES.length > 0;
  const copy = {
    title: "MERRY CHRISTMAS",
    subtitleLine1: "启用摄像头，张开手掌进入照片流",
    subtitleLine2: "移动手掌改变流向，食指指向照片可放大",
    enableCamera: "启用摄像头",
    staticPhotos: "静态照片",
    startJourney: "开始旅程",
    exitRide: "退出旅程",
    wishPlaceholder: "许个愿望…",
    send: "发送",
  };

  const handleSendWish = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedWish = wishText.trim();
    if (!trimmedWish || isFlyingWish) return;

    triggerWish();
    setWishText("");
    setWishOpen(false);
    void saveWish(trimmedWish);
  };

  const selectScene = (flow: boolean) => {
    const state = useStore.getState();
    if (state.treeMorphLocked) return;
    if (flow) state.setMorphProgress(0);
    else state.assembleTree();
  };

  // Show Ride button when tree is mostly formed (> 0.8)
  const isTreeReady = morphProgress > 0.8;

  // Check if we are in any ride-related state to hide general UI
  const isRideMode =
    treeState === TreeMorphState.RIDE ||
    treeState === TreeMorphState.RIDE_PREPARE ||
    treeState === TreeMorphState.RIDE_RIBBON ||
    treeState === TreeMorphState.RIDE_FIREWORK;

  return (
    <>
      <GestureController />
      <dialog
        ref={guideRef}
        aria-labelledby="gesture-guide-title"
        className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-5xl overflow-auto rounded-xl border border-amber-200/30 bg-[#21110b] p-0 text-amber-50 backdrop:bg-black/80"
        onClick={(event) => {
          if (event.target === event.currentTarget) event.currentTarget.close();
        }}
      >
        <div className="p-3 sm:p-5">
          <header className="mb-3 flex items-center justify-between gap-4">
            <h2 id="gesture-guide-title" className="text-base font-semibold">手势指南</h2>
            <form method="dialog">
              <button autoFocus className="rounded border border-amber-200/30 px-3 py-1.5 text-sm hover:bg-white/10">关闭</button>
            </form>
          </header>
          {guideOpened && <img
            src={import.meta.env.BASE_URL + "gesture-guide.png"}
            width={1536}
            height={1024}
            className="h-auto w-full rounded-md"
            alt="张掌展开圣诞树，握拳收拢。剪刀手锁定树形，OK 手势解锁。移动手掌改变照片流向。单独伸出食指，指向约 0.35 秒放大照片。拇指与食指捏合、其余手指弯曲，关闭放大照片。"
          />}
        </div>
      </dialog>
      {!isRideMode && (
        <div className="fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-40 flex flex-wrap items-center gap-1 text-xs text-white sm:inset-x-5 sm:bottom-5 sm:gap-2 sm:text-sm">
          <button type="button" className="rounded bg-black/70 px-3 py-2"
            disabled={treeMorphLocked} aria-pressed={!photoFlow} onClick={() => selectScene(false)}>
            圣诞树
          </button>
          <button type="button" className="rounded bg-black/70 px-3 py-2"
            disabled={treeMorphLocked} aria-pressed={photoFlow} onClick={() => selectScene(true)}>
            照片流
          </button>
          <button type="button" aria-haspopup="dialog" className="rounded bg-black/70 px-3 py-2"
            onClick={() => {
              setGuideOpened(true);
              guideRef.current?.showModal();
            }}>
            手势指南
          </button>
          <details className="relative rounded bg-black/70 px-3 py-2">
            <summary className="cursor-pointer">设置</summary>
            <div className="absolute bottom-full left-0 mb-2 grid w-52 gap-3 rounded bg-black/90 p-3">
              {([
                ["photoSpeed", "照片速度", photoSpeed],
                ["photoSize", "照片大小", photoSize],
                ["gestureSensitivity", "手势灵敏度", gestureSensitivity],
              ] as const).map(([key, label, value]) => (
                <label key={key} className="grid gap-1">{label}
                  <input type="range" min={0.5} max={2} step={0.1} value={value}
                    onChange={(event) => useStore.setState({ [key]: Number(event.target.value) })} />
                </label>
              ))}
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={economyGraphics}
                  onChange={(event) => useStore.setState({ economyGraphics: event.target.checked })} />
                低负载画质
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={showStats}
                  onChange={(event) => useStore.setState({ showStats: event.target.checked, renderStats: null })} />
                渲染统计
              </label>
            </div>
          </details>
          {showStats && renderStats && <output className="scene-stats rounded bg-black/70 px-3 py-2">
            每秒 {renderStats.fps} 帧 · {renderStats.textures} 张纹理
          </output>}
          {isTreeReady && <button type="button" aria-expanded={wishOpen} aria-controls="scene-wish-form"
            className="scene-wish-toggle rounded bg-black/70 px-2 py-2"
            onClick={() => setWishOpen((open) => !open)}>
            {wishOpen ? "收起许愿" : "许愿"}
          </button>}
          <a href="/upload" className="ml-auto whitespace-nowrap rounded bg-black/70 px-2 py-2 sm:px-3">投稿照片</a>
          {focusedPhoto && (
            <button type="button" className="rounded bg-black/70 px-3 py-2" onClick={() => focusPhoto(null)}>
              退出聚焦
            </button>
          )}
          {treeMorphLocked && <span role="status" className="rounded bg-black/70 px-3 py-2">树形已锁定 · 比 OK 解锁</span>}
          {isCameraEnabled && <span role="status" className="rounded bg-black/70 px-3 py-2">
            {isHandDetected ? ("已识别手部") : ("等待手部")}
          </span>}
        </div>
      )}

      {/* Main UI Layer */}
      <div className="scene-overlay absolute inset-0 pointer-events-none p-4 sm:p-6 md:p-10 z-10 flex flex-col justify-between">
        {/* TOP SECTION: Header (Left) + Controls (Right) */}
        <div className="flex justify-between items-start w-full">
          {/* Header (Top Left) */}
          <div
            className={`scene-heading flex flex-col items-start gap-4 transition-opacity duration-1000 ${
              isRideMode ? "opacity-0" : "opacity-100"
            }`}
          >
            <div className="space-y-2">
              <h1
                className="scene-title text-lg sm:text-2xl md:text-4xl font-bold tracking-[0.15em]"
                style={{
                  fontFamily: "serif",
                  background:
                    "linear-gradient(90deg, #ffffff 0%, #ffd700 50%, #ffffff 100%)",
                  WebkitBackgroundClip: "text",
                  WebkitTextFillColor: "transparent",
                  filter: "drop-shadow(0 0 15px rgba(255, 215, 0, 0.3))",
                }}
              >
                {copy.title}
              </h1>
              <p className="scene-instructions text-white text-[10px] md:text-xs font-light tracking-widest opacity-90 max-w-sm leading-relaxed">
                {touchDevice ? "上滑展开 · 下滑收拢 · 点按照片放大" : <>{copy.subtitleLine1} <br />{copy.subtitleLine2}</>}
              </p>
            </div>

            {/* Camera Toggle */}
            <div className="pointer-events-auto mt-1">
              <button
                onClick={() => setCameraEnabled(!isCameraEnabled)}
                className="flex items-center gap-3 group transition-all duration-300"
              >
                <div
                  className={`
                        w-8 h-4 rounded-full border border-[#ffd700] flex items-center p-0.5 transition-all duration-500
                        ${
                          isCameraEnabled
                            ? "bg-[#ffd700]/10 shadow-[0_0_10px_rgba(255,215,0,0.2)]"
                            : "bg-transparent"
                        }
                    `}
                >
                  <div
                    className={`
                            w-2.5 h-2.5 rounded-full bg-[#ffd700] shadow-sm transition-transform duration-300
                            ${
                              isCameraEnabled
                                ? "translate-x-3.5 shadow-[0_0_10px_#ffd700]"
                                : "translate-x-0"
                            }
                        `}
                  />
                </div>
                <span className="text-[#ffd700] text-[9px] font-bold tracking-[0.25em] uppercase group-hover:text-white transition-colors">
                  {copy.enableCamera}
                </span>
              </button>
            </div>
          </div>

          {/* Top Right Controls (Start/Exit Ride) */}
          <div className="pointer-events-auto flex flex-col items-end gap-2">
            <a
              href="/admin"
              className="shrink-0 whitespace-nowrap rounded-full border border-white/20 bg-black/40 px-3 py-1.5 text-xs text-white/80 backdrop-blur-md transition-colors hover:bg-white/10 hover:text-white"
            >
              管理员入口
            </a>
            {isStaticPhotoMode && (
              <div className="flex items-center gap-2 px-4 py-2 rounded-full border border-white/10 bg-black/30 backdrop-blur-md">
                <span className="text-white/60 text-[9px] tracking-[0.2em] font-bold uppercase">
                  {copy.staticPhotos}
                </span>
                <div className="text-white/40 text-[9px] tracking-[0.2em] font-bold uppercase">
                  {STATIC_PHOTO_FILES.length}
                </div>
              </div>
            )}
            {/* Start Ride Button */}
            {isTreeReady && !isRideMode && (
              <button
                onClick={startRide}
                className="group flex items-center gap-2 px-4 py-2 rounded-full border border-[#ffd700]/30 bg-black/40 backdrop-blur-md hover:bg-[#ffd700]/10 transition-all duration-300 hover:border-[#ffd700]"
              >
                <span className="text-[#ffd700] text-[9px] tracking-[0.2em] font-bold uppercase">
                  {copy.startJourney}
                </span>
                <div className="w-1.5 h-1.5 rounded-full bg-[#ffd700] shadow-[0_0_6px_#ffd700] group-hover:scale-125 transition-transform duration-300" />
              </button>
            )}

            {/* Exit Ride Button */}
            {isRideMode && (
              <button
                onClick={exitRide}
                className="group flex items-center gap-2 px-4 py-2 rounded-full border border-white/20 bg-black/40 backdrop-blur-md hover:bg-white/10 transition-all duration-300"
              >
                <span className="text-white/80 text-[9px] tracking-[0.2em] font-bold uppercase group-hover:text-white">
                  {copy.exitRide}
                </span>
                <div className="w-1.5 h-1.5 rounded-full bg-white/50 group-hover:bg-white transition-colors duration-300" />
              </button>
            )}
          </div>
        </div>

        {/* BOTTOM UI: Wish Input (Centered) */}
        <div id="scene-wish-form"
          className={`scene-wish relative mb-16 flex w-full items-end justify-center sm:mb-0 ${wishOpen ? "scene-wish-open" : ""}`}>
          <div
            className={`transition-all duration-1000 transform ${
              isTreeReady && !isRideMode
                ? "opacity-100 translate-y-0"
                : "opacity-0 translate-y-10 pointer-events-none"
            }`}
          >
            <form
              onSubmit={handleSendWish}
              className="flex items-center rounded-full px-6 py-3 border backdrop-blur-md pointer-events-auto group animate-breathe-glow"
            >
              <div className="absolute inset-0 rounded-full bg-gradient-to-r from-[#ffd700]/5 via-white/10 to-[#ffd700]/5 opacity-50 pointer-events-none" />

              <input
                type="text"
                aria-label="愿望"
                value={wishText}
                onChange={(e) => setWishText(e.target.value)}
                placeholder={copy.wishPlaceholder}
                maxLength={200}
                style={{ fontFamily: "'Space Mono', monospace" }}
                className="relative z-10 w-48 bg-transparent border-none outline-none text-white text-xs placeholder:text-white/40 tracking-wider"
              />

              <button
                type="submit"
                disabled={!wishText.trim() || isFlyingWish}
                style={{ fontFamily: "'Space Mono', monospace" }}
                className={`
                            relative z-10 ml-4 text-[10px] font-bold tracking-widest uppercase transition-all duration-300
                            ${
                              !wishText.trim() || isFlyingWish
                                ? "text-white/20 cursor-not-allowed"
                                : "text-white hover:text-[#ffd700] hover:scale-110 cursor-pointer shadow-black/0 drop-shadow-[0_0_8px_rgba(255,215,0,0.5)]"
                            }
                        `}
              >
                {isFlyingWish ? "..." : copy.send}
              </button>
            </form>
          </div>
        </div>

      </div>
    </>
  );
};

export default UI;
