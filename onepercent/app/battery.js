// 1% 웹판: 아이폰 스크린샷의 배터리를 찾아 다시 그린다. 모든 처리는 브라우저 안에서만 한다.
// iOS 앱의 BatteryDetector.swift / BatteryRenderer.swift를 옮긴 것.
(function (root) {
  'use strict';
  const FONT = '-apple-system, "SF Pro Text", "Helvetica Neue", system-ui, sans-serif';

  function rgbAt(img, x, y) {
    const cx = Math.min(Math.max(x, 0), img.width - 1), cy = Math.min(Math.max(y, 0), img.height - 1);
    const i = (cy * img.width + cx) * 4, d = img.data;
    return [d[i], d[i + 1], d[i + 2]];
  }
  const median = a => a.sort((p, q) => p - q)[a.length >> 1];
  const lum = c => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
  const union = (a, b) => {
    const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
    return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
  };
  const contains = (a, b) => b.x >= a.x && b.y >= a.y && b.x + b.w <= a.x + a.w && b.y + b.h <= a.y + a.h;

  function defaultBox(W, H) {
    if (H / W < 1.9) return { box: { right: W * 0.985, centerY: W * 0.0267, height: W * 0.029 }, layout: 'homeButton' };
    return { box: { right: W * 0.911, centerY: W * 0.0804, height: W * 0.0315 }, layout: 'faceID' };
  }

  function detect(img) { return detectWith(img, false) || detectWith(img, true); }

  function detectWith(img, perColumn) {
    const W = img.width, fw = W;
    const layout = img.height / fw < 1.9 ? 'homeButton' : 'faceID';
    const x0 = Math.floor(fw * 0.55), x1 = W - 1;
    const y1 = Math.min(img.height - 1, Math.floor(fw * 0.14));
    const rw = x1 - x0 + 1, rh = y1 + 1;
    if (rw <= 10 || rh <= 10) return null;

    // 배경색: 영역 전체 중앙값, 실패하면 열마다(±6열) 중앙값
    function bgOf(xa, xb, xs, rowStep) {
      const r = [], g = [], b = [];
      for (let x = xa; x <= xb; x += xs) for (let y = 0; y < rh; y += rowStep) {
        const p = rgbAt(img, x0 + x, y); r.push(p[0]); g.push(p[1]); b.push(p[2]);
      }
      return [median(r), median(g), median(b)];
    }
    let colBg;
    if (perColumn) {
      colBg = [];
      for (let x = 0; x < rw; x++) colBg.push(bgOf(Math.max(0, x - 6), Math.min(rw - 1, x + 6), 3, 2));
    } else {
      const one = bgOf(0, rw - 1, 3, 3);
      colBg = new Array(rw).fill(one);
    }

    const mask = new Uint8Array(rw * rh);
    for (let y = 0; y < rh; y++) for (let x = 0; x < rw; x++) {
      const p = rgbAt(img, x0 + x, y), bg = colBg[x];
      mask[y * rw + x] = Math.max(Math.abs(p[0] - bg[0]), Math.abs(p[1] - bg[1]), Math.abs(p[2] - bg[2])) > 60 ? 1 : 0;
    }

    // 연결 요소 (8방향)
    const comps = [], seen = new Uint8Array(rw * rh), stack = [];
    for (let s = 0; s < rw * rh; s++) {
      if (!mask[s] || seen[s]) continue;
      seen[s] = 1; stack.push(s);
      const c = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity, count: 0 };
      while (stack.length) {
        const i = stack.pop(), x = i % rw, y = (i / rw) | 0;
        c.count++;
        c.minX = Math.min(c.minX, x + x0); c.maxX = Math.max(c.maxX, x + x0);
        c.minY = Math.min(c.minY, y); c.maxY = Math.max(c.maxY, y);
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= rw || ny >= rh) continue;
          const j = ny * rw + nx;
          if (mask[j] && !seen[j]) { seen[j] = 1; stack.push(j); }
        }
      }
      if (c.count >= 6) {
        c.w = c.maxX - c.minX + 1; c.h = c.maxY - c.minY + 1; c.cy = (c.minY + c.maxY + 1) / 2;
        c.rect = { x: c.minX, y: c.minY, w: c.w, h: c.h };
        comps.push(c);
      }
    }

    // 배터리 본체: 가로로 긴 둥근 사각형, 상태바 안에서 가장 오른쪽
    let body = null;
    for (const c of comps) {
      const a = c.w / c.h, fill = c.count / (c.w * c.h);
      if (c.h >= fw * 0.017 && c.h <= fw * 0.06 && c.cy < fw * 0.12 && a >= 1.6 && a <= 3.0 && fill > 0.15
          && (!body || c.maxX > body.maxX)) body = c;
    }
    if (!body) return null;

    let group = body.rect;
    for (const c of comps) { // 오른쪽 꼭지
      if (c.minX >= body.maxX - 1 && c.minX - body.maxX <= body.h * 0.5
          && c.cy > body.minY && c.cy < body.maxY && c.h < body.h * 0.7) group = union(group, c.rect);
    }
    const right = group.x + group.w;

    // 홈 버튼 아이폰: 왼쪽 "87%" 숫자도 함께 지움
    let hadText = false, capH = 0, textRight = 0;
    if (layout === 'homeButton') {
      let changed = true;
      while (changed) {
        changed = false;
        for (const c of comps) {
          if (contains(group, c.rect)) continue;
          const gap = group.x - (c.maxX + 1);
          const bt = body.minY, bb = body.maxY + 1;
          const vOverlap = c.minY < bb + body.h * 0.2 && c.maxY + 1 > bt - body.h * 0.2;
          if (gap >= 0 && gap <= body.h * 0.55 && vOverlap && c.h <= body.h * 1.8 && c.h >= body.h * 0.12) {
            if (!hadText) textRight = c.maxX + 1;
            group = union(group, c.rect); capH = Math.max(capH, c.h); hadText = true; changed = true;
          }
        }
      }
    }

    const box = { right, centerY: body.cy, height: body.h, bodyAspect: body.w / body.h, original: group };
    let ls = 0, n = 0;
    for (let y = body.minY; y <= body.maxY; y++) for (let x = body.minX; x <= body.maxX; x++) {
      if (mask[y * rw + (x - x0)]) { ls += lum(rgbAt(img, x, y)); n++; }
    }
    const bg = colBg[((body.minX + body.maxX) >> 1) - x0];
    if (n) box.iconIsLight = ls / n > lum(bg);
    if (hadText) { box.textCapHeight = capH; box.textGap = body.minX - textRight; }
    return { box, layout, hadSideText: hadText };
  }

  // 글자 높이(숫자 기준). canvas엔 capHeight가 없어서 "0"을 재서 쓴다.
  function capOf(ctx, font) { ctx.font = font; return ctx.measureText('0').actualBoundingBoxAscent; }
  const sideFont = s => `600 ${s}px ${FONT}`;
  const insideFont = s => `800 ${s}px ${FONT}`;

  function layoutOf(ctx, box, opt) {
    const h = box.height;
    const nubW = h * 0.12, nubH = h * 0.36, nubGap = h * 0.07;
    const bodyW = h * Math.min(Math.max(box.bodyAspect || 2.08, 1.4), 2.6);
    const nub = { x: box.right - nubW, y: box.centerY - nubH / 2, w: nubW, h: nubH };
    const body = { x: nub.x - nubGap - bodyW, y: box.centerY - h / 2, w: bodyW, h };
    let total = union(body, nub), side = null;
    if (opt.showPercent && opt.layout === 'homeButton') {
      let size = h * 1.05;
      if (box.textCapHeight) size *= box.textCapHeight / capOf(ctx, sideFont(size));
      const font = sideFont(size), cap = capOf(ctx, font);
      const str = opt.level + '%';
      ctx.font = font;
      const w = ctx.measureText(str).width;
      const x = body.x - (box.textGap != null ? box.textGap : h * 0.3) - w;
      side = { str, x, baseline: box.centerY + cap / 2, font };
      total = union(total, { x, y: box.centerY - cap / 2, w, h: cap });
    }
    return { body, nub, side, total };
  }

  function eraseRect(ctx, box, opt) {
    let r = layoutOf(ctx, box, opt).total;
    if (box.original) r = union(r, box.original);
    const pad = box.height * 0.2;
    return { x: r.x - pad, y: r.y - pad, w: r.w + pad * 2, h: r.h + pad * 2 };
  }

  // 사각형 바로 바깥 테두리 픽셀의 중앙값 색
  function medianAround(img, r) {
    const R = [], G = [], B = [];
    const xa = Math.floor(r.x) - 2, xb = Math.ceil(r.x + r.w) + 2, ya = Math.floor(r.y) - 2, yb = Math.ceil(r.y + r.h) + 2;
    const add = (x, y) => { const p = rgbAt(img, x, y); R.push(p[0]); G.push(p[1]); B.push(p[2]); };
    for (let x = xa; x <= xb; x += Math.max(1, ((xb - xa) / 80) | 0)) { add(x, ya); add(x, yb); }
    for (let y = ya; y <= yb; y += Math.max(1, ((yb - ya) / 30) | 0)) { add(xa, y); add(xb, y); }
    return [median(R), median(G), median(B)];
  }

  // 지울 영역을 위/아래 바깥 픽셀 사이 그라데이션으로 채운다
  function inpaint(ctx, img, r, smooth = 2) {
    const x0 = Math.max(0, Math.floor(r.x)), x1 = Math.min(img.width, Math.ceil(r.x + r.w));
    const y0 = Math.max(0, Math.floor(r.y)), y1 = Math.min(img.height, Math.ceil(r.y + r.h));
    const w = x1 - x0, h = y1 - y0;
    if (w <= 0 || h <= 0) return;
    const edge = y => {
      const out = [];
      for (let i = 0; i < w; i++) {
        let a = 0, b = 0, c = 0, n = 0;
        for (let dx = -smooth; dx <= smooth; dx++) for (const yy of [y, y + (y < y0 ? -1 : 1)]) {
          const p = rgbAt(img, x0 + i + dx, yy); a += p[0]; b += p[1]; c += p[2]; n++;
        }
        out.push([a / n, b / n, c / n]);
      }
      return out;
    };
    const top = edge(y0 - 2), bot = edge(y1 + 1);
    const patch = ctx.createImageData(w, h);
    for (let j = 0; j < h; j++) {
      const v = (j + 0.5) / h;
      for (let i = 0; i < w; i++) {
        const k = (j * w + i) * 4, t = top[i], b = bot[i];
        for (let c = 0; c < 3; c++) patch.data[k + c] = Math.round(t[c] * (1 - v) + b[c] * v);
        patch.data[k + 3] = 255;
      }
    }
    ctx.putImageData(patch, x0, y0);
  }

  // source: 원본 그림(Image/ImageBitmap), img: 그 ImageData. canvas에 결과를 그린다.
  function render(canvas, source, img, box, opt) {
    canvas.width = img.width; canvas.height = img.height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(source, 0, 0);
    const erase = eraseRect(ctx, box, opt);
    inpaint(ctx, img, erase);

    const L = layoutOf(ctx, box, opt), h = box.height;
    const bgc = medianAround(img, erase);
    const bg = `rgb(${bgc})`;
    const light = opt.colorMode === 'white' ? true : opt.colorMode === 'black' ? false
      : (box.iconIsLight != null ? box.iconIsLight : lum(bgc) / 255 <= 0.55);
    const fg = a => light ? `rgba(255,255,255,${a})` : `rgba(0,0,0,${a})`;
    const level = Math.min(Math.max(opt.level, 1), 100);
    const fillColor = opt.lowPower ? '#ffcc00' : level <= 20 ? '#ff3b30' : fg(1);
    const radius = h * 0.32;
    const inside = opt.showPercent && opt.layout === 'faceID';

    if (inside) { // iOS 16+: 배터리 안에 숫자
      const B = L.body;
      ctx.save();
      ctx.beginPath(); ctx.roundRect(B.x, B.y, B.w, B.h, radius); ctx.clip();
      ctx.fillStyle = fg(0.35); ctx.fillRect(B.x, B.y, B.w, B.h);
      const fillW = Math.max(B.w * level / 100, h * 0.14);
      ctx.fillStyle = fillColor; ctx.fillRect(B.x, B.y, fillW, h);
      ctx.restore();

      const font = insideFont(h * 0.86), cap = capOf(ctx, font), str = String(level);
      ctx.font = font; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
      const tx = B.x + B.w / 2, ty = B.y + B.h / 2 + cap / 2;
      // 안 채운 부분은 아이콘 색, 채운 부분은 배경색(뚫린 느낌)
      ctx.save(); ctx.beginPath(); ctx.rect(B.x + fillW, B.y, B.w - fillW, h); ctx.clip();
      ctx.fillStyle = fg(1); ctx.fillText(str, tx, ty); ctx.restore();
      ctx.save(); ctx.beginPath(); ctx.rect(B.x, B.y, fillW, h); ctx.clip();
      ctx.fillStyle = bg; ctx.fillText(str, tx, ty); ctx.restore();
    } else { // 테두리형
      const B = L.body, lw = Math.max(1, h * 0.085);
      ctx.beginPath(); ctx.roundRect(B.x + lw / 2, B.y + lw / 2, B.w - lw, B.h - lw, radius - lw / 2);
      ctx.lineWidth = lw; ctx.strokeStyle = fg(0.4); ctx.stroke();
      const ins = lw + h * 0.075, I = { x: B.x + ins, y: B.y + ins, w: B.w - ins * 2, h: B.h - ins * 2 };
      ctx.save();
      ctx.beginPath(); ctx.roundRect(I.x, I.y, I.w, I.h, Math.max(0.5, radius - ins)); ctx.clip();
      ctx.fillStyle = fillColor; ctx.fillRect(I.x, I.y, Math.max(I.w * level / 100, I.h * 0.32), I.h);
      ctx.restore();
      if (L.side) {
        ctx.font = L.side.font; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
        ctx.fillStyle = fg(1); ctx.fillText(L.side.str, L.side.x, L.side.baseline);
      }
    }
    // 꼭지 (오른쪽만 둥글게)
    const N = L.nub;
    ctx.beginPath(); ctx.roundRect(N.x, N.y, N.w, N.h, [0, N.w, N.w, 0]);
    ctx.fillStyle = fg(inside ? 0.35 : 0.4); ctx.fill();
  }

  root.OnePercent = { detect, defaultBox, render };
})(window);
