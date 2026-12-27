const zlib = require('zlib');

/**
 * Pure-Node Vector PDF 1.4 Generator for KarkhanaFlow Tax Invoices & Payment Receipts.
 * Produces real downloadable multi-page A4 / A5 vector PDFs without external dependencies,
 * including embedded JPEG and 8-bit RGB/RGBA PNG company logos.
 */

function extractPngForPdf(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 33) return null;
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (!buf.subarray(0, 8).equals(sig)) return null;

  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  const idatChunks = [];

  while (offset + 8 <= buf.length) {
    const len = buf.readUInt32BE(offset);
    const type = buf.toString('ascii', offset + 4, offset + 8);
    const dataStart = offset + 8;
    const dataEnd = dataStart + len;
    if (dataEnd + 4 > buf.length) break;

    if (type === 'IHDR' && len >= 13) {
      width = buf.readUInt32BE(dataStart);
      height = buf.readUInt32BE(dataStart + 4);
      bitDepth = buf[dataStart + 8];
      colorType = buf[dataStart + 9];
      interlace = buf[dataStart + 12];
    } else if (type === 'IDAT') {
      idatChunks.push(buf.subarray(dataStart, dataEnd));
    } else if (type === 'IEND') {
      break;
    }
    offset = dataEnd + 4;
  }

  // Only handle standard non-interlaced 8-bit RGB (2) or RGBA (6) cleanly
  if (!width || !height || bitDepth !== 8 || interlace !== 0 || (colorType !== 2 && colorType !== 6)) {
    return null;
  }
  const bpp = colorType === 6 ? 4 : 3;
  const inflated = zlib.inflateSync(Buffer.concat(idatChunks));
  const rowBytes = width * bpp;
  if (inflated.length < height * (1 + rowBytes)) return null;

  const rgb = Buffer.alloc(width * height * 3);
  const alpha = colorType === 6 ? Buffer.alloc(width * height) : null;
  const prevRow = Buffer.alloc(rowBytes, 0);
  const curRow = Buffer.alloc(rowBytes, 0);

  const paeth = (a, b, c) => {
    const p = a + b - c;
    const pa = Math.abs(p - a);
    const pb = Math.abs(p - b);
    const pc = Math.abs(p - c);
    if (pa <= pb && pa <= pc) return a;
    if (pb <= pc) return b;
    return c;
  };

  for (let y = 0; y < height; y += 1) {
    const srcOff = y * (1 + rowBytes);
    const filter = inflated[srcOff];
    for (let i = 0; i < rowBytes; i += 1) {
      const x = inflated[srcOff + 1 + i];
      const a = i >= bpp ? curRow[i - bpp] : 0;
      const b = prevRow[i];
      const c = i >= bpp ? prevRow[i - bpp] : 0;
      let val = x;
      if (filter === 1) val = (x + a) & 0xff;
      else if (filter === 2) val = (x + b) & 0xff;
      else if (filter === 3) val = (x + ((a + b) >> 1)) & 0xff;
      else if (filter === 4) val = (x + paeth(a, b, c)) & 0xff;
      curRow[i] = val;
    }

    for (let x = 0; x < width; x += 1) {
      const pIdx = y * width + x;
      const sIdx = x * bpp;
      rgb[pIdx * 3] = curRow[sIdx];
      rgb[pIdx * 3 + 1] = curRow[sIdx + 1];
      rgb[pIdx * 3 + 2] = curRow[sIdx + 2];
      if (alpha) {
        alpha[pIdx] = curRow[sIdx + 3];
      }
    }
    curRow.copy(prevRow);
  }

  return {
    type: 'png',
    width,
    height,
    rgbCompressed: zlib.deflateSync(rgb),
    alphaCompressed: alpha ? zlib.deflateSync(alpha) : null,
  };
}

function extractJpegForPdf(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8 || buf[2] !== 0xff) {
    return null;
  }
  let offset = 2;
  while (offset + 4 <= buf.length) {
    if (buf[offset] !== 0xff) break;
    const marker = buf[offset + 1];
    offset += 2;
    if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      continue;
    }
    if (offset + 2 > buf.length) break;
    const segLen = buf.readUInt16BE(offset);
    if (segLen < 2 || offset + segLen > buf.length) break;
    const isSof =
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf);
    if (isSof && segLen >= 8) {
      const height = buf.readUInt16BE(offset + 3);
      const width = buf.readUInt16BE(offset + 5);
      const comps = buf[offset + 7];
      return {
        type: 'jpeg',
        width,
        height,
        colorSpace: comps === 1 ? 'DeviceGray' : comps === 4 ? 'DeviceCMYK' : 'DeviceRGB',
        rawBytes: buf,
      };
    }
    offset += segLen;
  }
  return null;
}

