import type { HandLandmarker, NormalizedLandmark } from '@mediapipe/tasks-vision';
import { HandGestureType, HandLandmark2D, HandTrackingFrame } from '../types/router';

const MODEL_ASSET_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

function dist2D(a: NormalizedLandmark, b: NormalizedLandmark): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function applyDeadzone(val: number, threshold: number): number {
  if (Math.abs(val) < threshold) return 0;
  return val - Math.sign(val) * threshold;
}

/**
 * Remaps the comfortable inner camera zone [min..max] to full viewport [0..1]
 * so reaching the bottom control dock and screen corners is effortless.
 */
function remapActiveRange(v: number, min = 0.08, max = 0.92): number {
  return Math.max(0, Math.min(1, (v - min) / (max - min)));
}

export class HandGestureController {
  private landmarker: HandLandmarker | null = null;
  private video: HTMLVideoElement | null = null;
  private stream: MediaStream | null = null;
  private rafId = 0;
  private active = false;
  private lastVideoTime = -1;

  // Adaptive velocity smoothing states for silky, zero-jitter two-hand & one-hand tracking
  private smoothCursorX = 0.5;
  private smoothCursorY = 0.5;
  private prevCursorX = 0.5;
  private prevCursorY = 0.5;

  private smoothPalmX = 0.5;
  private smoothPalmY = 0.5;
  private prevPalmX = 0.5;
  private prevPalmY = 0.5;

  private smoothTwoHandDist = 0;
  private prevTwoHandDist = 0;
  private smoothTwoHandMidY = 0.5;
  private prevTwoHandMidY = 0.5;

  private hasPrevSingle = false;
  private hasPrevTwo = false;

  // Pinch state machine:
  // - Single pinch tap -> instant UI button click (or 3D Wall Switchboard flip)
  // - Double pinch tap (< 750ms) -> 3D server/node select & focus
  // - Hold pinch & drag -> zoom in/out (or scrub UI slider when hovering slider)
  private isPinching = false;
  private pinchStartMs = 0;
  private pinchStartX = 0.5;
  private pinchStartY = 0.5;
  private pinchDragged = false;
  private firstTapMs = 0;
  private lastDoubleClickMs = 0;
  private lastGesture: HandGestureType = 'none';

  private onFrame: (frame: HandTrackingFrame) => void;
  private onError: (message: string) => void;

  constructor(
    onFrame: (frame: HandTrackingFrame) => void,
    onError: (message: string) => void
  ) {
    this.onFrame = onFrame;
    this.onError = onError;
  }

  public async start(): Promise<boolean> {
    if (this.active) return true;

    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        this.onError('Webcam access is not supported in this browser.');
        return false;
      }

