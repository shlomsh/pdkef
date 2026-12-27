import { PDFDocument, StandardFonts } from '@cantoo/pdf-lib';

/** A one-page PDF that is one picture of a sheet whose rows lean by `degrees`. */
export async function scanPdf(page, degrees, text = '') {
  const dataUrl = await page.evaluate((angle) => {
    const canvas = document.createElement('canvas');
    canvas.width = 1000;
    canvas.height = 1400;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#f2f0ec';
    ctx.fillRect(0, 0, 1000, 1400);
    ctx.translate(500, 700);
    ctx.rotate((angle * Math.PI) / 180);
    ctx.fillStyle = '#222';
    for (let row = 0; row < 34; row += 1) {
      for (let word = 0; word < 9; word += 1) ctx.fillRect(-380 + word * 86, -560 + row * 33, 70 - ((row + word) % 3) * 12, 12);
    }
    return canvas.toDataURL('image/png');
  }, degrees);
  const doc = await PDFDocument.create();
  const image = await doc.embedPng(dataUrl);
  const sheet = doc.addPage([600, 840]);
  sheet.drawImage(image, { x: 0, y: 0, width: 600, height: 840 });
  if (text) sheet.drawText(text, { x: 60, y: 780, size: 18, font: await doc.embedFont(StandardFonts.Helvetica) });
  return Buffer.from(await doc.save());
}
