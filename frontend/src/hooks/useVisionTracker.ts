import { useEffect, useRef, useState, type RefObject } from "react";

export interface VisualSummary {
  eyeContact: number;
  postureScore: number | null;
  headStability: number;
  fidgetScore: number | null;
  frames: number;
  faceRate: number;
  source: "mediapipe";
}

export interface VisualLive {
  eyeContact: number | null;
  postureScore: number | null;
  headStability: number | null;
  fidgetScore: number | null;
  faceVisible: boolean;
  gazeOnCamera: boolean;
  framing: "good" | "centered" | "adjust" | "searching";
}

export type VisionStatus = "idle" | "loading" | "ready" | "unavailable";

const WASM_PATH = "/mediapipe/wasm";
// Models are fetched once by the browser and cached; wasm runtime is served locally.
const FACE_MODEL_CDN = "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";
const POSE_MODEL_CDN = "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task";

async function createTask(
  vision: any,
  task: "face" | "pose",
  fileset: any,
  options: Record<string, any>,
) {
  const modelPaths = task === "face" ? [FACE_MODEL_CDN] : [POSE_MODEL_CDN];
  let lastError: any = null;
  for (const modelAssetPath of modelPaths) {
    for (const delegate of ["GPU", "CPU"]) {
      try {
        const fullOptions = {
          baseOptions: { modelAssetPath, delegate },
          runningMode: "VIDEO",
          ...options,
        };
        return task === "face"
          ? await vision.FaceLandmarker.createFromOptions(fileset, fullOptions)
          : await vision.PoseLandmarker.createFromOptions(fileset, fullOptions);
      } catch (err) {
        lastError = err;
      }
    }
  }
  throw lastError;
}

type Detectors = {
  faceLandmarker: any | null;
  poseLandmarker: any | null;
};

let detectorsPromise: Promise<Detectors> | null = null;

async function loadDetectors(): Promise<Detectors> {
  if (detectorsPromise) return detectorsPromise;
  detectorsPromise = (async () => {
    const vision: any = await import("@mediapipe/tasks-vision");
    const fileset = await vision.FilesetResolver.forVisionTasks(WASM_PATH);
    let faceLandmarker: any = null;
    let poseLandmarker: any = null;
    faceLandmarker = await createTask(vision, "face", fileset, {
      numFaces: 1,
      outputFaceBlendshapes: true,
    });
    try {
      poseLandmarker = await createTask(vision, "pose", fileset, { numPoses: 1 });
    } catch {
      poseLandmarker = null;
    }
    return { faceLandmarker, poseLandmarker };
  })();
  return detectorsPromise;
}

const clamp = (v: number, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, v));

/**
 * On-device MediaPipe tracking (face landmarks + pose) for real, non-simulated
 * presence signals. All processing happens in the browser; only derived
 * numeric scores are sent to the API.
 */
