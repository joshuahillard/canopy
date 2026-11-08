/** Mic capture for Breeze: records mono audio and returns a 16 kHz 16-bit WAV, the format whisper-cli reads. */
const RATE = 16000;

/** Averages input samples into 16 kHz frames. */
export function downsample(input: Float32Array, from: number, to = RATE): Float32Array {
  if (from === to) return input;
  const ratio = from / to;
  const out = new Float32Array(Math.floor(input.length / ratio));
  for (let i = 0; i < out.length; i++) {
    const a = Math.floor(i * ratio);
    const b = Math.min(input.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    for (let j = a; j < b; j++) sum += input[j];
    out[i] = sum / Math.max(1, b - a);
  }
  return out;
}

export function encodeWav(samples: Float32Array, rate = RATE): Blob {
  const buf = new ArrayBuffer(44 + samples.length * 2);
  const v = new DataView(buf);
  const str = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + samples.length * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Blob([buf], { type: 'audio/wav' });
}

/** Plain words for why the mic could not start. `os` picks where the switch lives. */
export function micErrorText(name: string, os: 'windows' | 'mac' | 'other'): string {
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return os === 'windows' ? 'Windows is blocking the microphone. Turn on Settings > Privacy & security > Microphone > "Let desktop apps access your microphone", then try again.'
      : os === 'mac' ? 'macOS is blocking the microphone. Turn on Canopy in System Settings > Privacy & Security > Microphone, then try again.'
      : 'The microphone is blocked. Allow it for this page, then try again.';
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No microphone was found. Plug one in or pick an input device, then try again.';
  if (name === 'NotReadableError' || name === 'AbortError') return 'The microphone could not start. Another app may be holding it, or the system blocked it.';
  return 'The microphone could not start.';
}

export interface Recording { stop(): Promise<{ wav: Blob; seconds: number }>; cancel(): void; level(): number }

export async function startRecording(): Promise<Recording> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
  let ctx: AudioContext | undefined;
  let source: MediaStreamAudioSourceNode, analyser: AnalyserNode, proc: ScriptProcessorNode;
  try {
    ctx = new AudioContext();
    source = ctx.createMediaStreamSource(stream);
    analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    // ScriptProcessor is deprecated but runs in WebView2 and WKWebView without a separate worklet file.
    proc = ctx.createScriptProcessor(4096, 1, 1);
  } catch (e) {
    // Setup failed after the mic opened: release it so the OS mic light goes off.
    stream.getTracks().forEach((t) => t.stop());
    void ctx?.close();
    throw e;
  }
  const audio = ctx;
  const chunks: Float32Array[] = [];
  // Downsampled as it arrives, so a 30-minute note holds 16 kHz audio instead of the device rate.
  proc.onaudioprocess = (e) => { chunks.push(downsample(e.inputBuffer.getChannelData(0).slice(), audio.sampleRate)); };
  source.connect(analyser);
  source.connect(proc);
  proc.connect(ctx.destination);
  const wave = new Float32Array(analyser.fftSize);
  const end = () => { proc.disconnect(); source.disconnect(); stream.getTracks().forEach((t) => t.stop()); void audio.close(); };
  return {
    level() {
      analyser.getFloatTimeDomainData(wave);
      let sum = 0;
      for (const s of wave) sum += s * s;
      return Math.min(1, Math.sqrt(sum / wave.length) * 4);
    },
    async stop() {
      end();
      const pcm = new Float32Array(chunks.reduce((n, c) => n + c.length, 0));
      let at = 0;
      for (const c of chunks) { pcm.set(c, at); at += c.length; }
      return { wav: encodeWav(pcm), seconds: pcm.length / RATE };
    },
    cancel: end,
  };
}
