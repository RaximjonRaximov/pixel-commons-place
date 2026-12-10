const test = require('node:test');
const assert = require('node:assert/strict');
const zlib = require('zlib');
const { encodeIndexedPNG, crc32 } = require('../src/png');
const { seed } = require('../src/seed');

test('crc32 matches the standard check value', () => {
  assert.equal(crc32(Buffer.from('123456789')), 0xcbf43926);
});

test('indexed PNG has valid signature, header, palette and scaled pixel data', () => {
  const px = new Uint8Array([0, 1, 2, 1]);
  const png = encodeIndexedPNG(px, 2, 2, ['#ffffff', '#ff0000', '#0000ff'], 3);
  assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  assert.equal(png.toString('ascii', 12, 16), 'IHDR');
  assert.equal(png.readUInt32BE(16), 6); assert.equal(png.readUInt32BE(20), 6);
  assert.equal(png[25], 3); // indexed color
  const plteAt = png.indexOf('PLTE');
  assert.deepEqual([...png.subarray(plteAt + 4, plteAt + 13)], [255, 255, 255, 255, 0, 0, 0, 0, 255]);
  const idat = png.indexOf('IDAT'), len = png.readUInt32BE(idat - 4);
  const raw = zlib.inflateSync(png.subarray(idat + 4, idat + 4 + len));
  assert.equal(raw.length, 7 * 6);
  assert.deepEqual([...raw.subarray(0, 7)], [0, 0, 0, 0, 1, 1, 1]);
  assert.deepEqual([...raw.subarray(21, 28)], [0, 2, 2, 2, 1, 1, 1]);
});

test('seed draws inside bounds and uses palette indices', () => {
  const set = new Map();
  seed((x, y, c) => set.set(`${x},${y}`, c), 128, 128);
  assert.ok(set.size > 100);
  for (const [k, c] of set) { const [x, y] = k.split(',').map(Number); assert.ok(x >= 0 && x < 128 && y >= 0 && y < 128); assert.ok(c > 0 && c < 32); }
});
