// Lightweight zero-dependency Voice Activity Detection (adaptive RMS silence gate)
// for PCM WAV audio buffers before invoking cloud speech-to-text (Groq Whisper).

export type SilenceAnalysis = {
  isWav: boolean;
  empty: boolean;
  isSilent: boolean;
  durationSec: number;
  rms: number;
  peak: number;
  activeRatio: number;
  reason?: string;
};

export function analyzeWavSilence(bytes: Uint8Array): SilenceAnalysis {
  if (!bytes || bytes.length < 44) {
    return {
      isWav: false,
      empty: true,
      isSilent: true,
      durationSec: 0,
      rms: 0,
      peak: 0,
      activeRatio: 0,
      reason: "empty_audio",
    };
  }
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const isRiff = buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WAVE";
  if (!isRiff) {
    // Non-WAV compressed formats (webm/mp4/ogg) cannot be PCM-inspected without decoding;
    // reject only trivially tiny empty containers.
    const tiny = buf.length < 600;
    return {
      isWav: false,
      empty: tiny,
      isSilent: tiny,
      durationSec: 0,
      rms: 0,
      peak: 0,
      activeRatio: tiny ? 0 : 1,
      ...(tiny ? { reason: "empty_audio" } : {}),
    };
  }

  // Locate fmt and data chunks safely.
  let offset = 12;
  let sampleRate = 16000;
  let channels = 1;
  let bitsPerSample = 16;
  let dataStart = -1;
  let dataLen = 0;

  while (offset + 8 <= buf.length) {
    const id = buf.toString("ascii", offset, offset + 4);
    const size = buf.readUInt32LE(offset + 4);
    if (id === "fmt " && offset + 24 <= buf.length) {
      channels = buf.readUInt16LE(offset + 10) || 1;
      sampleRate = buf.readUInt32LE(offset + 12) || 16000;
      bitsPerSample = buf.readUInt16LE(offset + 22) || 16;
    } else if (id === "data") {
      dataStart = offset + 8;
      dataLen = Math.min(size, buf.length - dataStart);
      break;
    }
    offset += 8 + size + (size % 2);
  }

  if (dataStart < 0 || dataLen <= 0 || bitsPerSample !== 16) {
    return {
      isWav: true,
      empty: dataLen <= 0,
      isSilent: dataLen <= 0,
      durationSec: 0,
      rms: 0,
      peak: 0,
      activeRatio: 0,
      ...(dataLen <= 0 ? { reason: "empty_audio" } : {}),
    };
  }

  const totalSamples = Math.floor(dataLen / 2);
  const frameSamples = Math.max(1, Math.floor((sampleRate * channels) * 0.02)); // 20 ms frames
  const durationSec = totalSamples / (sampleRate * channels);

  if (durationSec < 0.15) {
    return {
      isWav: true,
      empty: true,
      isSilent: true,
      durationSec: Number(durationSec.toFixed(3)),
      rms: 0,
      peak: 0,
      activeRatio: 0,
      reason: "too_short",
    };
  }

  let sumSq = 0;
  let peak = 0;
  const frameRms: number[] = [];

  for (let i = 0; i < totalSamples; i += frameSamples) {
    const end = Math.min(totalSamples, i + frameSamples);
    let fSum = 0;
    for (let j = i; j < end; j++) {
      const s = buf.readInt16LE(dataStart + j * 2) / 32768;
      const abs = Math.abs(s);
      if (abs > peak) peak = abs;
      fSum += s * s;
      sumSq += s * s;
    }
    frameRms.push(Math.sqrt(fSum / Math.max(1, end - i)));
  }

  const rms = Math.sqrt(sumSq / Math.max(1, totalSamples));

  // Adaptive noise floor: 20th percentile frame RMS.
  const sorted = [...frameRms].sort((a, b) => a - b);
  const noiseFloor = sorted[Math.floor(sorted.length * 0.2)] ?? 0;
  const threshold = Math.max(0.008, noiseFloor * 2.2);
  const activeFrames = frameRms.filter((r) => r >= threshold).length;
  const activeRatio = activeFrames / Math.max(1, frameRms.length);

  // Classify as silence if absolute energy is near zero OR no frames rise above ambient floor.
  const isSilent =
    (rms < 0.006 && peak < 0.03) ||
    (peak < 0.025) ||
    (rms < 0.015 && activeRatio < 0.05);

  return {
    isWav: true,
    empty: false,
    isSilent,
    durationSec: Number(durationSec.toFixed(3)),
    rms: Number(rms.toFixed(5)),
    peak: Number(peak.toFixed(5)),
    activeRatio: Number(activeRatio.toFixed(3)),
    ...(isSilent ? { reason: "silence_detected" } : {}),
  };
}
