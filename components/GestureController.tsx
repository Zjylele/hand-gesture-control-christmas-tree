import React, { useEffect, useRef, useState } from 'react';
import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';
import { useStore } from '../store';
import { photoGesture } from '../utils/photoGesture';
import { TreeMorphState } from '../types';

const GestureController: React.FC = () => {
  const aimRef = useRef<HTMLSpanElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  
  // Use atomic selectors
  const isCameraEnabled = useStore(state => state.isCameraEnabled);
  const setMorphProgress = useStore(state => state.setMorphProgress);
  const setGestureTarget = useStore(state => state.setGestureTarget);
  const setTreeState = useStore(state => state.setTreeState);
  const setHandDetected = useStore(state => state.setHandDetected);
  
  const [isLoaded, setIsLoaded] = useState(false);
  const requestRef = useRef<number>(0);
  const landmarkerRef = useRef<HandLandmarker | null>(null);

  // --- Stabilization Refs ---
  const pinched = useRef(false);
  const lastPinch = useRef(0);
  const lastVideoTime = useRef(-1);
  const lastInference = useRef(0);
  const lastPalm = useRef<{ x: number; y: number; time: number } | null>(null);
  const openCount = useRef(0);
  const closedCount = useRef(0);
  const stableIsOpen = useRef(true); 
  const prevWrist = useRef<{x: number, y: number, z: number} | null>(null);
  const currentMorphRef = useRef(0); 
  const prevHandDetected = useRef(false);

  // Initialize MediaPipe
  useEffect(() => {
    if (!isCameraEnabled) return;

    let cancelled = false;
    const video = videoRef.current;
    if (!video) return;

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
        const vision = await FilesetResolver.forVisionTasks(
          "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.3/wasm",
        );
        if (cancelled) return;
        const landmarker = await HandLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task",
          },
          runningMode: "VIDEO",
          numHands: 1,
          minHandDetectionConfidence: 0.6,
          minTrackingConfidence: 0.6,
        });
        if (cancelled) {
          landmarker.close();
          return;
        }
        landmarkerRef.current = landmarker;
        setIsLoaded(true);
        requestRef.current = requestAnimationFrame(predictWebcam);
      } catch (error) {
        if (!cancelled) {
          console.error("Camera initialization failed", error);
          useStore.getState().setCameraEnabled(false);
        }
      }
    };
    void initialize();

    return () => {
      cancelled = true;
      cancelAnimationFrame(requestRef.current);
      (video.srcObject as MediaStream | null)?.getTracks().forEach((track) => track.stop());
      video.srcObject = null;
      landmarkerRef.current?.close();
      landmarkerRef.current = null;
      photoGesture.active = false;
      prevHandDetected.current = false;
      lastPalm.current = null;
      lastVideoTime.current = -1;
      pinched.current = false;
      setHandDetected(false);
      setGestureTarget(null, null);
      setIsLoaded(false);
    };
  }, [isCameraEnabled]);

  const predictWebcam = () => {
    if (!landmarkerRef.current || !videoRef.current) return;

    const startTimeMs = performance.now();
    
    // Detect only if video is playing
    const video = videoRef.current;
    if (video.readyState >= 2 && video.currentTime !== lastVideoTime.current &&
        startTimeMs - lastInference.current >= 32) {
        lastVideoTime.current = video.currentTime;
        lastInference.current = startTimeMs;
        const results = landmarkerRef.current.detectForVideo(videoRef.current, startTimeMs);
        
        let handProcessed = false;

        if (results.landmarks && results.landmarks.length > 0) {
            // Use the first hand detected
            const hand = results.landmarks[0];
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
                  aimRef.current.style.display = useStore.getState().photoFlow ? "block" : "none";
                  aimRef.current.style.left = `${(1 - hand[8].x) * 100}%`;
                  aimRef.current.style.top = `${hand[8].y * 100}%`;
                }
                lastPalm.current = palm;
                const pinchDistance = Math.hypot(hand[4].x - hand[8].x, hand[4].y - hand[8].y) / palmScale;
                if (pinchDistance < 0.28 && !pinched.current) {
                  pinched.current = true;
                  if (startTimeMs - lastPinch.current > 350) {
                    photoGesture.confirm++;
                    lastPinch.current = startTimeMs;
                  }
                } else if (pinchDistance > 0.48) {
                  pinched.current = false;
                }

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
                    if (openCount.current >= 8) stableIsOpen.current = true;
                    else if (closedCount.current >= 6) stableIsOpen.current = false;
                }

                const state = useStore.getState();
                if (state.focusedPhoto || pinched.current) {
                  prevWrist.current = { ...wrist };
                  requestRef.current = requestAnimationFrame(predictWebcam);
                  return;
                }
                const targetMorph = stableIsOpen.current ? 0 : 1;
                if (state.photoFlow !== stableIsOpen.current) {
                  state.setPhotoFlow(stableIsOpen.current);
                  state.setGestureTarget(null, null);
                }
                currentMorphRef.current = state.morphProgress;
                currentMorphRef.current += (targetMorph - currentMorphRef.current) * 0.08;
                setMorphProgress(currentMorphRef.current);
                setTreeState(currentMorphRef.current > 0.5 ? TreeMorphState.TREE_SHAPE : TreeMorphState.SCATTERED);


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
            photoGesture.active = false;
            if (aimRef.current) aimRef.current.style.display = "none";
        }
    }

    requestRef.current = requestAnimationFrame(predictWebcam);
  };

  return (
    <>
    {isCameraEnabled && <span ref={aimRef} aria-hidden="true"
      className="pointer-events-none fixed z-30 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-amber-300"
      style={{ display: "none" }} />}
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