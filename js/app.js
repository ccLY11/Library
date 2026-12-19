/* ============================================================
   荣誉藏品馆 · 全息投影台
   单屏 · 一次一件 · Canvas 全息投影（无第三方库）
   数据：js/data.js → window.CERTIFICATES
   ============================================================ */
(function () {
  "use strict";

  var RAW = (window.CERTIFICATES || []).slice();
  if (!RAW.length) return;

  /* ---------------- 奖状原件预载：先取缩略图铺墙，再取中图给 C 位 ------------ */
  (function loadCovers() {
    RAW.forEach(function (c) {
      if (!c.image) return;
      /* 展示墙用小图（assets/thumb/…），C 位与档案层用中图（assets/…） */
      c.thumb = c.image.replace("/cert-", "/thumb/cert-");

      var th = new Image();
      th.decoding = "async";
      th.onload = function () { c._thumb = th; };
      th.src = c.thumb;

      var im = new Image();
      im.decoding = "async";
      im.onload = function () {
        var w = im.naturalWidth, h = im.naturalHeight;
        if (!w || !h) return;
        var maxW = 880;
        if (w <= maxW) { c._img = im; return; }
        var cv = document.createElement("canvas");
        var s = maxW / w;
        cv.width = Math.round(w * s);
        cv.height = Math.round(h * s);
        cv.getContext("2d").drawImage(im, 0, 0, cv.width, cv.height);
        c._img = cv;
      };
      im.src = c.image;
    });
  })();
  function coverOf(c) {
    var im = c._img;
    return im && (im.naturalWidth || im.width) ? im : null;
  }
  function thumbOf(c) {
    var im = c._thumb;
    return im && (im.naturalWidth || im.width) ? im : coverOf(c);
  }

  /* ---------------- 工具 ---------------- */
  function $(s, r) { return (r || document).querySelector(s); }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function pad2(n) { n = String(n); return n.length < 2 ? "0" + n : n; }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function hashOf(str) {
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = (h * 16777619) >>> 0; }
    return h >>> 0;
  }
  function qrSVG(seed) {
    var n = 21, s = hashOf(seed), out = "";
    function on(x, y) {
      var v = Math.sin(((x * 31 + y * 57) % 9973) * 12.9898 + (s % 997)) * 43758.5453;
      return v - Math.floor(v) > 0.5;
    }
    function inFinder(x, y) { return (x < 7 && y < 7) || (x > n - 8 && y < 7) || (x < 7 && y > n - 8); }
    for (var y = 0; y < n; y++) {
      for (var x = 0; x < n; x++) {
        if (inFinder(x, y)) continue;
        if (x === 6 || y === 6) { if ((x + y) % 2 === 0) out += '<rect x="' + x + '" y="' + y + '" width="1" height="1"/>'; continue; }
        if (on(x, y)) out += '<rect x="' + x + '" y="' + y + '" width="1" height="1"/>';
      }
    }
    [[0, 0], [n - 7, 0], [0, n - 7]].forEach(function (p) {
      out += '<rect x="' + p[0] + '" y="' + p[1] + '" width="7" height="7" fill="none" stroke="currentColor" stroke-width="1"/>' +
             '<rect x="' + (p[0] + 2) + '" y="' + (p[1] + 2) + '" width="3" height="3" fill="currentColor"/>';
    });
    return '<svg viewBox="0 0 ' + n + ' ' + n + '" fill="currentColor" shape-rendering="crispEdges">' + out + "</svg>";
  }
  function easeInOut(t) { return t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t; }

  var REDUCE = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var SANS = '"PingFang SC","Microsoft YaHei","Hiragino Sans GB",system-ui,sans-serif';
  var SERIF = '"Songti SC","STSong",SimSun,Georgia,serif';
  var MONO = 'ui-monospace,"Cascadia Mono",Consolas,monospace';
  var GOLD = "#c9a86b";
  var GOLD_S = "rgba(201,168,107,";

  /* ---------------- 舞台参数 ---------------- */
  var CERT_W = 300, CERT_H = 424;
  /* 奖状原件的展示板高度：按证书本身比例收紧留白，横版不致出现大片空白 */
  var PLATE_TOP = 34, PLATE_BOT = 56;
  function plateHeight(c) {
    var im = coverOf(c);
    if (!im) return CERT_H;
    var iw = im.naturalWidth || im.width, ih = im.naturalHeight || im.height;
    if (!iw || !ih) return CERT_H;
    var ph = (CERT_W - 36) * ih / iw;
    return clamp(PLATE_TOP + ph + PLATE_BOT, 268, CERT_H);
  }
  var canvas = $("#stage");
  var ctx = canvas.getContext("2d");

  var vw = 1, vh = 1, dpr = 1, CX = 0, CY = 0, FOCAL = 900, DIST = 900;
  var certPx = 400, certPxBase = 400, certTop = 0, certBottom = 0;
  var bgGrad = null;

  /* ---------------- 状态 ---------------- */
  var DATA = RAW;
  var cur = 0, swap = null;
  var live = false, booted = false;
  var startedAt = 0, nowT = 0;
  var filter = "all";
  var pointer = { x: -999, y: -999, in: false };
  var tilt = { x: 0, y: 0, tx: 0, ty: 0 };
  var drag = { on: false, x0: 0, y0: 0, dx: 0, moved: false };
  var hoverWall = -1, hoverSince = 0;
  var zoom = 1, zoomT = 1;
  var recOpen = false, recIdx = 0;

  function visibleList() {
    var out = [];
    for (var i = 0; i < DATA.length; i++) if (filter === "all" || DATA[i].level === filter) out.push(i);
    return out;
  }
  function isDimmed(i) { return filter !== "all" && DATA[i].level !== filter; }

  /* ---------------- 背景展示墙（左右两翼，中间留出 C 位，互不遮挡） ---------------- */
  var WALL = [];
  (function () {
    var cw = 124, ch = 176, step = 162, gap = 444, rowGap = 272;
    var n = DATA.length;
    var rows = Math.max(2, Math.ceil(n / 8));          /* 每排两侧各约 4 件 */
    var pairs = Math.ceil(n / 2);                      /* 每侧件数，成对布置保证左右对称 */
    var base = Math.floor(pairs / rows);
    var extra = pairs - base * rows;
    var plan = [];
    for (var r = 0; r < rows; r++) plan.push(base + (r < extra ? 1 : 0));

    var idx = 0;
    for (var ri = 0; ri < rows; ri++) {
      var yy = ((rows - 1) / 2 - ri) * rowGap;
      for (var side = 0; side < 2; side++) {
        for (var k = 0; k < plan[ri]; k++) {
          if (idx >= n) break;
          var x = (side === 0 ? -1 : 1) * (gap + k * step);
          WALL.push({
            i: idx++,
            x: x,
            y: yy,
            z: 840 + (x * x) / 9000,
            yaw: Math.atan(-2 * x / 9000),
            w: cw, h: ch, p: null, a: 0
          });
        }
      }
    }
  })();

  function wallQuad(n) {
    var cy2 = Math.cos(n.yaw), sy2 = Math.sin(n.yaw);
    var hw = n.w / 2, hh = n.h / 2;
    function pt(lx, ly) {
      return projectPoint(n.x + lx * cy2, n.y + ly, n.z - lx * sy2);
    }
    var g = { tl: pt(-hw, hh), tr: pt(hw, hh), br: pt(hw, -hh), bl: pt(-hw, -hh) };
    var cross = (g.tr.x - g.tl.x) * (g.bl.y - g.tl.y) - (g.tr.y - g.tl.y) * (g.bl.x - g.tl.x);
    if (cross < 0) {
      var t1 = g.tl; g.tl = g.tr; g.tr = t1;
      var t2 = g.bl; g.bl = g.br; g.br = t2;
    }
    return g;
  }

  /* ---------------- 尺寸 ---------------- */
  function resize() {
    vw = window.innerWidth; vh = window.innerHeight;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.floor(vw * dpr));
    canvas.height = Math.max(1, Math.floor(vh * dpr));
    canvas.style.width = vw + "px";
    canvas.style.height = vh + "px";
    CX = vw / 2; CY = vh / 2;

    var wide = vw > 980;
    certPxBase = wide
      ? Math.min(vw * 0.29, vh * 0.62 * 0.7075, 430)
      : (vw <= 720
        ? Math.min(vw * 0.82, vh * 0.46 * 0.7075, 430)
        : Math.min(vw * 0.84, vh * 0.52 * 0.7075, 430));
    certPx = certPxBase;
    DIST = 900;
    FOCAL = DIST * certPx / CERT_W;

    bgGrad = ctx.createRadialGradient(CX, CY * 0.9, 0, CX, CY, Math.max(vw, vh) * 0.85);
    bgGrad.addColorStop(0, "#0a0c12");
    bgGrad.addColorStop(0.45, "#06070b");
    bgGrad.addColorStop(1, "#030407");
  }
  resize();
  window.addEventListener("resize", resize);

  /* ---------------- 投影（证书） ---------------- */
  function projectPoint(x, y, z) {
    var y1 = y, z1 = z;
    var zv = z1 + DIST;
    var s = FOCAL / zv;
    return { x: CX + x * s, y: CY - y1 * s, z: zv, s: s };
  }

  /* 证书四角（带摇摆/拖拽/位移） */
  function certQuad(opt) {
    var yaw = Math.sin(nowT * 0.55) * 0.085 + tilt.x * 0.16 + (drag.dx * 0.0009);
    var pitch = Math.sin(nowT * 0.42 + 1.2) * 0.03 + tilt.y * 0.10;
    var hw = CERT_W / 2 * opt.sx, hh = (opt.h || CERT_H) / 2;
    var dy = opt.dy || 0;
    var dxw = opt.dxw || 0;
    var cyw = Math.cos(yaw), syw = Math.sin(yaw);
    var cpp = Math.cos(pitch), spp = Math.sin(pitch);

    function pt(lx, ly) {
      var x = lx * cyw + dxw;
      var z = -lx * syw;
      var yy = (ly + dy) * cpp - z * spp;
      var zz = (ly + dy) * spp + z * cpp;
      return projectPoint(x, yy, zz);
    }
    var g = {
      tl: pt(-hw, hh), tr: pt(hw, hh),
      br: pt(hw, -hh), bl: pt(-hw, -hh)
    };
    /* 轻微屏幕空间滚转，增强全息浮空感 */
    var roll = Math.sin(nowT * 0.37) * 0.008;
    if (roll) {
      var mx = (g.tl.x + g.tr.x + g.br.x + g.bl.x) / 4;
      var my = (g.tl.y + g.tr.y + g.br.y + g.bl.y) / 4;
      var cs = Math.cos(roll), sn = Math.sin(roll);
      ["tl", "tr", "br", "bl"].forEach(function (k) {
        var dx2 = g[k].x - mx, dy2 = g[k].y - my;
        g[k].x = mx + dx2 * cs - dy2 * sn;
        g[k].y = my + dx2 * sn + dy2 * cs;
      });
    }
    /* 防镜像 */
    var cross = (g.tr.x - g.tl.x) * (g.bl.y - g.tl.y) - (g.tr.y - g.tl.y) * (g.bl.x - g.tl.x);
    if (cross < 0) {
      var t1 = g.tl; g.tl = g.tr; g.tr = t1;
      var t2 = g.bl; g.bl = g.br; g.br = t2;
    }
    return g;
  }

  function quadPath(g) {
    ctx.beginPath();
    ctx.moveTo(g.tl.x, g.tl.y);
    ctx.lineTo(g.tr.x, g.tr.y);
    ctx.lineTo(g.br.x, g.br.y);
    ctx.lineTo(g.bl.x, g.bl.y);
    ctx.closePath();
  }
  function unitTransform(g, h) {
    h = h || CERT_H;
    var ax = (g.tr.x - g.tl.x) / CERT_W, ay = (g.tr.y - g.tl.y) / CERT_W;
    var bx = (g.bl.x - g.tl.x) / h, by = (g.bl.y - g.tl.y) / h;
    ctx.setTransform(dpr * ax, dpr * ay, dpr * bx, dpr * by, dpr * g.tl.x, dpr * g.tl.y);
  }
  function screenTransform() { ctx.setTransform(dpr, 0, 0, dpr, 0, 0); }

  function spaced(text, cx0, y, gap) {
    var i, widths = [], total = 0;
    for (i = 0; i < text.length; i++) {
      widths.push(ctx.measureText(text.charAt(i)).width);
      total += widths[i];
    }
    total += gap * (text.length - 1);
    var x = cx0 - total / 2;
    ctx.textAlign = "left";
    for (i = 0; i < text.length; i++) {
      ctx.fillText(text.charAt(i), x, y);
      x += widths[i] + gap;
    }
  }

  function wrapLines(text, maxW, maxLines) {
    var out = [], line = "";
    for (var i = 0; i < text.length; i++) {
      var test = line + text.charAt(i);
      if (ctx.measureText(test).width > maxW && line) {
        out.push(line);
        line = text.charAt(i);
        if (out.length === maxLines) {
          var last = out[maxLines - 1];
          while (last.length > 1 && ctx.measureText(last + "…").width > maxW) last = last.slice(0, -1);
          out[maxLines - 1] = last + "…";
          return out;
        }
      } else line = test;
    }
    if (line) out.push(line);
    return out;
  }

  function fitText(text, maxW) {
    if (ctx.measureText(text).width <= maxW) return text;
    var s = text;
    while (s.length > 1 && ctx.measureText(s + "…").width > maxW) s = s.slice(0, -1);
    return s + "…";
  }

  /* ---------------- 奖状原件版面（统一窗格 · 等比内嵌 · 绝不拉伸裁切） ---------------- */
  function drawCoverFace(c, img, W, H) {
    var ink = "rgba(38,33,26,";

    /* 双内框 */
    ctx.strokeStyle = "rgba(126,100,56,.40)";
    ctx.lineWidth = 0.9;
    ctx.strokeRect(11, 11, W - 22, H - 22);
    ctx.strokeStyle = "rgba(126,100,56,.18)";
    ctx.lineWidth = 0.5;
    ctx.strokeRect(15, 15, W - 30, H - 30);

    /* 编号 / 防伪码 */
    ctx.textBaseline = "alphabetic";
    ctx.textAlign = "left";
    ctx.fillStyle = ink + ".44)";
    ctx.font = "4.6px " + MONO;
    ctx.fillText("NO. " + c.id, 20, 27);
    ctx.textAlign = "right";
    ctx.fillText(c.verify, W - 20, 27);

    /* 照片窗格：顶部编号栏与底部题签固定，中间留给原件 */
    var ax = 18, ay = PLATE_TOP, aw = W - 36, ah = H - PLATE_TOP - PLATE_BOT;
    ctx.strokeStyle = "rgba(126,100,56,.26)";
    ctx.lineWidth = 0.6;
    ctx.strokeRect(ax, ay, aw, ah);

    var iw = img.naturalWidth || img.width;
    var ih = img.naturalHeight || img.height;
    if (iw && ih) {
      var sc = Math.min(aw / iw, ah / ih);
      var dw = iw * sc, dh = ih * sc;
      var dx = ax + (aw - dw) / 2;
      var dy = ay + (ah - dh) / 2;
      ctx.fillStyle = "rgba(28,24,18,.16)";
      ctx.fillRect(dx + 1.2, dy + 2.2, dw, dh);
      ctx.drawImage(img, dx, dy, dw, dh);
      ctx.strokeStyle = "rgba(58,48,34,.55)";
      ctx.lineWidth = 0.6;
      ctx.strokeRect(dx, dy, dw, dh);
    }

    /* 底部题签 */
    var fy = H - PLATE_BOT + 10;
    ctx.strokeStyle = "rgba(126,100,56,.30)";
    ctx.lineWidth = 0.5;
    ctx.beginPath();
    ctx.moveTo(24, fy);
    ctx.lineTo(W - 24, fy);
    ctx.stroke();

    ctx.textAlign = "left";
    ctx.fillStyle = ink + ".82)";
    ctx.font = "600 8px " + SANS;
    ctx.fillText(fitText(c.name, W - 96), 24, fy + 16);

    ctx.textAlign = "right";
    ctx.fillStyle = "rgba(142,47,38,.92)";
    ctx.font = "600 9px " + SANS;
    ctx.fillText(c.award, W - 24, fy + 16);

    ctx.textAlign = "left";
    ctx.fillStyle = ink + ".42)";
    ctx.font = "4.8px " + SANS;
    ctx.fillText(fitText(c.competition, W - 112), 24, fy + 29);

    ctx.textAlign = "right";
    ctx.fillStyle = ink + ".38)";
    ctx.font = "4.8px " + MONO;
    ctx.fillText(c.date.replace(/\s/g, ""), W - 24, fy + 29);
  }

  /* ---------------- 证书纸面 ---------------- */
  function drawPaper(g, c, opts) {
    var alpha = opts.alpha;
    if (alpha <= 0.004) return;
    ctx.save();
    ctx.globalAlpha = alpha;

    /* 投影光晕 */
    var mx = (g.tl.x + g.tr.x + g.br.x + g.bl.x) / 4;
    var my = (g.tl.y + g.tr.y + g.br.y + g.bl.y) / 4;
    var rad = certPx * 0.92;
    var gl = ctx.createRadialGradient(mx, my, rad * 0.4, mx, my, rad);
    gl.addColorStop(0, "rgba(201,168,107,.14)");
    gl.addColorStop(0.6, "rgba(201,168,107,.05)");
    gl.addColorStop(1, "rgba(201,168,107,0)");
    ctx.fillStyle = gl;
    ctx.fillRect(mx - rad, my - rad, rad * 2, rad * 2);

    /* 落影 */
    ctx.save();
    ctx.translate(10, 16);
    quadPath(g);
    ctx.fillStyle = "rgba(0,0,0,.55)";
    ctx.fill();
    ctx.restore();

    /* 水晶厚度（底 / 右） */
    var ox = 7, oy = 10;
    ctx.beginPath();
    ctx.moveTo(g.bl.x, g.bl.y);
    ctx.lineTo(g.br.x, g.br.y);
    ctx.lineTo(g.br.x + ox, g.br.y + oy);
    ctx.lineTo(g.bl.x + ox, g.bl.y + oy);
    ctx.closePath();
    var eg = ctx.createLinearGradient(g.bl.x, g.bl.y, g.br.x + ox, g.br.y + oy);
    eg.addColorStop(0, "rgba(170,205,228,.55)");
    eg.addColorStop(1, "rgba(40,58,74,.75)");
    ctx.fillStyle = eg;
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(g.tr.x, g.tr.y);
    ctx.lineTo(g.br.x, g.br.y);
    ctx.lineTo(g.br.x + ox, g.br.y + oy);
    ctx.lineTo(g.tr.x + ox, g.tr.y + oy);
    ctx.closePath();
    var eg2 = ctx.createLinearGradient(g.tr.x, g.tr.y, g.br.x + ox, g.br.y + oy);
    eg2.addColorStop(0, "rgba(200,228,245,.6)");
    eg2.addColorStop(1, "rgba(52,74,92,.7)");
    ctx.fillStyle = eg2;
    ctx.fill();

    /* 纸 */
    quadPath(g);
    var grd = ctx.createLinearGradient(g.tl.x, g.tl.y, g.bl.x, g.bl.y);
    grd.addColorStop(0, "#fdf9f0");
    grd.addColorStop(0.5, "#f6efdf");
    grd.addColorStop(1, "#e6dbc4");
    ctx.fillStyle = grd;
    ctx.fill();

    /* 纸边 */
    ctx.lineWidth = 1;
    ctx.strokeStyle = "rgba(120,98,58,.35)";
    ctx.stroke();

    /* 内容 */
    var plateH = plateHeight(c);
    unitTransform(g, plateH);

    /* 有奖状原件则走「统一窗格」版面，未加载完成时回退矢量底版 */
    var coverNow = coverOf(c);
    if (coverNow) drawCoverFace(c, coverNow, CERT_W, plateH);
    else {

    var W = CERT_W, H = CERT_H, half = W / 2;
    var ink = "rgba(38,33,26,";

    /* 双内框 */
    ctx.strokeStyle = "rgba(126,100,56,.42)";
    ctx.lineWidth = 0.9;
    ctx.strokeRect(14, 14, W - 28, H - 28);
    ctx.strokeStyle = "rgba(126,100,56,.20)";
    ctx.lineWidth = 0.5;
    ctx.strokeRect(19, 19, W - 38, H - 38);

    /* 角饰 */
    ctx.strokeStyle = "rgba(170,138,78,.55)";
    ctx.lineWidth = 1.1;
    [[14, 14, 1, 1], [W - 14, 14, -1, 1], [14, H - 14, 1, -1], [W - 14, H - 14, -1, -1]].forEach(function (k) {
      ctx.beginPath();
      ctx.moveTo(k[0] + k[2] * 22, k[1]);
      ctx.lineTo(k[0], k[1]);
      ctx.lineTo(k[0], k[1] + k[3] * 22);
      ctx.stroke();
    });

    /* 编号 / 防伪 */
    ctx.textBaseline = "alphabetic";
    ctx.textAlign = "left";
    ctx.fillStyle = ink + ".42)";
    ctx.font = "5px " + MONO;
    ctx.fillText("NO. " + c.id, 26, 32);
    ctx.textAlign = "right";
    ctx.fillText(c.verify, W - 26, 32);

    /* 院系 */
    ctx.textAlign = "center";
    ctx.fillStyle = ink + ".62)";
    ctx.font = "7px " + SANS;
    ctx.fillText("辽宁理工学院 · 计算机与人工智能学院", half, 50);
    ctx.fillStyle = "rgba(170,138,78,.5)";
    ctx.font = "4.4px " + MONO;
    ctx.fillText("C E R T I F I C A T E   O F   A W A R D", half, 60);

    /* 标题 */
    ctx.fillStyle = ink + ".9)";
    ctx.font = "600 21px " + SERIF;
    spaced("获奖证书", half, 92, 6);

    /* 金色分隔 */
    ctx.strokeStyle = "rgba(170,138,78,.6)";
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    ctx.moveTo(half - 62, 104);
    ctx.lineTo(half + 62, 104);
    ctx.stroke();

    /* 姓名 */
    ctx.fillStyle = ink + ".95)";
    ctx.font = "600 15px " + SERIF;
    spaced(c.name, half, 136, 4);
    ctx.strokeStyle = "rgba(120,98,58,.32)";
    ctx.lineWidth = 0.5;
    ctx.beginPath();
    ctx.moveTo(half - 34, 143);
    ctx.lineTo(half + 34, 143);
    ctx.stroke();

    /* 赛事 */
    ctx.fillStyle = ink + ".64)";
    ctx.font = "7.2px " + SANS;
    ctx.textAlign = "center";
    var compLines = wrapLines(c.competition, W - 90, 2);
    compLines.forEach(function (ln, i) {
      ctx.fillText((i === 0 ? "在「" : "") + ln + (i === compLines.length - 1 ? "」" : ""), half, 162 + i * 10);
    });
    ctx.fillStyle = ink + ".5)";
    ctx.font = "6.6px " + SANS;
    ctx.fillText("中 荣 获", half, 182);

    /* 奖项 */
    ctx.fillStyle = "rgba(142,47,38,.95)";
    ctx.font = "600 19px " + SERIF;
    spaced(c.award, half, 210, 4);

    /* 正文 */
    ctx.fillStyle = ink + ".42)";
    ctx.font = "5.4px " + SANS;
    wrapLines(c.text, W - 78, 4).forEach(function (ln, i) {
      ctx.fillText(ln, half, 232 + i * 7.6);
    });

    /* 水印 */
    ctx.save();
    ctx.globalAlpha = alpha * 0.07;
    ctx.strokeStyle = "#3a3226";
    ctx.lineWidth = 1;
    ctx.translate(half, 320);
    ctx.beginPath();
    for (var k = 0; k < 6; k++) {
      var a = k / 6 * Math.PI * 2 - Math.PI / 2;
      var px = Math.cos(a) * 30, py = Math.sin(a) * 30;
      if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.stroke();
    ctx.restore();

    /* 签发机构 / 日期 */
    ctx.textAlign = "left";
    ctx.fillStyle = ink + ".62)";
    ctx.font = "6.2px " + SANS;
    var iss = wrapLines(c.issuer, 150, 1)[0] || "";
    ctx.fillText(iss, 30, 376);
    ctx.fillStyle = ink + ".44)";
    ctx.font = "5.6px " + MONO;
    ctx.fillText(c.date, 30, 388);
    ctx.strokeStyle = "rgba(126,100,56,.3)";
    ctx.lineWidth = 0.5;
    ctx.beginPath();
    ctx.moveTo(30, 368);
    ctx.lineTo(150, 368);
    ctx.stroke();

    /* 印章 */
    var sx = W - 62, sy = 368, sr = 27;
    ctx.beginPath();
    ctx.arc(sx, sy, sr, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(157,59,49,.7)";
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(sx, sy, sr - 4, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(157,59,49,.28)";
    ctx.lineWidth = 0.6;
    ctx.stroke();
    ctx.fillStyle = "rgba(157,59,49,.72)";
    ctx.font = "5.4px " + SANS;
    ctx.textAlign = "center";
    ctx.fillText("存档章", sx, sy - 1);
    ctx.fillStyle = "rgba(157,59,49,.5)";
    ctx.font = "4px " + MONO;
    ctx.fillText("SEAL", sx, sy + 8);

    /* 级别 */
    ctx.textAlign = "left";
    ctx.fillStyle = "rgba(170,138,78,.85)";
    ctx.font = "5.2px " + SANS;
    ctx.fillText(c.level, 30, 404);

    /* 材料（全息注记） */
    ctx.textAlign = "right";
    ctx.fillStyle = ink + ".3)";
    ctx.font = "4.4px " + MONO;
    ctx.fillText(c.level + " · 原件存档", W - 30, 404);
    }

    screenTransform();

    /* 水晶玻璃面 */
    drawGlass(g);

    /* 扫描线（材质化过程） */
    if (opts.scan != null && opts.scan > 0) {
      var y0 = g.tl.y + (g.bl.y - g.tl.y) * clamp(opts.scan, 0, 1);
      ctx.save();
      quadPath(g);
      ctx.clip();
      var hgt = Math.abs(g.bl.y - g.tl.y);
      var bandH = Math.max(30, hgt * 0.16);
      var sg = ctx.createLinearGradient(0, y0 - bandH, 0, y0 + 4);
      sg.addColorStop(0, "rgba(201,168,107,0)");
      sg.addColorStop(0.75, "rgba(233,214,171,.34)");
      sg.addColorStop(1, "rgba(255,246,225,.75)");
      ctx.fillStyle = sg;
      ctx.fillRect(g.tl.x - 20, y0 - bandH, certPx * 1.4, bandH + 4);
      ctx.restore();
    }

    ctx.restore();
  }

  /* 水晶玻璃质感覆盖层 */
  function drawGlass(g) {
    var minX = Math.min(g.tl.x, g.tr.x, g.br.x, g.bl.x);
    var maxX = Math.max(g.tl.x, g.tr.x, g.br.x, g.bl.x);
    var minY = Math.min(g.tl.y, g.tr.y, g.br.y, g.bl.y);
    var maxY = Math.max(g.tl.y, g.tr.y, g.br.y, g.bl.y);
    var w = maxX - minX, h = maxY - minY;

    ctx.save();
    quadPath(g);
    ctx.clip();

    /* 主反光（对角） */
    var lg = ctx.createLinearGradient(g.tl.x, g.tl.y, g.br.x, g.br.y);
    lg.addColorStop(0, "rgba(255,255,255,.17)");
    lg.addColorStop(0.26, "rgba(255,255,255,.02)");
    lg.addColorStop(0.55, "rgba(205,232,250,.08)");
    lg.addColorStop(0.78, "rgba(255,255,255,.03)");
    lg.addColorStop(1, "rgba(255,255,255,.14)");
    ctx.fillStyle = lg;
    ctx.fillRect(minX, minY, w, h);

    /* 流动镜面高光带 */
    var p = ((nowT * 0.11) % 1.7) - 0.35;
    var bw = w * 0.2;
    var sx = minX + (w + bw) * p;
    var sg = ctx.createLinearGradient(sx, minY, sx + bw, minY + h * 0.4);
    sg.addColorStop(0, "rgba(255,255,255,0)");
    sg.addColorStop(0.48, "rgba(255,255,255,.15)");
    sg.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = sg;
    ctx.fillRect(minX, minY, w, h);

    /* 边缘暗角（玻璃厚度感） */
    var vg = ctx.createLinearGradient(minX, minY, minX, maxY);
    vg.addColorStop(0, "rgba(90,120,145,.16)");
    vg.addColorStop(0.14, "rgba(255,255,255,0)");
    vg.addColorStop(0.86, "rgba(255,255,255,0)");
    vg.addColorStop(1, "rgba(70,95,118,.20)");
    ctx.fillStyle = vg;
    ctx.fillRect(minX, minY, w, h);
    ctx.restore();

    /* 玻璃边缘 */
    quadPath(g);
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = "rgba(232,246,255,.5)";
    ctx.stroke();
    ctx.lineWidth = 0.9;
    ctx.strokeStyle = "rgba(255,255,255,.32)";
    ctx.stroke();

    /* 四角斜面 */
    var mx = (g.tl.x + g.tr.x + g.br.x + g.bl.x) / 4;
    var my = (g.tl.y + g.tr.y + g.br.y + g.bl.y) / 4;
    ctx.strokeStyle = "rgba(255,255,255,.34)";
    ctx.lineWidth = 1;
    ["tl", "tr", "br", "bl"].forEach(function (k) {
      var c0 = g[k];
      var ix = c0.x + (mx - c0.x) * 0.055;
      var iy = c0.y + (my - c0.y) * 0.055;
      ctx.beginPath();
      ctx.moveTo(ix, iy);
      ctx.lineTo(c0.x, c0.y);
      ctx.stroke();
    });
  }

  /* ---------------- 舞台环境 ---------------- */
  function drawStage() {
    var hor = cyOf() + certPx * 0.36;
    var bottom = vh;

    /* 地面网格 */
    ctx.lineWidth = 1;
    var i, t, y;
    for (i = 0; i < 22; i++) {
      t = Math.pow(i / 21, 2.5);
      y = hor + (bottom - hor) * t;
      ctx.strokeStyle = "rgba(201,168,107," + (0.02 + 0.11 * (1 - t)).toFixed(3) + ")";
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(vw, y);
      ctx.stroke();
    }
    var vpx = CX, vpy = hor - certPx * 0.18;
    for (i = -16; i <= 16; i++) {
      ctx.strokeStyle = "rgba(201,168,107,.055)";
      ctx.beginPath();
      ctx.moveTo(vpx + i * 3, vpy);
      ctx.lineTo(CX + i * (vw / 15), bottom);
      ctx.stroke();
    }

    /* 地平线 */
    var lg = ctx.createLinearGradient(0, 0, vw, 0);
    lg.addColorStop(0, "rgba(201,168,107,0)");
    lg.addColorStop(0.5, "rgba(201,168,107,.35)");
    lg.addColorStop(1, "rgba(201,168,107,0)");
    ctx.strokeStyle = lg;
    ctx.beginPath();
    ctx.moveTo(0, hor);
    ctx.lineTo(vw, hor);
    ctx.stroke();
  }

  function cyOf() { return CY + certPx * 0.36; }

  function drawBeam(t, power) {
    var top = cyOf() - certPx * 0.42;
    var baseY = cyOf() + certPx * 0.24;
    var halfTop = certPx * 0.30;
    var halfBase = certPx * 0.86;

    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    var bg2 = ctx.createLinearGradient(0, top, 0, baseY);
    bg2.addColorStop(0, "rgba(210,228,240," + (0.05 * power).toFixed(3) + ")");
    bg2.addColorStop(0.55, "rgba(201,168,107," + (0.07 * power).toFixed(3) + ")");
    bg2.addColorStop(1, "rgba(201,168,107," + (0.14 * power).toFixed(3) + ")");
    ctx.fillStyle = bg2;
    ctx.beginPath();
    ctx.moveTo(CX - halfTop, top);
    ctx.lineTo(CX + halfTop, top);
    ctx.lineTo(CX + halfBase, baseY);
    ctx.lineTo(CX - halfBase, baseY);
    ctx.closePath();
    ctx.fill();

    /* 光束边缘 */
    ctx.strokeStyle = "rgba(233,214,171," + (0.16 * power).toFixed(3) + ")";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(CX - halfTop, top);
    ctx.lineTo(CX - halfBase, baseY);
    ctx.moveTo(CX + halfTop, top);
    ctx.lineTo(CX + halfBase, baseY);
    ctx.stroke();

    /* 内部流光 */
    for (var i = 0; i < 3; i++) {
      var p = ((t * 0.16 + i / 3) % 1);
      var yy = top + (baseY - top) * p;
      var hw = halfTop + (halfBase - halfTop) * p;
      ctx.strokeStyle = "rgba(233,214,171," + (0.12 * (1 - p) * power).toFixed(3) + ")";
      ctx.beginPath();
      ctx.moveTo(CX - hw, yy);
      ctx.lineTo(CX + hw, yy);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawPlatform(t) {
    var py = cyOf() + certPx * 0.28;
    var rx = certPx * 0.86, ry = rx * 0.15;

    /* 底座光 */
    var g = ctx.createRadialGradient(CX, py, 0, CX, py, rx);
    g.addColorStop(0, "rgba(201,168,107,.18)");
    g.addColorStop(0.5, "rgba(201,168,107,.06)");
    g.addColorStop(1, "rgba(201,168,107,0)");
    ctx.fillStyle = g;
    ctx.save();
    ctx.translate(CX, py);
    ctx.scale(1, ry / rx);
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    /* 同心圆环 */
    for (var i = 0; i < 3; i++) {
      var k = 1 - i * 0.26;
      ctx.strokeStyle = GOLD_S + (0.34 - i * 0.09).toFixed(3) + ")";
      ctx.lineWidth = i === 0 ? 1.3 : 0.8;
      ctx.beginPath();
      ctx.ellipse(CX, py, rx * k, ry * k, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    /* 旋转刻度环 */
    ctx.save();
    ctx.translate(CX, py);
    ctx.scale(1, ry / rx);
    var n = 72, rot = t * 0.22;
    for (var j = 0; j < n; j++) {
      var a = j / n * Math.PI * 2 + rot;
      var on = j % 6 === 0;
      var r1 = rx * 0.98, r2 = rx * (on ? 1.06 : 1.02);
      ctx.strokeStyle = on ? "rgba(233,214,171,.5)" : "rgba(201,168,107,.22)";
      ctx.lineWidth = on ? 1.3 : 0.8;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * r1, Math.sin(a) * r1);
      ctx.lineTo(Math.cos(a) * r2, Math.sin(a) * r2);
      ctx.stroke();
    }
    /* 扫描扇 */
    var sa = (t * 0.9) % (Math.PI * 2);
    ctx.strokeStyle = "rgba(233,214,171,.6)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, rx * 1.04, sa, sa + 0.26);
    ctx.stroke();
    ctx.restore();
  }

  /* 上升粒子 */
  var PARTS = [];
  for (var pi = 0; pi < 90; pi++) {
    PARTS.push({
      u: Math.random(), y: Math.random(), sp: 0.06 + Math.random() * 0.14,
      a: 0.15 + Math.random() * 0.6, sz: Math.random() < 0.85 ? 1 : 1.8,
      ph: Math.random() * Math.PI * 2
    });
  }
  function drawParticles(t) {
    var top = cyOf() - certPx * 0.5;
    var baseY = cyOf() + certPx * 0.3;
    var halfTop = certPx * 0.36, halfBase = certPx * 0.9;
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (var i = 0; i < PARTS.length; i++) {
      var p = PARTS[i];
      var y01 = 1 - ((t * p.sp + p.y) % 1);
      var yy = baseY - (baseY - top) * y01;
      var hw = halfTop + (halfBase - halfTop) * y01;
      var xx = CX + (p.u * 2 - 1) * hw;
      ctx.globalAlpha = p.a * Math.sin(y01 * Math.PI) * 0.8;
      ctx.fillStyle = "#e6dcc0";
      ctx.fillRect(xx, yy, p.sz, p.sz);
    }
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  /* ---------------- 背景展示墙 ---------------- */
  function drawWall(t) {
    /* 手机屏幕放不开展示墙，改为纯净全息台，索引条承担浏览 */
    if (vw <= 720) {
      for (var zi = 0; zi < WALL.length; zi++) WALL[zi].p = null;
      return;
    }
    var list = WALL.slice().sort(function (a, b) { return b.z - a.z; });

    /* 托架线（每层各自延伸到本层最外侧卡片） */
    var rowsMap = {};
    WALL.forEach(function (n) {
      var key = n.y;
      var ext = Math.abs(n.x) + n.w / 2 + 16;
      if (!rowsMap[key] || ext > rowsMap[key]) rowsMap[key] = ext;
    });
    Object.keys(rowsMap).forEach(function (k) {
      var yy = parseFloat(k) - 92 - 12;
      var ext = rowsMap[k];
      ctx.strokeStyle = "rgba(201,168,107,.2)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (var x = -ext; x <= ext; x += 24) {
        var p = projectPoint(x, yy, 840 + x * x / 9000);
        if (x === -ext) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
      }
      ctx.stroke();
    });

    for (var k = 0; k < list.length; k++) {
      var n = list[k];
      var g = wallQuad(n);
      n.p = g;
      var c = DATA[n.i];
      var pw = Math.hypot(g.tr.x - g.tl.x, g.tr.y - g.tl.y);
      var isCur = n.i === cur;
      var isHov = n.i === hoverWall;
      var target = isDimmed(n.i) ? 0.10 : (isCur ? 1 : (isHov ? 1 : 0.68));
      n.a += (target - n.a) * Math.min(1, dtAvg * 11);
      var base = n.a * (1 - HM.clear);
      var nat = c.level === "国家级";
      if (base < 0.015) continue;

      ctx.save();
      ctx.globalAlpha = base;

      /* 卡背（有原件时用暗色展柜底，避免与 HUD 文字抢视觉）
         非高亮卡用纯色填充，避免每帧为 20 张卡创建渐变，手机端明显更省 */
      var hasPhoto = !!thumbOf(c);
      var focus = isCur || isHov;
      quadPath(g);
      if (hasPhoto) {
        if (focus) {
          var gd = ctx.createLinearGradient(g.tl.x, g.tl.y, g.br.x, g.br.y);
          gd.addColorStop(0, "rgba(24,27,33,.94)");
          gd.addColorStop(1, "rgba(9,11,15,.96)");
          ctx.fillStyle = gd;
        } else {
          ctx.fillStyle = "rgba(13,15,20,.9)";
        }
      } else {
        ctx.fillStyle = "rgba(238,230,214,.82)";
      }
      ctx.fill();

      ctx.lineWidth = isCur || isHov ? 1.8 : 1;
      ctx.strokeStyle = isCur ? "rgba(242,226,192,1)"
        : nat ? "rgba(170,138,78,.85)" : "rgba(150,140,120,.7)";
      ctx.stroke();

      /* 内容 */
      if (pw > 54) {
        unitTransformWall(g, n.w, n.h);
        drawWallFace(c, n, nat);

        /* 全息扫描（只在高亮卡上扫，减少每帧描边） */
        if (focus) {
          ctx.strokeStyle = "rgba(120,190,230,.32)";
          ctx.lineWidth = 0.7;
          var sp = (n.i * 37 + Math.floor(t * 26)) % n.h;
          ctx.beginPath();
          ctx.moveTo(0, sp);
          ctx.lineTo(n.w, sp);
          ctx.stroke();
        }
        screenTransform();
      }

      /* 当前项高光 */
      if (isCur || isHov) {
        quadPath(g);
        ctx.lineWidth = 5;
        ctx.strokeStyle = "rgba(201,168,107,.14)";
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  function unitTransformWall(g, w, h) {
    var ax = (g.tr.x - g.tl.x) / w, ay = (g.tr.y - g.tl.y) / w;
    var bx = (g.bl.x - g.tl.x) / h, by = (g.bl.y - g.tl.y) / h;
    ctx.setTransform(dpr * ax, dpr * ay, dpr * bx, dpr * by, dpr * g.tl.x, dpr * g.tl.y);
  }

  /* 展示墙卡片：有原件走「暗底展窗 + 等比内嵌」，未加载时回退文字版 */
  function drawWallFace(c, n, nat) {
    var w = n.w, h = n.h;
    var img = thumbOf(c);

    if (img) {
      var px = 5, py = 5, pw = w - 10, ph = h - 24;
      ctx.fillStyle = "rgba(4,5,8,.62)";
      ctx.fillRect(px, py, pw, ph);

      var iw = img.naturalWidth || img.width;
      var ih = img.naturalHeight || img.height;
      if (iw && ih) {
        var sc = Math.min(pw / iw, ph / ih);
        var dw = iw * sc, dh = ih * sc;
        ctx.drawImage(img, px + (pw - dw) / 2, py + (ph - dh) / 2, dw, dh);
      }

      ctx.strokeStyle = "rgba(201,168,107,.42)";
      ctx.lineWidth = 0.7;
      ctx.strokeRect(px, py, pw, ph);

      ctx.textAlign = "center";
      ctx.textBaseline = "alphabetic";
      ctx.fillStyle = nat ? "rgba(233,214,171,.92)" : "rgba(206,214,226,.82)";
      ctx.font = "600 8.5px " + SANS;
      ctx.fillText(fitText(c.award + " · " + c.name, w - 12), w / 2, h - 7);
      return;
    }

    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = "rgba(60,54,44,.5)";
    ctx.font = "7px " + MONO;
    ctx.fillText(c.id, w / 2, 16);
    ctx.fillStyle = "rgba(26,26,30,.94)";
    ctx.font = "600 16px " + SANS;
    ctx.fillText(c.name, w / 2, h * 0.52);
    ctx.fillStyle = nat ? "rgba(140,52,44,.95)" : "rgba(58,62,72,.9)";
    ctx.font = "9px " + SANS;
    ctx.fillText(c.award, w / 2, h * 0.52 + 17);
  }

  function wallHit(x, y) {
    var best = -1, bz = 1e9;
    for (var i = 0; i < WALL.length; i++) {
      var n = WALL[i];
      if (!n.p || isDimmed(n.i)) continue;
      if (pointInQuad(x, y, n.p) && n.z < bz) { bz = n.z; best = n.i; }
    }
    return best;
  }

  /* 证书背后的扫描光环 */
  function drawHalo(t) {
    var r0 = certPx;
    ctx.save();
    for (var i = 0; i < 2; i++) {
      var rx = r0 * (0.52 + i * 0.10), ry = r0 * (0.74 + i * 0.11);
      ctx.strokeStyle = GOLD_S + (0.19 - i * 0.06).toFixed(3) + ")";
      ctx.lineWidth = 1;
      ctx.setLineDash(i === 0 ? [3, 10] : [1, 14]);
      ctx.lineDashOffset = (i === 0 ? -1 : 1) * t * (18 + i * 10);
      ctx.beginPath();
      ctx.ellipse(CX, CY, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    /* 四向刻度 */
    for (var k = 0; k < 4; k++) {
      var a = k * Math.PI / 2 + t * 0.06;
      var ca = Math.cos(a), sa2 = Math.sin(a);
      var r1 = 0.58, r2 = 0.63;
      ctx.strokeStyle = "rgba(201,168,107,.28)";
      ctx.beginPath();
      ctx.moveTo(CX + ca * r0 * r1, CY + sa2 * r0 * r1 * 1.42);
      ctx.lineTo(CX + ca * r0 * r2, CY + sa2 * r0 * r2 * 1.42);
      ctx.stroke();
    }

    /* 一段流动弧光 */
    var sa = (t * 0.5) % (Math.PI * 2);
    ctx.strokeStyle = "rgba(233,214,171,.34)";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.ellipse(CX, CY, r0 * 0.6, r0 * 0.85, 0, sa, sa + 0.42);
    ctx.stroke();
    ctx.restore();
  }

  /* ---------------- 切换动画 ---------------- */
  function go(idx, dir, side) {
    if (idx === cur || idx < 0 || idx >= DATA.length) return;
    var fromA = 1;
    if (swap) fromA = Math.max(0, Math.min(1, easeInOut(swap.t)));
    swap = {
      from: cur,
      t: 0,
      dir: dir || (idx > cur ? 1 : -1),
      side: side || (idx > cur ? 1 : -1),
      fromA: fromA
    };
    cur = idx;
    paintRail();
    paintLock();
    lastInput = performance.now();
  }
  function step(dir) {
    var list = visibleList();
    if (!list.length) return;
    var at = list.indexOf(cur);
    if (at < 0) { at = 0; }
    var next = (at + dir + list.length) % list.length;
    go(list[next], dir);
  }
  var lastInput = 0;

  /* ---------------- 主循环 ---------------- */
  var lastT = 0, fpsAcc = 0, fpsN = 0;
  var dtAvg = 0.016;
  var tDepthEl = $("#tDepth"), tFpsEl = $("#tFps"), tClockEl = $("#tClock");

  function frame(now) {
    var t = now / 1000;
    var dt = lastT ? Math.min(0.05, t - lastT) : 0.016;
    lastT = t;
    nowT = t;
    dtAvg = dtAvg * 0.88 + dt * 0.12;

    /* 指针视差 */
    tilt.x += ((pointer.in ? (pointer.x / vw - 0.5) * 2 : 0) - tilt.x) * Math.min(1, dt * 4);
    tilt.y += ((pointer.in ? (pointer.y / vh - 0.5) * 2 : 0) - tilt.y) * Math.min(1, dt * 4);
    zoom += (zoomT - zoom) * Math.min(1, dt * 6);
    certPx = certPxBase * zoom;
    FOCAL = DIST * certPx / CERT_W;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.fillStyle = bgGrad || "#06070a";
    ctx.fillRect(0, 0, vw, vh);

    var power = live ? clamp((now - startedAt) / 900, 0, 1) : 0;

    drawStage();
    drawWall(t);
    if (!HM.on && !drag.on && hoverWall >= 0 && hoverWall !== cur && now - hoverSince > 110) {
      var wnode = WALL[hoverWall];
      go(hoverWall, hoverWall > cur ? 1 : -1, wnode && wnode.x < 0 ? -1 : 1);
    }
    ctx.save();
    ctx.globalAlpha = 1 - HM.clear * 0.94;
    drawHalo(t);
    drawBeam(t, 0.35 + 0.65 * power);
    ctx.restore();
    drawPlatform(t);
    drawParticles(t);

    /* 证书 */
    var boot = live ? clamp((now - startedAt - 200) / 1100, 0, 1) : 0;
    var hclear = clamp(1 - HM.clear * 1.9, 0, 1);

    if (swap) {
      swap.t = Math.min(1, swap.t + dt / 0.72);
      var e = easeInOut(swap.t);
      var S = swap.side || 1;
      drawPaper(certQuad({ sx: 1 - 0.05 * e, dy: 26 * e, dxw: -S * 86 * e, h: plateHeight(DATA[swap.from]), alpha: 1 }),
        DATA[swap.from],
        { alpha: (1 - e) * swap.fromA * boot * hclear, scan: null });
      drawPaper(certQuad({ sx: 0.95 + 0.05 * e, dy: -40 * (1 - e), dxw: S * 118 * (1 - e), h: plateHeight(DATA[cur]), alpha: 1 }),
        DATA[cur],
        { alpha: e * boot * hclear, scan: 1 - e });
      if (swap.t >= 1) swap = null;
    } else {
      var g0 = certQuad({ sx: 1, dy: 0, h: plateHeight(DATA[cur]), alpha: 1 });
      lastQuad = g0;
      drawPaper(g0, DATA[cur], { alpha: boot * hclear, scan: boot < 1 ? boot : null });
    }
    if (swap) lastQuad = null;

    /* 切换闪光 */
    if (swap) {
      var fl = Math.sin(swap.t * Math.PI);
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      var fg = ctx.createLinearGradient(CX - certPx * 0.7, 0, CX + certPx * 0.7, 0);
      fg.addColorStop(0, "rgba(233,214,171,0)");
      fg.addColorStop(0.5, "rgba(233,214,171," + (0.16 * fl).toFixed(3) + ")");
      fg.addColorStop(1, "rgba(233,214,171,0)");
      ctx.fillStyle = fg;
      ctx.fillRect(CX - certPx * 0.7, 0, certPx * 1.4, vh);
      ctx.restore();
    }

    /* 手部识别模式图层 */
    drawHand(t, dt);

    /* 遥测 */
    fpsAcc += dt; fpsN++;
    if (fpsAcc > 0.5) {
      if (tFpsEl) tFpsEl.textContent = Math.round(fpsN / fpsAcc);
      fpsAcc = 0; fpsN = 0;
    }
    if (tDepthEl) tDepthEl.textContent = pad2(cur + 1) + "/" + pad2(DATA.length) + " · " + Math.round(certPx);
    if (tClockEl) {
      var d = new Date();
      tClockEl.textContent = pad2(d.getHours()) + ":" + pad2(d.getMinutes()) + ":" + pad2(d.getSeconds());
    }

    requestAnimationFrame(frame);
  }

  /* ---------------- 底部刻度尺 ---------------- */
  var ELS = [];
  function buildRail() {
    var box = $("#index");
    if (!box) return;
    var tNodes = $("#tNodes");
    if (tNodes) tNodes.textContent = pad2(DATA.length);
    box.innerHTML = "";
    ELS = [];
    DATA.forEach(function (c, i) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "idx";
      b.innerHTML = "<em></em><b>" + pad2(i + 1) + "</b>";
      b.title = c.name + " · " + c.award;
      b.addEventListener("click", function () { go(i, i > cur ? 1 : -1); });
      box.appendChild(b);
      ELS.push(b);
    });
    paintRail();
  }
  function paintRail() {
    for (var i = 0; i < ELS.length; i++) {
      ELS[i].classList.toggle("is-on", i === cur);
      ELS[i].classList.toggle("is-off", isDimmed(i));
    }
    /* 手机端索引条可横滑：把当前项滚到中间 */
    var rail = $("#index"), el = ELS[cur];
    if (rail && el && rail.scrollWidth > rail.clientWidth + 4) {
      var target = el.offsetLeft - rail.clientWidth / 2 + el.offsetWidth / 2;
      if (rail.scrollTo) {
        try { rail.scrollTo({ left: target, behavior: "smooth" }); }
        catch (e) { rail.scrollLeft = target; }
      } else rail.scrollLeft = target;
    }
  }
  function paintLock() {
    var box = $("#lockInfo");
    if (!box) return;
    var c = DATA[cur];
    if (!live) { box.classList.remove("is-on"); return; }
    box.classList.add("is-on");
    $("#lockId").textContent = pad2(cur + 1) + " / " + pad2(DATA.length) + "  ·  " + c.id;
    $("#lockName").textContent = c.name;
    $("#lockSub").textContent = c.competition + " · " + c.award + " · " + c.level;

    var rd = $("#rdList"), rc = $("#rdCode");
    if (rd) {
      rd.innerHTML = [
        ["项目", c.project],
        ["教师", c.teacher],
        ["签发", c.issuer],
        ["日期", c.date]
      ].map(function (p) {
        return "<div><dt>" + esc(p[0]) + "</dt><dd>" + esc(p[1]) + "</dd></div>";
      }).join("");
    }
    if (rc) rc.textContent = c.verify;
  }

  /* ---------------- 指针交互 ---------------- */
  var lastQuad = null;
  function pointInQuad(x, y, p) {
    var q = [p.tl, p.tr, p.br, p.bl], inside = false;
    for (var i = 0, j = 3; i < 4; j = i++) {
      var xi = q[i].x, yi = q[i].y, xj = q[j].x, yj = q[j].y;
      if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) inside = !inside;
    }
    return inside;
  }
  canvas.addEventListener("pointerdown", function (e) {
    if (!live || recOpen || HM.on) return;
    drag.on = true; drag.moved = false;
    drag.x0 = e.clientX; drag.y0 = e.clientY; drag.dx = 0;
    document.body.classList.add("is-drag");
    if (canvas.setPointerCapture) canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener("pointermove", function (e) {
    pointer.x = e.clientX; pointer.y = e.clientY; pointer.in = true;
    if (!drag.on) {
      if (HM.on) { hoverWall = -1; return; }
      var wh = wallHit(e.clientX, e.clientY);
      if (lastQuad && pointInQuad(e.clientX, e.clientY, lastQuad)) wh = -1;
      if (wh !== hoverWall) { hoverWall = wh; hoverSince = performance.now(); }
      return;
    }
    drag.dx = clamp(e.clientX - drag.x0, -220, 220);
    if (Math.abs(drag.dx) > 8 || Math.abs(e.clientY - drag.y0) > 8) drag.moved = true;
    lastInput = performance.now();
  });
  function endDrag(e) {
    if (!drag.on) return;
    drag.on = false;
    document.body.classList.remove("is-drag");
    var dx = drag.dx;
    drag.dx = 0;
    var TH = vw <= 720 ? 42 : 64;
    if (dx < -TH) { step(1); return; }
    if (dx > TH) { step(-1); return; }
    if (!drag.moved && live && !recOpen && !HM.on && lastQuad && pointInQuad(e.clientX, e.clientY, lastQuad)) {
      openRec(cur);
    }
  }
  canvas.addEventListener("pointerup", endDrag);
  canvas.addEventListener("pointercancel", function () {
    drag.on = false; drag.dx = 0;
    document.body.classList.remove("is-drag");
  });
  canvas.addEventListener("pointerleave", function () {
    pointer.in = false; pointer.x = -999; pointer.y = -999;
  });
  canvas.addEventListener("wheel", function (e) {
    if (!live || recOpen) return;
    e.preventDefault();
    zoomT = clamp(zoomT * (1 - e.deltaY * 0.0012), 0.86, 1.34);
    lastInput = performance.now();
  }, { passive: false });

  /* ---------------- 键盘 ---------------- */
  window.addEventListener("keydown", function (e) {
    if (recOpen) {
      if (e.key === "Escape") { closeRec(); e.preventDefault(); }
      else if (e.key === "ArrowRight") { stepRec(1); e.preventDefault(); }
      else if (e.key === "ArrowLeft") { stepRec(-1); e.preventDefault(); }
      return;
    }
    if (!live) return;
    if (HM.on) return;
    if (e.key === "ArrowRight") { step(1); e.preventDefault(); }
    else if (e.key === "ArrowLeft") { step(-1); e.preventDefault(); }
    else if (e.key === "Enter") { openRec(cur); e.preventDefault(); }
    else if (e.key === " ") { openRec(cur); e.preventDefault(); }
  });

  /* ---------------- 筛选（按数据实际级别与数量生成） ---------------- */
  (function buildFilters() {
    var box = $("#filters");
    if (!box) return;
    var order = ["all", "国家级", "省级", "市级"];
    box.innerHTML = order.map(function (lv) {
      var n = lv === "all"
        ? DATA.length
        : DATA.filter(function (c) { return c.level === lv; }).length;
      if (lv !== "all" && !n) return "";
      return '<button type="button" class="chip' + (lv === "all" ? " is-on" : "") +
        '" data-level="' + esc(lv) + '">' + (lv === "all" ? "全部" : esc(lv)) +
        "<span>" + pad2(n) + "</span></button>";
    }).join("");

    Array.prototype.forEach.call(box.querySelectorAll(".chip"), function (btn) {
      btn.addEventListener("click", function () {
        Array.prototype.forEach.call(box.querySelectorAll(".chip"), function (b) {
          b.classList.toggle("is-on", b === btn);
        });
        filter = btn.getAttribute("data-level");
        paintRail();
        var list = visibleList();
        if (list.length && list.indexOf(cur) < 0) go(list[0], 1);
      });
    });
  })();

  /* ---------------- 防伪核验 ---------------- */
  var vForm = $("#verifyForm"), vInput = $("#vInput"), vRes = $("#vRes");
  if (vForm) {
    vForm.addEventListener("submit", function (e) {
      e.preventDefault();
      var raw = (vInput.value || "").replace(/[^0-9A-Za-z]/g, "").toUpperCase();
      if (!raw) {
        vRes.className = "vfy__msg is-bad";
        vRes.textContent = "请输入防伪码或馆藏编号。";
        return;
      }
      var hit = -1, i;
      for (i = 0; i < DATA.length; i++) {
        var v = (DATA[i].verify || "").replace(/[^0-9A-Za-z]/g, "").toUpperCase();
        var id = (DATA[i].id || "").replace(/[^0-9A-Za-z]/g, "").toUpperCase();
        if (v === raw || id === raw || v.indexOf(raw) >= 0) { hit = i; break; }
      }
      if (hit < 0) {
        vRes.className = "vfy__msg is-bad";
        vRes.textContent = "未在馆藏中匹配到该编码，请核对纸面右下角。";
        return;
      }
      var c = DATA[hit];
      vRes.className = "vfy__msg is-ok";
      vRes.textContent = "✔ 在藏 · " + c.name + " · " + c.award + " · " + c.date;
      if (isDimmed(hit)) {
        filter = "all";
        Array.prototype.forEach.call(document.querySelectorAll("#filters .chip"), function (b) {
          b.classList.toggle("is-on", b.getAttribute("data-level") === "all");
        });
        paintRail();
      }
      go(hit, hit > cur ? 1 : -1);
    });
  }

  /* ---------------- 档案层 ---------------- */
  var recEl = $("#rec"), recScroll = $("#recScroll");
  var rIdx = $("#rIdx"), rLevel = $("#rLevel"), rName = $("#rName"), rComp = $("#rComp"),
      rList = $("#rList"), rQR = $("#rQR"), rVerify = $("#rVerify"), rPaper = $("#rPaper");

  function paperHTML(c) {
    /* 有奖状原件时，档案层直接展示扫描图（等比、不裁切） */
    if (c.image) {
      return '<figure class="paper paper--photo">' +
        '<img src="' + esc(c.image) + '" alt="' + esc(c.competition + " · " + c.award) + '" />' +
        '<figcaption class="paper__tag">' + esc(c.id) + '</figcaption>' +
      '</figure>';
    }
    return '<article class="paper">' +
      '<span class="paper__rule"></span>' +
      '<span class="paper__no">' + esc(c.id) + '</span>' +
      '<span class="paper__vf">' + esc(c.verify) + '</span>' +
      '<span class="paper__wm" aria-hidden="true">' +
        '<svg viewBox="0 0 32 32" fill="none">' +
          '<path d="M16 2.6 27.4 9v14L16 29.4 4.6 23V9L16 2.6Z" stroke="currentColor" stroke-width=".5"/>' +
          '<path d="M16 8.4 22.6 12v7.4L16 23.2 9.4 19.4V12L16 8.4Z" stroke="currentColor" stroke-width=".4"/>' +
          '<circle cx="16" cy="15.8" r="2.2" fill="currentColor"/>' +
        '</svg>' +
      '</span>' +
      '<header class="paper__org">辽宁理工学院 · 计算机与人工智能学院</header>' +
      '<p class="paper__kicker">Certificate of Award</p>' +
      '<h4 class="paper__head">获奖证书</h4>' +
      '<p class="paper__name">' + esc(c.name) + '</p>' +
      '<p class="paper__comp">在「' + esc(c.competition) + '」中荣获</p>' +
      '<p class="paper__award">' + esc(c.award) + '</p>' +
      '<p class="paper__text">' + esc(c.text) + '</p>' +
      '<div class="paper__foot">' +
        '<div class="paper__iss"><b>' + esc(c.issuer) + '</b><span>' + esc(c.date) + '</span></div>' +
        '<div class="paper__seal"><span>存档章</span></div>' +
      '</div>' +
    '</article>';
  }

  function openRec(i) {
    var c = DATA[i];
    if (!c) return;
    recIdx = i;
    rIdx.textContent = pad2(i + 1);
    rLevel.textContent = c.level;
    rName.textContent = c.name;
    rComp.textContent = c.competition + " · " + c.award;
    rPaper.innerHTML = paperHTML(c);
    rQR.innerHTML = qrSVG(c.id + c.verify);
    rVerify.textContent = c.verify;
    rList.innerHTML = [
      ["馆藏编号", c.id],
      ["赛事名称", c.competition],
      ["获奖奖项", c.award],
      ["奖项级别", c.level],
      ["获奖成员", c.team],
      ["项目作品", c.project],
      ["指导教师", c.teacher],
      ["签发机构", c.issuer],
      ["签发日期", c.date],
      ["存档形式", "奖状原件 · 高清扫描存档"]
    ].map(function (p) {
      return "<div><dt>" + esc(p[0]) + "</dt><dd>" + esc(p[1]) + "</dd></div>";
    }).join("");
    recOpen = true;
    recEl.hidden = false;
    if (recScroll) recScroll.scrollTop = 0;
  }
  function closeRec() { recOpen = false; recEl.hidden = true; }
  function stepRec(d) {
    var n = (recIdx + d + DATA.length) % DATA.length;
    go(n, d);
    openRec(n);
  }
  if (recEl) {
    $("#rClose").addEventListener("click", closeRec);
    $("#recBack").addEventListener("click", closeRec);
    $("#rPrev").addEventListener("click", function () { stepRec(-1); });
    $("#rNext").addEventListener("click", function () { stepRec(1); });
  }

  /* ================= 手部识别模式 ================= */
  var HM = {
    on: false, phase: "off", t: 0, t0: 0,
    clear: 0, lit: 0, certA: 0, certIdx: -1,
    stars: [], drop: null, lastFire: "", fired: {},
    star0: 0, core0: 0, sky0: 0,
    hands: null, stream: null, loop: false, base: "", landmarker: null,
    modelState: "idle", camState: "idle", camTimer: 0, modTimer: 0,
    modelPct: 0, modelBytes: 0, wasmPct: 0, wasmBytes: 0,
    modelReady: false, bufPromise: null, warmed: false
  };
  var hBtn = $("#handBtn"), hPanel = $("#handPanel"), hVideo = $("#handVideo"),
      hSkel = $("#handSkel"), hBadge = $("#handBadge"), hSteps = $("#handSteps"),
      hPrompt = $("#handPrompt"), hPromptTx = $("#hPromptTx"), hPromptSub = $("#hPromptSub"),
      hBtnTx = $("#handBtnTx"), hSim = $("#handSim");

  var HM_PROMPT = {
    idle:      ["请比出 OK 手势", "STEP 01 / 04 · 启动手部识别"],
    arm:       ["识别加载中 …", "LOADING HAND TRACK"],
    awaitFist: ["请握拳", "STEP 02 / 04 · 证书化作星辰"],
    fist:      ["星辰汇聚 …", "CONVERGING"],
    awaitPalm: ["请摊掌", "STEP 03 / 04 · 星辰升空"],
    palm:      ["星辰升空 …", "ASCENDING"],
    awaitOne:  ["请比出数字 1", "STEP 04 / 04 · 落星成卷"],
    one:       ["全息演示中 …", "MATERIALIZING"],
    done:      ["序列完成 · 比出 OK 重新开始", "SEQUENCE COMPLETE"]
  };

  /* 星宿锚点（北斗七星 + 北极星 + 下方祈福弧） */
  var CONS = [
    [-0.96, 0.34], [-0.70, 0.18], [-0.44, 0.24], [-0.20, 0.04],
    [0.02, -0.16], [0.28, -0.10], [0.52, -0.28],
    [0.74, -0.48], [0.90, -0.22], [0.68, 0.06],
    [-0.54, 0.58], [-0.24, 0.70], [0.10, 0.68], [0.42, 0.50]
  ];
  var CONS_E = [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 7], [7, 8], [8, 9], [9, 6],
                [3, 10], [10, 11], [11, 12], [12, 13], [13, 9]];

  function hmConsPt(i) {
    var u = Math.min(vw, vh) * 0.40;
    var p = CONS[i % CONS.length];
    return { x: CX + p[0] * u, y: CY + p[1] * u * 0.94 };
  }

  /* 星点贴图（避免每帧建渐变） */
  var HM_SPRITE = [];
  function hmSprite(k) {
    if (HM_SPRITE[k]) return HM_SPRITE[k];
    var c = document.createElement("canvas");
    c.width = c.height = 64;
    var g = c.getContext("2d");
    var rg = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    if (k) {
      rg.addColorStop(0, "rgba(240,248,255,1)");
      rg.addColorStop(0.25, "rgba(196,220,255,.86)");
      rg.addColorStop(0.6, "rgba(150,190,255,.24)");
      rg.addColorStop(1, "rgba(130,175,255,0)");
    } else {
      rg.addColorStop(0, "rgba(255,252,242,1)");
      rg.addColorStop(0.24, "rgba(255,236,200,.9)");
      rg.addColorStop(0.58, "rgba(255,218,166,.28)");
      rg.addColorStop(1, "rgba(255,208,150,0)");
    }
    g.fillStyle = rg;
    g.fillRect(0, 0, 64, 64);
    HM_SPRITE[k] = c;
    return c;
  }

  function hmBadgeSet(txt) { if (hBadge) hBadge.textContent = txt; }

  function hmPaintSteps() {
    if (!hSteps) return;
    var p = HM.phase, done = 0;
    if (p === "awaitFist" || p === "fist") done = 1;
    else if (p === "awaitPalm" || p === "palm") done = 2;
    else if (p === "awaitOne" || p === "one") done = 3;
    else if (p === "done") done = 4;
    var lis = hSteps.children;
    for (var i = 0; i < lis.length; i++) {
      lis[i].className = "hstep" + (i < done ? " is-done" : "") +
        (i === done && HM.phase !== "done" && HM.on ? " is-on" : "");
    }
  }

  function hmSetPhase(p) {
    HM.phase = p;
    HM.t = 0;
    HM.t0 = nowT;
    if (p === "fist") HM.core0 = nowT;
    if (p === "palm") HM.sky0 = nowT;
    var pr = HM_PROMPT[p] || HM_PROMPT.idle;
    if (hPromptTx) hPromptTx.textContent = pr[0];
    if (hPromptSub) hPromptSub.textContent = pr[1];
    hmPaintSteps();
  }

  function hmReset() {
    HM.stars = [];
    HM.drop = null;
    HM.certA = 0;
    HM.lit = 0;
    HM.fired = {};
    HM.star0 = 0;
    HM.core0 = 0;
    HM.sky0 = 0;
  }

  function hmEnter() {
    HM.on = true;
    document.documentElement.classList.add("is-handon");
    if (hPanel) hPanel.hidden = false;
    if (hPrompt) hPrompt.hidden = false;
    if (hBtn) hBtn.setAttribute("aria-pressed", "true");
    if (hBtnTx) hBtnTx.textContent = "退出手部识别";
    hoverWall = -1;
    hmReset();
    hmSetPhase("idle");
    if (HM.camState !== "ok") HM.camState = "idle";
    if (!HM.landmarker && HM.modelState !== "loading") HM.modelState = "idle";
    hmStatus();
    /* 模型与摄像头并行启动：模型不等摄像头授权 */
    hmLoadModel();
    hmStartCam();
    lastInput = performance.now();
  }

  function hmExit() {
    HM.on = false;
    HM.phase = "off";
    HM.stars = [];
    HM.drop = null;
    HM.lit = 0;
    HM.certA = 0;
    HM.fired = {};
    HM_PING.length = 0;
    HM_SPARK.length = 0;
    hbuf = [];
    HM.lastFire = "";
    document.documentElement.classList.remove("is-handon");
    if (hPanel) hPanel.hidden = true;
    if (hPrompt) hPrompt.hidden = true;
    if (hBtn) hBtn.setAttribute("aria-pressed", "false");
    if (hBtnTx) hBtnTx.textContent = "手部识别模式";
    if (HM.stream) {
      HM.stream.getTracks().forEach(function (t) { t.stop(); });
      HM.stream = null;
    }
    if (hVideo) hVideo.srcObject = null;
    if (hSkel) {
      var g = hSkel.getContext("2d");
      if (g) g.clearRect(0, 0, hSkel.width, hSkel.height);
    }
    HM.loop = false;
    HM.camState = "idle";
    clearTimeout(HM.camTimer);
    clearTimeout(HM.modTimer);
  }

  /* ---------------- 摄像头与识别 ---------------- */
  function hmStatus() {
    if (!hBadge) return;
    var m = HM.modelState, c = HM.camState;
    if (m === "loading") {
      var stage = HM.modelReady ? "运行时" : "模型";
      var pct = HM.modelReady ? HM.wasmPct : HM.modelPct;
      var bytes = HM.modelReady ? HM.wasmBytes : HM.modelBytes;
      var txt = stage + "加载中 …";
      if (pct > 0) txt = stage + "加载 " + Math.round(pct * 100) + "%";
      else if (bytes > 0) txt = stage + "加载 " + (bytes / 1048576).toFixed(1) + "MB";
      hBadge.textContent = c === "fail" ? txt + " · 摄像头不可用" : txt;
      return;
    }
    if (m === "fail") { hBadge.textContent = "模型加载失败 · 可手动触发"; return; }
    if (m === "ok") {
      if (c === "asking") { hBadge.textContent = "模型就绪 · 等待摄像头授权"; return; }
      if (c === "fail") { hBadge.textContent = "模型就绪 · 摄像头不可用"; return; }
      if (c === "ok") return;  /* 识别结果会持续刷新 */
    }
    hBadge.textContent = "CAMERA · 待启动";
  }

  function hmStartCam() {
    if (HM.stream) { HM.camState = "ok"; return; }
    var md = navigator.mediaDevices;
    if (!md || !md.getUserMedia || !window.isSecureContext) {
      HM.camState = "fail";
      hmStatus();
      return;
    }
    HM.camState = "asking";
    hmStatus();
    clearTimeout(HM.camTimer);
    HM.camTimer = setTimeout(function () {
      if (HM.camState === "asking") { HM.camState = "fail"; hmStatus(); }
    }, 12000);
    md.getUserMedia({ video: { width: 640, height: 480, facingMode: "user" }, audio: false })
      .then(function (s) {
        clearTimeout(HM.camTimer);
        HM.camState = "ok";
        HM.stream = s;
        if (hVideo) {
          hVideo.srcObject = s;
          var pr = hVideo.play();
          if (pr && pr.catch) pr.catch(function () {});
        }
        hmStatus();
        if (HM.landmarker) hmStartLoop();
      })
      .catch(function () {
        clearTimeout(HM.camTimer);
        HM.camState = "fail";
        hmStatus();
      });
  }

  /* 本地内置 MediaPipe Tasks Vision（vendor/vision），无需外网 */
  var HM_CACHE = "cert-vision-v1";
  /* 模型缓存：首次写入 Cache Storage，二次进入直接命中，不再走网络 */
  function hmCacheMatch(url) {
    if (!window.caches) return Promise.resolve(null);
    return caches.open(HM_CACHE).then(function (c) { return c.match(url); }).catch(function () { return null; });
  }
  function hmCachePut(url, buf) {
    if (!window.caches) return;
    caches.open(HM_CACHE).then(function (c) {
      return c.put(url, new Response(buf));
    }).catch(function () {});
  }
  /* 流式下载 + 进度回传：慢网下也能看到真实进度，而不是一直停在“加载中” */
  function hmAssetBuffer(url, onProgress) {
    return hmCacheMatch(url).then(function (hit) {
      if (hit) return hit.arrayBuffer();
      return fetch(url, { cache: "force-cache" }).then(function (res) {
        if (!res.ok) throw new Error("资源不可用 HTTP " + res.status);
        var total = parseInt(res.headers.get("content-length") || "0", 10);
        if (!res.body || !res.body.getReader) {
          return res.arrayBuffer().then(function (buf) { hmCachePut(url, buf); return buf; });
        }
        var reader = res.body.getReader(), chunks = [], got = 0;
        return (function pump() {
          return reader.read().then(function (r) {
            if (r.done) {
              var all = new Uint8Array(got), off = 0;
              for (var i = 0; i < chunks.length; i++) { all.set(chunks[i], off); off += chunks[i].length; }
              hmCachePut(url, all.buffer);
              return all.buffer;
            }
            chunks.push(r.value);
            got += r.value.length;
            if (onProgress) onProgress(total ? got / total : 0, got);
            return pump();
          });
        })();
      });
    });
  }

  function hmSimdOk() {
    try {
      return WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123,
        3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]));
    } catch (e) { return false; }
  }
  /* 直接给定 wasm 文件，只用一份，省去运行时的能力探测与重复下载 */
  function hmFileset(base) {
    var simd = hmSimdOk();
    return {
      wasmLoaderPath: base + "/" + (simd ? "vision_wasm_internal.js" : "vision_wasm_nosimd_internal.js"),
      wasmBinaryPath: base + "/" + (simd ? "vision_wasm_internal.wasm" : "vision_wasm_nosimd_internal.wasm")
    };
  }
  /* 运行时 wasm 预压缩成 .wasm.gz 存放，下载后本地解压成 blob 交给 MediaPipe，
     体积从 9.2MB 降到 2.8MB，且不受托管平台是否开启 gzip 影响 */
  function hmWasmBlobUrl(base) {
    if (!window.DecompressionStream || !hmSimdOk()) return Promise.resolve(null);
    var gz = base + "/vision_wasm_internal.wasm.gz";
    return hmAssetBuffer(gz, function (p, got) {
      HM.wasmPct = p;
      HM.wasmBytes = got;
      hmStatus();
    }).then(function (buf) {
      var stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"));
      return new Response(stream).arrayBuffer();
    }).then(function (raw) {
      return URL.createObjectURL(new Blob([raw], { type: "application/wasm" }));
    }).catch(function () { return null; });
  }
  function hmModelBuffer() {
    if (HM.bufPromise) return HM.bufPromise;
    var url = new URL("vendor/vision/hand_landmarker.task", location.href).href;
    HM.bufPromise = hmAssetBuffer(url, function (p, got) {
      HM.modelPct = p;
      HM.modelBytes = got;
      hmStatus();
    }).then(function (buf) {
      HM.modelReady = true;
      hmStatus();
      return buf;
    }).catch(function (err) {
      HM.bufPromise = null;
      throw err;
    });
    return HM.bufPromise;
  }

  function hmLoadModel() {
    if (HM.landmarker) { HM.modelState = "ok"; hmStartLoop(); return; }
    if (HM.modelState === "loading") return;
    HM.modelState = "loading";
    HM.modelPct = 0;
    HM.modelBytes = 0;
    hmStatus();
    clearTimeout(HM.modTimer);
    HM.modTimer = setTimeout(function () {
      if (HM.modelState === "loading") { HM.modelState = "fail"; hmStatus(); }
    }, 180000);
    var root = new URL("vendor/vision/", location.href).href.replace(/\/+$/, "");
    /* 模型、运行时脚本、wasm 并行下载，缩短总等待 */
    Promise.all([hmModelBuffer(), import(root + "/vision_bundle.js"), hmWasmBlobUrl(root)]).then(function (r) {
      var vision = r[1];
      var modelBuf = new Uint8Array(r[0]);
      var wasmBlob = r[2];
      function attempt(delegate, binary) {
        var fs = hmFileset(root);
        if (binary) fs.wasmBinaryPath = binary;
        return vision.HandLandmarker.createFromOptions(fs, {
          baseOptions: { modelAssetBuffer: modelBuf.slice(), delegate: delegate },
          runningMode: "VIDEO",
          numHands: 1,
          minHandDetectionConfidence: 0.55,
          minHandPresenceConfidence: 0.55,
          minTrackingConfidence: 0.5
        });
      }
      return attempt("GPU", wasmBlob)
        .catch(function () { return attempt("GPU", null); })
        .catch(function () { return attempt("CPU", wasmBlob); })
        .catch(function () { return attempt("CPU", null); });
    }).then(function (lm) {
      clearTimeout(HM.modTimer);
      HM.modelState = "ok";
      HM.modelPct = 1;
      HM.landmarker = lm;
      hmStatus();
      hmStartLoop();
    }).catch(function (err) {
      clearTimeout(HM.modTimer);
      HM.modelState = "fail";
      hmStatus();
      console.warn("[hand] model:", err && err.message ? err.message : err);
    });
  }

  /* 空闲预热：网络好时提前取好模型；慢网/省流模式下不抢带宽，改为悬停或按下按钮时再拉 */
  function hmWarmUp(force) {
    if (HM.warmed || HM.landmarker || HM.modelState === "loading") return;
    var conn = navigator.connection || navigator.mozConnection || {};
    if (!force && (conn.saveData || /(^|-)2g$|3g$/.test(conn.effectiveType || ""))) return;
    HM.warmed = true;
    var run = function () { hmLoadModel(); };
    if (window.requestIdleCallback) requestIdleCallback(run, { timeout: 2500 });
    else setTimeout(run, 1200);
  }

  function hmStartLoop() {
    if (HM.loop) return;
    HM.loop = true;
    (function tick() {
      if (!HM.on || !HM.landmarker) { HM.loop = false; return; }
      var v = hVideo;
      if (v && v.readyState >= 2 && v.videoWidth) {
        try {
          hmOnResults(HM.landmarker.detectForVideo(v, performance.now()));
        } catch (e) {
          hmBadgeSet("推理异常 · " + String(e && e.message ? e.message : e).slice(0, 40));
        }
      }
      setTimeout(tick, 70);
    })();
  }

  var HCONN = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10],
               [10, 11], [11, 12], [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18],
               [18, 19], [19, 20], [0, 17]];

  function hmOnResults(res) {
    var lms = res && res.landmarks;
    var lm = lms && lms[0];
    hmDrawSkel(lm);
    if (!lm) {
      hmBadgeSet("识别中 · 未检测到手");
      hmFeed("");
      return;
    }
    var g = hmClassify(lm);
    hmBadgeSet(HM_NAMES[g] || "识别中 · 手势未定义");
    hmFeed(g);
  }

  function hmDrawSkel(lm) {
    if (!hSkel) return;
    var g = hSkel.getContext("2d");
    if (!g) return;
    var W = hSkel.width, Hh = hSkel.height;
    g.clearRect(0, 0, W, Hh);
    if (!lm) return;
    g.save();
    g.lineWidth = 2.4;
    g.strokeStyle = "rgba(233,214,171,.6)";
    g.shadowColor = "rgba(201,168,107,.85)";
    g.shadowBlur = 9;
    for (var i = 0; i < HCONN.length; i++) {
      var a = lm[HCONN[i][0]], b = lm[HCONN[i][1]];
      if (!a || !b) continue;
      g.beginPath();
      g.moveTo((1 - a.x) * W, a.y * Hh);
      g.lineTo((1 - b.x) * W, b.y * Hh);
      g.stroke();
    }
    g.fillStyle = "rgba(255,246,226,.95)";
    for (var k = 0; k < lm.length; k++) {
      g.beginPath();
      g.arc((1 - lm[k].x) * W, lm[k].y * Hh, k === 0 ? 4.4 : 2.8, 0, Math.PI * 2);
      g.fill();
    }
    g.restore();
  }

  var HM_NAMES = { ok: "识别中 · OK 手势", fist: "识别中 · 握拳", palm: "识别中 · 摊掌", one: "识别中 · 数字 1" };

  /* 四类手势：ok / fist / palm / one */
  function hmClassify(lm) {
    function d2(a, b) { return Math.hypot(lm[a].x - lm[b].x, lm[a].y - lm[b].y); }
    var palm = d2(0, 9) || 0.001;
    function rel(a, b) { return d2(a, b) / palm; }
    function ext(tip, mcp) { return rel(tip, 0) > rel(mcp, 0) * 1.06; }
    var iE = ext(8, 5), mE = ext(12, 9), rE = ext(16, 13), pE = ext(20, 17);
    var pinch = rel(4, 8);
    if (pinch < 0.62 && mE && rE && pE) return "ok";
    if (iE && !mE && !rE && !pE) return "one";
    if (!iE && !mE && !rE && !pE) return "fist";
    if (iE && mE && rE && pE) return "palm";
    return "";
  }

  var hbuf = [];
  function hmFeed(g) {
    if (!g) { HM.lastFire = ""; hbuf = []; return; }
    hbuf.push(g);
    if (hbuf.length > 5) hbuf.shift();
    if (hbuf.length < 5) return;
    for (var i = 1; i < hbuf.length; i++) if (hbuf[i] !== g) return;
    if (g === HM.lastFire) return;
    HM.lastFire = g;
    hbuf = [];
    hmFire(g);
  }

  /* 严格顺序：ok -> fist -> palm -> one */
  function hmFire(g) {
    if (!HM.on) return;
    var ph = HM.phase;
    if (g === "ok" && (ph === "idle" || ph === "done")) { hmReset(); hmSetPhase("arm"); return; }
    if (g === "fist" && ph === "awaitFist") { hmSpawnStars(); hmSetPhase("fist"); return; }
    if (g === "palm" && ph === "awaitPalm") { hmAscend(); hmSetPhase("palm"); return; }
    if (g === "one" && ph === "awaitOne") { hmDrop(); hmSetPhase("one"); }
  }

  function hmStar(x, y, k) {
    return {
      x: x, y: y, x0: x, y0: y, tx: x, ty: y, arc: 0, sw: 0,
      d: (k % 9) * 0.035 + Math.random() * 0.1,
      dur: 0.72 + Math.random() * 0.28,
      r: 0.85 + Math.random() * 1.5,
      s: Math.random() < 0.3 ? 1 : 0
    };
  }

  function hmSpawnStars() {
    HM.stars = [];
    HM.star0 = nowT;
    var k = 0;
    for (var i = 0; i < WALL.length; i++) {
      var q = WALL[i].p;
      if (!q) continue;
      var mx = (q.tl.x + q.tr.x + q.br.x + q.bl.x) / 4;
      var my = (q.tl.y + q.tr.y + q.br.y + q.bl.y) / 4;
      for (var j = 0; j < 9; j++) {
        var st = hmStar(mx + (Math.random() - 0.5) * 76, my + (Math.random() - 0.5) * 104, k++);
        st.tx = CX + (Math.random() - 0.5) * 14;
        st.ty = CY + (Math.random() - 0.5) * 14;
        st.sw = 1;
        HM.stars.push(st);
      }
    }
    if (!HM.stars.length) {
      /* 手机端无展示墙：从证书四周化作星辰 */
      for (var wr = 0; wr < 126; wr++) {
        var ar = Math.random() * Math.PI * 2;
        var rr2 = certPx * (0.58 + Math.random() * 0.34);
        var sr = hmStar(CX + Math.cos(ar) * rr2 * 1.06, CY + Math.sin(ar) * rr2 * 1.26, k++);
        sr.tx = CX + (Math.random() - 0.5) * 14;
        sr.ty = CY + (Math.random() - 0.5) * 14;
        sr.sw = 1;
        HM.stars.push(sr);
      }
    }
    for (var m = 0; m < 26; m++) {
      var s2 = hmStar(CX + (Math.random() - 0.5) * certPx * 0.86,
        CY + (Math.random() - 0.5) * certPx * 1.14, k++);
      s2.tx = CX + (Math.random() - 0.5) * 14;
      s2.ty = CY + (Math.random() - 0.5) * 14;
      s2.d *= 0.4;
      s2.sw = 1;
      HM.stars.push(s2);
    }
  }

  function hmAscend() {
    HM.star0 = nowT;
    for (var i = 0; i < HM.stars.length; i++) {
      var st = HM.stars[i];
      var p = hmConsPt(i % CONS.length);
      var ang = Math.random() * Math.PI * 2, rad = 4 + Math.random() * 16;
      st.x0 = st.tx; st.y0 = st.ty;
      st.tx = p.x + Math.cos(ang) * rad;
      st.ty = p.y + Math.sin(ang) * rad;
      st.d = (i % CONS.length) * 0.04 + Math.random() * 0.2;
      st.dur = 0.85 + Math.random() * 0.35;
      st.arc = -70 - Math.random() * 110;
      st.sw = 0;
    }
  }

  function hmDrop() {
    var p = hmConsPt(4);
    HM.drop = { x0: p.x, y0: p.y, tx: CX, ty: CY + certPx * 0.04, k: 0 };
    HM.certA = 0;
    HM.certIdx = (HM.certIdx + 1) % DATA.length;
    cur = HM.certIdx;
    paintRail();
    paintLock();
  }

  /* ---------------- 手部模式渲染 ---------------- */
  var HM_PING = [], HM_SPARK = [];

  function hmEase(k) { return 1 - Math.pow(1 - k, 3); }

  function hmAddPing(x, y, r0, r1, dur, col, w) {
    HM_PING.push({ x: x, y: y, r0: r0, r1: r1, t: 0, dur: dur, col: col || "233,214,171", w: w || 1.4 });
  }

  function hmAddSpark(x, y, n, spd, col) {
    for (var i = 0; i < n; i++) {
      var a = Math.random() * Math.PI * 2, v = spd * (0.35 + Math.random() * 0.95);
      HM_SPARK.push({
        x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v,
        t: 0, dur: 0.45 + Math.random() * 0.75, r: 1 + Math.random() * 2.4,
        col: col || (Math.random() < 0.5 ? "255,232,186" : "186,220,255")
      });
    }
  }

  function hmDrawFx(dt) {
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (var i = HM_PING.length - 1; i >= 0; i--) {
      var p = HM_PING[i];
      p.t += dt;
      var k = p.t / p.dur;
      if (k >= 1) { HM_PING.splice(i, 1); continue; }
      var r = p.r0 + (p.r1 - p.r0) * hmEase(k);
      ctx.globalAlpha = (1 - k) * (1 - k) * 0.9;
      ctx.strokeStyle = "rgba(" + p.col + ",.85)";
      ctx.lineWidth = p.w * (1 - k * 0.55);
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, r, r * 0.4, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    for (var j = HM_SPARK.length - 1; j >= 0; j--) {
      var s = HM_SPARK[j];
      s.t += dt;
      var k2 = s.t / s.dur;
      if (k2 >= 1) { HM_SPARK.splice(j, 1); continue; }
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.vy += 22 * dt;
      ctx.globalAlpha = (1 - k2) * 0.95;
      ctx.fillStyle = "rgba(" + s.col + ",.95)";
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r * (1 - k2 * 0.65), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  /* 星点位置（汇聚时旋入） */
  function hmStarPos(st, k) {
    var e = easeInOut(clamp(k, 0, 1));
    var x = st.x0 + (st.tx - st.x0) * e;
    var y = st.y0 + (st.ty - st.y0) * e + st.arc * Math.sin(Math.PI * e);
    if (st.sw && e < 1) {
      var ang = st.sw * Math.pow(1 - e, 2) * 2.7;
      var rx = x - CX, ry = y - CY;
      var c = Math.cos(ang), s2 = Math.sin(ang);
      x = CX + rx * c - ry * s2;
      y = CY + rx * s2 + ry * c;
    }
    return { x: x, y: y };
  }

  function holoTicks(x, y, r, n, len, rot, a, col) {
    ctx.strokeStyle = "rgba(" + (col || "206,228,248") + "," + a.toFixed(3) + ")";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (var i = 0; i < n; i++) {
      var an = (i / n) * Math.PI * 2 + rot;
      var l = i % 3 === 0 ? len : len * 0.55;
      ctx.moveTo(x + Math.cos(an) * r, y + Math.sin(an) * r);
      ctx.lineTo(x + Math.cos(an) * (r + l), y + Math.sin(an) * (r + l));
    }
    ctx.stroke();
  }

  /* 全息支架：四角括号 */
  function holoBracket(x, y, w, h, len, a, col) {
    var l = Math.min(len, w * 0.4, h * 0.4);
    ctx.strokeStyle = "rgba(" + (col || "233,214,171") + "," + a.toFixed(3) + ")";
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(x - w / 2, y - h / 2 + l); ctx.lineTo(x - w / 2, y - h / 2); ctx.lineTo(x - w / 2 + l, y - h / 2);
    ctx.moveTo(x + w / 2 - l, y - h / 2); ctx.lineTo(x + w / 2, y - h / 2); ctx.lineTo(x + w / 2, y - h / 2 + l);
    ctx.moveTo(x + w / 2, y + h / 2 - l); ctx.lineTo(x + w / 2, y + h / 2); ctx.lineTo(x + w / 2 - l, y + h / 2);
    ctx.moveTo(x - w / 2 + l, y + h / 2); ctx.lineTo(x - w / 2, y + h / 2); ctx.lineTo(x - w / 2, y + h / 2 - l);
    ctx.stroke();
  }

  /* 全息地面网格 */
  function hmGrid(t) {
    var a = 0.09 * clamp(HM.clear + (HM.phase === "arm" ? 0.6 : 0), 0, 1);
    if (a < 0.005) return;
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.strokeStyle = "rgba(150,190,220," + a.toFixed(3) + ")";
    ctx.lineWidth = 1;
    var u = Math.min(vw, vh);
    for (var i = 1; i <= 5; i++) {
      var r = u * (0.16 + i * 0.12);
      ctx.beginPath();
      ctx.ellipse(CX, CY + u * 0.34, r, r * 0.26, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    for (var j = 0; j < 24; j++) {
      var an = (j / 24) * Math.PI * 2 + t * 0.06;
      var r0 = u * 0.16, r1 = u * 0.76;
      ctx.beginPath();
      ctx.moveTo(CX + Math.cos(an) * r0, CY + u * 0.34 + Math.sin(an) * r0 * 0.26);
      ctx.lineTo(CX + Math.cos(an) * r1, CY + u * 0.34 + Math.sin(an) * r1 * 0.26);
      ctx.stroke();
    }
    ctx.restore();
  }

  /* 阶段一：认识加载 — 全息瞄准环自绘 */
  function hmArm(t) {
    var u = Math.min(vw, vh);
    var k = clamp(HM.t / 1.5, 0, 1);
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (var i = 0; i < 3; i++) {
      var kk = clamp((k - i * 0.14) / 0.4, 0, 1);
      if (kk <= 0) continue;
      var rr = u * (0.245 + i * 0.072) * (0.6 + 0.4 * hmEase(kk));
      var rot = t * (0.55 + i * 0.38) * (i % 2 ? -1 : 1);
      ctx.strokeStyle = "rgba(233,214,171," + (0.58 - i * 0.13).toFixed(3) + ")";
      ctx.lineWidth = 1.7 - i * 0.35;
      ctx.beginPath();
      ctx.arc(CX, CY, rr, rot, rot + Math.PI * 1.15 * kk);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(CX, CY, rr, rot + Math.PI, rot + Math.PI + Math.PI * 1.15 * kk);
      ctx.stroke();
    }
    holoTicks(CX, CY, u * 0.215, 36, 11, t * 0.22, 0.26 * k);
    /* 扫描条 */
    var sy = CY - u * 0.28 + u * 0.56 * ((t * 0.6) % 1);
    var lg = ctx.createLinearGradient(0, sy - 30, 0, sy + 30);
    lg.addColorStop(0, "rgba(206,232,255,0)");
    lg.addColorStop(0.5, "rgba(206,232,255,.17)");
    lg.addColorStop(1, "rgba(206,232,255,0)");
    ctx.fillStyle = lg;
    ctx.fillRect(CX - u * 0.4, sy - 30, u * 0.8, 60);
    /* 中部读数 */
    ctx.globalCompositeOperation = "source-over";
    ctx.textAlign = "center";
    ctx.font = "8px " + MONO;
    ctx.fillStyle = "rgba(200,222,242," + (0.5 * k).toFixed(3) + ")";
    ctx.fillText("HAND TRACK · 校准中", CX, CY - u * 0.245 - 16);
    ctx.fillStyle = "rgba(233,214,171,.85)";
    ctx.font = "12px " + MONO;
    ctx.fillText(Math.round(k * 100) + "%", CX, CY + u * 0.245 + 26);
    if (!HM.fired.armA) { HM.fired.armA = true; hmAddPing(CX, CY, 20, u * 0.34, 1.0, "233,214,171", 1.8); }
    if (!HM.fired.armB && HM.t > 1.3) {
      HM.fired.armB = true;
      hmAddPing(CX, CY, 24, u * 0.5, 0.9, "255,236,200", 2.2);
      hmAddSpark(CX, CY, 26, 150);
    }
    ctx.restore();
  }

  /* 阶段二：星芒汇聚 — 光核坍缩 */
  function hmCore(t, alive, gc) {
    var u = Math.min(vw, vh);
    var grow = clamp(gc / 1.25, 0, 1);
    var e = hmEase(grow);
    var R = 15 + 58 * e;
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    var g1 = ctx.createRadialGradient(CX, CY, 0, CX, CY, R * 3.6);
    g1.addColorStop(0, "rgba(255,250,238," + (0.55 + 0.3 * e).toFixed(3) + ")");
    g1.addColorStop(0.22, "rgba(255,216,152," + (0.3 * (0.55 + 0.45 * e)).toFixed(3) + ")");
    g1.addColorStop(1, "rgba(255,200,130,0)");
    ctx.fillStyle = g1;
    ctx.beginPath();
    ctx.arc(CX, CY, R * 3.6, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "rgba(255,255,252,.96)";
    ctx.beginPath();
    ctx.arc(CX, CY, R * 0.3, 0, Math.PI * 2);
    ctx.fill();

    for (var i = 0; i < 3; i++) {
      var rr = R * (1.25 + i * 0.45);
      ctx.save();
      ctx.translate(CX, CY);
      ctx.rotate(t * (0.5 + i * 0.32) * (i % 2 ? -1 : 1));
      ctx.strokeStyle = "rgba(206,230,255," + (0.4 - i * 0.1).toFixed(3) + ")";
      ctx.lineWidth = 1.1;
      ctx.setLineDash(i === 1 ? [4, 9] : []);
      ctx.beginPath();
      for (var s = 0; s < 6; s++) {
        var a2 = (s / 6) * Math.PI * 2;
        var px2 = Math.cos(a2) * rr, py2 = Math.sin(a2) * rr * 0.94;
        if (s === 0) ctx.moveTo(px2, py2); else ctx.lineTo(px2, py2);
      }
      ctx.closePath();
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }
    holoTicks(CX, CY, R * 1.9, 24, 9, -t * 0.7, 0.3);

    ctx.globalCompositeOperation = "source-over";
    ctx.textAlign = "center";
    ctx.font = "8px " + MONO;
    ctx.fillStyle = "rgba(200,222,242,.52)";
    ctx.fillText("SINGULARITY · 星芒汇聚", CX, CY - R * 1.25 - 26);
    ctx.font = "10px " + MONO;
    ctx.fillStyle = "rgba(233,214,171,.9)";
    ctx.fillText(Math.round(e * 100) + "%  ·  " + DATA.length + " RECORDS", CX, CY + R * 1.25 + 30);

    if (alive && !HM.fired.coreBurst && gc > 1.26) {
      HM.fired.coreBurst = true;
      hmAddPing(CX, CY, 22, u * 0.56, 1.15, "255,232,186", 2.6);
      hmAddPing(CX, CY, 8, u * 0.34, 0.8, "190,220,255", 1.6);
      hmAddSpark(CX, CY, 40, 210);
    }
    ctx.restore();
  }

  /* 星辰本体 */
  function hmStars(t, spr, spr2, sk) {
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (var j = 0; j < HM.stars.length; j++) {
      var st = HM.stars[j];
      var k = clamp((sk - st.d) / st.dur, 0, 1);
      var p = hmStarPos(st, k);
      var tw = 0.55 + 0.45 * Math.sin(t * 4.2 + j * 1.7);
      var a = clamp(0.3 + k, 0, 1) * (0.62 + 0.38 * tw);
      var sz = st.r * 9 * (1 - 0.25 * easeInOut(k));
      if (k > 0.03 && k < 0.96) {
        var pp = hmStarPos(st, k - 0.035);
        var sdx = p.x - pp.x, sdy = p.y - pp.y;
        var sl = Math.hypot(sdx, sdy);
        if (sl > 64) { pp.x = p.x - sdx / sl * 64; pp.y = p.y - sdy / sl * 64; }
        ctx.globalAlpha = a * 0.34;
        ctx.strokeStyle = "rgba(255,238,206,.9)";
        ctx.lineWidth = st.r * 0.5;
        ctx.beginPath();
        ctx.moveTo(pp.x, pp.y);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();
      }
      ctx.globalAlpha = a;
      ctx.drawImage(st.s ? spr2 : spr, p.x - sz / 2, p.y - sz / 2, sz, sz);
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  /* 星宿 / 银河 / 点亮档案 */
  function hmSky(t, spr) {
    var la = clamp((HM.lit - 0.1) / 0.55, 0, 1);
    var u = Math.min(vw, vh);
    ctx.save();
    ctx.globalCompositeOperation = "lighter";

    /* 星图极坐标网格 */
    ctx.strokeStyle = "rgba(140,180,220," + (0.1 * la).toFixed(3) + ")";
    ctx.lineWidth = 1;
    for (var g = 1; g <= 3; g++) {
      ctx.beginPath();
      ctx.ellipse(CX, CY, u * 0.16 * g, u * 0.16 * g * 0.72, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    for (var sp = 0; sp < 12; sp++) {
      var an = (sp / 12) * Math.PI * 2 + t * 0.05;
      ctx.beginPath();
      ctx.moveTo(CX, CY);
      ctx.lineTo(CX + Math.cos(an) * u * 0.5, CY + Math.sin(an) * u * 0.36);
      ctx.stroke();
    }

    /* 星宿底色辉光（整体发光底盘） */
    var pulse = 0.85 + 0.15 * Math.sin(t * 2.1);
    var cg = ctx.createRadialGradient(CX, CY, 0, CX, CY, u * 0.66);
    cg.addColorStop(0, "rgba(126,176,236," + (0.14 * la * pulse).toFixed(3) + ")");
    cg.addColorStop(0.5, "rgba(92,144,214," + (0.07 * la).toFixed(3) + ")");
    cg.addColorStop(1, "rgba(80,120,200,0)");
    ctx.fillStyle = cg;
    ctx.fillRect(CX - u * 0.76, CY - u * 0.76, u * 1.52, u * 1.52);

    /* 连线：外发光 + 亮芯 + 流动光点 */
    var dk = clamp((nowT - HM.sky0 - 0.45) / 1.5, 0, 1);
    for (var q = 0; q < CONS_E.length; q++) {
      var e0 = clamp((dk - q * 0.045) / 0.42, 0, 1);
      if (e0 <= 0) continue;
      var a1 = hmConsPt(CONS_E[q][0]), b1 = hmConsPt(CONS_E[q][1]);
      ctx.beginPath();
      ctx.moveTo(a1.x, a1.y);
      ctx.lineTo(a1.x + (b1.x - a1.x) * hmEase(e0), a1.y + (b1.y - a1.y) * hmEase(e0));
      ctx.strokeStyle = "rgba(126,184,255," + (0.16 * la * pulse).toFixed(3) + ")";
      ctx.lineWidth = 8;
      ctx.stroke();
      ctx.strokeStyle = "rgba(228,242,255," + (0.8 * la).toFixed(3) + ")";
      ctx.lineWidth = 1.8;
      ctx.stroke();
      if (e0 >= 0.995) {
        ctx.setLineDash([13, 36]);
        ctx.lineDashOffset = -(t * 95 + q * 19);
        ctx.strokeStyle = "rgba(255,244,212," + (0.55 * la).toFixed(3) + ")";
        ctx.lineWidth = 2.4;
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.lineDashOffset = 0;
      }
    }

    /* 节点：光晕 + 亮核 + 十字星芒 + 名称 */
    var NODE_NAME = ["天枢", "天璇", "天玑", "天权", "玉衡", "开阳", "摇光", "北极星"];
    var NODE_ALIAS = { 3: "文曲星" };
    for (var q2 = 0; q2 < CONS.length; q2++) {
      var cp = hmConsPt(q2);
      var big = q2 < 8;
      var mark = !!NODE_ALIAS[q2];
      if (mark) {
        var gw = 104 + 10 * Math.sin(t * 1.8);
        ctx.globalAlpha = 0.5 * la * pulse;
        ctx.drawImage(hmSprite(0), cp.x - gw / 2, cp.y - gw / 2, gw, gw);
      }
      var rg = big ? 82 : 54;
      ctx.globalAlpha = 0.55 * la * (big ? 1 : 0.7) * pulse;
      ctx.drawImage(spr, cp.x - rg / 2, cp.y - rg / 2, rg, rg);
      ctx.globalAlpha = 0.96 * la;
      var rc = big ? 28 : 18;
      ctx.drawImage(spr, cp.x - rc / 2, cp.y - rc / 2, rc, rc);
      if (big) {
        var fl = (23 + 9 * Math.sin(t * 3.1 + q2 * 1.3)) * (0.55 + 0.45 * la);
        ctx.globalAlpha = 0.55 * la;
        ctx.strokeStyle = "rgba(242,250,255,.95)";
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(cp.x - fl, cp.y); ctx.lineTo(cp.x + fl, cp.y);
        ctx.moveTo(cp.x, cp.y - fl); ctx.lineTo(cp.x, cp.y + fl);
        ctx.stroke();
        ctx.globalAlpha = 0.26 * la;
        ctx.beginPath();
        ctx.moveTo(cp.x - fl * 0.55, cp.y - fl * 0.55);
        ctx.lineTo(cp.x + fl * 0.55, cp.y + fl * 0.55);
        ctx.moveTo(cp.x + fl * 0.55, cp.y - fl * 0.55);
        ctx.lineTo(cp.x - fl * 0.55, cp.y + fl * 0.55);
        ctx.stroke();
      }
      if (NODE_NAME[q2]) {
        ctx.globalAlpha = mark ? 0.8 * la : 0.62 * la;
        ctx.textAlign = "center";
        ctx.font = "9.5px " + SANS;
        ctx.fillStyle = mark ? "rgba(255,240,204,.98)" : "rgba(228,242,255,.95)";
        ctx.fillText(NODE_NAME[q2], cp.x, cp.y + (big ? 36 : 30));
      }
      if (mark) {
        var by = cp.y + 40;
        ctx.globalAlpha = 0.6 * la;
        ctx.strokeStyle = "rgba(233,214,171,.9)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(cp.x, by);
        ctx.lineTo(cp.x, by + 7);
        ctx.stroke();
        ctx.globalAlpha = 0.45 * la;
        ctx.beginPath();
        ctx.arc(cp.x, by + 13, 2.2, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(233,214,171,.9)";
        ctx.fill();
        ctx.globalAlpha = 0.95 * la;
        ctx.font = "11px " + SANS;
        ctx.fillStyle = "rgba(255,236,184,.98)";
        ctx.fillText(NODE_ALIAS[q2], cp.x, by + 30);
      }
      ctx.globalAlpha = 1;
      if (!HM.fired["n" + q2] && nowT - HM.sky0 > 0.75 + q2 * 0.07) {
        HM.fired["n" + q2] = true;
        hmAddPing(cp.x, cp.y, 4, 52, 0.75, "206,228,255", 1.4);
      }
    }

    /* 成宿瞬间的爆发 */
    if (!HM.fired.skyStar && HM.lit > 0.9) {
      HM.fired.skyStar = true;
      hmAddPing(CX, CY, 24, u * 0.72, 1.25, "206,230,255", 2.8);
      for (var w3 = 0; w3 < CONS.length; w3++) {
        var cq3 = hmConsPt(w3);
        hmAddSpark(cq3.x, cq3.y, 3, 80, "206,230,255");
      }
    }
    ctx.globalAlpha = 1;

    /* 点亮藏品馆 */
    for (var w = 0; w < WALL.length; w++) {
      var nq = WALL[w].p;
      if (!nq) continue;
      var la2 = clamp((HM.lit * 13 - (w % 7)) / 3, 0, 1);
      if (la2 <= 0.01) continue;
      quadPath(nq);
      ctx.strokeStyle = "rgba(233,214,171," + (0.32 * la2).toFixed(3) + ")";
      ctx.lineWidth = 1.2;
      ctx.stroke();
      var tx2 = (nq.tl.x + nq.tr.x) / 2, ty2 = (nq.tl.y + nq.tr.y) / 2;
      ctx.globalAlpha = la2 * 0.85;
      ctx.drawImage(spr, tx2 - 22, ty2 - 22, 44, 44);
      ctx.globalAlpha = 1;
      if (!HM.fired["l" + w] && la2 > 0.6) {
        HM.fired["l" + w] = true;
        hmAddPing(tx2, ty2, 3, 40, 0.65, "233,214,171", 1.2);
      }
    }
    ctx.restore();
  }

  /* 阶段四：落星成卷（渲染） */
  function hmFall(t, dt, spr) {
    if (HM.drop && HM.drop.k < 1) {
      if (!HM.fired.launch) {
        HM.fired.launch = true;
        hmAddSpark(HM.drop.x0, HM.drop.y0, 16, 90, "233,214,171");
        hmAddPing(HM.drop.x0, HM.drop.y0, 5, 60, 0.6, "233,214,171", 1.3);
      }
      HM.drop.k = Math.min(1, HM.drop.k + dt / 0.95);
      var dk = HM.drop.k;
      var dx = HM.drop.x0 + (HM.drop.tx - HM.drop.x0) * dk;
      var dy2 = HM.drop.y0 + (HM.drop.ty - HM.drop.y0) * dk * dk;
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      for (var tr = 1; tr <= 9; tr++) {
        var dkk = Math.max(0, dk - tr * 0.026);
        var txx = HM.drop.x0 + (HM.drop.tx - HM.drop.x0) * dkk;
        var tyy = HM.drop.y0 + (HM.drop.ty - HM.drop.y0) * dkk * dkk;
        ctx.globalAlpha = (1 - tr / 10) * 0.6;
        var ts = 34 - tr * 2.8;
        ctx.drawImage(spr, txx - ts / 2, tyy - ts / 2, ts, ts);
      }
      ctx.globalAlpha = 1;
      ctx.drawImage(spr, dx - 28, dy2 - 28, 56, 56);
      ctx.restore();
    }
    if (HM.drop && HM.drop.k >= 1) {
      if (!HM.fired.impact) {
        HM.fired.impact = true;
        hmAddPing(HM.drop.tx, HM.drop.ty, 10, Math.min(vw, vh) * 0.42, 1.05, "255,232,186", 2.4);
        hmAddSpark(HM.drop.tx, HM.drop.ty, 34, 200);
      }
      HM.certA = Math.min(1, HM.certA + dt / 0.7);
    }
    if (HM.certA > 0.01) {
      var cq = certQuad({ sx: 0.96 + 0.04 * HM.certA, dy: 0, dxw: 0, h: plateHeight(DATA[cur]), alpha: 1 });
      drawPaper(cq, DATA[cur], {
        alpha: HM.certA,
        scan: HM.certA < 0.99 ? HM.certA : null
      });
      /* 全息支架 + 注记 */
      var cx2 = (cq.tl.x + cq.tr.x + cq.br.x + cq.bl.x) / 4;
      var cy2 = (cq.tl.y + cq.tr.y + cq.br.y + cq.bl.y) / 4;
      var bw = Math.hypot(cq.tr.x - cq.tl.x, cq.tr.y - cq.tl.y);
      var bh = Math.hypot(cq.bl.x - cq.tl.x, cq.bl.y - cq.tl.y);
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      holoBracket(cx2, cy2, bw + 26, bh + 26, 26, 0.45 * HM.certA);
      ctx.restore();
      ctx.save();
      ctx.globalAlpha = 0.7 * HM.certA;
      ctx.textAlign = "center";
      ctx.font = "8px " + MONO;
      ctx.fillStyle = "rgba(233,214,171,.85)";
      ctx.fillText("STAR DROP · 落星封存", cx2, cy2 - bh / 2 - 22);
      ctx.fillStyle = "rgba(200,222,242,.55)";
      ctx.fillText(DATA[cur].verify, cx2, cy2 + bh / 2 + 24);
      ctx.restore();
    }
  }

  function drawHand(t, dt) {
    if (!HM.on) {
      HM.clear += (0 - HM.clear) * Math.min(1, dt * 3.2);
      hmDrawFx(dt);
      return;
    }
    HM.t = HM.t0 ? nowT - HM.t0 : HM.t + dt;
    if (HM.phase === "arm" && HM.t > 1.5) hmSetPhase("awaitFist");
    else if (HM.phase === "fist" && HM.t > 1.9) hmSetPhase("awaitPalm");
    else if (HM.phase === "palm" && HM.t > 2.2) hmSetPhase("awaitOne");
    else if (HM.phase === "one" && HM.t > 3.4) hmSetPhase("done");

    var ph = HM.phase;
    var solid = ph === "fist" || ph === "palm" || ph === "awaitPalm" ||
                ph === "awaitOne" || ph === "one" || ph === "done";
    HM.clear += ((solid ? 1 : 0) - HM.clear) * Math.min(1, dt * 3.4);
    var litT = (ph === "palm" && HM.t > 0.8) || ph === "awaitOne" || ph === "one" || ph === "done" ? 1 : 0;
    HM.lit += (litT - HM.lit) * Math.min(1, dt * 2.6);

    var spr = hmSprite(0), spr2 = hmSprite(1);

    hmGrid(t);
    if (ph === "arm") hmArm(t);
    if (ph === "fist" || ph === "awaitPalm") hmCore(t, ph === "fist", nowT - HM.core0);
    if (HM.stars.length) hmStars(t, spr, spr2, nowT - HM.star0);
    if (HM.lit > 0.03) hmSky(t, spr);
    if (ph === "one" || ph === "done") hmFall(t, dt, spr);

    hmDrawFx(dt);
  }

  if (hBtn) {
    hBtn.addEventListener("click", function () { if (HM.on) hmExit(); else hmEnter(); });
    /* 鼠标悬停 / 触屏按下时就把模型拉起来，点开即用 */
    ["pointerenter", "focus", "touchstart"].forEach(function (ev) {
      hBtn.addEventListener(ev, function () { hmWarmUp(true); }, { passive: true });
    });
  }
  if (hSim) {
    Array.prototype.forEach.call(hSim.querySelectorAll("button"), function (b) {
      b.addEventListener("click", function () { hmFire(b.getAttribute("data-g")); });
    });
  }
  var hRetry = $("#handRetry");
  if (hRetry) {
    hRetry.addEventListener("click", function () {
      if (HM.stream) {
        HM.stream.getTracks().forEach(function (t) { t.stop(); });
        HM.stream = null;
      }
      if (hVideo) hVideo.srcObject = null;
      clearTimeout(HM.camTimer);
      clearTimeout(HM.modTimer);
      HM.camState = "idle";
      HM.modelState = "idle";
      HM.modelPct = 0;
      HM.modelBytes = 0;
      HM.wasmPct = 0;
      HM.wasmBytes = 0;
      HM.modelReady = !!HM.bufPromise;
      HM.loop = false;
      hmStatus();
      hmLoadModel();
      hmStartCam();
    });
  }

  /* ---------------- 启动 ---------------- */
  var bootEl = $("#boot"), bootLog = $("#bootLog"), bootBar = $("#bootBar"),
      bootPct = $("#bootPct"), bootStage = $("#bootStage"), bootHint = $("#bootHint");

  var LOG = [
    ["SYS", "hologram stage v4.0 · 全息投影台启动"],
    ["OK", "馆藏数据装载 · RECORDS[" + DATA.length + "]"],
    ["OK", "投影基座校准 · 光束 / 刻度环"],
    ["OK", "纸面材质重建 · 印章与防伪码"],
    ["OK", "三维姿态解算 · 视差跟随"],
    ["OK", "投影就绪 · 等待操作员"]
  ];
  var STAGES = ["LOADING", "MAPPING", "FOCUSING", "MATERIALIZING", "READY"];

  function runBoot() {
    var i = 0;
    function stepBoot() {
      if (i >= LOG.length) {
        bootBar.style.width = "100%";
        bootPct.textContent = "100";
        bootStage.textContent = "READY";
        bootHint.classList.add("is-on");
        booted = true;
        return;
      }
      var p = document.createElement("p");
      p.innerHTML = "<i>" + LOG[i][0] + "</i><s>" + esc(LOG[i][1]) + "</s>";
      bootLog.appendChild(p);
      i++;
      bootBar.style.width = Math.round(i / LOG.length * 100) + "%";
      bootPct.textContent = pad2(Math.round(i / LOG.length * 100));
      bootStage.textContent = STAGES[Math.min(i, STAGES.length - 1)];
      setTimeout(stepBoot, 200 + i * 40);
    }
    setTimeout(stepBoot, 240);
  }

  function enter() {
    if (live) return;
    live = true;
    startedAt = performance.now();
    bootEl.classList.add("is-out");
    document.documentElement.classList.add("is-live");
    setTimeout(function () { bootEl.hidden = true; }, 900);
    paintLock();
    lastInput = performance.now();
    /* 空闲时预取手部识别模型，点开面板即用 */
    setTimeout(hmWarmUp, 600);
  }
  bootEl.addEventListener("click", function () {
    if (!booted) {
      booted = true;
      bootHint.classList.add("is-on");
      bootBar.style.width = "100%";
      bootPct.textContent = "100";
      bootStage.textContent = "READY";
    }
    enter();
  });

  /* ---------------- go ---------------- */
  buildRail();
  paintLock();
  runBoot();
  requestAnimationFrame(frame);

})();
