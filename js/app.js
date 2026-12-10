/**
 * app.js
 * 메인 컨트롤러:
 * - 강의용(teach) / 학생 복습용(study) 듀얼 모드 조율
 * - 회차 선택 및 1~25문항 네비게이션 (URL ?exam=&q= 동기화)
 * - 좌측 문제 이미지 + 오버레이 필기 캔버스 / 우측 화이트보드 + 온디맨드 해설
 * - 좌우 분할 리사이저, 줌, 전체화면, 키보드 단축키, JSON 백업/복원
 */
(function (global) {
  'use strict';

  const Loader = global.ExamLoader;
  const Storage = global.ExamStorage;
  const BoardClass = global.DrawingBoard;
  const Review = global.ExamReview;
  const Report = global.ExamReport;

  const state = {
    mode: document.body.dataset.mode === 'teach' ? 'teach' : 'study',
    manifest: null,
    exam: null,
    examId: null,
    qIndex: 0, // 0-based index into exam.questions
    answerPeek: false,
    explanationOpen: false,
    explanationExpanded: false,
    questionDrawMode: false,
    gridFilter: 'all',
    zoom: 100,
    boardBg: 'grid',
    activeBoard: 'work', // 'work' | 'question' (for Ctrl+Z targeting)
    tool: {
      tool: 'pen', // 'pen' | 'highlighter' | 'eraser'
      penColor: '#1e293b',
      highlightColor: '#facc15',
      size: 2.8,
    },
  };

  let workBoard = null;
  let questionBoard = null;
  let toastTimer = null;

  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));

  function showToast(msg, duration = 2600) {
    const el = $('#toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('is-visible'), duration);
  }

  function currentQuestion() {
    if (!state.exam || !state.exam.questions) return null;
    return state.exam.questions[state.qIndex] || null;
  }

  function updateUrlParams() {
    if (!state.exam) return;
    const q = currentQuestion();
    const params = new URLSearchParams(global.location.search);
    params.set('exam', state.exam.id);
    if (q) params.set('q', String(q.number));
    const newUrl = `${global.location.pathname}?${params.toString()}`;
    try {
      global.history.replaceState(null, '', newUrl);
    } catch (_err) {
      // file:// environments may restrict replaceState on some browsers
    }
    updateModeSwitchLink();
  }

  function updateModeSwitchLink() {
    const link = $('#modeSwitchLink');
    if (!link) return;
    const targetFile = state.mode === 'teach' ? 'index.html' : 'teach.html';
    const q = currentQuestion();
    const params = new URLSearchParams();
    if (state.exam) params.set('exam', state.exam.id);
    if (q) params.set('q', String(q.number));
    const qs = params.toString();
    link.href = qs ? `${targetFile}?${qs}` : targetFile;
  }

  function applySplitRatio(pct) {
    const clamped = Math.max(25, Math.min(75, Number(pct) || 50));
    document.documentElement.style.setProperty('--left-pane-width', `${clamped}%`);
    if (state.mode === 'teach') {
      Storage.savePrefs({ splitTeach: clamped });
    } else {
      Storage.savePrefs({ splitStudy: clamped });
    }
    requestAnimationFrame(() => {
      syncQuestionCanvasSize();
      if (workBoard) workBoard.resize();
    });
  }

  function applyBoardBg(bg) {
    state.boardBg = bg;
    const wrap = $('#boardWrap');
    if (wrap) {
      wrap.dataset.bg = bg;
    }
    $$('[data-bg-btn]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.bgBtn === bg);
    });
    Storage.savePrefs({ boardBg: bg });
  }

  function applyZoom(zoomPct) {
    state.zoom = Math.max(60, Math.min(200, Math.round(zoomPct)));
    const stage = $('#questionCard');
    const label = $('#zoomLabel');
    if (stage) {
      stage.style.width = `${state.zoom}%`;
    }
    if (label) {
      label.textContent = `${state.zoom}%`;
    }
    Storage.savePrefs({ zoom: state.zoom });
    requestAnimationFrame(syncQuestionCanvasSize);
  }

  function syncQuestionCanvasSize() {
    const img = $('#questionImg');
    const canvas = $('#questionCanvas');
    if (!img || !canvas) return;
    const w = img.clientWidth;
    const h = img.clientHeight;
    if (w > 10 && h > 10) {
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      if (questionBoard) questionBoard.resize();
    }
  }

  function setQuestionDrawMode(enabled) {
    state.questionDrawMode = Boolean(enabled);
    if (questionBoard) questionBoard.setInteractive(state.questionDrawMode);
    const btn = $('#toggleQuestionDrawBtn');
    const stage = $('#questionCard');
    if (btn) {
      btn.classList.toggle('is-active', state.questionDrawMode);
      btn.setAttribute('aria-pressed', String(state.questionDrawMode));
      btn.querySelector('.btn-text').textContent = state.questionDrawMode ? '문제 위 필기 ON' : '문제 위 필기';
    }
    if (stage) {
      stage.classList.toggle('is-drawing-question', state.questionDrawMode);
    }
    if (state.questionDrawMode) {
      state.activeBoard = 'question';
    }
  }

  function setAnswerPeek(visible) {
    state.answerPeek = Boolean(visible);
    const pill = $('#answerPeekPill');
    const btn = $('#toggleAnswerBtn');
    const q = currentQuestion();
    if (btn) {
      btn.classList.toggle('is-active', state.answerPeek);
      btn.setAttribute('aria-pressed', String(state.answerPeek));
    }
    if (pill && q) {
      pill.hidden = !state.answerPeek;
      pill.textContent = `정답 ${q.answerSymbol || q.answer}`;
    }
  }

  function setExplanationOpen(open) {
    state.explanationOpen = Boolean(open);
    const drawer = $('#explanationDrawer');
    const btn = $('#toggleExplanationBtn');
    if (drawer) {
      drawer.classList.toggle('is-open', state.explanationOpen);
      drawer.setAttribute('aria-hidden', String(!state.explanationOpen));
    }
    if (btn) {
      btn.classList.toggle('is-active', state.explanationOpen);
      btn.setAttribute('aria-pressed', String(state.explanationOpen));
    }
    if (!state.explanationOpen) {
      setExplanationExpanded(false);
    }
    setTimeout(() => {
      if (workBoard) workBoard.resize();
    }, 220);
  }

  function setExplanationExpanded(expanded) {
    state.explanationExpanded = Boolean(expanded);
    const drawer = $('#explanationDrawer');
    const btn = $('#expandExplanationBtn');
    if (drawer) {
      drawer.classList.toggle('is-expanded', state.explanationExpanded);
    }
    if (btn) {
      btn.textContent = state.explanationExpanded ? '작게' : '크게';
    }
    setTimeout(() => {
      if (workBoard) workBoard.resize();
    }, 220);
  }

  function updateToolUI() {
    $$('[data-tool]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.tool === state.tool.tool);
    });

    const penSwatches = $('#penColors');
    const hiSwatches = $('#highlightColors');
    if (penSwatches) penSwatches.hidden = state.tool.tool === 'highlighter';
    if (hiSwatches) hiSwatches.hidden = state.tool.tool !== 'highlighter';

    $$('[data-pen-color]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.penColor === state.tool.penColor);
    });
    $$('[data-hi-color]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.hiColor === state.tool.highlightColor);
    });
    $$('[data-size]').forEach((btn) => {
      btn.classList.toggle('is-active', Number(btn.dataset.size) === state.tool.size);
    });

    const boardCanvas = $('#boardCanvas');
    if (boardCanvas) {
      boardCanvas.dataset.cursor = state.tool.tool;
    }
  }

  function renderSummaryBadge() {
    const el = $('#studyProgressBadge');
    if (!el || !state.exam) return;
    if (state.mode !== 'study') {
      el.hidden = true;
      return;
    }
    const sum = Storage.getExamSummary(state.exam.id, state.exam.questions.length);
    el.hidden = false;
    el.textContent = `채점 ${sum.checked}/${sum.total} · 정답 ${sum.correct}`;
  }

  function renderGridPopover() {
    const grid = $('#questionGrid');
    if (!grid || !state.exam) return;
    const q = currentQuestion();
    Review.renderQuestionGrid(
      grid,
      state.exam,
      q ? q.number : 1,
      state.gridFilter,
      state.mode,
      Storage,
      (qNum) => {
        goToQuestionNumber(qNum);
        closePopovers();
      }
    );

    const sum = Storage.getExamSummary(state.exam.id, state.exam.questions.length);
    const meta = $('#gridSummaryMeta');
    if (meta) {
      if (state.mode === 'study') {
        meta.textContent = `전체 ${sum.total} · 정답 ${sum.correct} · 오답 ${sum.wrong} · ★ ${sum.starred}`;
      } else {
        meta.textContent = `전체 ${sum.total}문항 · 판서 있음 ${sum.hasDrawing} · ★ ${sum.starred}`;
      }
    }
  }

  function renderCurrentQuestion() {
    const q = currentQuestion();
    if (!q || !state.exam) return;

    const qState = Storage.getQuestionState(state.exam.id, q.number);

    // Header navigation
    const navNum = $('#navCurrentNum');
    const navTotal = $('#navTotalNum');
    if (navNum) navNum.textContent = String(q.number);
    if (navTotal) navTotal.textContent = String(state.exam.questions.length);

    $('#prevQuestionBtn').disabled = state.qIndex <= 0;
    $('#nextQuestionBtn').disabled = state.qIndex >= state.exam.questions.length - 1;

    // Question sub-header
    const qBadge = $('#questionNumTitle');
    const qPts = $('#questionPointsBadge');
    if (qBadge) qBadge.textContent = `${q.number}번`;
    if (qPts) {
      if (q.points != null) {
        qPts.hidden = false;
        qPts.textContent = `${q.points}점`;
      } else {
        qPts.hidden = true;
      }
    }

    // Star toggle
    const starBtn = $('#starQuestionBtn');
    if (starBtn) {
      starBtn.classList.toggle('is-starred', Boolean(qState.starred));
      starBtn.setAttribute('aria-pressed', String(Boolean(qState.starred)));
      starBtn.textContent = qState.starred ? '★' : '☆';
    }

    // Reset transient reveal states on question switch
    setAnswerPeek(false);
    setExplanationOpen(false);

    // Load question image
    const img = $('#questionImg');
    const errBox = $('#questionImgError');
    if (img) {
      if (errBox) errBox.hidden = true;
      img.hidden = false;
      img.alt = `${state.exam.title} ${q.number}번 문제`;
      img.src = Loader.resolveAssetUrl(q.image);
    }

    // Load strokes for both canvases
    if (workBoard) {
      workBoard.setStrokes(qState.boardStrokes || []);
    }
    if (questionBoard) {
      questionBoard.setStrokes(qState.questionStrokes || []);
    }

    // Scroll question pane back to top
    const viewport = $('#questionViewport');
    if (viewport) viewport.scrollTop = 0;

    // Study inline choice hotspots + OMR bar
    if (state.mode === 'study') {
      Review.renderChoiceHotspots($('#choiceHotspotLayer'), q, qState, handleSelectChoice);
      Review.renderOmrBar($('#omrBar'), q, qState);
    }

    // Explanation panel content (ready when opened)
    Review.renderExplanation($('#explanationDrawer'), q, qState, Loader.resolveAssetUrl);

    renderSummaryBadge();
    renderGridPopover();
    updateUrlParams();
  }

  function handleSelectChoice(choiceNum) {
    const q = currentQuestion();
    if (!q || !state.exam || state.mode !== 'study') return;
    const st = Storage.getQuestionState(state.exam.id, q.number);
    // Selecting another choice automatically replaces the previous choice (and clears old grading if any)
    const updated = Storage.saveQuestionState(state.exam.id, q.number, {
      selected: choiceNum,
      checked: false,
      isCorrect: null,
    });
    Review.renderChoiceHotspots($('#choiceHotspotLayer'), q, updated, handleSelectChoice);
    Review.renderOmrBar($('#omrBar'), q, updated);
    renderSummaryBadge();
    renderGridPopover();
  }

  function goToQuestionIndex(idx) {
    if (!state.exam) return;
    const clamped = Math.max(0, Math.min(state.exam.questions.length - 1, idx));
    state.qIndex = clamped;
    renderCurrentQuestion();
  }

  function goToQuestionNumber(qNum) {
    if (!state.exam) return;
    const idx = state.exam.questions.findIndex((item) => item.number === Number(qNum));
    if (idx >= 0) goToQuestionIndex(idx);
  }

  async function selectExam(examId, initialQNum = 1) {
    const meta = state.manifest.exams.find((e) => e.id === examId) || state.manifest.exams[0];
    if (!meta) return;

    const selectEl = $('#examSelect');
    if (selectEl) selectEl.value = meta.id;

    try {
      state.exam = await Loader.loadExam(meta);
      state.examId = state.exam.id;
      const idx = state.exam.questions.findIndex((q) => q.number === Number(initialQNum));
      state.qIndex = idx >= 0 ? idx : 0;
      renderCurrentQuestion();
    } catch (err) {
      showToast(err.message || '회차 데이터를 불러오지 못했습니다.', 4000);
    }
  }

  function closePopovers() {
    const gridPop = $('#gridPopover');
    const setPop = $('#settingsPopover');
    if (gridPop) gridPop.hidden = true;
    if (setPop) setPop.hidden = true;
  }

  function openRecordModal() {
    const modal = $('#recordModal');
    if (!modal || !Report || !state.exam) return;
    closePopovers();
    const prefs = Storage.getPrefs();
    Report.renderRecordModal(modal, state.exam, Storage, prefs.studentName || '', (qNum) => {
      closeRecordModal();
      goToQuestionNumber(qNum);
    });
    modal.hidden = false;
  }

  function closeRecordModal() {
    const modal = $('#recordModal');
    if (modal) modal.hidden = true;
  }

  function triggerBackupExport() {
    const blob = new Blob([Storage.exportAll()], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const dateStr = new Date().toISOString().slice(0, 10);
    const namePart = (Storage.getPrefs().studentName || '').trim().replace(/[\\/:*?"<>|]/g, '');
    a.download = namePart
      ? `통합과학_기출풀이_${namePart}_${dateStr}.json`
      : `통합과학_기출풀이_백업_${dateStr}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('모든 필기와 학습 기록을 백업 파일(.json)로 저장했습니다.');
  }

  function initSplitter() {
    const splitter = $('#splitter');
    const workspace = $('#workspace');
    if (!splitter || !workspace) return;

    let dragging = false;

    splitter.addEventListener('pointerdown', (e) => {
      dragging = true;
      splitter.setPointerCapture(e.pointerId);
      splitter.classList.add('is-dragging');
      document.body.style.userSelect = 'none';
    });

    splitter.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const rect = workspace.getBoundingClientRect();
      const pct = ((e.clientX - rect.left) / rect.width) * 100;
      applySplitRatio(pct);
    });

    const stopDrag = (e) => {
      if (!dragging) return;
      dragging = false;
      try {
        splitter.releasePointerCapture(e.pointerId);
      } catch (_err) {}
      splitter.classList.remove('is-dragging');
      document.body.style.userSelect = '';
    };
    splitter.addEventListener('pointerup', stopDrag);
    splitter.addEventListener('pointercancel', stopDrag);
  }

  function initCanvases() {
    const boardCanvas = $('#boardCanvas');
    const qCanvas = $('#questionCanvas');

    workBoard = new BoardClass(boardCanvas, {
      interactive: true,
      getToolState: () => state.tool,
      onChange: (strokes) => {
        state.activeBoard = 'work';
        const q = currentQuestion();
        if (!q || !state.exam) return;
        Storage.saveQuestionState(state.exam.id, q.number, { boardStrokes: strokes });
        renderGridPopover();
      },
    });
    boardCanvas.addEventListener('pointerdown', () => {
      state.activeBoard = 'work';
    });

    questionBoard = new BoardClass(qCanvas, {
      interactive: false,
      getToolState: () => state.tool,
      onChange: (strokes) => {
        state.activeBoard = 'question';
        const q = currentQuestion();
        if (!q || !state.exam) return;
        Storage.saveQuestionState(state.exam.id, q.number, { questionStrokes: strokes });
        renderGridPopover();
      },
    });
    qCanvas.addEventListener('pointerdown', () => {
      state.activeBoard = 'question';
    });

    const img = $('#questionImg');
    if (img) {
      img.addEventListener('load', () => {
        syncQuestionCanvasSize();
      });
      img.addEventListener('error', () => {
        img.hidden = true;
        const errBox = $('#questionImgError');
        if (errBox) errBox.hidden = false;
      });
    }

    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(() => {
        if (workBoard) workBoard.resize();
        syncQuestionCanvasSize();
      });
      const boardWrap = $('#boardWrap');
      if (boardWrap) ro.observe(boardWrap);
      if (img) ro.observe(img);
    }
    global.addEventListener('resize', () => {
      if (workBoard) workBoard.resize();
      syncQuestionCanvasSize();
    });
  }

  function bindEvents() {
    // Exam switch
    $('#examSelect').addEventListener('change', (e) => {
      selectExam(e.target.value, 1);
    });

    // Prev / Next
    $('#prevQuestionBtn').addEventListener('click', () => goToQuestionIndex(state.qIndex - 1));
    $('#nextQuestionBtn').addEventListener('click', () => goToQuestionIndex(state.qIndex + 1));

    // Grid popover
    $('#navGridTrigger').addEventListener('click', (e) => {
      e.stopPropagation();
      const pop = $('#gridPopover');
      const wasHidden = pop.hidden;
      closePopovers();
      if (wasHidden) {
        renderGridPopover();
        pop.hidden = false;
      }
    });

    $$('[data-grid-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.gridFilter = btn.dataset.gridFilter;
        $$('[data-grid-filter]').forEach((b) => b.classList.toggle('is-active', b === btn));
        renderGridPopover();
      });
    });

    // Settings popover
    $('#settingsBtn').addEventListener('click', (e) => {
      e.stopPropagation();
      const pop = $('#settingsPopover');
      const wasHidden = pop.hidden;
      closePopovers();
      pop.hidden = !wasHidden;
    });

    document.addEventListener('click', (e) => {
      if (!e.target.closest('.popover-anchor')) {
        closePopovers();
      }
    });

    // Answer peek & Explanation toggle
    $('#toggleAnswerBtn').addEventListener('click', () => setAnswerPeek(!state.answerPeek));
    $('#toggleExplanationBtn').addEventListener('click', () => setExplanationOpen(!state.explanationOpen));
    $('#closeExplanationBtn').addEventListener('click', () => setExplanationOpen(false));
    $('#expandExplanationBtn').addEventListener('click', () => setExplanationExpanded(!state.explanationExpanded));

    // Fullscreen
    $('#fullscreenBtn').addEventListener('click', () => {
      if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen?.().catch(() => {});
      } else {
        document.exitFullscreen?.().catch(() => {});
      }
    });

    // Star button
    $('#starQuestionBtn').addEventListener('click', () => {
      const q = currentQuestion();
      if (!q || !state.exam) return;
      const st = Storage.getQuestionState(state.exam.id, q.number);
      const next = !st.starred;
      Storage.saveQuestionState(state.exam.id, q.number, { starred: next });
      const btn = $('#starQuestionBtn');
      btn.classList.toggle('is-starred', next);
      btn.setAttribute('aria-pressed', String(next));
      btn.textContent = next ? '★' : '☆';
      renderGridPopover();
      showToast(next ? `${q.number}번 문항에 별표를 표시했습니다.` : `${q.number}번 별표를 해제했습니다.`, 1600);
    });

    // Question image retry
    $('#retryImgBtn').addEventListener('click', () => {
      const q = currentQuestion();
      if (!q) return;
      const img = $('#questionImg');
      $('#questionImgError').hidden = true;
      img.hidden = false;
      img.src = `${Loader.resolveAssetUrl(q.image)}?t=${Date.now()}`;
    });

    // Zoom controls
    $('#zoomOutBtn').addEventListener('click', () => applyZoom(state.zoom - 15));
    $('#zoomInBtn').addEventListener('click', () => applyZoom(state.zoom + 15));
    $('#zoomResetBtn').addEventListener('click', () => applyZoom(100));

    // Question overlay draw toggle & clear
    $('#toggleQuestionDrawBtn').addEventListener('click', () => {
      setQuestionDrawMode(!state.questionDrawMode);
    });
    $('#clearQuestionDrawBtn').addEventListener('click', () => {
      if (questionBoard && questionBoard.clear()) {
        showToast('문제 위 필기를 지웠습니다.', 1500);
      }
    });

    // Drawing tools
    $$('[data-tool]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.tool.tool = btn.dataset.tool;
        updateToolUI();
      });
    });
    $$('[data-pen-color]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.tool.penColor = btn.dataset.penColor;
        if (state.tool.tool === 'eraser') state.tool.tool = 'pen';
        updateToolUI();
      });
    });
    $$('[data-hi-color]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.tool.highlightColor = btn.dataset.hiColor;
        state.tool.tool = 'highlighter';
        updateToolUI();
      });
    });
    $$('[data-size]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.tool.size = Number(btn.dataset.size);
        updateToolUI();
      });
    });
    $$('[data-bg-btn]').forEach((btn) => {
      btn.addEventListener('click', () => applyBoardBg(btn.dataset.bgBtn));
    });

    // Board actions
    $('#undoBtn').addEventListener('click', () => {
      const target = state.activeBoard === 'question' ? questionBoard : workBoard;
      if (target) target.undo();
    });
    $('#redoBtn').addEventListener('click', () => {
      const target = state.activeBoard === 'question' ? questionBoard : workBoard;
      if (target) target.redo();
    });
    $('#clearBoardBtn').addEventListener('click', () => {
      if (workBoard && workBoard.clear()) {
        showToast('풀이 공간 필기를 모두 지웠습니다.', 1600);
      }
    });
    $('#savePngBtn').addEventListener('click', () => {
      if (!workBoard || !state.exam) return;
      const q = currentQuestion();
      const url = workBoard.exportPngDataUrl(state.boardBg);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${state.exam.id}_q${String(q ? q.number : 1).padStart(2, '0')}_풀이.png`;
      a.click();
      showToast('풀이 판서를 PNG 이미지로 저장했습니다.');
    });

    // Note autosave
    const noteEl = $('#questionNote');
    if (noteEl) {
      noteEl.addEventListener('input', () => {
        const q = currentQuestion();
        if (!q || !state.exam) return;
        Storage.saveQuestionState(state.exam.id, q.number, { note: noteEl.value });
      });
    }

    // Study OMR bar (fallback buttons + grade button)
    const omrBar = $('#omrBar');
    if (omrBar) {
      omrBar.querySelectorAll('.omr-choice-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          handleSelectChoice(Number(btn.dataset.choice));
        });
      });

      const checkBtn = $('#checkAnswerBtn');
      if (checkBtn) {
        checkBtn.addEventListener('click', () => {
          const q = currentQuestion();
          if (!q || !state.exam) return;
          const st = Storage.getQuestionState(state.exam.id, q.number);
          if (st.checked) {
            const reset = Storage.saveQuestionState(state.exam.id, q.number, {
              selected: null,
              checked: false,
              isCorrect: null,
            });
            Review.renderChoiceHotspots($('#choiceHotspotLayer'), q, reset, handleSelectChoice);
            Review.renderOmrBar(omrBar, q, reset);
          } else if (st.selected) {
            const isCorrect = st.selected === q.answer;
            const graded = Storage.saveQuestionState(state.exam.id, q.number, {
              checked: true,
              isCorrect,
            });
            Review.renderChoiceHotspots($('#choiceHotspotLayer'), q, graded, handleSelectChoice);
            Review.renderOmrBar(omrBar, q, graded);
            if (isCorrect) showToast('정답입니다! 👏', 1600);
            else showToast(`오답입니다. 정답은 ${q.answerSymbol}입니다. 해설을 확인해 보세요.`, 2200);
          }
          renderSummaryBadge();
          renderGridPopover();
        });
      }
    }

    // Settings actions: Split presets, Backup, Restore, Reset
    $$('[data-split-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        applySplitRatio(Number(btn.dataset.splitPreset));
        closePopovers();
      });
    });

    $('#exportBackupBtn').addEventListener('click', () => {
      triggerBackupExport();
      closePopovers();
    });

    // Student Record Modal (index.html)
    const openRecordBtn = $('#openRecordBtn');
    if (openRecordBtn) {
      openRecordBtn.addEventListener('click', openRecordModal);
    }
    const closeRecordBtn = $('#closeRecordModalBtn');
    if (closeRecordBtn) {
      closeRecordBtn.addEventListener('click', closeRecordModal);
    }
    const recordModal = $('#recordModal');
    if (recordModal) {
      recordModal.addEventListener('click', (e) => {
        if (e.target === recordModal) closeRecordModal();
      });
    }
    const studentNameInput = $('#studentNameInput');
    if (studentNameInput) {
      studentNameInput.addEventListener('input', () => {
        Storage.savePrefs({ studentName: studentNameInput.value });
      });
    }
    const printReportBtn = $('#printReportBtn');
    if (printReportBtn) {
      printReportBtn.addEventListener('click', () => {
        if (!Report || !state.exam) return;
        const report = Report.computeExamReport(state.exam, Storage);
        const name = (Storage.getPrefs().studentName || '').trim();
        Report.buildPrintSheet($('#printReportRoot'), report, name);
        global.print();
      });
    }
    const downloadReportPngBtn = $('#downloadReportPngBtn');
    if (downloadReportPngBtn) {
      downloadReportPngBtn.addEventListener('click', () => {
        if (!Report || !state.exam) return;
        const report = Report.computeExamReport(state.exam, Storage);
        const name = (Storage.getPrefs().studentName || '').trim();
        const url = Report.generateReportPngDataUrl(report, name);
        const a = document.createElement('a');
        a.href = url;
        const safeName = name.replace(/[\\/:*?"<>|]/g, '');
        a.download = safeName
          ? `${state.exam.id}_${safeName}_결과표.png`
          : `${state.exam.id}_풀이결과표.png`;
        a.click();
        showToast('점수·오답 결과표를 이미지(.png)로 저장했습니다.');
      });
    }
    const modalExportBtn = $('#modalExportBackupBtn');
    if (modalExportBtn) {
      modalExportBtn.addEventListener('click', triggerBackupExport);
    }
    const modalImportBtn = $('#modalImportBackupBtn');
    if (modalImportBtn) {
      modalImportBtn.addEventListener('click', () => {
        $('#importFileInput').click();
      });
    }

    $('#importBackupBtn').addEventListener('click', () => {
      $('#importFileInput').click();
    });

    $('#importFileInput').addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          Storage.importAll(String(reader.result || ''));
          renderCurrentQuestion();
          closePopovers();
          showToast('백업 데이터를 성공적으로 불러왔습니다.');
        } catch (err) {
          showToast(err.message || '백업 파일을 읽지 못했습니다.', 3500);
        }
      };
      reader.readAsText(file, 'utf-8');
      e.target.value = '';
    });

    $('#resetExamBtn').addEventListener('click', () => {
      if (!state.exam) return;
      if (!global.confirm(`"${state.exam.title}"의 모든 필기·답안·별표 기록을 초기화할까요?`)) return;
      Storage.resetExam(state.exam.id);
      renderCurrentQuestion();
      closePopovers();
      showToast('현재 회차 기록을 초기화했습니다.');
    });

    // Mobile tab switcher
    $$('[data-mobile-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tab = btn.dataset.mobileTab;
        document.body.dataset.mobileTab = tab;
        $$('[data-mobile-tab]').forEach((b) => b.classList.toggle('is-active', b === btn));
        if (tab === 'explanation') {
          setExplanationOpen(true);
        } else if (tab === 'work') {
          setExplanationOpen(false);
        }
        requestAnimationFrame(() => {
          if (workBoard) workBoard.resize();
          syncQuestionCanvasSize();
        });
      });
    });

    // Keyboard shortcuts (ignore while typing in textarea/input/select)
    document.addEventListener('keydown', (e) => {
      const tag = (e.target && e.target.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        const target = state.activeBoard === 'question' ? questionBoard : workBoard;
        if (target) {
          if (e.shiftKey) target.redo();
          else target.undo();
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        const target = state.activeBoard === 'question' ? questionBoard : workBoard;
        if (target) target.redo();
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      switch (e.key) {
        case 'ArrowLeft':
          e.preventDefault();
          goToQuestionIndex(state.qIndex - 1);
          break;
        case 'ArrowRight':
          e.preventDefault();
          goToQuestionIndex(state.qIndex + 1);
          break;
        case 'e':
        case 'E':
          e.preventDefault();
          setExplanationOpen(!state.explanationOpen);
          break;
        case 'a':
        case 'A':
          e.preventDefault();
          setAnswerPeek(!state.answerPeek);
          break;
        case 'p':
        case 'P':
          state.tool.tool = 'pen';
          updateToolUI();
          break;
        case 'h':
        case 'H':
          state.tool.tool = 'highlighter';
          updateToolUI();
          break;
        case 'x':
        case 'X':
          state.tool.tool = 'eraser';
          updateToolUI();
          break;
        case 'q':
        case 'Q':
          setQuestionDrawMode(!state.questionDrawMode);
          break;
        case 'Escape':
          closePopovers();
          closeRecordModal();
          if (state.explanationOpen) setExplanationOpen(false);
          break;
        default:
          break;
      }
    });
  }

  async function init() {
    Storage.onStorageWarning((msg) => showToast(msg, 4500));

    const prefs = Storage.getPrefs();
    applySplitRatio(state.mode === 'teach' ? prefs.splitTeach : prefs.splitStudy);
    applyBoardBg(prefs.boardBg || 'grid');
    applyZoom(prefs.zoom || 100);
    updateToolUI();

    initSplitter();
    initCanvases();
    bindEvents();

    try {
      state.manifest = await Loader.loadManifest();
      const exams = state.manifest.exams || [];
      if (exams.length === 0) {
        showToast('등록된 모의고사 회차가 없습니다.', 4000);
        return;
      }

      const selectEl = $('#examSelect');
      selectEl.innerHTML = '';
      exams.forEach((ex) => {
        const opt = document.createElement('option');
        opt.value = ex.id;
        opt.textContent = ex.title;
        selectEl.appendChild(opt);
      });

      const params = new URLSearchParams(global.location.search);
      const requestedExam = params.get('exam') || exams[0].id;
      const requestedQ = Number(params.get('q')) || 1;
      await selectExam(requestedExam, requestedQ);
    } catch (err) {
      showToast(err.message || '초기화 중 오류가 발생했습니다.', 5000);
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})(window);
