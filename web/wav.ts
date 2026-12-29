const HEADER_BYTES = 44;

/** Writes the samples as WAV with 16 bits. */
export function toWav(samples: Float32Array, rate: number): ArrayBuffer {
  const bytes = 2 * samples.length;
  const file = new DataView(new ArrayBuffer(HEADER_BYTES + bytes));
  const name = (at: number, text: string) =>
    [...text].forEach((letter, index) => file.setUint8(at + index, letter.charCodeAt(0)));
  name(0, "RIFF");
  file.setUint32(4, HEADER_BYTES - 8 + bytes, true);
  name(8, "WAVEfmt ");
  file.setUint32(16, 16, true);
  file.setUint16(20, 1, true);
  file.setUint16(22, 1, true);
  file.setUint32(24, rate, true);
  file.setUint32(28, rate * 2, true);
  file.setUint16(32, 2, true);
  file.setUint16(34, 16, true);
  name(36, "data");
  file.setUint32(40, bytes, true);
  samples.forEach((sample, index) =>
    file.setInt16(HEADER_BYTES + 2 * index, Math.max(-1, Math.min(1, sample)) * 0x7fff, true),
  );
  return file.buffer;
}
