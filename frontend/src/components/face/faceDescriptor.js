// 16 key anatomical landmarks aligned to the horizontal outer-eye line and scaled
// by inter-ocular distance. Produces a 48-float L2-normalized signed descriptor.
export const KEY_LANDMARKS = [
  1, 4, 6, 33, 133, 362, 263, 70, 105, 334, 300, 61, 291, 199, 234, 454,
];

export const DESCRIPTOR_LENGTH = KEY_LANDMARKS.length * 3; // 48

export function extractFaceDescriptor(landmarks) {
  if (!Array.isArray(landmarks) || landmarks.length < 455) return null;

  const leftEye = landmarks[33];
  const rightEye = landmarks[263];
  if (!leftEye || !rightEye) return null;

  const midX = (leftEye.x + rightEye.x) / 2;
  const midY = (leftEye.y + rightEye.y) / 2;
  const midZ = ((leftEye.z ?? 0) + (rightEye.z ?? 0)) / 2;

  const dx = rightEye.x - leftEye.x;
  const dy = rightEye.y - leftEye.y;
  const iod = Math.hypot(dx, dy);
  if (iod < 0.01) return null;

  // Rotate frame so the outer-eye vector lies along +X (eliminates roll tilt).
  const angle = -Math.atan2(dy, dx);
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);

  const vector = [];
  for (const idx of KEY_LANDMARKS) {
    const pt = landmarks[idx];
    if (!pt) return null;
    const tx = pt.x - midX;
    const ty = pt.y - midY;
    const tz = (pt.z ?? 0) - midZ;
    const rx = (tx * cos - ty * sin) / iod;
    const ry = (tx * sin + ty * cos) / iod;
    const rz = tz / iod;
    vector.push(rx, ry, rz);
  }

  return normalizeVector(vector);
}

export function normalizeVector(vec) {
  const norm = Math.hypot(...vec);
  if (!Number.isFinite(norm) || norm < 1e-6) return null;
  return vec.map((v) => v / norm);
}

export function averageDescriptors(samples) {
  if (!samples || samples.length === 0) return null;
  const sum = new Array(DESCRIPTOR_LENGTH).fill(0);
  for (const s of samples) {
    if (!s || s.length !== DESCRIPTOR_LENGTH) continue;
    for (let i = 0; i < DESCRIPTOR_LENGTH; i += 1) {
      sum[i] += s[i];
    }
  }
  return normalizeVector(sum);
}

export function cosineSimilarity(a, b) {
  if (!a || !b || a.length !== b.length) return 0;
  let dot = 0;
  for (let i = 0; i < a.length; i += 1) dot += a[i] * b[i];
  return dot;
}
