/**
 * review.js
 * 학생 복습 기능(OMR 선지 선택, 즉시 채점, 별표/오답 필터, 진행률 요약) 및
 * 해설 패널(정답 배지, 출제의도, 원본 해설 이미지, 메모)을 렌더링합니다.
 */
(function (global) {
  'use strict';

  const SYMBOLS = ['', '①', '②', '③', '④', '⑤'];

  function renderOmrBar(container, question, qState, callbacks) {
    if (!container) return;
    const buttons = container.querySelectorAll('.omr-choice-btn');
    buttons.forEach((btn) => {
      const val = Number(btn.dataset.choice);
      btn.classList.remove('selected', 'correct', 'wrong');
      if (qState.selected === val) {
        btn.classList.add('selected');
      }
      if (qState.checked) {
        if (val === question.answer) {
          btn.classList.add('correct');
        } else if (qState.selected === val && val !== question.answer) {
          btn.classList.add('wrong');
        }
      }
    });

    const feedbackEl = container.querySelector('#omrFeedback');
    const checkBtn = container.querySelector('#checkAnswerBtn');
    if (checkBtn) {
      checkBtn.disabled = !qState.selected;
      checkBtn.textContent = qState.checked ? '다시 풀기' : '채점하기';
    }
    if (feedbackEl) {
      feedbackEl.className = 'omr-feedback';
      if (!qState.checked) {
        feedbackEl.textContent = qState.selected
          ? `${SYMBOLS[qState.selected]} 선택됨 · 채점 버튼을 누르세요`
          : '선지를 선택해 직접 풀어보세요';
      } else if (qState.isCorrect) {
        feedbackEl.classList.add('is-correct');
        feedbackEl.textContent = `✓ 정답입니다! (${question.answerSymbol})`;
      } else {
        feedbackEl.classList.add('is-wrong');
        feedbackEl.textContent = `✕ 오답 · 내 답 ${SYMBOLS[qState.selected] || '-'} / 정답 ${question.answerSymbol}`;
      }
    }
  }

  function renderExplanation(drawerEl, question, qState, resolveAssetUrl) {
    if (!drawerEl || !question) return;

    const ansBadge = drawerEl.querySelector('#expAnswerBadge');
    const intentEl = drawerEl.querySelector('#expIntentText');
    const imgWrap = drawerEl.querySelector('#expImageWrap');
    const expImg = drawerEl.querySelector('#expImage');
    const fallbackEl = drawerEl.querySelector('#expTextFallback');
    const noteEl = drawerEl.querySelector('#questionNote');

    if (ansBadge) {
      ansBadge.textContent = `정답 ${question.answerSymbol || question.answer}`;
    }
    if (intentEl) {
      intentEl.textContent = question.intent || '출제의도 정보 없음';
    }

    if (expImg && question.explanationImage) {
      const src = resolveAssetUrl(question.explanationImage);
      expImg.src = src;
      expImg.alt = `${question.number}번 해설`;
      if (imgWrap) imgWrap.hidden = false;
      if (fallbackEl) fallbackEl.hidden = true;
    } else {
      if (imgWrap) imgWrap.hidden = true;
      if (fallbackEl) {
        fallbackEl.hidden = false;
        fallbackEl.textContent = question.explanationText || '해설이 등록되지 않았습니다.';
      }
    }

    if (noteEl && noteEl.value !== (qState.note || '')) {
      noteEl.value = qState.note || '';
    }
  }

  function renderQuestionGrid(gridEl, exam, currentQ, filterMode, appMode, storage, onSelect) {
    if (!gridEl || !exam) return;
    gridEl.innerHTML = '';

    let visibleCount = 0;
    exam.questions.forEach((q) => {
      const st = storage.getQuestionState(exam.id, q.number);
      const hasDraw = (st.boardStrokes && st.boardStrokes.length > 0) || (st.questionStrokes && st.questionStrokes.length > 0);

      if (filterMode === 'wrong' && !(st.checked && st.isCorrect === false)) return;
      if (filterMode === 'starred' && !st.starred) return;
      if (filterMode === 'unsolved' && st.checked) return;

      visibleCount++;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'q-grid-item';
      if (q.number === currentQ) btn.classList.add('is-current');
      if (st.starred) btn.classList.add('is-starred');
      if (hasDraw) btn.classList.add('has-drawing');

      if (appMode === 'study') {
        if (st.checked && st.isCorrect === true) btn.classList.add('is-correct');
        else if (st.checked && st.isCorrect === false) btn.classList.add('is-wrong');
        else if (st.selected) btn.classList.add('is-selected');
      }

      const numSpan = document.createElement('span');
      numSpan.className = 'q-grid-num';
      numSpan.textContent = String(q.number);
      btn.appendChild(numSpan);

      const badges = document.createElement('span');
      badges.className = 'q-grid-dots';
      if (st.starred) {
        const star = document.createElement('span');
        star.className = 'dot-star';
        star.textContent = '★';
        badges.appendChild(star);
      }
      if (hasDraw) {
        const pen = document.createElement('span');
        pen.className = 'dot-pen';
        pen.title = '필기 있음';
        badges.appendChild(pen);
      }
      btn.appendChild(badges);

      btn.addEventListener('click', () => onSelect(q.number));
      gridEl.appendChild(btn);
    });

    if (visibleCount === 0) {
      const empty = document.createElement('div');
      empty.className = 'q-grid-empty';
      empty.textContent = '해당 조건에 맞는 문항이 없습니다.';
      gridEl.appendChild(empty);
    }
  }

  global.ExamReview = {
    SYMBOLS,
    renderOmrBar,
    renderExplanation,
    renderQuestionGrid,
  };
})(window);
