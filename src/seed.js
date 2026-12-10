// Draws a small welcome banner so a fresh canvas isn't empty.
const FONT = {
  P: ['111', '101', '111', '100', '100'], I: ['111', '010', '010', '010', '111'], X: ['101', '101', '010', '101', '101'],
  E: ['111', '100', '110', '100', '111'], L: ['100', '100', '100', '100', '111'], C: ['111', '100', '100', '100', '111'],
  O: ['111', '101', '101', '101', '111'], M: ['101', '111', '111', '101', '101'], N: ['101', '111', '111', '111', '101'],
  S: ['111', '100', '111', '001', '111'], ' ': ['000', '000', '000', '000', '000']
};
const HEART = ['0110110', '1111111', '1111111', '0111110', '0011100', '0001000'];
function drawText(set, text, ox, oy, colors) {
  [...text].forEach((ch, i) => (FONT[ch] || FONT[' ']).forEach((row, y) => [...row].forEach((b, x) => { if (b === '1') set(ox + i * 4 + x, oy + y, colors[i % colors.length]); })));
}
function seed(set, w, h) {
  const t1 = 'PIXEL', t2 = 'COMMONS';
  drawText(set, t1, Math.floor((w - t1.length * 4) / 2), Math.floor(h / 2) - 8, [6, 7, 8, 12, 18]);
  drawText(set, t2, Math.floor((w - t2.length * 4) / 2), Math.floor(h / 2) - 1, [21, 24, 26, 15, 13, 9, 7]);
  HEART.forEach((row, y) => [...row].forEach((b, x) => { if (b === '1') set(Math.floor(w / 2) - 3 + x, Math.floor(h / 2) + 7 + y, 27); }));
}
module.exports = { seed };
