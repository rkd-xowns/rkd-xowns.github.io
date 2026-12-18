// 1% 웹판: 아이폰·갤럭시 스크린샷의 배터리를 찾아 다시 그린다. 모든 처리는 브라우저 안에서만 한다.
// iOS·Android 앱의 같은 이름 코드(BatteryDetector, BatteryRenderer, AlertRenderer, ClockEdit, IndicatorRemover)를 옮긴 것.
(function (root) {
  'use strict';
  const FONT = '-apple-system, system-ui, "SF Pro Text", "Helvetica Neue", sans-serif';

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
    return { mask, comps: group(mask, rw, rh, x0, 0, 6) };
  }

  // 켜진 픽셀을 8방향 연결 덩어리로 묶는다. 좌표는 (x0, y0)을 더한 이미지 좌표
  function group(mask, rw, rh, x0, y0, minCount) {
    const comps = [], seen = new Uint8Array(rw * rh), stack = [];
    for (let s = 0; s < rw * rh; s++) {
      if (!mask[s] || seen[s]) continue;
      seen[s] = 1; stack.push(s);
      const c = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity, count: 0 };
      while (stack.length) {
        const i = stack.pop(), x = i % rw, y = (i / rw) | 0;
        c.count++;
        c.minX = Math.min(c.minX, x + x0); c.maxX = Math.max(c.maxX, x + x0);
        c.minY = Math.min(c.minY, y + y0); c.maxY = Math.max(c.maxY, y + y0);
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= rw || ny >= rh) continue;
          const j = ny * rw + nx;
          if (mask[j] && !seen[j]) { seen[j] = 1; stack.push(j); }
        }
      }
      if (c.count >= minCount) {
        c.w = c.maxX - c.minX + 1; c.h = c.maxY - c.minY + 1;
        c.cx = (c.minX + c.maxX + 1) / 2; c.cy = (c.minY + c.maxY + 1) / 2;
        c.rect = { x: c.minX, y: c.minY, w: c.w, h: c.h };
        comps.push(c);
      }
    }
    return comps;
  }

  function defaultBox(W, H) {
    if (H / W < 1.9) return { box: { right: W * 0.985, centerY: W * 0.0267, height: W * 0.029 }, layout: 'homeButton' };
    return { box: { right: W * 0.911, centerY: W * 0.0804, height: W * 0.0315 }, layout: 'faceID' };
  }

  // 마지막은 대비를 낮춰 한 번 더(iOS 26 반투명 회색 배터리가 어두운 사진 위에 있으면 차이가 60 언저리, IMG_3528)
  function detect(img) { return detectWith(img, false) || detectWith(img, true) || detectWith(img, true, 40); }

  function detectWith(img, perColumn, t = 60) {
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

    const { mask, comps } = scan(img, x0, rw, rh, x => colBg[x], t);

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
  function inpaint(ctx, img, r, smooth = 2, sides = true) {
    const x0 = Math.max(0, Math.floor(r.x)), x1 = Math.min(img.width, Math.ceil(r.x + r.w));
    const y0 = Math.max(0, Math.floor(r.y)), y1 = Math.min(img.height, Math.ceil(r.y + r.h));
    const w = x1 - x0, h = y1 - y0;
    if (w <= 0 || h <= 0) return;
    // 네 변 바깥 줄을 거리에 반비례해 섞는다(위아래만 섞으면 위·아래 색이 다를 때 네모 자국이 남음)
    const line = (n, at) => {
      const out = [];
      for (let i = 0; i < n; i++) {
        let a = 0, b = 0, c = 0, k = 0;
        for (let d = -smooth; d <= smooth; d++) for (const o of [0, 1]) {
          const p = at(i, d, o); a += p[0]; b += p[1]; c += p[2]; k++;
        }
        out.push([a / k, b / k, c / k]);
      }
      return out;
    };
    const top = line(w, (i, d, o) => rgbAt(img, x0 + i + d, y0 - 2 - o)), bot = line(w, (i, d, o) => rgbAt(img, x0 + i + d, y1 + 1 + o));
    const lft = line(h, (j, d, o) => rgbAt(img, x0 - 2 - o, y0 + j + d)), rgt = line(h, (j, d, o) => rgbAt(img, x1 + 1 + o, y0 + j + d));
    const patch = ctx.createImageData(w, h);
    for (let j = 0; j < h; j++) {
      for (let i = 0; i < w; i++) {
        const k = (j * w + i) * 4, wt = 1 / (j + 1), wb = 1 / (h - j), wl = sides ? 1 / (i + 1) : 0, wr = sides ? 1 / (w - i) : 0, sum = wt + wb + wl + wr;
        for (let c = 0; c < 3; c++) patch.data[k + c] = Math.round((top[i][c] * wt + bot[i][c] * wb + lft[j][c] * wl + rgt[j][c] * wr) / sum);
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
    (opt.platform === 'android' ? renderGalaxy : renderIPhone)(ctx, img, box, opt);
    if (opt.clock) drawClock(ctx, img, opt.clock, opt);
    if (opt.alert) (opt.platform === 'android' ? drawAlertGalaxy : drawAlert)(ctx, Math.min(Math.max(opt.level, 1), 100), opt.alert);
  }

  function renderIPhone(ctx, img, box, opt) {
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

  // ---------- 배터리 부족 알림창: iOS 앱의 AlertRenderer.swift를 옮긴 것 ----------
  const ALERT_TEXT = {
    ko: { title: '배터리 부족', msg: n => `배터리 잔량 ${n}%`, close: '닫기', low: '저전력 모드' },
    en: { title: 'Low Battery', msg: n => `${n}% battery remaining.`, close: 'Close', low: 'Low Power Mode' },
  };

  // 애플식 둥근 모서리(원호보다 완만함). UIBezierPath(roundedRect:)의 곡선 값
  function smoothRect(R, r) {
    const p = new Path2D(), cx = R.x + R.w / 2, cy = R.y + R.h / 2;
    // 모서리마다 (가로 방향, 세로 방향)으로 뒤집어 시계 방향으로 잇는다
    [[1, -1, 0], [1, 1, 1], [-1, 1, 0], [-1, -1, 1]].forEach(([sx, sy, swap], i) => {
      const at = (a, b) => { if (swap) [a, b] = [b, a]; return [cx + sx * (R.w / 2 - a * r), cy + sy * (R.h / 2 - b * r)]; };
      p[i ? 'lineTo' : 'moveTo'](...at(1.5287, 0));
      p.bezierCurveTo(...at(1.0885, 0), ...at(0.8684, 0), ...at(0.6315, 0.0749));
      p.bezierCurveTo(...at(0.3728, 0.1691), ...at(0.1691, 0.3728), ...at(0.0749, 0.6315));
      p.bezierCurveTo(...at(0, 0.8684), ...at(0, 1.0885), ...at(0, 1.5287));
    });
    p.closePath();
    return p;
  }

  // 카드 뒤를 흐리게. Safari는 ctx.filter가 안 돼서 줄인 그림을 직접 흐린 뒤 늘려 그린다
  function blurBehind(ctx, R, path, sigma) {
    const pad = sigma * 3, W = ctx.canvas.width, H = ctx.canvas.height;
    const x0 = Math.max(0, Math.floor(R.x - pad)), y0 = Math.max(0, Math.floor(R.y - pad));
    const cw = Math.min(W, Math.ceil(R.x + R.w + pad)) - x0, ch = Math.min(H, Math.ceil(R.y + R.h + pad)) - y0;
    const k = Math.max(1, sigma / 3.46); // 폭 7 상자 흐림 3번 = sigma 3.46
    const w = Math.max(1, Math.round(cw / k)), h = Math.max(1, Math.round(ch / k));
    const src = ctx.getImageData(x0, y0, cw, ch).data;
    let a = new Float32Array(w * h * 3);
    const n = new Float32Array(w * h);
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
      const j = ((y * h / ch) | 0) * w + ((x * w / cw) | 0), i = (y * cw + x) * 4;
      n[j]++;
      for (let c = 0; c < 3; c++) a[j * 3 + c] += src[i + c];
    }
    for (let j = 0; j < a.length; j++) a[j] /= n[(j / 3) | 0];
    const clamp = (v, m) => Math.min(Math.max(v, 0), m);
    for (let pass = 0; pass < 6; pass++) { // 가로·세로 번갈아
      const b = new Float32Array(a.length), dx = pass % 2 ? 0 : 1, dy = 1 - dx;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let d = -3; d <= 3; d++) {
        const i = clamp(y + d * dy, h - 1) * w + clamp(x + d * dx, w - 1), j = y * w + x;
        for (let c = 0; c < 3; c++) b[j * 3 + c] += a[i * 3 + c] / 7;
      }
      a = b;
    }
    const small = document.createElement('canvas');
    small.width = w; small.height = h;
    const sctx = small.getContext('2d'), out = sctx.createImageData(w, h);
    for (let j = 0; j < w * h; j++) {
      const p = [a[j * 3], a[j * 3 + 1], a[j * 3 + 2]], l = lum(p);
      for (let c = 0; c < 3; c++) out.data[j * 4 + c] = l + (p[c] - l) * 1.4; // 채도 1.4배
      out.data[j * 4 + 3] = 255;
    }
    sctx.putImageData(out, 0, 0);
    ctx.save();
    ctx.clip(path);
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(small, x0, y0, cw, ch);
    ctx.restore();
  }

  function drawAlert(ctx, level, o) {
    const W = ctx.canvas.width, H = ctx.canvas.height, dark = o.dark;
    const u = H / W < 1.9 ? W / 375 : W / 400; // 1pt당 픽셀
    const T = ALERT_TEXT[o.lang] || ALERT_TEXT.en;
    const primary = dark ? '#fff' : '#000';
    const font = (weight, pt) => `${weight} ${pt * u}px ${FONT}`;
    const ASC = 0.952, LINE = 1.193; // SF 글꼴의 위 높이와 줄 높이(글자 크기 1 기준)
    const text = (str, weight, pt, color, x, top) => {
      ctx.font = font(weight, pt); ctx.fillStyle = color; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
      ctx.fillText(str, x, top + ASC * pt * u);
    };
    const centered = (str, weight, pt, color, x, y, w, h) => {
      ctx.font = font(weight, pt);
      const tw = ctx.measureText(str).width;
      if (tw > w * 0.92) pt *= w * 0.92 / tw; // 칸을 넘으면 글자를 줄임
      ctx.font = font(weight, pt); ctx.fillStyle = color; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
      ctx.fillText(str, x + w / 2, y + h / 2 + (ASC - LINE / 2) * pt * u);
    };

    ctx.fillStyle = `rgba(0,0,0,${dark ? 0.28 : 0.14})`; // 뒤 화면 살짝 어둡게
    ctx.fillRect(0, 0, W, H);

    if (o.style === 'glass') { // iOS 26
      const w = Math.min(318 * u, W - 32 * u), h = 152 * u;
      const C = { x: (W - w) / 2, y: H / 2 - h / 2 + 14 * u, w, h }, path = smoothRect(C, 34 * u);
      blurBehind(ctx, C, path, 14 * u);
      ctx.fillStyle = dark ? 'rgba(20,20,20,.62)' : 'rgba(255,255,255,.55)'; ctx.fill(path);
      ctx.lineWidth = Math.max(1, u); ctx.strokeStyle = `rgba(255,255,255,${dark ? 0.1 : 0.65})`; ctx.stroke(path);
      text(T.title, 700, 17, primary, C.x + 30 * u, C.y + 20 * u);
      text(T.msg(level), 400, 15, dark ? 'rgba(255,255,255,.55)' : 'rgba(0,0,0,.45)', C.x + 30 * u, C.y + 48 * u);
      const inset = 15 * u, gap = 8 * u, bh = 47 * u, bw = (w - inset * 2 - gap) / 2, by = C.y + h - inset - bh;
      [T.close, T.low].forEach((t, i) => {
        const x = C.x + inset + i * (bw + gap);
        ctx.fillStyle = dark ? 'rgba(255,255,255,.12)' : 'rgba(0,0,0,.08)';
        ctx.beginPath(); ctx.roundRect(x, by, bw, bh, bh / 2); ctx.fill();
        centered(t, 400, 17, primary, x, by, bw, bh);
      });
      return;
    }

    // iOS 18 이하
    const w = 270 * u, btn = 44 * u, titleH = 17 * LINE * u, msgH = 13 * LINE * u;
    const textH = 42 * u + titleH + msgH;
    ctx.font = font(600, 17);
    // 버튼 글자가 반 칸에 안 들어가면(영어) 위아래로 쌓음
    const stacked = [T.close, T.low].some(t => ctx.measureText(t).width > w / 2 - 16 * u);
    const h = textH + btn * (stacked ? 2 : 1);
    const C = { x: (W - w) / 2, y: (H - h) / 2, w, h }, path = smoothRect(C, 14 * u);
    blurBehind(ctx, C, path, 12 * u);
    ctx.fillStyle = dark ? 'rgba(31,31,31,.78)' : 'rgba(247,247,247,.8)'; ctx.fill(path);
    centered(T.title, 600, 17, primary, C.x, C.y + 20 * u, w, titleH);
    centered(T.msg(level), 400, 13, primary, C.x, C.y + 22 * u + titleH, w, msgH);
    const line = Math.max(1, 0.5 * u), y = C.y + textH, blue = dark ? '#0a85ff' : '#007aff';
    ctx.fillStyle = dark ? 'rgba(255,255,255,.18)' : 'rgba(60,60,67,.29)';
    ctx.fillRect(C.x, y, w, line);
    if (stacked) {
      ctx.fillRect(C.x, y + btn, w, line);
      centered(T.low, 400, 17, blue, C.x, y, w, btn);
      centered(T.close, 600, 17, blue, C.x, y + btn, w, btn);
    } else {
      ctx.fillRect(C.x + w / 2 - line / 2, y, line, btn);
      centered(T.close, 400, 17, blue, C.x, y, w / 2, btn);
      centered(T.low, 600, 17, blue, C.x + w / 2, y, w / 2, btn);
    }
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
        // %는 고리·빗금 조각으로 나뉠 수 있어, 숫자만 한 높이를 만나기 전까진 높이를 따지지 않음
        const sameHeight = capH < iconH * 0.5 || (c.h >= capH * 0.7 && c.h <= capH * 1.3);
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

  // 갤럭시(One UI) 알림창: 화면 아래쪽 카드. Android 앱의 AlertRenderer.kt를 옮긴 것
  const ALERT_TEXT_GALAXY = {
    ko: { title: '배터리 부족', msg: n => `배터리가 ${n}% 남았어요. 충전기를 연결하세요.`, close: '닫기', low: '절전 모드' },
    en: { title: 'Low battery', msg: n => `${n}% battery remaining. Connect your charger.`, close: 'Close', low: 'Power Saving' },
  };
  function drawAlertGalaxy(ctx, level, o) {
    const W = ctx.canvas.width, H = ctx.canvas.height, dark = o.dark, dp = W / 411;
    const T = ALERT_TEXT_GALAXY[o.lang] || ALERT_TEXT_GALAXY.en;
    const ASC = 0.928, DESC = 0.244, LINE = ASC + DESC; // Roboto의 위·아래 높이
    ctx.fillStyle = `rgba(0,0,0,${(dark ? 120 : 90) / 255})`;
    ctx.fillRect(0, 0, W, H);

    const pad = 24 * dp, btnH = 52 * dp, w = W - 24 * dp;
    const h = pad + (19 * LINE + 10 + 15 * LINE + 18 + 8) * dp + btnH;
    const x = 12 * dp, y = H - 40 * dp - h; // 내비게이션 바 위
    ctx.save();
    ctx.shadowColor = `rgba(0,0,0,${(dark ? 140 : 60) / 255})`; ctx.shadowBlur = 21 * dp; ctx.shadowOffsetY = 4 * dp;
    ctx.fillStyle = dark ? '#252525' : '#fff';
    ctx.beginPath(); ctx.roundRect(x, y, w, h, 26 * dp); ctx.fill();
    ctx.restore();

    const text = (str, weight, size, color, tx, ty) => {
      ctx.font = `${weight} ${size * dp}px ${G_FONT}`; ctx.fillStyle = color; ctx.textBaseline = 'alphabetic';
      ctx.fillText(str, tx, ty, w - pad * 2);
    };
    ctx.textAlign = 'left';
    const titleY = y + pad + 19 * ASC * dp;
    text(T.title, 700, 19, dark ? '#fff' : '#111', x + pad, titleY);
    text(T.msg(level), 400, 15, dark ? '#cfcfcf' : '#404040', x + pad, titleY + (19 * DESC + 10 + 15 * ASC) * dp);
    ctx.textAlign = 'center';
    const top = y + h - 8 * dp - btnH, by = top + btnH / 2 + 16 * (ASC - DESC) / 2 * dp, blue = dark ? '#4a9dff' : '#3e7bfa';
    text(T.close, 700, 16, blue, x + w / 4, by);
    text(T.low, 700, 16, blue, x + w * 3 / 4, by);
    ctx.fillStyle = dark ? 'rgba(255,255,255,.2)' : 'rgba(0,0,0,.13)';
    ctx.fillRect(x + w / 2 - dp / 2, top + 16 * dp, dp, btnH - 32 * dp);
  }

  // ---------- 시계·상태바: 앱의 ClockEdit(.swift/.kt), IndicatorRemover(.swift/.kt)를 옮긴 것 ----------
  const dist = (p, q) => Math.max(Math.abs(p[0] - q[0]), Math.abs(p[1] - q[1]), Math.abs(p[2] - q[2]));
  const outset = (r, d) => ({ x: r.x - d, y: r.y - d, w: r.w + d * 2, h: r.h + d * 2 });

  // 배터리 줄(centerY) 위아래 half만큼의 띠. bg = 열마다 배경색(글자가 없는 위아래 가장자리 줄의 중앙값)
  function bandOf(img, centerY, half, x0, x1) {
    const y0 = Math.max(0, Math.floor(centerY - half)), rh = Math.min(img.height - 1, Math.floor(centerY + half)) - y0 + 1;
    const rw = x1 - x0 + 1, at = (x, y) => rgbAt(img, x0 + x, y0 + y);
    const edge = Math.max(2, rh >> 3), bg = [];
    for (let x = 0; x < rw; x++) {
      const c = [[], [], []];
      for (let xx = Math.max(0, x - 6); xx <= Math.min(rw - 1, x + 6); xx++) for (let i = 0; i < edge; i++) for (const y of [i, rh - 1 - i]) {
        const p = at(xx, y); c[0].push(p[0]); c[1].push(p[1]); c[2].push(p[2]);
      }
      bg.push(c.map(median));
    }
    return { x0, y0, rw, rh, at, bg };
  }
  const iconHeight = box => box.bodyHeight || box.height;

  // 상태바 시계를 찾는다. 갤럭시는 맨 왼쪽, 아이폰은 왼쪽 귀 가운데(홈 버튼은 화면 가운데)
  function detectClock(img, box, opt) {
    const W = img.width, android = opt.platform === 'android', home = !android && opt.layout === 'homeButton';
    const [a, b] = android ? [0, 0.5] : home ? [0.25, 0.75] : [0, 0.45];
    const B = bandOf(img, box.centerY, Math.max(iconHeight(box) * 1.1, W * 0.025), Math.floor(W * a), Math.floor(W * b));
    if (B.rw < 10 || B.rh < 4) return null;
    const diff = new Uint8Array(B.rw * B.rh);
    for (let y = 0; y < B.rh; y++) for (let x = 0; x < B.rw; x++) diff[y * B.rw + x] = dist(B.at(x, y), B.bg[x]);
    const targetX = android ? 0 : W * (home ? 0.5 : 0.2);
    // 대비를 낮춰 가며 찾고, 글자 크기가 비슷한 결과 중 더 넓은 것(글자를 빠짐없이 잡은 것)을 쓴다
    let best = null;
    for (const t of [60, 35, 18]) {
      const c = findClock(diff.map(d => d > t ? 1 : 0), B, W, targetX, android);
      if (!c) continue;
      if (!best) { best = c; continue; }
      const p = best.rect, q = c.rect;
      if (c.cap >= best.cap * 0.75 && c.cap <= best.cap * 1.35 && q.x < p.x + p.w && q.x + q.w > p.x
          && q.w > p.w * 1.1 && q.w < p.w * 3) best = c;
    }
    if (!best) return null;

    // 글자가 배경보다 밝은지 + 글자 모양(알약을 씌울 때 원래 글자를 그대로 다시 그림)
    const r = outset(best.rect, 2), bgLum = x => lum(B.bg[Math.min(Math.max(x - B.x0, 0), B.rw - 1)]);
    let far = 0, sum = 0;
    for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) {
      const d = lum(rgbAt(img, x, y)) - bgLum(x); far = Math.max(far, Math.abs(d)); sum += d;
    }
    best.isLight = sum > 0;
    best.glyphRect = r;
    best.glyph = (x, y) => (Math.abs(lum(rgbAt(img, x, y)) - bgLum(x)) - far * 0.08) / (far * 0.84);
    return best;
  }

  function findClock(mask, B, W, targetX, android) {
    const comps = group(mask, B.rw, B.rh, B.x0, B.y0, 3).filter(c => c.h <= W * 0.06 && c.w <= W * 0.08).sort((p, q) => p.minX - q.minX);
    const clusters = [];
    for (const c of comps) {
      const last = clusters[clusters.length - 1], a = c.w / c.h;
      const icon = android && a > 0.9 && a < 1.35 && last && c.h > Math.max(...last.map(k => k.h)) * 0.6; // 네모난 알림 아이콘(숫자는 더 홀쭉함)
      if (last && !icon) {
        const tall = Math.max(...last.map(k => k.h)), right = Math.max(...last.map(k => k.maxX));
        const near = c.minX - right <= Math.max(tall, c.h) * 0.8; // 쌍점(:)이 흐려서 빠져도 이어지게
        if (near && c.h <= tall * 1.5 && c.h >= tall * 0.25) { last.push(c); continue; }
        if (near && c.h < tall * 0.25) continue; // 글자 사이 작은 잡티
      }
      clusters.push([c]);
    }
    let best = null;
    for (const cl of clusters) {
      const tall = Math.max(...cl.map(k => k.h));
      while (cl.length > 1 && cl[cl.length - 1].h < tall * 0.6) cl.pop(); // 앞뒤 작은 점(알림 점 등)은 시계가 아님
      while (cl.length > 1 && cl[0].h < tall * 0.6) cl.shift();
      const digits = cl.filter(k => k.h >= tall * 0.7);
      if (digits.length < 2 || tall < W * 0.012) continue;
      const rect = cl.map(k => k.rect).reduce(union), off = Math.abs(rect.x + rect.w / 2 - targetX);
      if (!best || off < best.off) best = { rect, off, cap: median(digits.map(k => k.h)) };
    }
    return best;
  }

  // alphaAt(x, y) 만큼 진하게 rgb색으로 r 영역을 칠한다
  function paintMask(ctx, r, rgb, alphaAt) {
    const c = document.createElement('canvas');
    c.width = r.w; c.height = r.h;
    const k = c.getContext('2d'), d = k.createImageData(r.w, r.h);
    for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) d.data.set([...rgb, alphaAt(r.x + x, r.y + y) * 255], (y * r.w + x) * 4);
    k.putImageData(d, 0, 0);
    ctx.drawImage(c, r.x, r.y);
  }

  const CHIP_ICONS = { // 100×100 칸 기준
    arrow: 'M6 46L94 6L54 94L45 55Z',
    call: 'M18 8L40 30L30 44Q42 62 58 72L70 60L92 82L80 96Q30 90 4 22Z',
    navigation: 'M50 4L90 94L50 72L10 94Z',
  };
  function drawIcon(ctx, kind, x, y, size, color) {
    ctx.save();
    ctx.translate(x, y); ctx.scale(size / 100, size / 100);
    ctx.fillStyle = ctx.strokeStyle = color; ctx.lineJoin = 'round';
    if (kind === 'recording') { // 고리 + 가운데 점
      ctx.lineWidth = 13; ctx.beginPath(); ctx.arc(50, 50, 40, 0, 7); ctx.stroke();
      ctx.beginPath(); ctx.arc(50, 50, 20, 0, 7); ctx.fill();
    } else {
      const p = new Path2D(CHIP_ICONS[kind]);
      ctx.lineWidth = 6; ctx.fill(p); ctx.stroke(p);
    }
    ctx.restore();
  }

  const PILLS = {
    ios: { call: '#33c759', recording: '#ff3b30', navigation: '#007aff' },
    android: { call: '#57b966', recording: '#b3000a', navigation: '#1a73e8' },
  };
  // 다이내믹 아일랜드 아이폰 스크린샷 가로 픽셀(14 Pro~17, Air). shortcut: 줄인 사진은 못 알아봄, 필요하면 비율로 바꿈
  const ISLAND_WIDTHS = [1179, 1290, 1206, 1320, 1260];
  const CHIP_TEXT ={ call: '', recording: '0:15', navigation: '300m' };

  function clockText(c, opt) {
    const mm = String(c.minute).padStart(2, '0');
    if (c.use24h) return (opt.platform === 'android' ? String(c.hour).padStart(2, '0') : c.hour) + ':' + mm;
    const t = `${c.hour % 12 || 12}:${mm}`;
    if (opt.platform === 'android' || opt.layout !== 'homeButton') return t;
    return c.lang === 'ko' ? `${c.hour < 12 ? '오전' : '오후'} ${t}` : `${t} ${c.hour < 12 ? 'AM' : 'PM'}`;
  }

  // c: { info(detectClock 결과), enabled, hour, minute, use24h, pill, arrow, lang }
  function drawClock(ctx, img, c, opt) {
    const { rect, cap, isLight } = c.info, android = opt.platform === 'android';
    const white = opt.colorMode === 'white' || (opt.colorMode === 'auto' && isLight);
    let color = white ? '#fff' : '#000';
    const fontAt = size => `${android ? 500 : 600} ${size}px ${android ? G_FONT : FONT}`;
    const size = 100 * cap / capOf(ctx, fontAt(100)), str = clockText(c, opt), bottom = rect.y + rect.h;
    const arrowW = cap * (android ? 0.95 : 1), arrowGap = cap * 0.35;

    let t = rect;
    if (c.enabled) {
      ctx.font = fontAt(size);
      const w = ctx.measureText(str).width;
      t = { x: android ? rect.x : rect.x + rect.w / 2 - w / 2, y: bottom - cap, w, h: cap };
      inpaint(ctx, img, outset(union(rect, t), cap * 0.3));
      if (!android && c.arrow) t.x -= (arrowW + arrowGap) / 2; // 묶음 전체를 원래 중심에 맞춤
    }
    const midY = t.y + t.h / 2, arrowX = t.x + t.w + arrowGap;
    const right = c.arrow ? arrowX + arrowW : t.x + t.w;
    const pillColor = PILLS[android ? 'android' : 'ios'][c.pill];
    const capsule = (x, w, h) => { ctx.fillStyle = pillColor; ctx.beginPath(); ctx.roundRect(x, midY - h / 2, w, h, h / 2); ctx.fill(); };

    if (android) {
      // 칩은 시계 오른쪽에 따로 붙고, 그 자리에 있던 아이콘은 오른쪽으로 밀어낸다 (One UI 7)
      const h = cap * 2, x = right + cap * 0.7, txt = CHIP_TEXT[c.pill], icon = h * (txt ? 0.52 : 0.62), chipFont = fontAt(size * 0.9);
      ctx.font = chipFont;
      const w = !pillColor ? 0 : txt ? h * 0.34 + icon + h * 0.22 + ctx.measureText(txt).width + h * 0.42 : h * 2;
      if (pillColor || c.arrow) {
        const end = pillColor ? x + w + cap * 0.7 : right + cap * 0.7, from = rect.x + rect.w + cap * 0.25;
        moveIcons(ctx, img, { x, y: midY - h / 2, w, h }, from, from, end - from, start => Math.max(start, Math.floor(end)));
      }
      if (pillColor) {
        capsule(x, w, h);
        const ix = txt ? x + h * 0.34 : x + w / 2 - icon / 2;
        drawIcon(ctx, c.pill, ix, midY - icon / 2, icon, '#fff');
        if (txt) {
          const tc = capOf(ctx, chipFont);
          ctx.fillStyle = '#fff'; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
          ctx.fillText(txt, ix + icon + h * 0.22, midY + tc / 2);
        }
      }
    } else if ((c.pill === 'recording' || c.pill === 'navigation') && ISLAND_WIDTHS.includes(img.width)) {
      // 다이내믹 아일랜드 폰: 녹화·내비는 시계 대신 아일랜드에 뜸. 녹화 = 빨간 테두리 + 점 (IMG_3529 실측, 글자 높이 기준)
      // 통화는 아일랜드 폰도 초록 시계 알약 (IMG_3528 실측)이라 아래 알약으로 그림
      const h = cap * 3, w = cap * 13.15, x = img.width / 2 - cap * 0.26 - w / 2, lw = cap * 0.11, rec = c.pill === 'recording';
      ctx.beginPath(); ctx.roundRect(x + lw / 2, midY - h / 2 + lw / 2, w - lw, h - lw, (h - lw) / 2);
      ctx.fillStyle = '#000'; ctx.fill();
      if (rec) {
        ctx.strokeStyle = '#4f0d0d'; ctx.lineWidth = lw; ctx.stroke();
        ctx.fillStyle = '#d04131'; ctx.beginPath(); ctx.arc(x + h / 2, midY, cap * 0.43, 0, Math.PI * 2); ctx.fill();
      } else { // shortcut: 내비 모양은 실측 없이 추정(왼쪽 화살표 + 오른쪽 거리), 진짜 스크린샷 받으면 맞춤
        const icon = cap * 1.3;
        drawIcon(ctx, 'navigation', x + h / 2 - icon / 2, midY - icon / 2, icon, PILLS.ios.navigation);
        ctx.font = fontAt(size); ctx.fillStyle = '#fff'; ctx.textAlign = 'right'; ctx.textBaseline = 'alphabetic';
        ctx.fillText(CHIP_TEXT.navigation, x + w - h * 0.45, midY + cap / 2);
      }
    } else if (pillColor) { // 아이폰: 시계를 알약으로 감쌈
      capsule(t.x - cap * 0.6, right - t.x + cap * 1.2, cap * 1.75);
      color = '#fff';
      if (!c.enabled) paintMask(ctx, c.info.glyphRect, [255, 255, 255], c.info.glyph);
    }
    if (c.enabled) {
      ctx.font = fontAt(size); ctx.fillStyle = color; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
      ctx.fillText(str, t.x, bottom);
    }
    if (c.arrow) drawIcon(ctx, 'arrow', arrowX, midY - arrowW / 2, arrowW, color);
  }

  // 상태바 아이콘 묶음을 옆으로 옮긴다. 배경은 두고 아이콘 픽셀만(배경과 다른 정도 = 투명도) 새 자리에 얹는다.
  // ref: 기준 칩 영역, from: 묶음을 찾기 시작할 x, eraseFrom: 지우기 시작할 x, target: 묶음 시작 x → 새 x
  function moveIcons(ctx, img, ref, from, eraseFrom, maxStartGap, target) {
    const W = img.width, pad = Math.max(5, ref.h * 0.12), x0 = Math.ceil(from), limit = Math.floor(W * 0.62);
    const top = Math.max(0, Math.floor(ref.y - pad)), bottom = Math.ceil(ref.y + ref.h + pad), bh = bottom - top;
    if (x0 >= limit) return false;
    const B = bandOf(img, (top + bottom) / 2, bh, 0, limit - 1);
    const filled = x => { for (let y = top; y < bottom; y++) if (dist(rgbAt(img, x, y), B.bg[x]) > 50) return true; return false; };
    let start = x0;
    while (start < limit && !filled(start)) start++;
    if (start === limit || start - from > maxStartGap) return false;
    let end = start; // 빈 열이 기준 높이 × 2.5 넘게 이어지면 묶음 끝
    for (let x = start, empty = 0; x < limit && empty <= ref.h * 2.5; x++) { if (filled(x)) { end = x; empty = 0; } else empty++; }
    const shift = target(start) - start;
    if (!shift || end + shift >= W) return false;
    const l = Math.min(eraseFrom, start - pad);
    inpaint(ctx, img, { x: l, y: top, w: end + pad - l, h: bh }, Math.floor(ref.h * 0.25));
    const w = end - start + 1, out = ctx.getImageData(start + shift, top, w, bh), d = out.data;
    for (let y = 0; y < bh; y++) for (let x = 0; x < w; x++) {
      const p = rgbAt(img, start + x, top + y), a = Math.min(Math.max((dist(p, B.bg[start + x]) - 15) / 55, 0), 1), i = (y * w + x) * 4;
      for (let k = 0; k < 3; k++) d[i + k] = d[i + k] * (1 - a) + p[k] * a;
    }
    ctx.putImageData(out, start + shift, top);
    return true;
  }

  // 통화(초록)·녹화(빨강)·위치(파랑)·화면 공유(보라) 같은 색깔 알약을 찾는다.
  // 홈 버튼 아이폰은 상태바 전체 색이 바뀌는 방식이라 뺀다
  function detectIndicator(img, box, opt) {
    const W = img.width, android = opt.platform === 'android';
    if (!android && opt.layout === 'homeButton') return null;
    if (!android && ISLAND_WIDTHS.includes(W)) { const r = detectIsland(img, box); if (r) return r; }
    const B = bandOf(img, box.centerY, Math.max(iconHeight(box) * 1.6, W * 0.045), 0, Math.floor(W * (android ? 0.6 : 0.5)) - 1);
    if (B.rh < 4) return null;
    const mask = new Uint8Array(B.rw * B.rh);
    for (let y = 0; y < B.rh; y++) for (let x = 0; x < B.rw; x++) {
      const p = B.at(x, y), mx = Math.max(...p);
      mask[y * B.rw + x] = mx - Math.min(...p) > 70 && mx > 90 && dist(p, B.bg[x]) > 60 ? 1 : 0; // 채도 높은 배경화면은 제외
    }
    let best = null;
    for (const c of group(mask, B.rw, B.rh, 0, B.y0, 6)) {
      const a = c.w / c.h;
      if (a >= 1.6 && a <= 6 && c.h >= W * 0.028 && c.h <= W * 0.085 && c.count / (c.w * c.h) > 0.45 && (!best || c.count > best.count)) best = c;
    }
    if (!best) return null;
    const ch = [[], [], []];
    for (let y = best.minY; y <= best.maxY; y++) for (let x = best.minX; x <= best.maxX; x++) {
      if (mask[(y - B.y0) * B.rw + x]) rgbAt(img, x, y).forEach((v, i) => ch[i].push(v));
    }
    const color = ch.map(median), [r, g, b] = color;
    const kind = g > r + 40 && g > b + 40 ? 'call' : r > g + 60 && r > b + 40 ? 'recording'
      : b > r + 40 && b > g + 10 ? (r > 100 ? 'sharing' : 'location') : 'other';
    return { rect: best.rect, color, kind };
  }

  // 다이내믹 아일랜드에 뜬 녹화(빨강)·통화(초록)·내비(파랑) 표시. 아일랜드는 가운데가 까맣고 색은 그 안에만 있다
  function detectIsland(img, box) {
    const W = img.width, cy = Math.round(box.centerY), a = Math.floor(W * 0.25), b = Math.ceil(W * 0.75);
    if (Math.max(...rgbAt(img, W >> 1, cy)) > 30) return null;
    const y0 = Math.max(0, Math.round(cy - W * 0.06)), rh = Math.round(W * 0.12), rw = b - a, mask = new Uint8Array(rw * rh);
    for (let y = 0; y < rh; y++) for (let x = 0; x < rw; x++) {
      const p = rgbAt(img, a + x, y0 + y), mx = Math.max(...p);
      mask[y * rw + x] = mx - Math.min(...p) > 50 && mx > 60 ? 1 : 0;
    }
    // 찾는 칸 가장자리에 닿는 색은 배경화면(아일랜드 안 표시는 칸 안에 들어옴)
    const comps = group(mask, rw, rh, a, y0, 20).filter(c => c.minX > a && c.maxX < b - 1 && c.minY > y0 && c.maxY < y0 + rh - 1);
    if (!comps.length) return null;
    const minX = Math.min(...comps.map(c => c.minX)), maxX = Math.max(...comps.map(c => c.maxX));
    const minY = Math.min(...comps.map(c => c.minY)), maxY = Math.max(...comps.map(c => c.maxY));
    const ch = [[], [], []];
    for (const c of comps) for (let y = c.minY; y <= c.maxY; y++) for (let x = c.minX; x <= c.maxX; x++) {
      if (mask[(y - y0) * rw + x - a]) rgbAt(img, x, y).forEach((v, i) => ch[i].push(v));
    }
    const [r, g, bl] = ch.map(median);
    const kind = r > g + 60 && r > bl + 40 ? 'recording' : g > r + 40 && g > bl + 20 ? 'call' : bl > r + 40 ? 'location' : null;
    if (!kind) return null;
    const half = Math.max(W / 2 - minX, maxX - W / 2) + W * 0.003, h = Math.max(maxY - minY + 1, W * 0.088), mid = (minY + maxY) / 2;
    return { rect: { x: W / 2 - half, y: mid - h / 2, w: half * 2, h }, color: [r, g, bl], kind, island: true };
  }

  // 알약을 지운 새 캔버스. 시계가 알약 안에 있으면 글자만 다시 그리고, 밖에 있으면(갤럭시) 뒤 아이콘을 당긴다
  function removeIndicator(source, img, box, opt, pill, clock) {
    const canvas = document.createElement('canvas');
    canvas.width = img.width; canvas.height = img.height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true }), r = pill.rect, pad = Math.max(5, r.h * 0.12);
    ctx.drawImage(source, 0, 0);
    if (pill.island) { inpaint(ctx, img, outset(r, pad), Math.floor(r.h * 0.25), false); return canvas; } // 옆은 상태바 아이콘이라 위아래만 섞음
    const outside = opt.platform === 'android' && clock && !contains(outset(r, 4), clock.rect);
    if (outside && moveIcons(ctx, img, r, r.x + r.w + pad, r.x - pad, r.h * 1.5, () => r.x)) return canvas;
    inpaint(ctx, img, outset(r, pad), Math.floor(r.h * 0.25));
    if (!outside) {
      const dx = Math.round(r.h * 0.22), dy = Math.round(r.h * 0.14), low = Math.min(...pill.color) + 12;
      paintMask(ctx, { x: r.x + dx, y: r.y + dy, w: r.w - dx * 2, h: r.h - dy * 2 }, box.iconIsLight ?? true ? [255, 255, 255] : [0, 0, 0],
        (x, y) => (Math.min(...rgbAt(img, x, y)) - low) / (235 - low));
    }
    return canvas;
  }

  root.OnePercent = { detect, defaultBox, render, detectGalaxy, defaultBoxGalaxy, detectClock, detectIndicator, removeIndicator };
})(window);
