import { test } from 'node:test';
import assert from 'node:assert/strict';
import { downsample, encodeWav, micErrorText, startRecording } from './recorder.ts';

test('downsample averages 48 kHz input into 16 kHz frames', () => {
  const out = downsample(new Float32Array([0, 0.3, 0.6, 1, 1, 1]), 48000);
  assert.equal(out.length, 2);
  assert.ok(Math.abs(out[0] - 0.3) < 1e-6);
  assert.equal(out[1], 1);
  const same = new Float32Array([0.5]);
  assert.equal(downsample(same, 16000), same);
});

test('encodeWav writes a 16 kHz mono 16-bit WAV whisper-cli can read', async () => {
  const buf = Buffer.from(await encodeWav(new Float32Array([0, 1, -1, 2])).arrayBuffer());
  assert.equal(buf.toString('ascii', 0, 4), 'RIFF');
  assert.equal(buf.toString('ascii', 8, 12), 'WAVE');
  assert.equal(buf.readUInt16LE(22), 1);
  assert.equal(buf.readUInt32LE(24), 16000);
  assert.equal(buf.readUInt16LE(34), 16);
  assert.equal(buf.readUInt32LE(40), 8);
  assert.deepEqual([0, 1, 2, 3].map((i) => buf.readInt16LE(44 + i * 2)), [0, 32767, -32768, 32767], 'out-of-range samples are clipped');
});

test('micErrorText names where to turn the mic back on for each OS', () => {
  assert.match(micErrorText('NotAllowedError', 'windows'), /Let desktop apps access your microphone/);
  assert.match(micErrorText('NotAllowedError', 'mac'), /System Settings > Privacy & Security > Microphone/);
  assert.match(micErrorText('NotFoundError', 'windows'), /No microphone was found/);
  assert.match(micErrorText('NotReadableError', 'mac'), /Another app may be holding it/);
});

test('startRecording stops the mic tracks when audio setup fails', async () => {
  let stopped = 0;
  const stream = { getTracks: () => [{ stop: () => { stopped++; } }] };
  const saved = { navigator: globalThis.navigator, AudioContext: globalThis.AudioContext };
  Object.defineProperty(globalThis, 'navigator', { value: { mediaDevices: { getUserMedia: async () => stream } }, configurable: true });
  globalThis.AudioContext = class { createMediaStreamSource() { throw new Error('no audio device'); } close() { return Promise.resolve(); } };
  try {
    await assert.rejects(startRecording(), /no audio device/);
    assert.equal(stopped, 1);
  } finally {
    Object.defineProperty(globalThis, 'navigator', { value: saved.navigator, configurable: true });
    globalThis.AudioContext = saved.AudioContext;
  }
});
