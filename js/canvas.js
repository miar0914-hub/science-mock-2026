/**
 * canvas.js
 * 정규화 좌표(0~1) 벡터 스트로크 기반 고해상도 판서 엔진.
 * 우측 화이트보드와 좌측 문제 오버레이 캔버스 양쪽에서 재사용합니다.
 */
(function (global) {
  'use strict';

  class DrawingBoard {
    constructor(canvasEl, options = {}) {
      this.canvas = canvasEl;
      this.ctx = canvasEl.getContext('2d');
      this.options = Object.assign(
        {
          onChange: null,
          getToolState: null,
          interactive: true,
        },
        options
      );

      this.strokes = [];
      this.redoStack = [];
      this.activeStroke = null;
      this.activePointerId = null;
      this.isErasing = false;
      this.cssWidth = 0;
      this.cssHeight = 0;
      this.dpr = Math.min(global.devicePixelRatio || 1, 2.5);

      this._bindEvents();
      this.resize();
    }

    setInteractive(enabled) {
      this.options.interactive = Boolean(enabled);
      this.canvas.style.pointerEvents = enabled ? 'auto' : 'none';
    }

    _getTool() {
      if (typeof this.options.getToolState === 'function') {
        return this.options.getToolState();
      }
      return { tool: 'pen', color: '#1e293b', size: 2.8, opacity: 1 };
    }

    _bindEvents() {
      this.canvas.addEventListener('pointerdown', (e) => this._onPointerDown(e));
      this.canvas.addEventListener('pointermove', (e) => this._onPointerMove(e));
      this.canvas.addEventListener('pointerup', (e) => this._onPointerUp(e));
      this.canvas.addEventListener('pointercancel', (e) => this._onPointerUp(e));
    }

    resize() {
      const rect = this.canvas.getBoundingClientRect();
      if (rect.width < 2 || rect.height < 2) return;
      this.dpr = Math.min(global.devicePixelRatio || 1, 2.5);
      this.cssWidth = rect.width;
      this.cssHeight = rect.height;
      const targetW = Math.round(rect.width * this.dpr);
      const targetH = Math.round(rect.height * this.dpr);
      if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
        this.canvas.width = targetW;
        this.canvas.height = targetH;
      }
      this.render();
    }

    _getNormPoint(e) {
      const rect = this.canvas.getBoundingClientRect();
      const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / (rect.width || 1)));
      const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / (rect.height || 1)));
      // Round to 4 decimals to keep saved JSON super compact
      return [Math.round(x * 10000) / 10000, Math.round(y * 10000) / 10000];
    }

    _onPointerDown(e) {
      if (!this.options.interactive) return;
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      e.preventDefault();

      this.activePointerId = e.pointerId;
      try {
        this.canvas.setPointerCapture(e.pointerId);
      } catch (_err) {}

      const toolState = this._getTool();
      const pt = this._getNormPoint(e);

      if (toolState.tool === 'eraser') {
        this.isErasing = true;
        this._eraseAt(pt);
        return;
      }

      this.isErasing = false;
      const isHighlighter = toolState.tool === 'highlighter';
      this.activeStroke = {
        tool: toolState.tool,
        color: isHighlighter ? toolState.highlightColor : toolState.penColor,
        size: isHighlighter ? toolState.size * 4.8 : toolState.size,
        opacity: isHighlighter ? 0.34 : 1,
        points: [pt],
      };
      this.redoStack = [];
      this.render();
    }

    _onPointerMove(e) {
      if (this.activePointerId !== e.pointerId) return;
      e.preventDefault();

      const pt = this._getNormPoint(e);
      if (this.isErasing) {
        this._eraseAt(pt);
        return;
      }
      if (!this.activeStroke) return;

      const pts = this.activeStroke.points;
      const last = pts[pts.length - 1];
      const dx = (pt[0] - last[0]) * this.cssWidth;
      const dy = (pt[1] - last[1]) * this.cssHeight;
      // Ignore sub-pixel jitter
      if (dx * dx + dy * dy < 2.2) return;

      pts.push(pt);
      this.render();
    }

    _onPointerUp(e) {
      if (this.activePointerId !== e.pointerId) return;
      try {
        this.canvas.releasePointerCapture(e.pointerId);
      } catch (_err) {}
      this.activePointerId = null;

      if (this.isErasing) {
        this.isErasing = false;
        return;
      }

      if (this.activeStroke) {
        this.strokes.push(this.activeStroke);
        this.activeStroke = null;
        this.render();
        this._notifyChange();
      }
    }

    _eraseAt(normPt) {
      const px = normPt[0] * this.cssWidth;
      const py = normPt[1] * this.cssHeight;
      const radiusSq = 18 * 18;
      let removed = false;

      const kept = this.strokes.filter((stroke) => {
        for (let i = 0; i < stroke.points.length; i++) {
          const sx = stroke.points[i][0] * this.cssWidth;
          const sy = stroke.points[i][1] * this.cssHeight;
          const dx = sx - px;
          const dy = sy - py;
          if (dx * dx + dy * dy <= radiusSq) {
            removed = true;
            return false;
          }
        }
        return true;
      });

      if (removed) {
        this.strokes = kept;
        this.redoStack = [];
        this.render();
        this._notifyChange();
      }
    }

    _drawStroke(ctx, stroke, w, h) {
      const pts = stroke.points;
      if (!pts || pts.length === 0) return;

      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = stroke.color || '#1e293b';
      ctx.fillStyle = stroke.color || '#1e293b';
      ctx.globalAlpha = stroke.opacity != null ? stroke.opacity : 1;
      // Scale stroke slightly relative to 700px reference width so it looks natural across screens
      const scaleFactor = Math.max(0.7, Math.min(1.45, w / 700));
      const lineW = (stroke.size || 2.8) * scaleFactor;
      ctx.lineWidth = lineW;

      if (stroke.tool === 'highlighter') {
        ctx.globalCompositeOperation = 'multiply';
      }

      if (pts.length === 1) {
        ctx.beginPath();
        ctx.arc(pts[0][0] * w, pts[0][1] * h, lineW * 0.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        return;
      }

      ctx.beginPath();
      ctx.moveTo(pts[0][0] * w, pts[0][1] * h);
      for (let i = 1; i < pts.length - 1; i++) {
        const xc = ((pts[i][0] + pts[i + 1][0]) * 0.5) * w;
        const yc = ((pts[i][1] + pts[i + 1][1]) * 0.5) * h;
        ctx.quadraticCurveTo(pts[i][0] * w, pts[i][1] * h, xc, yc);
      }
      const last = pts[pts.length - 1];
      ctx.lineTo(last[0] * w, last[1] * h);
      ctx.stroke();
      ctx.restore();
    }

    render() {
      const ctx = this.ctx;
      const w = this.cssWidth;
      const h = this.cssHeight;
      if (w < 2 || h < 2) return;

      ctx.save();
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      for (let i = 0; i < this.strokes.length; i++) {
        this._drawStroke(ctx, this.strokes[i], w, h);
      }
      if (this.activeStroke) {
        this._drawStroke(ctx, this.activeStroke, w, h);
      }
      ctx.restore();
    }

    setStrokes(strokes) {
      this.strokes = Array.isArray(strokes) ? strokes.map((s) => Object.assign({}, s, { points: s.points ? s.points.slice() : [] })) : [];
      this.redoStack = [];
      this.activeStroke = null;
      this.render();
    }

    getStrokes() {
      return this.strokes;
    }

    undo() {
      if (this.strokes.length === 0) return false;
      this.redoStack.push(this.strokes.pop());
      this.render();
      this._notifyChange();
      return true;
    }

    redo() {
      if (this.redoStack.length === 0) return false;
      this.strokes.push(this.redoStack.pop());
      this.render();
      this._notifyChange();
      return true;
    }

    clear() {
      if (this.strokes.length === 0) return false;
      this.strokes = [];
      this.redoStack = [];
      this.render();
      this._notifyChange();
      return true;
    }

    exportPngDataUrl(bgStyle = 'blank') {
      const out = document.createElement('canvas');
      const w = Math.max(1200, Math.round(this.cssWidth * 2));
      const h = Math.max(800, Math.round(this.cssHeight * 2));
      out.width = w;
      out.height = h;
      const ctx = out.getContext('2d');

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);

      if (bgStyle === 'grid' || bgStyle === 'lined') {
        ctx.strokeStyle = '#e5e7eb';
        ctx.lineWidth = 1;
        const step = 48;
        ctx.beginPath();
        for (let y = step; y < h; y += step) {
          ctx.moveTo(0, y);
          ctx.lineTo(w, y);
        }
        if (bgStyle === 'grid') {
          for (let x = step; x < w; x += step) {
            ctx.moveTo(x, 0);
            ctx.lineTo(x, h);
          }
        }
        ctx.stroke();
      }

      for (let i = 0; i < this.strokes.length; i++) {
        this._drawStroke(ctx, this.strokes[i], w, h);
      }
      return out.toDataURL('image/png');
    }

    _notifyChange() {
      if (typeof this.options.onChange === 'function') {
        this.options.onChange(this.strokes);
      }
    }
  }

  global.DrawingBoard = DrawingBoard;
})(window);
