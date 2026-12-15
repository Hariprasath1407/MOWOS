'use strict';

// ESC/POS byte constants
const ESC = 0x1b;
const GS = 0x1d;

const CMD = {
  INIT: Buffer.from([ESC, 0x40]),
  ALIGN_LEFT: Buffer.from([ESC, 0x61, 0x00]),
  ALIGN_CENTER: Buffer.from([ESC, 0x61, 0x01]),
  ALIGN_RIGHT: Buffer.from([ESC, 0x61, 0x02]),
  BOLD_ON: Buffer.from([ESC, 0x45, 0x01]),
  BOLD_OFF: Buffer.from([ESC, 0x45, 0x00]),
  SIZE_NORMAL: Buffer.from([GS, 0x21, 0x00]),
  SIZE_DOUBLE_H: Buffer.from([GS, 0x21, 0x01]),
  SIZE_DOUBLE_WH: Buffer.from([GS, 0x21, 0x11]),
  FEED_3: Buffer.from('\n\n\n', 'ascii'),
  CUT_PARTIAL: Buffer.from([GS, 0x56, 0x42, 0x10]),
};

function getLineWidth(paperWidth) {
  return paperWidth === '58mm' ? 32 : 48;
}

function rule(char, width) {
  return char.repeat(width);
}

function padCenter(text, width) {
  const clean = String(text || '').slice(0, width);
  const left = Math.max(0, Math.floor((width - clean.length) / 2));
  return ' '.repeat(left) + clean;
}

function twoCol(leftText, rightText, width) {
  const right = String(rightText || '');
  const maxLeft = Math.max(1, width - right.length - 1);
  const left = String(leftText || '').slice(0, maxLeft);
  const space = Math.max(1, width - left.length - right.length);
  return `${left}${' '.repeat(space)}${right}`;
}

function wrapText(text, width, prefix = '') {
  const str = String(text || '').trim();
  if (!str) return [];
  const words = str.split(/\s+/);
  const lines = [];
  let cur = prefix;
  for (const w of words) {
    if (cur.length + w.length + 1 > width && cur.trim().length > 0) {
      lines.push(cur);
      cur = `${' '.repeat(prefix.length)}${w}`;
    } else {
      cur = cur === prefix ? `${prefix}${w}` : `${cur} ${w}`;
    }
  }
  if (cur.trim().length > 0) lines.push(cur);
  return lines;
}

function formatKotPlainText(data, paperWidth = '80mm') {
  const width = getLineWidth(paperWidth);
  const lines = [];
  lines.push(rule('=', width));
  lines.push(padCenter('MEALS ON WHEELS', width));
  lines.push(padCenter('MOW OS KITCHEN', width));
  if (data.isDuplicate) {
    lines.push(padCenter('*** DUPLICATE REPRINT ***', width));
  }
  if (data.ticketType === 'CANCELLATION') {
    lines.push(padCenter('*** CANCELLATION TICKET ***', width));
  } else if (data.ticketType === 'INCREMENTAL') {
    lines.push(padCenter('*** ADDITIONAL ORDER KOT ***', width));
  } else {
    lines.push(padCenter('KITCHEN ORDER TICKET', width));
  }
  lines.push(rule('=', width));
  lines.push(twoCol(`KOT: ${data.kotNumber}`, String(data.source || '').toUpperCase(), width));
  lines.push(`Time: ${data.createdAt}`);
  lines.push(`Table/Token: ${data.tableLabel}`);
  lines.push(rule('-', width));

  // STRICT RULE: KOT NEVER PRINTS PRICES OR TOTALS
  const items = Array.isArray(data.items) ? data.items : [];
  for (const item of items) {
    const qtyPrefix = `${String(item.quantity).padStart(2, ' ')} x `;
    lines.push(...wrapText(item.name, width, qtyPrefix));
    if (item.notes) {
      lines.push(...wrapText(`Note: ${item.notes}`, width, '     '));
    }
  }

  if (data.notes) {
    lines.push(rule('-', width));
    lines.push(...wrapText(`Order Note: ${data.notes}`, width));
  }
  lines.push(rule('=', width));
  return lines.join('\n');
}