function escapePdfText(str) {
  return String(str || '')
    .replace(/\u20B9/g, 'INR ')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)')
    .replace(/\r?\n/g, ' ')
    .trim();
}

function fmtMoney(num) {
  const val = Number(num || 0);
  return `INR ${val.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function wrapText(text, maxChars = 65) {
  const clean = String(text || '').trim();
  if (!clean) return [];
  const words = clean.split(/\s+/);
  const lines = [];
  let cur = '';
  for (const w of words) {
    if ((cur ? `${cur} ${w}` : w).length <= maxChars) {
      cur = cur ? `${cur} ${w}` : w;
    } else {
      if (cur) lines.push(cur);
      cur = w.length > maxChars ? w.slice(0, maxChars) : w;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

class PdfCanvas {
  constructor(width = 595.28, height = 841.89) {
    this.width = width;
    this.height = height;
    this.pages = [[]];
    this.images = [];
    this.y = height - 36;
  }

  drawLogo(assetDataBuffer, boxX, boxYTop, maxW, maxH) {
    if (!assetDataBuffer) return false;
    try {
      const buf = Buffer.isBuffer(assetDataBuffer)
        ? assetDataBuffer
        : Buffer.from(assetDataBuffer?.buffer || assetDataBuffer);
      const parsed = extractJpegForPdf(buf) || extractPngForPdf(buf);
      if (!parsed || !parsed.width || !parsed.height) return false;

      const scale = Math.min(maxW / parsed.width, maxH / parsed.height);
      const drawW = parsed.width * scale;
      const drawH = parsed.height * scale;
      const drawX = boxX + (maxW - drawW) / 2;
      const drawYTop = boxYTop + (maxH - drawH) / 2;
      const drawYBottom = this.height - drawYTop - drawH;

      const name = `Im${this.images.length + 1}`;
      this.images.push({ name, parsed });
      this.currentStream().push(
        `q ${drawW.toFixed(2)} 0 0 ${drawH.toFixed(2)} ${drawX.toFixed(2)} ${drawYBottom.toFixed(2)} cm /${name} Do Q`
      );
      return true;
    } catch {
      return false;
    }
  }

  currentStream() {
    return this.pages[this.pages.length - 1];
  }

  newPage() {
    this.pages.push([]);
    this.y = this.height - 36;
  }

  rect(x, yTop, w, h, { fill = null, stroke = null, lineWidth = 0.6 } = {}) {
    const yBottom = this.height - yTop - h;
    const cmds = [];
    if (fill) {
      cmds.push(`${fill[0]} ${fill[1]} ${fill[2]} rg`);
    }
    if (stroke) {
      cmds.push(`${stroke[0]} ${stroke[1]} ${stroke[2]} RG ${lineWidth} w`);
    }
    cmds.push(`${x.toFixed(2)} ${yBottom.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re`);
    if (fill && stroke) cmds.push('B');
    else if (fill) cmds.push('f');
    else if (stroke) cmds.push('S');
    this.currentStream().push(cmds.join(' '));
  }

  line(x1, yTop1, x2, yTop2, color = [0.85, 0.88, 0.9], width = 0.5) {
    const y1 = this.height - yTop1;
    const y2 = this.height - yTop2;
    this.currentStream().push(
      `${color[0]} ${color[1]} ${color[2]} RG ${width} w ${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S`
    );
  }

  text(str, x, yTop, { font = 'F1', size = 9, color = [0.09, 0.13, 0.17], align = 'left' } = {}) {
    const safe = escapePdfText(str);
    if (!safe) return;
    let drawX = x;
    if (align === 'right') {
      const approxWidth = safe.length * size * 0.5;
      drawX = Math.max(24, x - approxWidth);
    } else if (align === 'center') {
      const approxWidth = safe.length * size * 0.5;
      drawX = Math.max(24, x - approxWidth / 2);
    }
    const yPdf = this.height - yTop;
    this.currentStream().push(
      `BT /${font} ${size} Tf ${color[0]} ${color[1]} ${color[2]} rg 1 0 0 1 ${drawX.toFixed(2)} ${yPdf.toFixed(2)} Tm (${safe}) Tj ET`
    );
  }

  toBuffer() {
    const objects = [];
    const addObj = (body) => {
      objects.push(Buffer.isBuffer(body) ? body : Buffer.from(body, 'latin1'));
      return objects.length;
    };

    const fontRegular = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
    const fontBold = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>');

    const xObjRefs = [];
    for (const img of this.images) {
      const { name, parsed } = img;
      if (parsed.type === 'jpeg') {
        const header = Buffer.from(
          `<< /Type /XObject /Subtype /Image /Width ${parsed.width} /Height ${parsed.height} /ColorSpace /${parsed.colorSpace} /BitsPerComponent 8 /Filter /DCTDecode /Length ${parsed.rawBytes.length} >>\nstream\n`,
          'latin1'
        );
        const footer = Buffer.from('\nendstream', 'latin1');
        const id = addObj(Buffer.concat([header, parsed.rawBytes, footer]));
        xObjRefs.push(`/${name} ${id} 0 R`);
      } else if (parsed.type === 'png') {
        let smaskPart = '';
        if (parsed.alphaCompressed) {
          const sHeader = Buffer.from(
            `<< /Type /XObject /Subtype /Image /Width ${parsed.width} /Height ${parsed.height} /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode /Length ${parsed.alphaCompressed.length} >>\nstream\n`,
            'latin1'
          );
          const sFooter = Buffer.from('\nendstream', 'latin1');
          const smaskId = addObj(Buffer.concat([sHeader, parsed.alphaCompressed, sFooter]));
          smaskPart = ` /SMask ${smaskId} 0 R`;
        }
        const iHeader = Buffer.from(
          `<< /Type /XObject /Subtype /Image /Width ${parsed.width} /Height ${parsed.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode${smaskPart} /Length ${parsed.rgbCompressed.length} >>\nstream\n`,
          'latin1'
        );
        const iFooter = Buffer.from('\nendstream', 'latin1');
        const id = addObj(Buffer.concat([iHeader, parsed.rgbCompressed, iFooter]));
        xObjRefs.push(`/${name} ${id} 0 R`);
      }
    }

    const xObjDict = xObjRefs.length > 0 ? ` /XObject << ${xObjRefs.join(' ')} >>` : '';
    const pagesPlaceholderIdx = addObj('');
    const pageObjIds = [];

    for (let pIdx = 0; pIdx < this.pages.length; pIdx += 1) {
      // Footer page number
      this.pages[pIdx].push(
        `BT /F1 8 Tf 0.45 0.5 0.55 rg 1 0 0 1 495 20 Tm (Page ${pIdx + 1} of ${this.pages.length}) Tj ET`
      );
      const streamData = this.pages[pIdx].join('\n');
      const contentId = addObj(`<< /Length ${Buffer.byteLength(streamData, 'latin1')} >>\nstream\n${streamData}\nendstream`);
      const pageId = addObj(
        `<< /Type /Page /Parent ${pagesPlaceholderIdx} 0 R /MediaBox [0 0 ${this.width.toFixed(2)} ${this.height.toFixed(2)}] /Resources << /Font << /F1 ${fontRegular} 0 R /F2 ${fontBold} 0 R >>${xObjDict} >> /Contents ${contentId} 0 R >>`
      );
      pageObjIds.push(pageId);
    }

    objects[pagesPlaceholderIdx - 1] = Buffer.from(
      `<< /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageObjIds.length} >>`,
      'latin1'
    );
    const catalogId = addObj(`<< /Type /Catalog /Pages ${pagesPlaceholderIdx} 0 R >>`);

    const partChunks = [Buffer.from('%PDF-1.4\n', 'latin1')];
    const offsets = [0];
    let byteOffset = partChunks[0].length;

    for (let i = 0; i < objects.length; i += 1) {
      offsets.push(byteOffset);
      const open = Buffer.from(`${i + 1} 0 obj\n`, 'latin1');
      const close = Buffer.from('\nendobj\n', 'latin1');
      partChunks.push(open, objects[i], close);
      byteOffset += open.length + objects[i].length + close.length;
    }

    const xrefOffset = byteOffset;
    const xrefLines = [`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`];
    for (let i = 1; i <= objects.length; i += 1) {
      xrefLines.push(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
    }
    xrefLines.push(`trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);
    partChunks.push(Buffer.from(xrefLines.join(''), 'latin1'));

    return Buffer.concat(partChunks);
  }
}