      this.stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 640 },
          height: { ideal: 480 },
          facingMode: 'user',
        },
        audio: false,
      });

      const video = document.createElement('video');
      video.srcObject = this.stream;
      video.playsInline = true;
      video.muted = true;
      await video.play();
      this.video = video;

      if (!this.landmarker) {
        const { FilesetResolver, HandLandmarker } = await import(
          '@mediapipe/tasks-vision'
        );
        const vision = await FilesetResolver.forVisionTasks('/mediapipe/wasm');
        this.landmarker = await HandLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: MODEL_ASSET_URL,
            delegate: 'GPU',
          },
          runningMode: 'VIDEO',
          numHands: 2,
          minHandDetectionConfidence: 0.55,
          minHandPresenceConfidence: 0.55,
          minTrackingConfidence: 0.55,
        });
      }

      this.active = true;
      this.resetTrackingMemory();
      this.lastVideoTime = -1;
      this.loop();
      return true;
    } catch (err) {
      this.stop();
      const msg =
        err instanceof DOMException && err.name === 'NotAllowedError'
          ? 'Camera permission was denied. Allow webcam access to use hand gestures.'
          : err instanceof Error
            ? err.message
            : 'Unable to start hand tracking.';
      this.onError(msg);
      return false;
    }
  }

  private resetTrackingMemory() {
    this.hasPrevSingle = false;
    this.hasPrevTwo = false;
    this.isPinching = false;
    this.pinchDragged = false;
    this.firstTapMs = 0;
    this.lastGesture = 'none';
  }

  public stop() {
    this.active = false;
    cancelAnimationFrame(this.rafId);
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    if (this.video) {
      this.video.srcObject = null;
      this.video = null;
    }
    this.resetTrackingMemory();
    this.emitEmpty();
  }

  public dispose() {
    this.stop();
    if (this.landmarker) {
      this.landmarker.close();
      this.landmarker = null;
    }
  }

  private emitEmpty() {
    this.onFrame({
      detected: false,
      handCount: 0,
      gesture: 'none',
      cursorX: this.smoothCursorX,
      cursorY: this.smoothCursorY,
      pinchStrength: 0,
      pinchJustClicked: false,
      pinchDoubleClicked: false,
      pinchTapPending: false,
      deltaX: 0,
      deltaY: 0,
      zoomDelta: 0,
      heightDelta: 0,
      twoHandSpread: 0,
      hands: [],
    });
  }

  private loop = () => {
    if (!this.active || !this.video || !this.landmarker) return;

    if (this.video.readyState >= 2 && this.video.currentTime !== this.lastVideoTime) {
      this.lastVideoTime = this.video.currentTime;
      try {
        const result = this.landmarker.detectForVideo(this.video, performance.now());
        if (result.landmarks && result.landmarks.length >= 2) {
          this.processTwoHands(result.landmarks[0], result.landmarks[1]);
        } else if (result.landmarks && result.landmarks.length === 1) {
          this.hasPrevTwo = false;
          this.processSingleHand(result.landmarks[0]);
        } else {
          this.resetTrackingMemory();
          this.emitEmpty();
        }
      } catch {
        // Ignore transient MediaPipe frame errors
      }
    }

    this.rafId = requestAnimationFrame(this.loop);
  };

  /**
   * TWO-HAND MANIPULATION:
   * - Move hands APART -> smoothly ZOOM IN
   * - Move hands TOGETHER -> smoothly ZOOM OUT
   * - Raise/lower both hands together -> smoothly adjust camera height
   */
  private processTwoHands(handA: NormalizedLandmark[], handB: NormalizedLandmark[]) {
    this.hasPrevSingle = false;
    this.isPinching = false;

    const ax = 1 - (handA[0].x + handA[9].x) * 0.5;
    const ay = (handA[0].y + handA[9].y) * 0.5;
    const bx = 1 - (handB[0].x + handB[9].x) * 0.5;
    const by = (handB[0].y + handB[9].y) * 0.5;

    const rawDist = Math.hypot(ax - bx, ay - by);
    const rawMidY = (ay + by) * 0.5;
    const rawMidX = (ax + bx) * 0.5;

    const alpha = 0.3;
    if (!this.hasPrevTwo) {
      this.smoothTwoHandDist = rawDist;
      this.prevTwoHandDist = rawDist;
      this.smoothTwoHandMidY = rawMidY;
      this.prevTwoHandMidY = rawMidY;
      this.hasPrevTwo = true;
    } else {
      this.smoothTwoHandDist += (rawDist - this.smoothTwoHandDist) * alpha;
      this.smoothTwoHandMidY += (rawMidY - this.smoothTwoHandMidY) * alpha;
    }

    const rawZoomDelta = this.smoothTwoHandDist - this.prevTwoHandDist;
    const zoomDelta = applyDeadzone(rawZoomDelta, 0.002) * 2.25;

    const rawHeightDelta = -(this.smoothTwoHandMidY - this.prevTwoHandMidY);
    const heightDelta = applyDeadzone(rawHeightDelta, 0.0032) * 1.15;

    this.prevTwoHandDist = this.smoothTwoHandDist;
    this.prevTwoHandMidY = this.smoothTwoHandMidY;
    this.lastGesture = 'two-hand-zoom';

    const mirroredHands: HandLandmark2D[][] = [handA, handB].map((h) =>
      h.map((lm) => ({ x: 1 - lm.x, y: lm.y, z: lm.z }))
    );

    this.onFrame({
      detected: true,
      handCount: 2,
      gesture: 'two-hand-zoom',
      cursorX: rawMidX,
      cursorY: rawMidY,
      pinchStrength: 0,
      pinchJustClicked: false,
      pinchDoubleClicked: false,
      pinchTapPending: false,
      deltaX: 0,
      deltaY: 0,
      zoomDelta,
      heightDelta,
      twoHandSpread: Math.max(0, Math.min(1, (this.smoothTwoHandDist - 0.12) / 0.65)),
      hands: mirroredHands,
    });
  }

  /**
   * SINGLE-HAND PRECISION GESTURES:
   * - Point at any Control Panel button & single-pinch -> clicks the button!
   * - Point at Request Rate slider & hold pinch left/right -> adjusts traffic rate!
   * - Open Hand (4-5 fingers): Smooth 360° camera orbit & look up at ceiling
   * - 1 Finger (Index): Precision targeting cursor
   * - Pinch (Thumb + Index):
   *     * Quick Single Pinch -> clicks hovered UI button or flips Wall Switchboard
   *     * Double Pinch -> selects & focuses pointed 3D server rack
   *     * Hold Pinch & Drag Up/Down -> Bidirectional Zoom IN / OUT
   * - 2 Fingers (Index + Middle): Raise/lower camera height
   * - Closed Fist: Hold camera steady
   */
  private processSingleHand(raw: NormalizedLandmark[]) {
    const wrist = raw[0];
    const thumbTip = raw[4];
    const indexPip = raw[6];
    const indexTip = raw[8];
    const middleMcp = raw[9];
    const middlePip = raw[10];
    const middleTip = raw[12];
    const ringPip = raw[14];
    const ringTip = raw[16];
    const pinkyPip = raw[18];
    const pinkyTip = raw[20];

    const handScale = Math.max(0.06, dist2D(wrist, middleMcp));

    const indexUp = dist2D(indexTip, wrist) > dist2D(indexPip, wrist) * 1.14;
    const middleUp = dist2D(middleTip, wrist) > dist2D(middlePip, wrist) * 1.14;
    const ringUp = dist2D(ringTip, wrist) > dist2D(ringPip, wrist) * 1.12;
    const pinkyUp = dist2D(pinkyTip, wrist) > dist2D(pinkyPip, wrist) * 1.1;

    // Normalized pinch ratio with clear hysteresis
    const pinchRatio = dist2D(thumbTip, indexTip) / handScale;
    const pinchStrength = Math.max(0, Math.min(1, 1 - (pinchRatio - 0.23) / 0.44));
    const nowPinching = this.isPinching ? pinchRatio < 0.54 : pinchRatio < 0.39;

    // Remapped mirrored coordinates so reaching bottom control dock & corners is effortless
    const rawIdxX = remapActiveRange(1 - indexTip.x, 0.08, 0.92);
    const rawIdxY = remapActiveRange(indexTip.y, 0.08, 0.92);
    const rawPalmX = 1 - (wrist.x + middleMcp.x) * 0.5;
    const rawPalmY = (wrist.y + middleMcp.y) * 0.5;

    const now = performance.now();

    if (!this.hasPrevSingle) {
      this.smoothCursorX = rawIdxX;
      this.smoothCursorY = rawIdxY;
      this.prevCursorX = rawIdxX;
      this.prevCursorY = rawIdxY;
      this.smoothPalmX = rawPalmX;
      this.smoothPalmY = rawPalmY;
      this.prevPalmX = rawPalmX;
      this.prevPalmY = rawPalmY;
      this.hasPrevSingle = true;
    } else {
      // Adaptive velocity smoothing: rock-steady when hovering small UI buttons, instant on fast sweeps
      const cursorSpeed = Math.hypot(rawIdxX - this.smoothCursorX, rawIdxY - this.smoothCursorY);
      let alphaCursor = Math.max(0.14, Math.min(0.56, 0.14 + cursorSpeed * 4.4));

      // Pinch-onset stabilization: heavily dampen micro-dip when thumb+index snap together
      // so small Control Panel buttons stay locked right under the cursor during a click!
      if (nowPinching && !this.pinchDragged && now - this.pinchStartMs < 190) {
        alphaCursor *= 0.22;
      }

      const palmSpeed = Math.hypot(rawPalmX - this.smoothPalmX, rawPalmY - this.smoothPalmY);
      const alphaPalm = Math.max(0.18, Math.min(0.46, 0.18 + palmSpeed * 3.0));

      this.smoothCursorX += (rawIdxX - this.smoothCursorX) * alphaCursor;
      this.smoothCursorY += (rawIdxY - this.smoothCursorY) * alphaCursor;
      this.smoothPalmX += (rawPalmX - this.smoothPalmX) * alphaPalm;
      this.smoothPalmY += (rawPalmY - this.smoothPalmY) * alphaPalm;
    }

    let pinchJustClicked = false;
    let pinchDoubleClicked = false;

    if (this.firstTapMs > 0 && now - this.firstTapMs > 750) {
      this.firstTapMs = 0;
    }

    if (nowPinching && !this.isPinching) {
      this.isPinching = true;
      this.pinchStartMs = now;
      this.pinchStartX = this.smoothCursorX;
      this.pinchStartY = this.smoothCursorY;
      this.pinchDragged = false;
    } else if (nowPinching && this.isPinching) {
      const dragDist = Math.hypot(
        this.smoothCursorX - this.pinchStartX,
        this.smoothCursorY - this.pinchStartY
      );
      if (dragDist > 0.062) {
        this.pinchDragged = true;
        this.firstTapMs = 0;
      }
    } else if (!nowPinching && this.isPinching) {
      const holdMs = now - this.pinchStartMs;
      if (!this.pinchDragged && holdMs < 540) {
        pinchJustClicked = true;
        if (this.firstTapMs > 0 && now - this.firstTapMs <= 750 && now - this.lastDoubleClickMs > 420) {
          pinchDoubleClicked = true;
          this.firstTapMs = 0;
          this.lastDoubleClickMs = now;
        } else {
          this.firstTapMs = now;
        }
      }
      this.isPinching = false;
      this.pinchDragged = false;
    }

    const pinchTapPending = this.firstTapMs > 0 && now - this.firstTapMs <= 750;

    let gesture: HandGestureType = 'orbit';
    if (this.isPinching) {
      gesture = 'pinch-zoom';
    } else if (indexUp && !middleUp && !ringUp && !pinkyUp) {
      gesture = 'point';
    } else if (indexUp && middleUp && !ringUp && !pinkyUp) {
      gesture = 'height';
    } else if (!indexUp && !middleUp && !ringUp && !pinkyUp) {
      gesture = 'hold';
    } else {
      gesture = 'orbit';
    }

    const gestureChanged = gesture !== this.lastGesture;
    this.lastGesture = gesture;

    let deltaX = 0;
    let deltaY = 0;
    let zoomDelta = 0;
    let heightDelta = 0;

    if (!gestureChanged) {
      if (gesture === 'orbit') {
        deltaX = applyDeadzone(this.smoothPalmX - this.prevPalmX, 0.002);
        deltaY = applyDeadzone(this.smoothPalmY - this.prevPalmY, 0.002);
      } else if (gesture === 'pinch-zoom' && this.pinchDragged) {
        zoomDelta = applyDeadzone(-(this.smoothCursorY - this.prevCursorY), 0.002) * 1.9;
      } else if (gesture === 'height') {
        heightDelta = applyDeadzone(-(this.smoothCursorY - this.prevCursorY), 0.0024) * 1.5;
      }
    }

    this.prevCursorX = this.smoothCursorX;
    this.prevCursorY = this.smoothCursorY;
    this.prevPalmX = this.smoothPalmX;
    this.prevPalmY = this.smoothPalmY;

    const mirrored: HandLandmark2D[] = raw.map((lm) => ({
      x: 1 - lm.x,
      y: lm.y,
      z: lm.z,
    }));

    this.onFrame({
      detected: true,
      handCount: 1,
      gesture,
      cursorX: this.smoothCursorX,
      cursorY: this.smoothCursorY,
      pinchStrength,
      pinchJustClicked,
      pinchDoubleClicked,
      pinchTapPending,
      deltaX,
      deltaY,
      zoomDelta,
      heightDelta,
      twoHandSpread: 0,
      hands: [mirrored],
    });
  }
}
