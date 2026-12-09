// 1% 웹판: 아이폰·갤럭시 스크린샷의 배터리를 찾아 다시 그린다. 모든 처리는 브라우저 안에서만 한다.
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

  // 배경과 threshold보다 다른 픽셀을 모아 8방향 연결 덩어리로 묶는다 (x0부터 rw×rh 영역)
  function scan(img, x0, rw, rh, bgAt, threshold) {
    const mask = new Uint8Array(rw * rh);
    for (let y = 0; y < rh; y++) for (let x = 0; x < rw; x++) {
      const p = rgbAt(img, x0 + x, y), bg = bgAt(x);
      mask[y * rw + x] = Math.max(Math.abs(p[0] - bg[0]), Math.abs(p[1] - bg[1]), Math.abs(p[2] - bg[2])) > threshold ? 1 : 0;
    }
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
        c.w = c.maxX - c.minX + 1; c.h = c.maxY - c.minY + 1;
        c.cx = (c.minX + c.maxX + 1) / 2; c.cy = (c.minY + c.maxY + 1) / 2;
        c.rect = { x: c.minX, y: c.minY, w: c.w, h: c.h };
        comps.push(c);
      }
    }
    return { mask, comps };
  }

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

    const { mask, comps } = scan(img, x0, rw, rh, x => colBg[x], 60);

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
    if (opt.platform === 'android') return renderGalaxy(ctx, img, box, opt);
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

  // ---------- 갤럭시: Android 앱의 BatteryDetector.kt / BatteryRenderer.kt를 옮긴 것 ----------
  const G_FONT = 'Roboto, "SamsungOne", system-ui, sans-serif';
  const rectLTRB = (l, t, r, b) => ({ x: l, y: t, w: r - l, h: b - t });

  function defaultBoxGalaxy(W) {
    return { box: { right: W * 0.955, centerY: W * 0.045, height: W * 0.036 }, style: 'vertical' };
  }

  // 대비를 낮춰 가며 찾고, 낮은 대비에서 찾은 게 앞 결과를 감싸는 더 큰 배터리면 그쪽을 씀
  // (앞 결과는 배터리 안쪽 숫자였던 것. 예: 거의 흰 배경 위 흰 알약 배터리)
  function detectGalaxy(img) {
    let best = null;
    for (const t of [60, 35, 18]) {
      const r = detectGalaxyAt(img, t);
      if (!r) continue;
      if (!best) { best = r; continue; }
      const i = best.body, o = r.body;
      if (contains(o, { x: i.x + i.w / 2, y: i.y + i.h / 2, w: 0, h: 0 }) && o.w * o.h > i.w * i.h * 1.5) best = r;
    }
    return best;
  }

  function detectGalaxyAt(img, threshold) {
    const W = img.width, fw = W;
    const x0 = Math.floor(fw * 0.55), rw = W - x0, rh = Math.min(img.height, Math.floor(fw * 0.12));
    if (rw < 10 || rh < 10) return null;
    const R = [], G = [], B = [];
    for (let y = 0; y < rh; y += 3) for (let x = 0; x < rw; x += 3) {
      const p = rgbAt(img, x0 + x, y); R.push(p[0]); G.push(p[1]); B.push(p[2]);
    }
    const bg = [median(R), median(G), median(B)];
    const { mask, comps } = scan(img, x0, rw, rh, () => bg, threshold);

    // 배터리 후보: 세로형(One UI) 또는 가로형. 상태바 줄 안에 있는 것만
    let body = null;
    for (const c of comps) {
      const a = c.w / c.h, fill = c.count / (c.w * c.h);
      const ok = c.cy < fw * 0.075 && c.maxY < rh - 2 && fill > 0.15 &&
        ((a >= 0.38 && a <= 0.8 && c.h >= fw * 0.02 && c.h <= fw * 0.065) ||
         // 가로형: 압축된 스크린샷은 가장자리가 번져 뭉툭하게 잡혀서 1.3부터
         (a >= 1.3 && a <= 3.0 && c.h >= fw * 0.012 && c.h <= fw * 0.05));
      if (ok && (!body || c.maxX > body.maxX)) body = c;
    }
    if (!body) return null;
    const vertical = body.w < body.h;

    // 꼭지 (세로형: 위, 가로형: 오른쪽)
    let icon = body.rect, nubFound = false;
    for (const c of comps) {
      if (c === body) continue;
      const isNub = vertical
        ? c.maxY <= body.minY + 1 && body.minY - c.maxY <= body.w * 0.5 && c.cx > body.minX && c.cx < body.maxX && c.w < body.w * 0.8
        : c.minX >= body.maxX - 1 && c.minX - body.maxX <= body.h * 0.6 && c.cy > body.minY && c.cy < body.maxY && c.h < body.h * 0.7;
      if (isNub) { icon = union(icon, c.rect); nubFound = true; }
    }
    // 꼭지가 대비가 약해 못 찾았으면 원래 꼭지 자리까지 지움
    if (!nubFound) {
      if (vertical) { const top = body.minY - body.w * 0.22; icon = rectLTRB(icon.x, top, icon.x + icon.w, icon.y + icon.h); }
      else icon = rectLTRB(icon.x, icon.y, body.maxX + 1 + body.h * 0.26, icon.y + icon.h);
    }

    // 왼쪽 퍼센트 숫자 ("87%")
    let group = icon, capH = 0, textRight = 0, hadText = false, changed = true;
    const iconH = icon.h;
    while (changed) {
      changed = false;
      for (const c of comps) {
        const r = c.rect;
        if (contains(group, r)) continue;
        const gap = group.x - (r.x + r.w);
        const vOverlap = r.y < icon.y + icon.h && r.y + r.h > icon.y;
        // 신호 막대처럼 아주 가는 세로줄은 빼고, 숫자는 키가 비슷함
        const glyphLike = c.h <= iconH * 0.95 && c.w <= c.h * 1.3 && c.h >= iconH * 0.1 && c.w >= c.h * 0.22;
        const sameHeight = !hadText || (c.h >= capH * 0.7 && c.h <= capH * 1.3);
        if (gap >= 0 && gap <= iconH * 0.45 && vOverlap && glyphLike && sameHeight && icon.x - r.x <= iconH * 3) {
          if (!hadText) textRight = r.x + r.w;
          group = union(group, r); capH = Math.max(capH, c.h); hadText = true; changed = true;
        }
      }
    }

    // 원래 아이콘이 배경보다 밝은지 (중앙값: 흰 알약 안 검은 숫자에 휘둘리지 않게)
    const lums = [];
    for (let y = body.minY; y <= body.maxY; y++) for (let x = body.minX; x <= body.maxX; x++) {
      if (mask[y * rw + (x - x0)]) lums.push(lum(rgbAt(img, x, y)));
    }
    const bodyFill = body.count / (body.w * body.h);
    // 가로형인데 옆 숫자가 없고 속이 꽉 찬 알약 = 숫자가 배터리 안에 있는 스타일
    const style = vertical ? 'vertical' : (!hadText && bodyFill > 0.5) ? 'inside' : 'horizontal';
    const box = {
      right: icon.x + icon.w, centerY: icon.y + icon.h / 2,
      height: vertical ? iconH : body.h / 0.62, original: group,
    };
    if (lums.length) box.iconIsLight = median(lums) > lum(bg);
    if (hadText) { box.textCapHeight = capH; box.textGap = icon.x - textRight; }
    if (!vertical) { box.bodyWidth = body.w; box.bodyHeight = body.h; }
    return { box, style, body: body.rect };
  }

  function layoutGalaxy(ctx, box, opt) {
    const h = box.height, cy = box.centerY;
    let icon, nub;
    if (opt.style === 'vertical') {
      const w = h * 0.54, nubH = h * 0.1, nubW = w * 0.44;
      icon = rectLTRB(box.right - w, cy - h / 2 + nubH, box.right, cy + h / 2);
      const icx = icon.x + w / 2;
      nub = rectLTRB(icx - nubW / 2, cy - h / 2, icx + nubW / 2, icon.y + h * 0.05);
    } else {
      const bh = box.bodyHeight || h * 0.62, bw = box.bodyWidth || h * 1.15;
      const nubW = bh * 0.11, nubH = bh * 0.42, gap = bh * 0.15;
      nub = rectLTRB(box.right - nubW, cy - nubH / 2, box.right, cy + nubH / 2);
      icon = rectLTRB(nub.x - gap - bw, cy - bh / 2, nub.x - gap, cy + bh / 2);
    }
    let size = h * 0.85;
    if (box.textCapHeight) size *= box.textCapHeight / capOf(ctx, `400 ${size}px ${G_FONT}`);
    const font = `400 ${size}px ${G_FONT}`, cap = capOf(ctx, font);
    let total = union(icon, nub), text = null;
    if (opt.showPercent && opt.style !== 'inside') {
      const str = opt.level + '%';
      ctx.font = font;
      const w = ctx.measureText(str).width;
      const x = icon.x - (box.textGap != null ? box.textGap : h * 0.22) - w;
      text = { str, x, baseline: cy + cap / 2, font };
      total = union(total, { x, y: cy - cap / 2, w, h: cap });
    }
    return { icon, nub, text, total };
  }

  function renderGalaxy(ctx, img, box, opt) {
    const L = layoutGalaxy(ctx, box, opt), pad = box.height * 0.2;
    let r = L.total;
    if (box.original) r = union(r, box.original);
    const erase = { x: r.x - pad, y: r.y - pad, w: r.w + pad * 2, h: r.h + pad * 2 };
    inpaint(ctx, img, erase);

    const bgc = medianAround(img, erase), bg = `rgb(${bgc})`;
    const light = opt.colorMode === 'white' ? true : opt.colorMode === 'black' ? false
      : (box.iconIsLight != null ? box.iconIsLight : lum(bgc) / 255 <= 0.55);
    const fg = a => light ? `rgba(255,255,255,${a})` : `rgba(0,0,0,${a})`;
    const level = Math.min(Math.max(opt.level, 1), 100);
    const fillColor = opt.lowPower ? '#ffb300' : level <= 15 ? '#f2362b' : fg(1);
    const I = L.icon, vertical = opt.style === 'vertical', inside = opt.style === 'inside';
    const radius = vertical ? I.w * 0.24 : I.h * (inside ? 0.36 : 0.24);

    ctx.fillStyle = fg(0.35); // 꼭지
    ctx.beginPath(); ctx.roundRect(L.nub.x, L.nub.y, L.nub.w, L.nub.h, L.nub.w * 0.25); ctx.fill();

    ctx.save(); // 본체(반투명) + 잔량
    ctx.beginPath(); ctx.roundRect(I.x, I.y, I.w, I.h, radius); ctx.clip();
    ctx.fillStyle = fg(inside ? 0.6 : 0.35); ctx.fillRect(I.x, I.y, I.w, I.h);
    let filled;
    if (vertical) { const fh = Math.max(I.h * level / 100, I.h * 0.08); filled = { x: I.x, y: I.y + I.h - fh, w: I.w, h: fh }; }
    else filled = { x: I.x, y: I.y, w: Math.max(I.w * level / 100, I.w * 0.06), h: I.h };
    ctx.fillStyle = fillColor; ctx.fillRect(filled.x, filled.y, filled.w, filled.h);
    ctx.restore();

    if (inside && opt.showPercent) { // 안 채운 부분은 아이콘 색, 채운 부분은 배경색(뚫린 느낌)
      const font = `700 ${I.h * 0.8}px ${G_FONT}`, cap = capOf(ctx, font), str = String(level);
      ctx.font = font; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
      const tx = I.x + I.w / 2, ty = I.y + I.h / 2 + cap / 2;
      ctx.save(); ctx.beginPath(); ctx.rect(filled.x + filled.w, I.y, I.w - filled.w, I.h); ctx.clip();
      ctx.fillStyle = light ? '#1f1f1f' : '#fff'; ctx.fillText(str, tx, ty); ctx.restore();
      ctx.save(); ctx.beginPath(); ctx.rect(filled.x, filled.y, filled.w, filled.h); ctx.clip();
      ctx.fillStyle = bg; ctx.fillText(str, tx, ty); ctx.restore();
    }
    if (L.text) {
      ctx.font = L.text.font; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = fg(1); ctx.fillText(L.text.str, L.text.x, L.text.baseline);
    }
  }

  root.OnePercent = { detect, defaultBox, render, detectGalaxy, defaultBoxGalaxy };
})(window);