function buildInvoicePdfBuffer(invoice, { numberToIndianWords, logoAssetBuffer = null }) {
  const pdf = new PdfCanvas(595.28, 841.89); // A4 portrait
  const left = 30;
  const right = 565;
  const contentW = right - left;

  const seller = invoice.sellerSnapshot || invoice.company || {};
  const buyer = invoice.buyerSnapshot || invoice.customer || {};
  const billingAddr = buyer.address || {};
  const shippingAddr = invoice.shippingAddress || buyer.shippingAddress || billingAddr;
  const docTitle = invoice.documentType === 'BILL_OF_SUPPLY'
    ? 'BILL OF SUPPLY'
    : invoice.documentType === 'COMMERCIAL_INVOICE'
    ? 'COMMERCIAL INVOICE'
    : invoice.documentType === 'PROFORMA'
    ? 'PROFORMA INVOICE'
    : seller.gstin
    ? 'TAX INVOICE'
    : 'INVOICE';

  let cursorY = 30;

  // Header band
  pdf.rect(left, cursorY, contentW, 68, { fill: [0.09, 0.23, 0.28] });
  let headerTextLeft = left + 14;
  if (logoAssetBuffer && seller.showLogoOnInvoice !== false) {
    pdf.rect(left + 12, cursorY + 11, 46, 46, { fill: [1, 1, 1] });
    if (pdf.drawLogo(logoAssetBuffer, left + 14, cursorY + 13, 42, 42)) {
      headerTextLeft = left + 68;
    }
  }
  pdf.text(seller.legalName || seller.tradeName || seller.name || 'Company', headerTextLeft, cursorY + 20, {
    font: 'F2', size: 14, color: [1, 1, 1],
  });
  const sellerLines = wrapText(
    [seller.address, seller.city, seller.state, seller.pincode].filter(Boolean).join(', '),
    48
  );
  sellerLines.slice(0, 2).forEach((ln, i) => {
    pdf.text(ln, headerTextLeft, cursorY + 34 + i * 11, { font: 'F1', size: 8, color: [0.85, 0.9, 0.92] });
  });
  if (seller.gstin) {
    pdf.text(`GSTIN: ${seller.gstin}`, headerTextLeft, cursorY + 58, { font: 'F2', size: 8, color: [0.95, 0.98, 0.99] });
  }

  pdf.text(docTitle, right - 14, cursorY + 22, { font: 'F2', size: 14, color: [1, 1, 1], align: 'right' });
  pdf.text(`No: ${invoice.invoiceNumber}`, right - 14, cursorY + 37, { font: 'F2', size: 10, color: [0.92, 0.96, 0.98], align: 'right' });
  pdf.text(
    `Date: ${new Date(invoice.invoiceDate).toLocaleDateString('en-IN')}`,
    right - 14, cursorY + 50, { font: 'F1', size: 8, color: [0.85, 0.9, 0.92], align: 'right' }
  );
  if (invoice.status === 'DRAFT') {
    pdf.text('DRAFT', right - 14, cursorY + 61, { font: 'F2', size: 8, color: [1, 0.85, 0.5], align: 'right' });
  }

  cursorY += 78;

  // Bill To & Ship To Boxes
  const halfW = (contentW - 10) / 2;
  pdf.rect(left, cursorY, halfW, 82, { fill: [0.97, 0.98, 0.99], stroke: [0.85, 0.89, 0.91] });
  pdf.rect(left + halfW + 10, cursorY, halfW, 82, { fill: [0.97, 0.98, 0.99], stroke: [0.85, 0.89, 0.91] });

  pdf.text('BILL TO', left + 8, cursorY + 13, { font: 'F2', size: 8, color: [0.35, 0.43, 0.48] });
  pdf.text(buyer.companyName || buyer.name || 'Customer', left + 8, cursorY + 26, { font: 'F2', size: 10 });
  const billAddrText = [billingAddr.street, billingAddr.line2, billingAddr.city, billingAddr.state, billingAddr.pincode].filter(Boolean).join(', ');
  wrapText(billAddrText, 44).slice(0, 2).forEach((ln, i) => {
    pdf.text(ln, left + 8, cursorY + 38 + i * 11, { font: 'F1', size: 8 });
  });
  pdf.text(
    `GSTIN: ${buyer.gstin || 'Unregistered'}  ${buyer.phone ? `| Tel: ${buyer.phone}` : ''}`,
    left + 8, cursorY + 72, { font: 'F1', size: 8 }
  );

  const shipLeft = left + halfW + 10;
  pdf.text('SHIP TO / DISPATCH INFO', shipLeft + 8, cursorY + 13, { font: 'F2', size: 8, color: [0.35, 0.43, 0.48] });
  const shipAddrText = [shippingAddr.street, shippingAddr.line2, shippingAddr.city, shippingAddr.state, shippingAddr.pincode].filter(Boolean).join(', ');
  wrapText(shipAddrText || billAddrText || 'Counter Pickup / Direct Fulfillment', 44).slice(0, 2).forEach((ln, i) => {
    pdf.text(ln, shipLeft + 8, cursorY + 26 + i * 11, { font: 'F1', size: 8 });
  });
  const posText = invoice.dispatchDetails?.placeOfSupply || (invoice.isInterState ? 'Inter-State (IGST)' : 'Intra-State (CGST+SGST)');
  pdf.text(`Place of Supply: ${posText}`, shipLeft + 8, cursorY + 56, { font: 'F1', size: 8 });
  if (invoice.dispatchDetails?.deliveryNumber) {
    pdf.text(`Delivery Ref: ${invoice.dispatchDetails.deliveryNumber}`, shipLeft + 8, cursorY + 70, { font: 'F1', size: 8 });
  }

  cursorY += 94;

  // Table header helper for repeating on page overflow
  const drawItemsHeader = (y) => {
    pdf.rect(left, y, contentW, 20, { fill: [0.09, 0.13, 0.17] });
    pdf.text('#', left + 6, y + 13, { font: 'F2', size: 8, color: [1, 1, 1] });
    pdf.text('Item & SKU', left + 26, y + 13, { font: 'F2', size: 8, color: [1, 1, 1] });
    pdf.text('HSN/SAC', left + 225, y + 13, { font: 'F2', size: 8, color: [1, 1, 1] });
    pdf.text('Qty', left + 295, y + 13, { font: 'F2', size: 8, color: [1, 1, 1], align: 'right' });
    pdf.text('Rate', left + 360, y + 13, { font: 'F2', size: 8, color: [1, 1, 1], align: 'right' });
    pdf.text('Taxable', left + 435, y + 13, { font: 'F2', size: 8, color: [1, 1, 1], align: 'right' });
    pdf.text('GST', left + 478, y + 13, { font: 'F2', size: 8, color: [1, 1, 1], align: 'right' });
    pdf.text('Total', right - 8, y + 13, { font: 'F2', size: 8, color: [1, 1, 1], align: 'right' });
    return y + 20;
  };

  cursorY = drawItemsHeader(cursorY);

  (invoice.items || []).forEach((item, idx) => {
    if (cursorY > 740) {
      pdf.newPage();
      cursorY = drawItemsHeader(36);
    }
    const rowH = item.sku ? 24 : 18;
    if (idx % 2 === 1) {
      pdf.rect(left, cursorY, contentW, rowH, { fill: [0.98, 0.98, 0.99] });
    }
    pdf.line(left, cursorY + rowH, right, cursorY + rowH, [0.9, 0.92, 0.94], 0.4);
    pdf.text(`${idx + 1}`, left + 6, cursorY + 12, { font: 'F1', size: 8 });
    pdf.text(String(item.name || '').slice(0, 34), left + 26, cursorY + 11, { font: 'F2', size: 8 });
    if (item.sku) {
      pdf.text(`SKU: ${item.sku}`, left + 26, cursorY + 20, { font: 'F1', size: 7, color: [0.45, 0.5, 0.55] });
    }
    pdf.text(item.hsnCode || '-', left + 225, cursorY + 12, { font: 'F1', size: 8 });
    pdf.text(`${item.quantity} ${item.unitOfMeasure || ''}`.trim(), left + 295, cursorY + 12, { font: 'F1', size: 8, align: 'right' });
    pdf.text(`${Number(item.unitPrice || 0).toFixed(2)}`, left + 360, cursorY + 12, { font: 'F1', size: 8, align: 'right' });
    const taxable = item.taxableAmount !== undefined ? item.taxableAmount : (item.quantity * item.unitPrice);
    pdf.text(`${Number(taxable).toFixed(2)}`, left + 435, cursorY + 12, { font: 'F1', size: 8, align: 'right' });
    pdf.text(`${item.taxRate ?? 18}%`, left + 478, cursorY + 12, { font: 'F1', size: 8, align: 'right' });
    pdf.text(`${Number(item.lineTotal || 0).toFixed(2)}`, right - 8, cursorY + 12, { font: 'F2', size: 8, align: 'right' });
    cursorY += rowH;
  });

  cursorY += 14;
  if (cursorY > 650) {
    pdf.newPage();
    cursorY = 40;
  }

  // Summary block
  const sumW = 230;
  const sumX = right - sumW;
  pdf.rect(left, cursorY, contentW - sumW - 14, 90, { fill: [0.97, 0.98, 0.99], stroke: [0.85, 0.89, 0.91] });
  pdf.text('AMOUNT IN WORDS', left + 8, cursorY + 13, { font: 'F2', size: 8, color: [0.35, 0.43, 0.48] });
  wrapText(numberToIndianWords(invoice.totalAmount), 45).slice(0, 3).forEach((ln, i) => {
    pdf.text(ln, left + 8, cursorY + 26 + i * 11, { font: 'F2', size: 8 });
  });
  const bank = seller.bankDetails || {};
  const payPrefs = seller.paymentSettings || {};
  const showBank = payPrefs.showBankDetailsOnInvoice !== false;
  const showUpi = payPrefs.showUpiOnInvoice !== false;
  const bankLine = [
    showBank && bank.bankName ? bank.bankName : '',
    showBank && bank.accountNumber ? `A/C: ${bank.accountNumber}` : '',
    showBank && bank.ifsc ? `IFSC: ${bank.ifsc}` : '',
    showUpi && bank.upiId ? `UPI: ${bank.upiId}` : '',
  ].filter(Boolean).join(' | ');
  if (bankLine) {
    pdf.text('BANK / PAYMENT DETAILS', left + 8, cursorY + 60, { font: 'F2', size: 7.5, color: [0.35, 0.43, 0.48] });
    wrapText(bankLine, 48).slice(0, 2).forEach((ln, i) => {
      pdf.text(ln, left + 8, cursorY + 71 + i * 10, { font: 'F1', size: 7.5 });
    });
  }

  pdf.rect(sumX, cursorY, sumW, 90, { stroke: [0.85, 0.89, 0.91] });
  const rows = [
    ['Taxable Subtotal', fmtMoney(invoice.subtotal)],
    ...(invoice.isInterState
      ? [['IGST', fmtMoney(invoice.taxBreakdown?.igst || 0)]]
      : [
          ['CGST', fmtMoney(invoice.taxBreakdown?.cgst || 0)],
          ['SGST / UTGST', fmtMoney(invoice.taxBreakdown?.sgst || 0)],
        ]),
  ];
  if (Number(invoice.shippingCharge) > 0) rows.push(['Shipping', fmtMoney(invoice.shippingCharge)]);
  if (Number(invoice.discountTotal) > 0) rows.push(['Discount', `- ${fmtMoney(invoice.discountTotal)}`]);

  let ry = cursorY + 14;
  rows.forEach(([k, v]) => {
    pdf.text(k, sumX + 8, ry, { font: 'F1', size: 8 });
    pdf.text(v, right - 8, ry, { font: 'F1', size: 8, align: 'right' });
    ry += 12;
  });
  pdf.line(sumX, cursorY + 64, right, cursorY + 64, [0.09, 0.23, 0.28], 1);
  pdf.text('GRAND TOTAL', sumX + 8, cursorY + 77, { font: 'F2', size: 9, color: [0.09, 0.23, 0.28] });
  pdf.text(fmtMoney(invoice.totalAmount), right - 8, cursorY + 77, { font: 'F2', size: 10, color: [0.09, 0.23, 0.28], align: 'right' });

  cursorY += 106;
  const showSignature = seller.showSignature !== false && payPrefs.showSignature !== false;
  if (showSignature) {
    const sigText = seller.signatureName
      ? `${seller.signatureName} (${seller.signatureDesignation || 'Authorized Signatory'})`
      : (seller.signatureDesignation || 'Authorized Signatory');
    pdf.text(`For ${seller.legalName || seller.name || 'Company'}`, right - 8, cursorY + 10, { font: 'F2', size: 8, align: 'right' });
    pdf.text(sigText, right - 8, cursorY + 34, { font: 'F1', size: 8, align: 'right' });
  }

  const termsText = [invoice.terms, seller.returnPolicy, seller.additionalInstructions].filter(Boolean).join(' | ');
  if (termsText) {
    pdf.text('Terms & Instructions:', left, cursorY + 10, { font: 'F2', size: 8 });
    wrapText(termsText, 58).slice(0, 3).forEach((ln, i) => {
      pdf.text(ln, left, cursorY + 21 + i * 10, { font: 'F1', size: 7.5, color: [0.35, 0.4, 0.45] });
    });
  }

  return pdf.toBuffer();
}

