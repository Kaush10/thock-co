export function wav(channels, rate = 24000, name = 'typing.wav') {
  const frames = channels[0].length;
  const view = new DataView(new ArrayBuffer(44 + frames * channels.length * 2));
  view.setUint32(0, 0x52494646);
  view.setUint32(4, view.byteLength - 8, true);
  view.setUint32(8, 0x57415645); // WAVE
  view.setUint32(12, 0x666d7420); // fmt
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint32(28, rate * channels.length * 2, true);
  view.setUint16(32, channels.length * 2, true);
  view.setUint16(34, 16, true);
  view.setUint32(36, 0x64617461); // data
  view.setUint32(40, view.byteLength - 44, true);
  view.setUint16(22, channels.length, true);
  view.setUint32(24, rate, true);
  channels.forEach((samples, c) => samples.forEach((sample, i) => view.setInt16(44 + 2 * (i * channels.length + c), sample * 32767, true)));
  return new File([view], name, { type: 'audio/wav' });
}
