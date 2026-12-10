/**
 * review.js
 * 학생 복습 기능(OMR 선지 선택, 즉시 채점, 별표/오답 필터, 진행률 요약) 및
 * 해설 패널(정답 배지, 출제의도, 원본 해설 이미지, 메모)을 렌더링합니다.
 */
(function (global) {
  'use strict';

  const SYMBOLS = ['', '①', '②', '③', '④', '⑤'];

  function renderChoiceHotspots(layerEl, question, qState, onSelectChoice) {
    if (!layerEl) return;
    layerEl.innerHTML = '';
    const hotspots = (question && Array.isArray(question.choiceHotspots)) ? question.choiceHotspots : [];
    if (hotspots.length === 0) return;

    hotspots.forEach((hp) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'choice-hotspot';
      btn.dataset.choice = String(hp.choice);
      btn.setAttribute('aria-label', `${hp.choice}번 선지 선택`);
      btn.style.left = `${(hp.x * 100).toFixed(2)}%`;
      btn.style.top = `${(hp.y * 100).toFixed(2)}%`;
      btn.style.width = `${(hp.w * 100).toFixed(2)}%`;
      btn.style.height = `${(hp.h * 100).toFixed(2)}%`;

      const isSelected = qState.selected === hp.choice;
      const isCorrectAns = hp.choice === question.answer;

      if (isSelected) btn.classList.add('is-selected');
      if (qState.checked) {
        if (isCorrectAns) btn.classList.add('is-correct');
        else if (isSelected && !isCorrectAns) btn.classList.add('is-wrong');
      }

      // Precision ring centered directly on the circled digit ①~⑤
      const mark = document.createElement('span');
      mark.className = 'choice-mark';
      const relCx = hp.w > 0 ? ((hp.cx - hp.x) / hp.w) * 100 : 12;
      const relCy = hp.h > 0 ? ((hp.cy - hp.y) / hp.h) * 100 : 50;
      mark.style.left = `${Math.max(4, Math.min(96, relCx)).toFixed(2)}%`;
      mark.style.top = `${Math.max(8, Math.min(92, relCy)).toFixed(2)}%`;
      btn.appendChild(mark);

      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (typeof onSelectChoice === 'function') {
          onSelectChoice(hp.choice);
        }
      });

      layerEl.appendChild(btn);
    });
  }

  function renderOmrBar(container, question, qState) {
    if (!container) return;
    const hasInline = Boolean(question && Array.isArray(question.choiceHotspots) && question.choiceHotspots.length === 5);
    container.classList.toggle('has-inline-choices', hasInline);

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
        if (qState.selected) {
          feedbackEl.textContent = `${SYMBOLS[qState.selected]} 선택됨 · 다른 선지를 누르면 바로 바뀝니다`;
        } else {
          feedbackEl.textContent = hasInline
            ? '문제의 ①~⑤ 보기를 직접 클릭해 답을 선택하세요'
            : '선지를 선택해 직접 풀어보세요';
        }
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
    renderChoiceHotspots,
    renderOmrBar,
    renderExplanation,
    renderQuestionGrid,
  };
})(window);