function buildReceiptPdfBuffer(payment, invoice, company, { numberToIndianWords, logoAssetBuffer = null }) {
  const pdf = new PdfCanvas(595.28, 420.94); // A5 landscape / half-A4 voucher
  const left = 28;
  const right = 567;
  const w = right - left;
  const seller = invoice?.sellerSnapshot || company || {};
  const buyer = invoice?.buyerSnapshot || invoice?.customer || {};

  pdf.rect(left, 24, w, 52, { fill: [0.09, 0.23, 0.28] });
  let rHeaderLeft = left + 12;
  if (logoAssetBuffer && seller.showLogoOnInvoice !== false) {
    pdf.rect(left + 10, 31, 38, 38, { fill: [1, 1, 1] });
    if (pdf.drawLogo(logoAssetBuffer, left + 12, 33, 34, 34)) {
      rHeaderLeft = left + 56;
    }
  }
  pdf.text(seller.legalName || seller.name || 'Company', rHeaderLeft, 42, { font: 'F2', size: 13, color: [1, 1, 1] });
  pdf.text(seller.gstin ? `GSTIN: ${seller.gstin}` : (seller.city || ''), rHeaderLeft, 56, { font: 'F1', size: 8, color: [0.85, 0.9, 0.92] });
  pdf.text('PAYMENT RECEIPT VOUCHER', right - 12, 42, { font: 'F2', size: 12, color: [1, 1, 1], align: 'right' });
  pdf.text(`Receipt No: ${payment.receiptNumber}`, right - 12, 56, { font: 'F2', size: 9, color: [0.92, 0.96, 0.98], align: 'right' });

  pdf.rect(left, 88, w, 68, { fill: [0.93, 0.96, 0.97], stroke: [0.8, 0.87, 0.89] });
  pdf.text(`Received From: ${buyer.companyName || buyer.name || 'Customer'}`, left + 12, 106, { font: 'F2', size: 10 });
  pdf.text(`Against Invoice: ${invoice?.invoiceNumber || '-'}  |  Date: ${new Date(payment.paymentDate).toLocaleDateString('en-IN')}`, left + 12, 121, { font: 'F1', size: 8.5 });
  pdf.text(`Amount Received: ${fmtMoney(payment.amount)}`, right - 12, 114, { font: 'F2', size: 13, color: [0.09, 0.23, 0.28], align: 'right' });
  pdf.text(`Words: ${numberToIndianWords(payment.amount)}`, left + 12, 140, { font: 'F1', size: 8 });

  const details = [
    ['Payment Mode', String(payment.paymentMethod || '').replace(/_/g, ' ')],
    ['Reference / UTR / Cheque', payment.transactionReference || payment.chequeNumber || 'Counter Settlement'],
    ['Bank / Payer', [payment.bankName, payment.payerDetails].filter(Boolean).join(' - ') || '-'],
    ['Status', payment.status || 'SUCCESS'],
    ['Notes', payment.notes || '-'],
  ];
  let y = 172;
  details.forEach(([k, v]) => {
    pdf.line(left, y + 16, right, y + 16, [0.9, 0.92, 0.94], 0.5);
    pdf.text(k, left + 8, y + 10, { font: 'F2', size: 8.5 });
    pdf.text(String(v).slice(0, 70), left + 160, y + 10, { font: 'F1', size: 8.5 });
    y += 22;
  });

  const receiptShowSig = seller.showSignature !== false && seller.paymentSettings?.showSignature !== false;
  if (receiptShowSig) {
    const receiptSig = seller.signatureName
      ? `${seller.signatureName} (${seller.signatureDesignation || 'Authorized Signatory'})`
      : (seller.signatureDesignation || 'Authorized Signatory');
    pdf.text(`For ${seller.legalName || seller.name || 'Company'}`, right - 8, 350, { font: 'F2', size: 8.5, align: 'right' });
    pdf.text(receiptSig, right - 8, 376, { font: 'F1', size: 8, align: 'right' });
  }

  return pdf.toBuffer();
}

