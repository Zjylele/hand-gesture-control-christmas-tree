let landmarker;

onmessage = async ({ data }) => {
  if (data.type === 'init') {
    try {
      // MediaPipe 0.10.3 loads its Wasm runtime with importScripts.
      const { FilesetResolver, HandLandmarker } = await import(
        'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.3/vision_bundle.mjs'
      );
      const vision = await FilesetResolver.forVisionTasks(data.wasmUrl);
      landmarker = await HandLandmarker.createFromOptions(vision, data.options);
      postMessage({ type: 'ready' });
    } catch (error) {
      postMessage({ type: 'error', message: String(error) });
    }
    return;
  }

  if (data.type === 'frame') {
    const { frame, timestamp } = data;
    try {
      const result = landmarker.detectForVideo(frame, timestamp);
      postMessage({ type: 'result', hand: result.landmarks[0], timestamp });
    } catch (error) {
      postMessage({ type: 'error', message: String(error) });
    } finally {
      frame.close();
    }
  }
};
