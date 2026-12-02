import React, { useEffect, useRef, useState } from 'react';
import type { HandLandmarker, HandLandmarkerOptions } from '@mediapipe/tasks-vision';
import { useStore } from '../store';
import { photoGesture } from '../utils/photoGesture';

type Landmark = { x: number; y: number; z: number };

function fingerExtension(hand: Landmark[], base: number) {
  const distance = (a: Landmark, b: Landmark) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
  const length = distance(hand[base], hand[base + 1]) +
    distance(hand[base + 1], hand[base + 2]) + distance(hand[base + 2], hand[base + 3]);
  return length ? distance(hand[base], hand[base + 3]) / length : 0;
}

const GestureController: React.FC = () => {
  const aimRef = useRef<HTMLSpanElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  
  // Use atomic selectors
  const isCameraEnabled = useStore(state => state.isCameraEnabled);
  const setMorphProgress = useStore(state => state.setMorphProgress);
  const setGestureTarget = useStore(state => state.setGestureTarget);
  const setHandDetected = useStore(state => state.setHandDetected);
  
  const [isLoaded, setIsLoaded] = useState(false);
  // --- Stabilization Refs ---
  const lockPose = useRef<{ pose: "stop" | "ok" | null; since: number }>({ pose: null, since: 0 });
  const waitingForMorphPose = useRef(false);
  const pinched = useRef(false);
  const lastPinch = useRef(0);
  const lastPalm = useRef<{ x: number; y: number; time: number } | null>(null);
  const openCount = useRef(0);
  const closedCount = useRef(0);
  const stableIsOpen = useRef(true); 
  const prevWrist = useRef<{x: number, y: number, z: number} | null>(null);
  const currentMorphRef = useRef(0); 
  const prevHandDetected = useRef(false);

  useEffect(() => {
    if (!isCameraEnabled) return;

    const video = videoRef.current;
    if (!video) return;

    let cancelled = false;
    let requestId = 0;
    let timeoutId: number | undefined;
    let worker: Worker | undefined;
    let landmarker: HandLandmarker | undefined;
    let captureContext: CanvasRenderingContext2D | null = null;
    let pending = false;
    let lastVideoTime = -1;
    let lastInference = 0;
    const wasmUrl = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.3/wasm';
    const options: HandLandmarkerOptions = {
      baseOptions: {
        modelAssetPath: 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
      },
      runningMode: 'VIDEO',
      numHands: 1,
      minHandDetectionConfidence: 0.6,
      minTrackingConfidence: 0.6,
    };

    const disableCamera = (error: unknown) => {
      if (cancelled) return;
      console.error('Hand tracking failed', error);
      useStore.getState().setCameraEnabled(false);
    };

    const captureFrame = async () => {
      if (!captureContext) {
        try {
          return await createImageBitmap(video);
        } catch {
          // Some browsers cannot create a bitmap directly from the camera video.
          captureContext = document.createElement('canvas').getContext('2d');
          if (!captureContext) throw new Error('Cannot create a camera capture canvas');
        }
      }

      const canvas = captureContext.canvas;
      if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
      }
      captureContext.drawImage(video, 0, 0);
      return createImageBitmap(canvas);
    };

    const tick = (timestamp: number) => {
      requestId = requestAnimationFrame(tick);
      if (pending || video.readyState < 2 || video.currentTime === lastVideoTime ||
          timestamp - lastInference < 32) return;

      lastVideoTime = video.currentTime;
      lastInference = timestamp;
      const target = worker;
      if (!target && landmarker) {
        try {
          handleLandmarks(landmarker.detectForVideo(video, timestamp).landmarks[0], timestamp);
        } catch (error) {
          cancelAnimationFrame(requestId);
          disableCamera(error);
        }
        return;
      }
      if (!target) return;

      // Include bitmap creation in the single in-flight frame limit.
      pending = true;
      timeoutId = window.setTimeout(() => {
        if (!cancelled && worker === target) {
          void startMainThreadTracking(new Error('Hand tracking worker did not return a frame'));
        }
      }, 5000);
      captureFrame().then((frame) => {
        if (cancelled || worker !== target) {
          frame.close();
          return;
        }
        try {
          target.postMessage({ type: 'frame', frame, timestamp }, [frame]);
        } catch (error) {
          frame.close();
          void startMainThreadTracking(error);
        }
      }, (error) => {
        if (!cancelled && worker === target) void startMainThreadTracking(error);
      });
    };

    const stopWorker = () => {
      window.clearTimeout(timeoutId);
      worker?.terminate();
      worker = undefined;
      pending = false;
    };

    const start = () => {
      setIsLoaded(true);
      requestId = requestAnimationFrame(tick);
    };

    const startMainThreadTracking = async (reason: unknown) => {
      stopWorker();
      cancelAnimationFrame(requestId);
      handleLandmarks(undefined, performance.now());
      console.warn('Using main-thread hand tracking', reason);
      try {
        const { FilesetResolver, HandLandmarker } = await import('@mediapipe/tasks-vision');
        if (cancelled) return;
        const vision = await FilesetResolver.forVisionTasks(wasmUrl);
        if (cancelled) return;
        const tracker = await HandLandmarker.createFromOptions(vision, options);
        if (cancelled) {
          tracker.close();
          return;
        }
        landmarker = tracker;
        start();
      } catch (error) {
        disableCamera(error);
      }
    };

    const initialize = async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { width: 640, height: 480 },
        });
        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        video.srcObject = stream;
      } catch (error) {
        disableCamera(error);
        return;
      }

      try {
        if (typeof createImageBitmap !== 'function') throw new Error('ImageBitmap is unavailable');
        const target = new Worker(`${import.meta.env.BASE_URL}hand-landmarker.worker.js`);
        worker = target;
        const workerFailed = (reason: unknown) => {
          if (!cancelled && worker === target) void startMainThreadTracking(reason);
        };
        target.onerror = (event) => workerFailed(event.message);
        target.onmessageerror = workerFailed;
        target.onmessage = ({ data }: MessageEvent<
          { type: 'ready' } |
          { type: 'result'; hand?: Landmark[]; timestamp: number } |
          { type: 'error'; message: string }
        >) => {
          if (cancelled || worker !== target) return;
          window.clearTimeout(timeoutId);
          if (data.type === 'ready') {
            start();
          } else if (data.type === 'result') {
            pending = false;
            handleLandmarks(data.hand, data.timestamp);
          } else {
            workerFailed(data.message);
          }
        };
        target.postMessage({ type: 'init', wasmUrl, options });
        timeoutId = window.setTimeout(() => {
          workerFailed(new Error('Hand tracking worker did not initialize'));
        }, 30000);
      } catch (error) {
        void startMainThreadTracking(error);
      }
    };
    void initialize();

    return () => {
      cancelled = true;
      cancelAnimationFrame(requestId);
      stopWorker();
      (video.srcObject as MediaStream | null)?.getTracks().forEach((track) => track.stop());
      video.srcObject = null;
      landmarker?.close();
      photoGesture.active = false;
      photoGesture.pointing = false;
      prevHandDetected.current = false;
      lastPalm.current = null;
      prevWrist.current = null;
      pinched.current = false;
      lockPose.current.pose = null;
      setHandDetected(false);
      setGestureTarget(null, null);
      setIsLoaded(false);
    };
  }, [isCameraEnabled]);

  const handleLandmarks = (hand: Landmark[] | undefined, startTimeMs: number) => {
    let handProcessed = false;

    if (hand) {
        const wrist = hand[0];
        const indexMCP = hand[5];
        const tips = [8, 12, 16, 20];

        // Calculate Scale
        const palmScale = Math.sqrt(
            Math.pow(indexMCP.x - wrist.x, 2) +
            Math.pow(indexMCP.y - wrist.y, 2) +
            Math.pow(indexMCP.z - wrist.z, 2)
        );

        // Distance Cutoff
        if (palmScale >= 0.04) {
            const palm = { x: 0, y: 0, time: startTimeMs };
            for (const i of [0, 5, 9, 13, 17]) {
              palm.x += hand[i].x / 5;
              palm.y += hand[i].y / 5;
            }
            const previous = lastPalm.current;
            const dt = previous ? Math.max(0.016, (palm.time - previous.time) / 1000) : 1;
            const velocity = (delta: number) => {
              const rate = delta / dt * useStore.getState().gestureSensitivity;
              return Math.abs(rate) < 0.04 ? 0 : Math.max(-1, Math.min(1, rate));
            };
            photoGesture.vx = previous ? velocity(previous.x - palm.x) : 0;
            photoGesture.vy = previous ? velocity(previous.y - palm.y) : 0;
            photoGesture.x = 1 - 2 * hand[8].x;
            photoGesture.y = 1 - 2 * hand[8].y;
            photoGesture.active = true;
            if (aimRef.current) {
              aimRef.current.style.left = `${(1 - hand[8].x) * 100}%`;
              aimRef.current.style.top = `${hand[8].y * 100}%`;
            }
            lastPalm.current = palm;
            handProcessed = true;

            if (!prevHandDetected.current) {
              setHandDetected(true);
              prevHandDetected.current = true;

              // SYNC STATE ON RE-ENTRY
              // Get current global state to avoid jumps
              const currentGlobalMorph = useStore.getState().morphProgress;
              currentMorphRef.current = currentGlobalMorph;

              // Bias stabilization counters to match current state
              // so it doesn't try to "tween" from the wrong assumption.
              if (currentGlobalMorph > 0.5) {
                  stableIsOpen.current = false; // Closed
                  closedCount.current = 10;
                  openCount.current = 0;
              } else {
                  stableIsOpen.current = true; // Open
                  openCount.current = 10;
                  closedCount.current = 0;
              }
            }

            const pinchDistance = Math.hypot(hand[4].x - hand[8].x, hand[4].y - hand[8].y) / palmScale;
            const [index, middle, ring, pinky] = [5, 9, 13, 17].map((base) => fingerExtension(hand, base));
            photoGesture.pointing = pinchDistance > 0.48 && index > 0.88 &&
              middle < 0.8 && ring < 0.8 && pinky < 0.8;
            if (aimRef.current) {
              aimRef.current.style.display = photoGesture.pointing && useStore.getState().photoFlow
                ? "block" : "none";
            }
            const isStop = pinchDistance > 0.48 && index > 0.88 && middle > 0.88 && ring < 0.78 && pinky < 0.78;
            const isOk = pinchDistance < 0.28 && middle > 0.84 && ring > 0.84 && pinky > 0.84;
            const pose = isStop ? "stop" : isOk ? "ok" : null;
            if (pose !== lockPose.current.pose) lockPose.current = { pose, since: startTimeMs };
            const state = useStore.getState();
            if (pose && startTimeMs - lockPose.current.since >= 250) {
              const locked = pose === "stop";
              if (state.treeMorphLocked !== locked) state.setTreeMorphLocked(locked);
            }
            if (pose || photoGesture.pointing) {
              openCount.current = 0;
              closedCount.current = 0;
              waitingForMorphPose.current = true;
            }
            if (isOk) {
              // Hold the pinch latch until the fingertips separate so OK cannot select a photo.
              pinched.current = true;
            } else if (pinchDistance < 0.28 && !pinched.current) {
              pinched.current = true;
              if (startTimeMs - lastPinch.current > 350) {
                photoGesture.confirm++;
                lastPinch.current = startTimeMs;
              }
            } else if (pinchDistance > 0.48) {
              pinched.current = false;
            }

            if (pose || photoGesture.pointing || useStore.getState().treeMorphLocked) {
              prevWrist.current = { ...wrist };
              return;
            }

            // --- Open/Closed Logic (Morph) ---
            let avgTipDist = 0;
            tips.forEach(idx => {
                const tip = hand[idx];
                const d = Math.sqrt(
                    Math.pow(tip.x - wrist.x, 2) +
                    Math.pow(tip.y - wrist.y, 2) +
                    Math.pow(tip.z - wrist.z, 2)
                );
                avgTipDist += d;
            });
            avgTipDist /= tips.length;
            const opennessRatio = avgTipDist / (palmScale || 0.01);
            const rawIsOpen = opennessRatio > 1.6;

            // Motion Gating
            let speed = 0;
            if (prevWrist.current) {
                const dx = wrist.x - prevWrist.current.x;
                const dy = wrist.y - prevWrist.current.y;
                const dz = wrist.z - prevWrist.current.z;
                speed = Math.sqrt(dx*dx + dy*dy + dz*dz);
            }

            if (speed < 0.08 && !pinched.current && (rawIsOpen || opennessRatio < 1.35)) {
                if (rawIsOpen) {
                    openCount.current++;
                    closedCount.current = 0;
                } else {
                    closedCount.current++;
                    openCount.current = 0;
                }
                if (openCount.current >= 8 || closedCount.current >= 6) {
                  stableIsOpen.current = openCount.current >= 8;
                  waitingForMorphPose.current = false;
                }
            }

            if (state.focusedPhoto || pinched.current || waitingForMorphPose.current) {
              prevWrist.current = { ...wrist };
              return;
            }
            const targetMorph = stableIsOpen.current ? 0 : 1;
            currentMorphRef.current = state.morphProgress;
            currentMorphRef.current += (targetMorph - currentMorphRef.current) * 0.08;
            setMorphProgress(currentMorphRef.current);


            // --- RELATIVE DELTA LOGIC ---
            // Instead of mapping Hand X directly to Angle X (which causes snaps),
            // We add the *change* in Hand X to the current Angle.

            if (prevWrist.current && !stableIsOpen.current) {
                const dx = wrist.x - prevWrist.current.x;
                const dy = wrist.y - prevWrist.current.y;

                // Sensitivity: How fast it spins per hand movement
                const sensX = 2.5;
                const sensY = 2.5;

                // Read current value from Store (which is kept synced with Camera by CameraRig)
                const storeState = useStore.getState();
                const curX = storeState.gestureTargetX || 0;
                const curY = storeState.gestureTargetY || 0;

                // Subtract dx to rotate "with" the hand drag
                const nextX = curX - (dx * sensX);

                // Add dy for tilt (Up is negative in screen space usually, check directions)
                let nextY = curY + (dy * sensY);

                // Soft Clamp Pitch to avoid flipping but allow full range
                nextY = Math.max(-1, Math.min(1, nextY));

                setGestureTarget(nextX, nextY);
            }

            prevWrist.current = { ...wrist };
        }
    }

    if (!handProcessed) {
        // Hand Lost logic
        if (prevHandDetected.current) {
          setHandDetected(false);
          prevHandDetected.current = false;
        }
        // Reset velocity tracking so we don't jump when hand returns
        prevWrist.current = null;
        lastPalm.current = null;
        pinched.current = false;
        lockPose.current.pose = null;
        photoGesture.active = false;
        photoGesture.pointing = false;
        if (aimRef.current) aimRef.current.style.display = "none";
    }
  };

  return (
    <>
    {isCameraEnabled && (
      <span ref={aimRef} aria-hidden="true" className="gesture-aim" style={{ display: "none" }}>
        <svg className="gesture-aim-arrow" width="28" height="34" viewBox="0 0 28 34" aria-hidden="true">
          <path
            d="M1.6 1.4 L1.6 22 L8.2 16.6 L13 27.4 L17.4 25.2 L12.6 14.4 L20.4 13.6 Z"
            fill="currentColor"
            stroke="#241e2c"
            strokeWidth="1.35"
            strokeLinejoin="round"
          />
        </svg>
      </span>
    )}
    <div 
        id="webcam-container" 
        style={{ display: isCameraEnabled && isLoaded ? 'block' : 'none' }}
    >
        <video ref={videoRef} autoPlay playsInline muted />
    </div>
    </>
  );
};

export default GestureController;