function buildValuationPdfBuffer({ company, summary, selectedWarehouse, warehouses, rows }) {
  const pdf = new PdfCanvas(595.28, 841.89); // A4 portrait
  const left = 28;
  const right = 567;
  const w = right - left;

  const companyName = company?.billingSettings?.legalName || company?.name || 'KarkhanaFlow Company';
  const scopeLabel = selectedWarehouse
    ? `${selectedWarehouse.name}${selectedWarehouse.code ? ` (${selectedWarehouse.code})` : ''}`
    : 'All Authorized Warehouses';

  // Header Banner
  pdf.rect(left, 24, w, 58, { fill: [0.16, 0.14, 0.13] });
  pdf.text(companyName, left + 12, 42, { font: 'F2', size: 13, color: [1, 0.96, 0.9] });
  pdf.text(`Inventory Valuation Report (FIFO Costing) — ${scopeLabel}`, left + 12, 58, {
    font: 'F1', size: 9, color: [0.95, 0.78, 0.68],
  });
  pdf.text(`Generated: ${new Date().toLocaleDateString('en-IN')}`, right - 12, 42, {
    font: 'F1', size: 8.5, color: [1, 0.96, 0.9], align: 'right',
  });

  // Summary Block
  pdf.rect(left, 92, w, 56, { fill: [0.98, 0.97, 0.95], stroke: [0.85, 0.8, 0.75] });
  pdf.text(`Total Inventory Value: ${fmtMoney(summary.totalValue)}`, left + 12, 110, { font: 'F2', size: 10.5 });
  pdf.text(
    `Unique Products: ${summary.uniqueProductCount}  |  Warehouses: ${summary.warehouseCount}`,
    left + 12,
    126,
    { font: 'F1', size: 8.5 }
  );
  const unitText = (summary.byUnit || [])
    .map((u) => `${Number(u.totalQuantity).toLocaleString('en-IN', { maximumFractionDigits: 4 })} ${u.unitOfMeasure}`)
    .join(', ') || '0 units';
  pdf.text(`Physical Units: ${unitText}`.slice(0, 92), left + 12, 139, { font: 'F1', size: 8 });

  let y = 166;
  const ensureSpace = (needed = 40) => {
    if (y + needed > 805) {
      pdf.newPage();
      y = 36;
    }
  };

  if (Array.isArray(warehouses) && warehouses.length > 0 && !selectedWarehouse) {
    pdf.text('Warehouse Breakdown', left, y, { font: 'F2', size: 10 });
    y += 12;
    pdf.rect(left, y, w, 18, { fill: [0.94, 0.91, 0.88] });
    pdf.text('Warehouse', left + 6, y + 12, { font: 'F2', size: 8 });
    pdf.text('Code', left + 185, y + 12, { font: 'F2', size: 8 });
    pdf.text('SKUs', left + 275, y + 12, { font: 'F2', size: 8, align: 'right' });
    pdf.text('Value', left + 435, y + 12, { font: 'F2', size: 8, align: 'right' });
    pdf.text('Share %', right - 8, y + 12, { font: 'F2', size: 8, align: 'right' });
    y += 20;

    warehouses.forEach((wh) => {
      ensureSpace(20);
      pdf.line(left, y + 16, right, y + 16, [0.92, 0.9, 0.88], 0.5);
      pdf.text(String(wh.name || '-').slice(0, 34), left + 6, y + 11, { font: 'F1', size: 8 });
      pdf.text(String(wh.code || '-').slice(0, 14), left + 185, y + 11, { font: 'F1', size: 8 });
      pdf.text(String(wh.uniqueProductCount || 0), left + 275, y + 11, { font: 'F1', size: 8, align: 'right' });
      pdf.text(fmtMoney(wh.totalValue), left + 435, y + 11, { font: 'F1', size: 8, align: 'right' });
      pdf.text(`${Number(wh.contributionPercent || 0).toFixed(1)}%`, right - 8, y + 11, { font: 'F1', size: 8, align: 'right' });
      y += 18;
    });
    y += 14;
  }

  ensureSpace(46);
  pdf.text(`Product Valuation (${rows.length} line items)`, left, y, { font: 'F2', size: 10 });
  y += 12;
  pdf.rect(left, y, w, 18, { fill: [0.94, 0.91, 0.88] });
  pdf.text('Product / SKU', left + 6, y + 12, { font: 'F2', size: 8 });
  pdf.text('Warehouse', left + 185, y + 12, { font: 'F2', size: 8 });
  pdf.text('Qty & Unit', left + 315, y + 12, { font: 'F2', size: 8, align: 'right' });
  pdf.text('Avg Cost', left + 395, y + 12, { font: 'F2', size: 8, align: 'right' });
  pdf.text('Total Value', right - 8, y + 12, { font: 'F2', size: 8, align: 'right' });
  y += 20;

  rows.forEach((row) => {
    ensureSpace(20);
    pdf.line(left, y + 16, right, y + 16, [0.92, 0.9, 0.88], 0.5);
    const prodLabel = `${row.product?.name || '-'} (${row.product?.sku || '-'})`;
    pdf.text(prodLabel.slice(0, 34), left + 6, y + 11, { font: 'F1', size: 7.8 });
    pdf.text(String(row.warehouse?.name || '-').slice(0, 22), left + 185, y + 11, { font: 'F1', size: 7.8 });
    pdf.text(
      `${Number(row.totalQuantity || 0).toLocaleString('en-IN', { maximumFractionDigits: 4 })} ${row.product?.unitOfMeasure || 'Units'}`.slice(0, 18),
      left + 315,
      y + 11,
      { font: 'F1', size: 7.8, align: 'right' }
    );
    pdf.text(fmtMoney(row.avgUnitCost), left + 395, y + 11, { font: 'F1', size: 7.8, align: 'right' });
    pdf.text(fmtMoney(row.totalValue), right - 8, y + 11, { font: 'F2', size: 7.8, align: 'right' });
    y += 18;
  });

  return pdf.toBuffer();
}

module.exports = {
  buildInvoicePdfBuffer,
  buildReceiptPdfBuffer,
  buildValuationPdfBuffer,
};