export function useVisionTracker(
  videoRef: RefObject<HTMLVideoElement | null>,
  active: boolean,
) {
  const [status, setStatus] = useState<VisionStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const [live, setLive] = useState<VisualLive>({
    eyeContact: null,
    postureScore: null,
    headStability: null,
    fidgetScore: null,
    faceVisible: false,
    gazeOnCamera: false,
    framing: "searching",
  });

  const summaryRef = useRef<VisualSummary | null>(null);

  useEffect(() => {
    if (!active) {
      return;
    }
    summaryRef.current = null;

    let cancelled = false;
    let timer: number | null = null;
    let lastVideoTime = -1;
    let lastTimestamp = 0;
    let detectors: Detectors | null = null;

    // Running accumulators
    let frames = 0;
    let faceFrames = 0;
    let eyeFrames = 0;
    let postureSum = 0;
    let postureFrames = 0;
    let wristSpeedSum = 0;
    let wristSamples = 0;
    const noseXs: number[] = [];
    const noseYs: number[] = [];
    const rolls: number[] = [];

    let lastWrists: { x: number; y: number }[] | null = null;
    let lastWristTs = 0;

    const updateSummary = () => {
      if (frames === 0) {
        summaryRef.current = null;
        return;
      }
      const eyeContact = Math.round((eyeFrames / frames) * 100);
      const mean = (arr: number[]) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0);
      const std = (arr: number[]) => {
        if (!arr.length) return 0;
        const m = mean(arr);
        return Math.sqrt(arr.reduce((a, v) => a + (v - m) ** 2, 0) / arr.length);
      };
      const headJitter = std(noseXs) * 900 + std(noseYs) * 900 + std(rolls) * 2.2;
      const headStability = Math.round(clamp(100 - headJitter));
      const postureScore = postureFrames > 0 ? Math.round(postureSum / postureFrames) : null;
      const fidgetScore = wristSamples > 0 ? Math.round(clamp((wristSpeedSum / wristSamples) * 1400)) : null;

      summaryRef.current = {
        eyeContact,
        postureScore,
        headStability,
        fidgetScore,
        frames,
        faceRate: frames ? Math.round((faceFrames / frames) * 100) : 0,
        source: "mediapipe",
      };
    };

    const processFrame = () => {
      const video = videoRef.current;
      if (!video || !detectors?.faceLandmarker || video.readyState < 2 || video.videoWidth === 0) {
        return;
      }
      if (video.currentTime === lastVideoTime) return;
      lastVideoTime = video.currentTime;
      const ts = Math.max(lastTimestamp + 1, Math.round(performance.now()));
      lastTimestamp = ts;

      frames += 1;
      let faceVisible = false;
      let gazeOnCamera = false;
      let eyeContactFrame = false;

      try {
        const faceResult = detectors.faceLandmarker.detectForVideo(video, ts);
        const landmarks = faceResult?.faceLandmarks?.[0];
        if (landmarks && landmarks.length > 400) {
          faceVisible = true;
          faceFrames += 1;

          const nose = landmarks[1];
          const leftCheek = landmarks[234];
          const rightCheek = landmarks[454];
          const leftEye = landmarks[33];
          const rightEye = landmarks[263];

          const faceWidth = Math.max(Math.abs(rightCheek.x - leftCheek.x), 0.001);
          const faceMidX = (leftCheek.x + rightCheek.x) / 2;
          const yawRatio = Math.abs(nose.x - faceMidX) / faceWidth;
          const roll = (Math.atan2(rightEye.y - leftEye.y, rightEye.x - leftEye.x) * 180) / Math.PI;
          const absRoll = Math.abs(roll);

          let lookOff = 0;
          let blink = 0;
          const shapes = faceResult?.faceBlendshapes?.[0]?.categories || [];
          for (const c of shapes) {
            const name = c.categoryName || "";
            if (name.startsWith("eyeLook")) lookOff += c.score || 0;
            if (name === "eyeBlinkLeft" || name === "eyeBlinkRight") blink += (c.score || 0) / 2;
          }

          const gazeCentered = lookOff < 0.55 && yawRatio < 0.12 && blink < 0.55;
          const facing = yawRatio < 0.16;
          gazeOnCamera = gazeCentered;
          eyeContactFrame = facing && gazeCentered;

          noseXs.push(nose.x);
          noseYs.push(nose.y);
          rolls.push(absRoll);
        }

        let postureFrame: number | null = null;
        if (detectors.poseLandmarker) {
          try {
            const poseResult = detectors.poseLandmarker.detectForVideo(video, ts + 0.01);
            const pose = poseResult?.landmarks?.[0];
            if (pose && pose.length > 24) {
              const ls = pose[11];
              const rs = pose[12];
              const lh = pose[23];
              const rh = pose[24];
              if ((ls.visibility ?? 1) > 0.45 && (rs.visibility ?? 1) > 0.45) {
                const angle = Math.abs((Math.atan2(rs.y - ls.y, rs.x - ls.x) * 180) / Math.PI);
                const tilt = angle > 90 ? Math.abs(180 - angle) : angle;
                const shoulderMidX = (ls.x + rs.x) / 2;
                let hipOffset = 0;
                if ((lh.visibility ?? 0) > 0.4 && (rh.visibility ?? 0) > 0.4) {
                  const hipMidX = (lh.x + rh.x) / 2;
                  hipOffset = Math.abs(shoulderMidX - hipMidX);
                }
                postureFrame = clamp(
                  100 - tilt * 2.0 - Math.abs(shoulderMidX - 0.5) * 90 - hipOffset * 140,
                );
                postureSum += postureFrame;
                postureFrames += 1;
              }

              // Wrist/fidget tracking
              const wristL = pose[15];
              const wristR = pose[16];
              if ((wristL.visibility ?? 0) > 0.5 || (wristR.visibility ?? 0) > 0.5) {
                const now = performance.now();
                const wrists = [wristL, wristR].map((w) => ({ x: w.x, y: w.y }));
                if (lastWrists && lastWristTs) {
                  const dt = Math.max((now - lastWristTs) / 1000, 0.05);
                  const dx = Math.abs(wrists[0].x - lastWrists[0].x) + Math.abs(wrists[1].x - lastWrists[1].x);
                  const dy = Math.abs(wrists[0].y - lastWrists[0].y) + Math.abs(wrists[1].y - lastWrists[1].y);
                  wristSpeedSum += (dx + dy) / 2 / dt;
                  wristSamples += 1;
                }
                lastWrists = wrists;
                lastWristTs = now;
              }
            }
          } catch {
            // Pose detection failure should not break face tracking.
          }
        }

        if (eyeContactFrame) eyeFrames += 1;

        const liveEye = Math.round((eyeFrames / frames) * 100);
        const liveHeadJitter = (() => {
          if (!noseXs.length) return null;
          const meanX = noseXs.reduce((a, b) => a + b, 0) / noseXs.length;
          const meanY = noseYs.reduce((a, b) => a + b, 0) / noseYs.length;
          const meanR = rolls.reduce((a, b) => a + b, 0) / rolls.length;
          const v =
            noseXs.reduce((a, b) => a + (b - meanX) ** 2, 0) / noseXs.length +
            noseYs.reduce((a, b) => a + (b - meanY) ** 2, 0) / noseYs.length;
          const rollVar = rolls.reduce((a, b) => a + (b - meanR) ** 2, 0) / rolls.length;
          return Math.round(clamp(100 - (v * 900 + rollVar * 2.2)));
        })();

        const center = noseXs.length ? Math.abs(noseXs[noseXs.length - 1] - 0.5) : 1;
        const framing: VisualLive["framing"] = !faceVisible
          ? "searching"
          : center < 0.12
            ? "good"
            : center < 0.22
              ? "centered"
              : "adjust";

        setLive({
          eyeContact: liveEye,
          postureScore: postureFrames ? Math.round(postureSum / postureFrames) : null,
          headStability: liveHeadJitter,
          fidgetScore: wristSamples ? Math.round(clamp((wristSpeedSum / wristSamples) * 1400)) : null,
          faceVisible,
          gazeOnCamera,
          framing,
        });
        updateSummary();
      } catch (err) {
        // Ignore individual frame errors.
      }
    };

    (async () => {
      setStatus("loading");
      setError(null);
      try {
        detectors = await loadDetectors();
        if (cancelled) return;
        if (!detectors.faceLandmarker) {
          setStatus("unavailable");
          setError("Face tracking model could not be loaded.");
          return;
        }
        setStatus("ready");
        const loop = () => {
          if (cancelled) return;
          processFrame();
          timer = window.setTimeout(loop, 200); // ~5 samples/sec
        };
        loop();
      } catch (e: any) {
        if (cancelled) return;
        setStatus("unavailable");
        setError(e?.message || "Visual tracking is unavailable on this device.");
      }
    })();

    return () => {
      cancelled = true;
      if (timer) window.clearTimeout(timer);
      updateSummary();
    };
  }, [active, videoRef]);

  return { status, live, summaryRef, error };
}
