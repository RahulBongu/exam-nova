const YAW_THRESHOLD_DEG = 24;
const PITCH_THRESHOLD_DEG = 22;

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function directionLabel(yawDeg, pitchDeg) {
  if (Math.abs(yawDeg) >= Math.abs(pitchDeg)) {
    return "turned to the side";
  }
  return pitchDeg > 0 ? "tilted down" : "tilted up";
}

/**
 * Pure head-pose / face-count classifier using MediaPipe FaceLandmarker output.
 */
export function classifyFaceFrame(result) {
  const faces = result?.faceLandmarks || [];
  if (faces.length === 0) {
    return {
      status: "NO_FACE",
      message: "No face detected. Position your face clearly in front of the camera.",
      detail: "No face detected in frame",
    };
  }
  if (faces.length > 1) {
    return {
      status: "MULTIPLE_FACES",
      message: "Multiple faces detected in view. Only the candidate should be on camera.",
      detail: `${faces.length} faces detected`,
    };
  }

  const matrix = result?.facialTransformationMatrixes?.[0]?.data;
  if (matrix && matrix.length >= 11) {
    // Column-major 4x4 matrix from MediaPipe FaceLandmarker: forward axis is column 2 (m[8], m[9], m[10]).
    const yawDeg = Math.atan2(matrix[8], matrix[10]) * (180 / Math.PI);
    const pitchDeg = Math.asin(clamp(-matrix[9], -1, 1)) * (180 / Math.PI);

    if (Math.abs(yawDeg) > YAW_THRESHOLD_DEG || Math.abs(pitchDeg) > PITCH_THRESHOLD_DEG) {
      const hint = directionLabel(yawDeg, pitchDeg);
      return {
        status: "LOOKING_AWAY",
        message: "Face turned away from the screen. Please look toward your examination.",
        detail: `Face ${hint} (yaw ${Math.round(yawDeg)} deg, pitch ${Math.round(pitchDeg)} deg)`,
      };
    }
    return { status: "OK", message: "Face centered", detail: "" };
  }

  // Fallback landmark geometry ratio when transformation matrix is unavailable.
  const lm = faces[0];
  const nose = lm[1];
  const leftCheek = lm[234];
  const rightCheek = lm[454];
  const forehead = lm[10];
  const chin = lm[152];
  if (nose && leftCheek && rightCheek && forehead && chin) {
    const faceWidth = Math.max(0.001, Math.abs(rightCheek.x - leftCheek.x));
    const faceHeight = Math.max(0.001, Math.abs(chin.y - forehead.y));
    const yawRatio = (nose.x - (leftCheek.x + rightCheek.x) / 2) / faceWidth;
    const pitchRatio = (nose.y - forehead.y) / faceHeight;
    if (Math.abs(yawRatio) > 0.23 || pitchRatio < 0.36 || pitchRatio > 0.74) {
      return {
        status: "LOOKING_AWAY",
        message: "Face turned away from the screen. Please look toward your examination.",
        detail: "Head angle outside centered window",
      };
    }
  }

  return { status: "OK", message: "Face centered", detail: "" };
}