function formatReceiptPlainText(data, paperWidth = '80mm') {
  const width = getLineWidth(paperWidth);
  const lines = [];
  lines.push(rule('=', width));
  lines.push(padCenter(data.businessName || 'MEALS ON WHEELS', width));
  lines.push(padCenter('Stop. Scan. Eat. Refresh.', width));
  if (data.isDuplicate) {
    lines.push(padCenter('*** DUPLICATE REPRINT ***', width));
  }
  if (data.address) lines.push(...wrapText(data.address, width));
  if (data.phone) lines.push(padCenter(`Ph: ${data.phone}`, width));
  if (data.fssai) lines.push(padCenter(`FSSAI: ${data.fssai}`, width));
  lines.push(rule('=', width));
  lines.push(`Bill: ${data.billNumber}`);
  lines.push(`Date: ${data.dateTime}`);
  lines.push(`Ref:  ${data.tableOrToken}`);
  lines.push(rule('-', width));

  if (width <= 32) {
    lines.push('Item              Qty     Amount');
  } else {
    lines.push('Item                          Qty         Amount');
  }
  lines.push(rule('-', width));

  const items = Array.isArray(data.items) ? data.items : [];
  const qtyCol = 4;
  const amtCol = 10;
  const nameCol = width - qtyCol - amtCol;
  for (const it of items) {
    const name = String(it.item_name || it.name || '').slice(0, nameCol).padEnd(nameCol, ' ');
    const qty = String(it.quantity).padStart(qtyCol, ' ');
    const amt = `Rs.${Number(it.line_total).toFixed(0)}`.padStart(amtCol, ' ');
    lines.push(`${name}${qty}${amt}`);
  }

  lines.push(rule('-', width));
  lines.push(twoCol('Subtotal:', `Rs.${Number(data.subtotal || 0).toFixed(2)}`, width));
  if (Number(data.discountAmount || 0) > 0) {
    lines.push(twoCol('Discount:', `-Rs.${Number(data.discountAmount).toFixed(2)}`, width));
  }
  if (Number(data.rewardDiscount || 0) > 0) {
    lines.push(twoCol('MOW Rewards:', `-Rs.${Number(data.rewardDiscount).toFixed(2)}`, width));
  }
  if (Number(data.taxAmount || 0) > 0) {
    lines.push(twoCol(`${data.taxLabel || 'GST'} (${data.taxRate || 0}%):`, `Rs.${Number(data.taxAmount).toFixed(2)}`, width));
  }
  lines.push(rule('=', width));
  lines.push(twoCol('TOTAL PAYABLE:', `Rs.${Number(data.finalAmount || 0).toFixed(2)}`, width));
  lines.push(rule('=', width));
  lines.push(`Payment: ${String(data.paymentMethod || '').toUpperCase()} | ${String(data.paymentStatus || 'PAID').toUpperCase()}`);

  if (data.maskedMobile) {
    lines.push(rule('-', width));
    lines.push(padCenter('MOW REWARDS (Eat. Earn. Repeat.)', width));
    lines.push(twoCol('Member:', data.maskedMobile, width));
    lines.push(twoCol('Points Earned:', `+${data.pointsEarned ?? 0}`, width));
    lines.push(twoCol('Points Balance:', `${data.pointsBalance ?? 0}`, width));
  }

  lines.push(rule('-', width));
  lines.push(padCenter('Thank you! Visit Again!', width));
  lines.push(rule('=', width));
  return lines.join('\n');
}

