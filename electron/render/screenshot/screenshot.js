(() => {
    'use strict';

    const api = window.screenshotApi;
    if (!api) return;

    const STROKE_WIDTHS = { sm: 2, md: 3.5, lg: 6 };
    const TEXT_SIZES = { sm: 15, md: 20, lg: 28 };
    const MOSAIC_SIZES = { sm: 8, md: 13, lg: 20 };

    const bgCanvas = document.getElementById('bg-canvas');
    const bgCtx = bgCanvas.getContext('2d', { alpha: false });
    const drawCanvas = document.getElementById('draw-canvas');
    const drawCtx = drawCanvas.getContext('2d');
    const idleMask = document.getElementById('idle-mask');
    const selectionEl = document.getElementById('selection');
    const sizeBadge = document.getElementById('size-badge');
    const magnifier = document.getElementById('magnifier');
    const magCanvas = document.getElementById('mag-canvas');
    const magCtx = magCanvas.getContext('2d', { willReadFrequently: true });
    const magSwatch = document.getElementById('mag-swatch');
    const magHex = document.getElementById('mag-hex');
    const magPos = document.getElementById('mag-pos');
    const magHint = document.getElementById('mag-hint');
    const textEditor = document.getElementById('text-editor');
    const toolbar = document.getElementById('toolbar');
    const subbar = document.getElementById('subbar');
    const subbarSep = document.getElementById('subbar-sep');
    const colorGroup = document.getElementById('color-group');
    const undoBtn = toolbar.querySelector('[data-action="undo"]');
    const redoBtn = toolbar.querySelector('[data-action="redo"]');

    // 状态
    let cssW = window.innerWidth;
    let cssH = window.innerHeight;
    let dpr = window.devicePixelRatio || 1;
    let physW = Math.round(cssW * dpr);
    let physH = Math.round(cssH * dpr);
    let activeSeq = 0;
    let currentHex = '#000000';
    let lastMouseX = 0;
    let lastMouseY = 0;

    // 选区（CSS 像素）
    let selection = null; // { x, y, w, h }
    let interaction = null; // { mode: 'select' | 'move' | 'resize' | 'annotate', ... }

    // 标注工具
    let activeTool = null; // null | 'rect' | 'ellipse' | 'arrow' | 'brush' | 'mosaic' | 'text'
    let activeColor = '#ff3b30';
    let activeSize = 'md';
    let annotations = [];
    let redoStack = [];
    let draftAnnotation = null;
    let redrawScheduled = false;
    let editingText = null; // { x, y, color, fontSize }
    let exporting = false;
    let cachedMosaicSource = null; // 延迟构建一次，避免启动阶段 readback

    /** 按钮提示后面附的快捷键 */
    const MOD = api.isMac ? '⌘' : 'Ctrl+';
    const SHORTCUTS = {
        undo: `${MOD}Z`,
        redo: api.isMac ? '⇧⌘Z' : 'Ctrl+Shift+Z',
        save: `${MOD}S`,
        cancel: 'Esc',
        confirm: 'Enter',
    };

    function applyText(text) {
        toolbar.querySelectorAll('[data-i18n-title]').forEach((el) => {
            const key = el.getAttribute('data-i18n-title');
            if (!text[key]) return;
            el.title = SHORTCUTS[key] ? `${text[key]} (${SHORTCUTS[key]})` : text[key];
        });
        magHint.textContent = text.colorHint || '';
    }

    function clamp(v, min, max) {
        return Math.max(min, Math.min(max, v));
    }

    function normalizeRect(x1, y1, x2, y2) {
        const x = clamp(Math.min(x1, x2), 0, cssW);
        const y = clamp(Math.min(y1, y2), 0, cssH);
        const r = clamp(Math.max(x1, x2), 0, cssW);
        const b = clamp(Math.max(y1, y2), 0, cssH);
        return { x, y, w: r - x, h: b - y };
    }

    // ==================== 零拷贝抓屏 ====================

    function withTimeout(promise, ms, label) {
        let timer;
        return Promise.race([
            promise,
            new Promise((_, reject) => {
                timer = setTimeout(() => reject(new Error(`${label} timeout (${ms}ms)`)), ms);
            }),
        ]).finally(() => clearTimeout(timer));
    }

    async function grabViaMediaStream(sourceId, targetW, targetH) {
        let stream;
        try {
            stream = await withTimeout(
                navigator.mediaDevices.getUserMedia({
                    audio: false,
                    video: {
                        mandatory: {
                            chromeMediaSource: 'desktop',
                            chromeMediaSourceId: sourceId,
                            minWidth: targetW,
                            maxWidth: targetW,
                            minHeight: targetH,
                            maxHeight: targetH,
                        },
                    },
                }),
                1500,
                'getUserMedia(exact)',
            );
        } catch {
            stream = await withTimeout(
                navigator.mediaDevices.getUserMedia({
                    audio: false,
                    video: {
                        mandatory: {
                            chromeMediaSource: 'desktop',
                            chromeMediaSourceId: sourceId,
                        },
                    },
                }),
                1500,
                'getUserMedia(default)',
            );
        }

        const tracks = stream.getVideoTracks();
        const track = tracks[0];
        if (!track) {
            stream.getTracks().forEach((t) => t.stop());
            throw new Error('Empty desktop video track');
        }

        try {
            // 优先使用 ImageCapture.grabFrame 直接取 GPU ImageBitmap
            if (typeof ImageCapture !== 'undefined') {
                try {
                    const ic = new ImageCapture(track);
                    const bmp = await withTimeout(ic.grabFrame(), 1200, 'grabFrame');
                    if (bmp && bmp.width > 0 && bmp.height > 0) {
                        return bmp;
                    }
                    bmp?.close?.();
                } catch {
                    // 回落到离屏 video 取首帧
                }
            }

            return await new Promise((resolve, reject) => {
                const video = document.createElement('video');
                video.muted = true;
                video.playsInline = true;
                video.srcObject = stream;

                const timeout = setTimeout(() => {
                    video.srcObject = null;
                    reject(new Error('Video frame timeout'));
                }, 2500);

                const captureFrame = () => {
                    clearTimeout(timeout);
                    createImageBitmap(video)
                        .then((bmp) => {
                            video.srcObject = null;
                            resolve(bmp);
                        })
                        .catch((err) => {
                            video.srcObject = null;
                            reject(err);
                        });
                };

                video.onloadeddata = () => {
                    if (typeof video.requestVideoFrameCallback === 'function') {
                        video.requestVideoFrameCallback(() => captureFrame());
                    } else {
                        requestAnimationFrame(() => captureFrame());
                    }
                };
                video.onerror = (e) => {
                    clearTimeout(timeout);
                    video.srcObject = null;
                    reject(e);
                };
                video.play().catch((err) => {
                    clearTimeout(timeout);
                    video.srcObject = null;
                    reject(err);
                });
            });
        } finally {
            stream.getTracks().forEach((t) => t.stop());
        }
    }

    async function drawFallbackBitmap(displayId, targetW, targetH) {
        const res = await api.fallbackCapture({ displayId, width: targetW, height: targetH });
        if (!res || !res.bitmap || !res.width || !res.height) {
            throw new Error('Fallback capture returned empty bitmap');
        }
        const src = res.bitmap instanceof Uint8Array ? res.bitmap : new Uint8Array(res.bitmap);
        const rgba = new Uint8ClampedArray(src.byteLength);
        // Electron NativeImage.toBitmap() 返回 BGRA
        for (let i = 0; i < src.byteLength; i += 4) {
            rgba[i] = src[i + 2];
            rgba[i + 1] = src[i + 1];
            rgba[i + 2] = src[i];
            rgba[i + 3] = src[i + 3];
        }
        const imgData = new ImageData(rgba, res.width, res.height);
        if (res.width === physW && res.height === physH) {
            bgCtx.putImageData(imgData, 0, 0);
        } else {
            const off = document.createElement('canvas');
            off.width = res.width;
            off.height = res.height;
            off.getContext('2d').putImageData(imgData, 0, 0);
            bgCtx.drawImage(off, 0, 0, physW, physH);
        }
    }

    function resetState() {
        selection = null;
        interaction = null;
        activeTool = null;
        annotations = [];
        redoStack = [];
        draftAnnotation = null;
        editingText = null;
        exporting = false;
        cachedMosaicSource = null;

        selectionEl.hidden = true;
        selectionEl.classList.remove('annotating', 'annotating-text');
        idleMask.style.display = '';
        sizeBadge.hidden = true;
        toolbar.hidden = true;
        subbar.hidden = true;
        magnifier.hidden = true;
        textEditor.hidden = true;
        textEditor.textContent = '';

        toolbar.querySelectorAll('.tool-btn[data-tool]').forEach((b) => b.classList.remove('active'));
        updateUndoRedoButtons();
        drawCtx.clearRect(0, 0, drawCanvas.width, drawCanvas.height);
    }

    async function startCaptureSession(payload) {
        const { seq, sourceId, display } = payload;
        activeSeq = seq;

        cssW = display.bounds.width;
        cssH = display.bounds.height;
        dpr = display.scaleFactor || window.devicePixelRatio || 1;
        physW = Math.max(1, Math.round(cssW * dpr));
        physH = Math.max(1, Math.round(cssH * dpr));

        if (bgCanvas.width !== physW || bgCanvas.height !== physH) {
            bgCanvas.width = physW;
            bgCanvas.height = physH;
        }
        if (drawCanvas.width !== physW || drawCanvas.height !== physH) {
            drawCanvas.width = physW;
            drawCanvas.height = physH;
        }

        try {
            const bmp = await grabViaMediaStream(sourceId, physW, physH);
            if (activeSeq !== seq) {
                bmp?.close?.();
                return;
            }
            bgCtx.drawImage(bmp, 0, 0, physW, physH);
            bmp.close();
        } catch {
            if (activeSeq !== seq) return;
            try {
                await drawFallbackBitmap(display.id, physW, physH);
            } catch {
                api.cancel();
                return;
            }
        }

        if (activeSeq !== seq) return;
        api.readyToShow(seq);
    }

    // ==================== 选区与工具栏定位（零 Canvas 重绘） ====================

    function syncSelectionUI(showToolbar) {
        if (!selection || selection.w < 1 || selection.h < 1) {
            selectionEl.hidden = true;
            idleMask.style.display = '';
            sizeBadge.hidden = true;
            toolbar.hidden = true;
            subbar.hidden = true;
            return;
        }

        idleMask.style.display = 'none';
        selectionEl.hidden = false;
        selectionEl.style.left = `${selection.x}px`;
        selectionEl.style.top = `${selection.y}px`;
        selectionEl.style.width = `${selection.w}px`;
        selectionEl.style.height = `${selection.h}px`;

        selectionEl.classList.toggle('annotating', !!activeTool && activeTool !== 'text');
        selectionEl.classList.toggle('annotating-text', activeTool === 'text');

        // 尺寸胶囊（物理像素更贴近实际输出，括号或直接展示逻辑×逻辑均可；主流截图工具按物理像素或逻辑像素显示，这里按逻辑像素×dpr 整数展示）
        const outW = Math.max(1, Math.round(selection.w * dpr));
        const outH = Math.max(1, Math.round(selection.h * dpr));
        sizeBadge.textContent = dpr > 1 ? `${Math.round(selection.w)} × ${Math.round(selection.h)} (${outW}×${outH})` : `${outW} × ${outH}`;
        sizeBadge.hidden = false;

        const badgeH = 24;
        let bx = selection.x;
        let by = selection.y - badgeH - 6;
        if (by < 6) by = selection.y + 6;
        bx = clamp(bx, 6, Math.max(6, cssW - (sizeBadge.offsetWidth || 120) - 6));
        sizeBadge.style.left = `${bx}px`;
        sizeBadge.style.top = `${by}px`;

        if (!showToolbar) {
            toolbar.hidden = true;
            subbar.hidden = true;
            return;
        }

        toolbar.hidden = false;
        const tbW = toolbar.offsetWidth || 380;
        const tbH = toolbar.offsetHeight || 40;
        const showSub = !!activeTool;
        const sbH = showSub ? 38 : 0;
        const gap = 8;

        let tx = clamp(selection.x + selection.w - tbW, 8, Math.max(8, cssW - tbW - 8));
        let ty = selection.y + selection.h + gap;
        let subBelow = true;

        if (ty + tbH + (showSub ? sbH + 6 : 0) + 8 > cssH) {
            // 优先翻转到选区上方
            const aboveY = selection.y - tbH - gap;
            if (aboveY >= (showSub ? sbH + 12 : 8)) {
                ty = aboveY;
                subBelow = false;
            } else {
                // 全屏选区：贴在选区内部右下角
                ty = clamp(selection.y + selection.h - tbH - 12, 8, cssH - tbH - 8);
                subBelow = false;
            }
        }

        toolbar.style.left = `${tx}px`;
        toolbar.style.top = `${ty}px`;

        if (showSub) {
            const isMosaic = activeTool === 'mosaic';
            colorGroup.style.display = isMosaic ? 'none' : 'flex';
            subbarSep.style.display = isMosaic ? 'none' : 'block';
            subbar.hidden = false;
            const sbW = subbar.offsetWidth || 260;
            const sx = clamp(tx, 8, Math.max(8, cssW - sbW - 8));
            const sy = subBelow ? ty + tbH + 6 : Math.max(8, ty - (subbar.offsetHeight || 36) - 6);
            subbar.style.left = `${sx}px`;
            subbar.style.top = `${sy}px`;
        } else {
            subbar.hidden = true;
        }
    }

    // ==================== 像素放大镜 ====================

    function updateMagnifier(clientX, clientY) {
        if (interaction && (interaction.mode === 'move' || interaction.mode === 'annotate')) {
            magnifier.hidden = true;
            return;
        }
        if (selection && !interaction) {
            magnifier.hidden = true;
            return;
        }

        const sampleW = 15;
        const sampleH = 11;
        const px = clamp(Math.round(clientX * dpr), 0, physW - 1);
        const py = clamp(Math.round(clientY * dpr), 0, physH - 1);
        const sx = clamp(px - Math.floor(sampleW / 2), 0, Math.max(0, physW - sampleW));
        const sy = clamp(py - Math.floor(sampleH / 2), 0, Math.max(0, physH - sampleH));

        magCtx.imageSmoothingEnabled = false;
        magCtx.clearRect(0, 0, magCanvas.width, magCanvas.height);
        magCtx.drawImage(bgCanvas, sx, sy, sampleW, sampleH, 0, 0, magCanvas.width, magCanvas.height);

        // 只从 120x88 小画布读中心 1 像素，避免对 5K 主画布做整屏 readback
        const centerPixel = magCtx.getImageData(Math.floor(magCanvas.width / 2), Math.floor(magCanvas.height / 2), 1, 1).data;
        const hex = '#' + [centerPixel[0], centerPixel[1], centerPixel[2]]
            .map((c) => c.toString(16).padStart(2, '0'))
            .join('')
            .toUpperCase();
        currentHex = hex;
        magSwatch.style.background = hex;
        magHex.textContent = hex;
        magPos.textContent = `${Math.round(clientX)}, ${Math.round(clientY)}`;

        const magW = 124;
        const magH = 132;
        let mx = clientX + 18;
        let my = clientY + 18;
        if (mx + magW + 8 > cssW) mx = clientX - magW - 18;
        if (my + magH + 8 > cssH) my = clientY - magH - 18;

        magnifier.style.left = `${clamp(mx, 6, cssW - magW - 6)}px`;
        magnifier.style.top = `${clamp(my, 6, cssH - magH - 6)}px`;
        magnifier.hidden = false;
    }

    // ==================== 标注绘制层（Layer 2，rAF 节流） ====================

    function updateUndoRedoButtons() {
        undoBtn.disabled = annotations.length === 0;
        redoBtn.disabled = redoStack.length === 0;
    }

    function ensureMosaicSource() {
        if (!cachedMosaicSource) {
            cachedMosaicSource = bgCtx.getImageData(0, 0, physW, physH);
        }
        return cachedMosaicSource;
    }

    function drawMosaicStroke(ctx, item) {
        const src = ensureMosaicSource();
        const data = src.data;
        const blockPhys = Math.max(4, Math.round(item.blockSize * dpr));
        const radiusPhys = Math.max(blockPhys, Math.round(item.brushRadius * dpr));
        const visited = new Set();

        for (let i = 0; i < item.points.length; i++) {
            const p = item.points[i];
            const prev = i > 0 ? item.points[i - 1] : p;
            const dx = (p.x - prev.x) * dpr;
            const dy = (p.y - prev.y) * dpr;
            const dist = Math.hypot(dx, dy);
            const steps = Math.max(1, Math.ceil(dist / (blockPhys * 0.6)));

            for (let s = 0; s <= steps; s++) {
                const t = s / steps;
                const cx = prev.x * dpr + dx * t;
                const cy = prev.y * dpr + dy * t;
                const startBx = Math.floor((cx - radiusPhys) / blockPhys);
                const endBx = Math.floor((cx + radiusPhys) / blockPhys);
                const startBy = Math.floor((cy - radiusPhys) / blockPhys);
                const endBy = Math.floor((cy + radiusPhys) / blockPhys);

                for (let by = startBy; by <= endBy; by++) {
                    for (let bx = startBx; bx <= endBx; bx++) {
                        const key = `${bx},${by}`;
                        if (visited.has(key)) continue;
                        const px = bx * blockPhys;
                        const py = by * blockPhys;
                        if (px < 0 || py < 0 || px >= physW || py >= physH) continue;
                        const distSq = (px + blockPhys * 0.5 - cx) ** 2 + (py + blockPhys * 0.5 - cy) ** 2;
                        if (distSq > radiusPhys * radiusPhys) continue;
                        visited.add(key);

                        // 取网格块中心采样色（极快且视觉清晰）
                        const sx = clamp(px + (blockPhys >> 1), 0, physW - 1);
                        const sy = clamp(py + (blockPhys >> 1), 0, physH - 1);
                        const idx = (sy * physW + sx) * 4;
                        ctx.fillStyle = `rgb(${data[idx]},${data[idx + 1]},${data[idx + 2]})`;
                        ctx.fillRect(px, py, blockPhys, blockPhys);
                    }
                }
            }
        }
    }

    function drawSingleAnnotation(ctx, item) {
        if (item.type === 'mosaic') {
            drawMosaicStroke(ctx, item);
            return;
        }

        ctx.save();
        ctx.scale(dpr, dpr);
        ctx.strokeStyle = item.color;
        ctx.fillStyle = item.color;
        ctx.lineWidth = item.lineWidth;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        if (item.type === 'rect') {
            const x = Math.min(item.x1, item.x2);
            const y = Math.min(item.y1, item.y2);
            const w = Math.abs(item.x2 - item.x1);
            const h = Math.abs(item.y2 - item.y1);
            if (w > 0.5 && h > 0.5) {
                ctx.strokeRect(x, y, w, h);
            }
        } else if (item.type === 'ellipse') {
            const cx = (item.x1 + item.x2) / 2;
            const cy = (item.y1 + item.y2) / 2;
            const rx = Math.abs(item.x2 - item.x1) / 2;
            const ry = Math.abs(item.y2 - item.y1) / 2;
            if (rx > 0.5 && ry > 0.5) {
                ctx.beginPath();
                ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
                ctx.stroke();
            }
        } else if (item.type === 'arrow') {
            const dx = item.x2 - item.x1;
            const dy = item.y2 - item.y1;
            const len = Math.hypot(dx, dy);
            if (len > 2) {
                const angle = Math.atan2(dy, dx);
                const headLen = Math.max(10, Math.min(26, item.lineWidth * 4.5));
                const headAngle = Math.PI / 6.5;
                const shaftEndX = item.x2 - Math.cos(angle) * (headLen * 0.65);
                const shaftEndY = item.y2 - Math.sin(angle) * (headLen * 0.65);

                ctx.beginPath();
                ctx.moveTo(item.x1, item.y1);
                ctx.lineTo(shaftEndX, shaftEndY);
                ctx.stroke();

                ctx.beginPath();
                ctx.moveTo(item.x2, item.y2);
                ctx.lineTo(
                    item.x2 - headLen * Math.cos(angle - headAngle),
                    item.y2 - headLen * Math.sin(angle - headAngle),
                );
                ctx.lineTo(
                    item.x2 - headLen * Math.cos(angle + headAngle),
                    item.y2 - headLen * Math.sin(angle + headAngle),
                );
                ctx.closePath();
                ctx.fill();
            }
        } else if (item.type === 'brush') {
            const pts = item.points;
            if (pts.length === 1) {
                ctx.beginPath();
                ctx.arc(pts[0].x, pts[0].y, item.lineWidth / 2, 0, Math.PI * 2);
                ctx.fill();
            } else if (pts.length > 1) {
                ctx.beginPath();
                ctx.moveTo(pts[0].x, pts[0].y);
                for (let i = 1; i < pts.length - 1; i++) {
                    const midX = (pts[i].x + pts[i + 1].x) / 2;
                    const midY = (pts[i].y + pts[i + 1].y) / 2;
                    ctx.quadraticCurveTo(pts[i].x, pts[i].y, midX, midY);
                }
                const last = pts[pts.length - 1];
                ctx.lineTo(last.x, last.y);
                ctx.stroke();
            }
        } else if (item.type === 'text') {
            ctx.font = textFont(item.fontSize);
            ctx.textBaseline = 'top';
            const lineHeight = item.fontSize * TEXT_LINE_HEIGHT;
            // 和输入框一样把行高多出的部分平分到上下
            const offsetY = (lineHeight - item.fontSize) / 2;
            item.lines.forEach((line, idx) => {
                ctx.fillText(line, item.x, item.y + offsetY + idx * lineHeight);
            });
        }

        ctx.restore();
    }

    function renderAnnotationsNow() {
        redrawScheduled = false;
        drawCtx.clearRect(0, 0, physW, physH);
        if (!selection || (annotations.length === 0 && !draftAnnotation)) return;

        drawCtx.save();
        drawCtx.beginPath();
        drawCtx.rect(selection.x * dpr, selection.y * dpr, selection.w * dpr, selection.h * dpr);
        drawCtx.clip();

        for (const item of annotations) {
            drawSingleAnnotation(drawCtx, item);
        }
        if (draftAnnotation) {
            drawSingleAnnotation(drawCtx, draftAnnotation);
        }
        drawCtx.restore();
    }

    function scheduleAnnotationRedraw() {
        if (redrawScheduled) return;
        redrawScheduled = true;
        requestAnimationFrame(renderAnnotationsNow);
    }

    // ==================== 文字标注原位编辑 ====================

    /** 和 style.css 的 #text-editor 行高一致 */
    const TEXT_LINE_HEIGHT = 1.3;
    /** 输入框左右内边距 + 边框，和 style.css 的 #text-editor 一致 */
    const TEXT_EDITOR_INSET_X = 12;
    /** 能在任意字符间折行的文字（中日韩、全角） */
    const CJK = '\u2E80-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF\uFF00-\uFFEF';
    const TEXT_TOKEN = new RegExp(`[${CJK}]|[^\\s${CJK}]+|\\s`, 'g');

    function textFont(fontSize) {
        return `500 ${fontSize}px ${getComputedStyle(document.body).fontFamily}`;
    }

    /**
     * 按输入框的宽度把文字折成行，和输入框里看到的折行一致（pre-wrap + break-word）：
     * 优先在空格和中日韩字符间折，单个词超宽时按字符拆开，行尾空格不占宽度
     */
    function wrapText(text, fontSize, maxWidth) {
        drawCtx.save();
        drawCtx.font = textFont(fontSize);
        const width = (str) => drawCtx.measureText(str).width;
        const lines = [];
        text.split('\n').forEach((paragraph) => {
            let line = '';
            const push = () => {
                lines.push(line.replace(/\s+$/, ''));
                line = '';
            };
            for (const token of paragraph.match(TEXT_TOKEN) || []) {
                if (width((line + token).replace(/\s+$/, '')) <= maxWidth) {
                    line += token;
                    continue;
                }
                if (line.trim()) push();
                if (/^\s$/.test(token)) continue;
                for (const char of token) {
                    if (line && width(line + char) > maxWidth) push();
                    line += char;
                }
            }
            push();
        });
        drawCtx.restore();
        return lines;
    }

    function commitTextEditor() {
        if (!editingText) return;
        const raw = (textEditor.innerText || '').replace(/\r\n/g, '\n').replace(/\n+$/, '');
        const { x, y, color, fontSize } = editingText;
        const maxWidth = parseFloat(textEditor.style.maxWidth) - TEXT_EDITOR_INSET_X;
        editingText = null;
        textEditor.hidden = true;
        textEditor.textContent = '';

        if (raw.trim().length > 0) {
            annotations.push({ type: 'text', x, y, lines: wrapText(raw, fontSize, maxWidth), color, fontSize });
            redoStack = [];
            updateUndoRedoButtons();
            scheduleAnnotationRedraw();
        }
    }

    function openTextEditor(x, y) {
        commitTextEditor();
        const fontSize = TEXT_SIZES[activeSize] || 20;
        editingText = { x, y, color: activeColor, fontSize };
        textEditor.style.left = `${x - 5}px`;
        textEditor.style.top = `${y - 2}px`;
        textEditor.style.color = activeColor;
        textEditor.style.fontSize = `${fontSize}px`;
        textEditor.style.maxWidth = `${Math.max(80, selection.x + selection.w - x - 4)}px`;
        textEditor.textContent = '';
        textEditor.hidden = false;
        requestAnimationFrame(() => textEditor.focus());
    }

    textEditor.addEventListener('blur', () => {
        if (editingText) commitTextEditor();
    });

    textEditor.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            commitTextEditor();
        } else if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
            e.preventDefault();
            e.stopPropagation();
            commitTextEditor();
        }
    });

    // ==================== 导出 PNG（仅裁剪选区，异步编码） ====================

    async function exportSelectionPng() {
        if (!selection || selection.w < 1 || selection.h < 1 || exporting) return null;
        commitTextEditor();
        if (redrawScheduled) renderAnnotationsNow();
        exporting = true;

        try {
            const sx = clamp(Math.round(selection.x * dpr), 0, physW - 1);
            const sy = clamp(Math.round(selection.y * dpr), 0, physH - 1);
            const sw = clamp(Math.round(selection.w * dpr), 1, physW - sx);
            const sh = clamp(Math.round(selection.h * dpr), 1, physH - sy);

            const out = document.createElement('canvas');
            out.width = sw;
            out.height = sh;
            const ctx = out.getContext('2d', { alpha: false });
            ctx.drawImage(bgCanvas, sx, sy, sw, sh, 0, 0, sw, sh);
            if (annotations.length > 0) {
                ctx.drawImage(drawCanvas, sx, sy, sw, sh, 0, 0, sw, sh);
            }

            const blob = await new Promise((resolve) => out.toBlob(resolve, 'image/png'));
            if (!blob) return null;
            const buf = await blob.arrayBuffer();
            return new Uint8Array(buf);
        } finally {
            exporting = false;
        }
    }

    async function handleConfirm() {
        const bytes = await exportSelectionPng();
        if (bytes) {
            api.confirm(bytes);
        } else {
            api.cancel();
        }
    }

    async function handleSave() {
        const bytes = await exportSelectionPng();
        if (bytes) {
            api.save(bytes);
        }
    }

    function handleUndo() {
        commitTextEditor();
        if (annotations.length === 0) return;
        redoStack.push(annotations.pop());
        updateUndoRedoButtons();
        scheduleAnnotationRedraw();
    }

    function handleRedo() {
        commitTextEditor();
        if (redoStack.length === 0) return;
        annotations.push(redoStack.pop());
        updateUndoRedoButtons();
        scheduleAnnotationRedraw();
    }

    // ==================== 工具栏事件 ====================

    toolbar.addEventListener('mousedown', (e) => e.stopPropagation());
    subbar.addEventListener('mousedown', (e) => e.stopPropagation());

    toolbar.addEventListener('click', (e) => {
        const btn = e.target.closest('button');
        if (!btn || btn.disabled) return;

        const tool = btn.getAttribute('data-tool');
        if (tool) {
            commitTextEditor();
            activeTool = activeTool === tool ? null : tool;
            toolbar.querySelectorAll('.tool-btn[data-tool]').forEach((b) => {
                b.classList.toggle('active', b.getAttribute('data-tool') === activeTool);
            });
            syncSelectionUI(true);
            return;
        }

        const action = btn.getAttribute('data-action');
        if (action === 'undo') handleUndo();
        else if (action === 'redo') handleRedo();
        else if (action === 'save') handleSave();
        else if (action === 'cancel') api.cancel();
        else if (action === 'confirm') handleConfirm();
    });

    subbar.addEventListener('click', (e) => {
        const sizeBtn = e.target.closest('.size-btn');
        if (sizeBtn) {
            activeSize = sizeBtn.getAttribute('data-size') || 'md';
            subbar.querySelectorAll('.size-btn').forEach((b) => b.classList.toggle('active', b === sizeBtn));
            if (editingText) {
                editingText.fontSize = TEXT_SIZES[activeSize] || 20;
                textEditor.style.fontSize = `${editingText.fontSize}px`;
            }
            return;
        }
        const colorBtn = e.target.closest('.color-btn');
        if (colorBtn) {
            activeColor = colorBtn.getAttribute('data-color') || '#ff3b30';
            subbar.querySelectorAll('.color-btn').forEach((b) => b.classList.toggle('active', b === colorBtn));
            if (editingText) {
                editingText.color = activeColor;
                textEditor.style.color = activeColor;
            }
        }
    });

    // ==================== 鼠标交互（框选 / 拖拽 / 缩放 / 标注） ====================

    function isInsideSelection(x, y) {
        return !!(selection && x >= selection.x && x <= selection.x + selection.w && y >= selection.y && y <= selection.y + selection.h);
    }

    document.addEventListener('mousedown', (e) => {
        if (e.button === 2) return; // 右键在 contextmenu 处理
        if (e.button !== 0) return;
        if (e.target.closest('#toolbar, #subbar, #text-editor')) return;

        const x = clamp(e.clientX, 0, cssW);
        const y = clamp(e.clientY, 0, cssH);

        // 1. 拖动选区 8 个缩放手柄
        const handleEl = e.target.closest('.handle');
        if (handleEl && selection) {
            commitTextEditor();
            interaction = {
                mode: 'resize',
                dir: handleEl.getAttribute('data-dir'),
                startX: x,
                startY: y,
                orig: { ...selection },
            };
            syncSelectionUI(false);
            return;
        }

        // 2. 点击选区内部
        if (selection && isInsideSelection(x, y)) {
            if (activeTool === 'text') {
                openTextEditor(x, y);
                return;
            }
            if (activeTool) {
                commitTextEditor();
                if (activeTool === 'brush') {
                    draftAnnotation = {
                        type: 'brush',
                        color: activeColor,
                        lineWidth: STROKE_WIDTHS[activeSize] || 3.5,
                        points: [{ x, y }],
                    };
                } else if (activeTool === 'mosaic') {
                    const blockSize = MOSAIC_SIZES[activeSize] || 13;
                    draftAnnotation = {
                        type: 'mosaic',
                        blockSize,
                        brushRadius: blockSize * 1.15,
                        points: [{ x, y }],
                    };
                } else {
                    draftAnnotation = {
                        type: activeTool,
                        color: activeColor,
                        lineWidth: STROKE_WIDTHS[activeSize] || 3.5,
                        x1: x,
                        y1: y,
                        x2: x,
                        y2: y,
                    };
                }
                interaction = { mode: 'annotate' };
                scheduleAnnotationRedraw();
                return;
            }

            // 未选标注工具：拖动选区移动
            interaction = {
                mode: 'move',
                startX: x,
                startY: y,
                orig: { ...selection },
            };
            syncSelectionUI(false);
            return;
        }

        // 3. 未框选或点在选区外重新框选
        if (!selection) {
            interaction = { mode: 'select', startX: x, startY: y };
            selection = { x, y, w: 0, h: 0 };
            syncSelectionUI(false);
        } else if (!activeTool) {
            commitTextEditor();
            annotations = [];
            redoStack = [];
            updateUndoRedoButtons();
            drawCtx.clearRect(0, 0, physW, physH);
            interaction = { mode: 'select', startX: x, startY: y };
            selection = { x, y, w: 0, h: 0 };
            syncSelectionUI(false);
        }
    });

    document.addEventListener('mousemove', (e) => {
        const x = clamp(e.clientX, 0, cssW);
        const y = clamp(e.clientY, 0, cssH);
        lastMouseX = x;
        lastMouseY = y;

        if (!interaction) {
            updateMagnifier(x, y);
            return;
        }

        if (interaction.mode === 'select') {
            selection = normalizeRect(interaction.startX, interaction.startY, x, y);
            syncSelectionUI(false);
            updateMagnifier(x, y);
        } else if (interaction.mode === 'move') {
            const dx = x - interaction.startX;
            const dy = y - interaction.startY;
            selection = {
                x: clamp(interaction.orig.x + dx, 0, cssW - interaction.orig.w),
                y: clamp(interaction.orig.y + dy, 0, cssH - interaction.orig.h),
                w: interaction.orig.w,
                h: interaction.orig.h,
            };
            syncSelectionUI(false);
            if (annotations.length > 0) scheduleAnnotationRedraw();
        } else if (interaction.mode === 'resize') {
            const { orig, dir } = interaction;
            let x1 = orig.x;
            let y1 = orig.y;
            let x2 = orig.x + orig.w;
            let y2 = orig.y + orig.h;
            if (dir.includes('w')) x1 = x;
            if (dir.includes('e')) x2 = x;
            if (dir.includes('n')) y1 = y;
            if (dir.includes('s')) y2 = y;
            selection = normalizeRect(x1, y1, x2, y2);
            syncSelectionUI(false);
            updateMagnifier(x, y);
            if (annotations.length > 0) scheduleAnnotationRedraw();
        } else if (interaction.mode === 'annotate' && draftAnnotation) {
            const cx = clamp(x, selection.x, selection.x + selection.w);
            const cy = clamp(y, selection.y, selection.y + selection.h);
            if (draftAnnotation.type === 'brush' || draftAnnotation.type === 'mosaic') {
                const pts = draftAnnotation.points;
                const last = pts[pts.length - 1];
                if (Math.hypot(cx - last.x, cy - last.y) >= 1.5) {
                    pts.push({ x: cx, y: cy });
                    scheduleAnnotationRedraw();
                }
            } else {
                draftAnnotation.pointerX = cx;
                draftAnnotation.pointerY = cy;
                updateDraftEnd(e.shiftKey);
            }
        }
    });

    /**
     * 更新矩形 / 椭圆 / 箭头的终点；按住 Shift 时矩形锁成正方形、椭圆锁成正圆。
     * 边长取两个方向的较小值，起点和光标都在选区内，所以锁定后也不会超出选区
     */
    function updateDraftEnd(shift) {
        const d = draftAnnotation;
        let dx = d.pointerX - d.x1;
        let dy = d.pointerY - d.y1;
        if (shift && (d.type === 'rect' || d.type === 'ellipse')) {
            const side = Math.min(Math.abs(dx), Math.abs(dy));
            dx = Math.sign(dx) * side;
            dy = Math.sign(dy) * side;
        }
        d.x2 = d.x1 + dx;
        d.y2 = d.y1 + dy;
        scheduleAnnotationRedraw();
    }

    // 拖动中途按下 / 松开 Shift 立即切换，不用等鼠标再动
    function onShiftToggle(e) {
        if (e.key !== 'Shift' || interaction?.mode !== 'annotate' || draftAnnotation?.pointerX === undefined) return;
        updateDraftEnd(e.type === 'keydown');
    }
    document.addEventListener('keydown', onShiftToggle);
    document.addEventListener('keyup', onShiftToggle);

    document.addEventListener('mouseup', () => {
        if (!interaction) return;
        const mode = interaction.mode;
        interaction = null;

        if (mode === 'select' || mode === 'resize') {
            magnifier.hidden = true;
            if (!selection || selection.w < 4 || selection.h < 4) {
                selection = null;
                syncSelectionUI(false);
            } else {
                syncSelectionUI(true);
            }
        } else if (mode === 'move') {
            syncSelectionUI(true);
        } else if (mode === 'annotate') {
            if (draftAnnotation) {
                const valid = (draftAnnotation.type === 'brush' || draftAnnotation.type === 'mosaic')
                    ? draftAnnotation.points.length > 0
                    : Math.hypot(draftAnnotation.x2 - draftAnnotation.x1, draftAnnotation.y2 - draftAnnotation.y1) >= 2;
                if (valid) {
                    annotations.push(draftAnnotation);
                    redoStack = [];
                    updateUndoRedoButtons();
                }
                draftAnnotation = null;
                scheduleAnnotationRedraw();
            }
        }
    });

    // 选区内双击直接完成并复制
    selectionEl.addEventListener('dblclick', (e) => {
        if (activeTool) return;
        e.preventDefault();
        handleConfirm();
    });

    // 右键：已有选区时清除选区以便重选，无选区时直接退出
    document.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        if (editingText) {
            commitTextEditor();
            return;
        }
        if (selection) {
            resetState();
            updateMagnifier(lastMouseX, lastMouseY);
        } else {
            api.cancel();
        }
    });

    // ==================== 键盘快捷键 ====================

    document.addEventListener('keydown', (e) => {
        if (editingText) return;

        if (e.key === 'Escape') {
            e.preventDefault();
            api.cancel();
            return;
        }

        const mod = e.metaKey || e.ctrlKey;
        if (e.key === 'Enter' && selection) {
            e.preventDefault();
            handleConfirm();
            return;
        }
        if (mod && e.key.toLowerCase() === 's' && selection) {
            e.preventDefault();
            handleSave();
            return;
        }
        if (mod && e.key.toLowerCase() === 'a') {
            e.preventDefault();
            selection = { x: 0, y: 0, w: cssW, h: cssH };
            magnifier.hidden = true;
            syncSelectionUI(true);
            return;
        }
        if (mod && e.key.toLowerCase() === 'z') {
            e.preventDefault();
            if (e.shiftKey) handleRedo();
            else handleUndo();
            return;
        }
        if (mod && e.key.toLowerCase() === 'y') {
            e.preventDefault();
            handleRedo();
            return;
        }
        if (!mod && e.key.toLowerCase() === 'c' && !magnifier.hidden) {
            e.preventDefault();
            api.copyText(currentHex, true);
        }
    });

    // ==================== 监听主进程指令 ====================

    api.onStart((payload) => {
        startCaptureSession(payload).catch(() => api.cancel());
    });

    api.onText(applyText);
})();
