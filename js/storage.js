/**
 * storage.js
 * 문항별 필기(벡터 스트로크), 학생 답안/채점, 별표, 메모, UI 설정을
 * localStorage에 저장하며 용량 초과/차단 시 메모리 모드로 안전하게 fallback합니다.
 */
(function (global) {
  'use strict';

  const STORAGE_KEY = 'naeseo_science_mock_v1';
  let memoryFallback = null;
  let storageHealthy = true;
  let warningCallback = null;

  function defaultData() {
    return {
      version: 1,
      prefs: {
        splitTeach: 45,
        splitStudy: 50,
        boardBg: 'grid',
        zoom: 100,
        studentName: '',
      },
      exams: {},
    };
  }

  function defaultQuestionState() {
    return {
      boardStrokes: [],
      questionStrokes: [],
      selected: null,
      checked: false,
      isCorrect: null,
      starred: false,
      note: '',
    };
  }

  function loadRoot() {
    if (memoryFallback) return memoryFallback;
    try {
      const raw = global.localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        memoryFallback = defaultData();
        return memoryFallback;
      }
      const parsed = JSON.parse(raw);
      memoryFallback = Object.assign(defaultData(), parsed);
      memoryFallback.prefs = Object.assign(defaultData().prefs, parsed.prefs || {});
      memoryFallback.exams = parsed.exams || {};
      return memoryFallback;
    } catch (_err) {
      storageHealthy = false;
      memoryFallback = defaultData();
      return memoryFallback;
    }
  }

  function persistRoot() {
    if (!memoryFallback) return;
    try {
      global.localStorage.setItem(STORAGE_KEY, JSON.stringify(memoryFallback));
      storageHealthy = true;
    } catch (_err) {
      if (storageHealthy) {
        storageHealthy = false;
        if (typeof warningCallback === 'function') {
          warningCallback('브라우저 저장 공간이 제한되어 현재 세션 메모리에만 임시 저장됩니다. 상단 설정에서 JSON 백업을 권장합니다.');
        }
      }
    }
  }

  function onStorageWarning(cb) {
    warningCallback = cb;
  }

  function getPrefs() {
    return loadRoot().prefs;
  }

  function savePrefs(partial) {
    const root = loadRoot();
    Object.assign(root.prefs, partial);
    persistRoot();
  }

  function getExamMap(examId) {
    const root = loadRoot();
    if (!root.exams[examId]) root.exams[examId] = {};
    return root.exams[examId];
  }

  function getQuestionState(examId, qNum) {
    const map = getExamMap(examId);
    const key = String(qNum);
    if (!map[key]) {
      map[key] = defaultQuestionState();
    }
    return Object.assign(defaultQuestionState(), map[key]);
  }

  function saveQuestionState(examId, qNum, patch) {
    const map = getExamMap(examId);
    const key = String(qNum);
    const current = Object.assign(defaultQuestionState(), map[key] || {});
    map[key] = Object.assign(current, patch);
    persistRoot();
    return map[key];
  }

  function getExamSummary(examId, totalCount) {
    const map = getExamMap(examId);
    let answered = 0;
    let checked = 0;
    let correct = 0;
    let wrong = 0;
    let starred = 0;
    let hasDrawing = 0;

    for (let i = 1; i <= totalCount; i++) {
      const st = map[String(i)];
      if (!st) continue;
      if (st.selected) answered++;
      if (st.checked) {
        checked++;
        if (st.isCorrect === true) correct++;
        else if (st.isCorrect === false) wrong++;
      }
      if (st.starred) starred++;
      if ((st.boardStrokes && st.boardStrokes.length > 0) || (st.questionStrokes && st.questionStrokes.length > 0)) {
        hasDrawing++;
      }
    }
    return { answered, checked, correct, wrong, starred, hasDrawing, total: totalCount };
  }

  function resetExam(examId) {
    const root = loadRoot();
    root.exams[examId] = {};
    persistRoot();
  }

  function exportAll() {
    const root = loadRoot();
    return JSON.stringify(root, null, 2);
  }

  function importAll(jsonText) {
    const parsed = JSON.parse(jsonText);
    if (!parsed || typeof parsed !== 'object' || typeof parsed.exams !== 'object') {
      throw new Error('올바른 백업 파일 형식이 아닙니다.');
    }
    memoryFallback = Object.assign(defaultData(), parsed);
    memoryFallback.prefs = Object.assign(defaultData().prefs, parsed.prefs || {});
    persistRoot();
    return memoryFallback;
  }

  global.ExamStorage = {
    onStorageWarning,
    getPrefs,
    savePrefs,
    getQuestionState,
    saveQuestionState,
    getExamSummary,
    resetExam,
    exportAll,
    importAll,
  };
})(window);