function buildEscPosJobBuffer(job) {
  const paperWidth = job.paperWidth === '58mm' ? '58mm' : '80mm';
  const width = getLineWidth(paperWidth);
  const chunks = [CMD.INIT, CMD.SIZE_NORMAL];

  if (job.jobType === 'kot' || job.jobType === 'cancellation') {
    if (job.templateData) {
      const d = { ...job.templateData, isDuplicate: Boolean(job.isDuplicate || job.templateData.isDuplicate) };
      chunks.push(CMD.ALIGN_CENTER, CMD.BOLD_ON, CMD.SIZE_DOUBLE_H);
      chunks.push(Buffer.from('MEALS ON WHEELS\n', 'ascii'));
      chunks.push(CMD.SIZE_NORMAL);
      if (d.isDuplicate) {
        chunks.push(Buffer.from('*** DUPLICATE REPRINT ***\n', 'ascii'));
      }
      chunks.push(Buffer.from(
        d.ticketType === 'CANCELLATION'
          ? '*** CANCELLATION TICKET ***\n'
          : d.ticketType === 'INCREMENTAL'
            ? '*** ADDITIONAL ORDER KOT ***\n'
            : 'KITCHEN ORDER TICKET\n',
        'ascii'
      ));
      chunks.push(CMD.BOLD_OFF, CMD.ALIGN_LEFT);
      chunks.push(Buffer.from(`${rule('=', width)}\n`, 'ascii'));
      chunks.push(CMD.BOLD_ON);
      chunks.push(Buffer.from(`${twoCol(`KOT: ${d.kotNumber}`, String(d.source || '').toUpperCase(), width)}\n`, 'utf8'));
      chunks.push(Buffer.from(`Table/Token: ${d.tableLabel}\n`, 'utf8'));
      chunks.push(CMD.BOLD_OFF);
      chunks.push(Buffer.from(`Time: ${d.createdAt}\n`, 'utf8'));
      chunks.push(Buffer.from(`${rule('-', width)}\n`, 'ascii'));

      for (const item of d.items || []) {
        chunks.push(CMD.BOLD_ON);
        chunks.push(Buffer.from(`${wrapText(item.name, width, `${String(item.quantity).padStart(2, ' ')} x `).join('\n')}\n`, 'utf8'));
        chunks.push(CMD.BOLD_OFF);
        if (item.notes) {
          chunks.push(Buffer.from(`${wrapText(`Note: ${item.notes}`, width, '     ').join('\n')}\n`, 'utf8'));
        }
      }
      if (d.notes) {
        chunks.push(Buffer.from(`${rule('-', width)}\n`, 'ascii'));
        chunks.push(Buffer.from(`${wrapText(`Order Note: ${d.notes}`, width).join('\n')}\n`, 'utf8'));
      }
      chunks.push(Buffer.from(`${rule('=', width)}\n`, 'ascii'));
    } else {
      const plain = job.isDuplicate && !String(job.text || '').includes('DUPLICATE REPRINT')
        ? `*** DUPLICATE REPRINT ***\n${job.text || ''}`
        : String(job.text || '');
      chunks.push(CMD.ALIGN_LEFT, Buffer.from(`${plain}\n`, 'utf8'));
    }
  } else if (job.jobType === 'receipt') {
    if (job.templateData) {
      const d = { ...job.templateData, isDuplicate: Boolean(job.isDuplicate || job.templateData.isDuplicate) };
      const plain = formatReceiptPlainText(d, paperWidth);
      chunks.push(CMD.ALIGN_LEFT, Buffer.from(`${plain}\n`, 'utf8'));
    } else {
      const plain = job.isDuplicate && !String(job.text || '').includes('DUPLICATE REPRINT')
        ? `*** DUPLICATE REPRINT ***\n${job.text || ''}`
        : String(job.text || '');
      chunks.push(CMD.ALIGN_LEFT, Buffer.from(`${plain}\n`, 'utf8'));
    }
  } else {
    chunks.push(CMD.ALIGN_LEFT, Buffer.from(`${String(job.text || '')}\n`, 'utf8'));
  }

  chunks.push(CMD.FEED_3, CMD.CUT_PARTIAL);
  return Buffer.concat(chunks);
}

module.exports = {
  getLineWidth,
  formatKotPlainText,
  formatReceiptPlainText,
  buildEscPosJobBuffer,
};
