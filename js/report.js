/**
 * report.js
 * 학생 복습용 '내 풀이 기록' 모달, 점수·오답 요약 계산,
 * A4 PDF 인쇄용 시트 렌더링 및 제출용 PNG 이미지 카드 생성을 담당합니다.
 */
(function (global) {
  'use strict';

  const SYMBOLS = ['', '①', '②', '③', '④', '⑤'];

  function computeExamReport(exam, storage) {
    const rows = [];
    let checked = 0;
    let correct = 0;
    let wrong = 0;
    let starred = 0;
    let earnedPoints = 0;
    let totalPoints = 0;

    exam.questions.forEach((q) => {
      const pts = typeof q.points === 'number' ? q.points : 2;
      totalPoints += pts;

      const st = storage.getQuestionState(exam.id, q.number);
      let status = 'unsolved';
      if (st.checked) {
        checked++;
        if (st.isCorrect === true) {
          correct++;
          earnedPoints += pts;
          status = 'correct';
        } else {
          wrong++;
          status = 'wrong';
        }
      }
      if (st.starred) starred++;

      rows.push({
        number: q.number,
        points: pts,
        selected: st.selected,
        selectedSymbol: st.selected ? SYMBOLS[st.selected] : '-',
        answerSymbol: q.answerSymbol || SYMBOLS[q.answer] || '-',
        status,
        starred: Boolean(st.starred),
        intent: q.intent || '',
        note: (st.note || '').trim(),
      });
    });

    const round1 = (n) => Math.round(n * 10) / 10;
    return {
      examId: exam.id,
      examTitle: exam.title,
      totalCount: exam.questions.length,
      checked,
      correct,
      wrong,
      unsolved: exam.questions.length - checked,
      starred,
      earnedPoints: round1(earnedPoints),
      totalPoints: round1(totalPoints),
      rows,
    };
  }

  function renderRecordModal(modalEl, exam, storage, studentName, onJumpToQuestion) {
    if (!modalEl || !exam) return null;
    const report = computeExamReport(exam, storage);

    const titleEl = modalEl.querySelector('#recordExamTitle');
    if (titleEl) titleEl.textContent = report.examTitle;

    const statScore = modalEl.querySelector('#statScore');
    const statChecked = modalEl.querySelector('#statChecked');
    const statCorrect = modalEl.querySelector('#statCorrect');
    const statWrong = modalEl.querySelector('#statWrong');

    if (statScore) statScore.textContent = `${report.earnedPoints} / ${report.totalPoints}점`;
    if (statChecked) statChecked.textContent = `${report.checked} / ${report.totalCount}`;
    if (statCorrect) statCorrect.textContent = `${report.correct}개`;
    if (statWrong) statWrong.textContent = `${report.wrong}개`;

    const nameInput = modalEl.querySelector('#studentNameInput');
    if (nameInput && nameInput.value !== (studentName || '')) {
      nameInput.value = studentName || '';
    }

    const tbody = modalEl.querySelector('#recordTableBody');
    if (tbody) {
      tbody.innerHTML = '';
      report.rows.forEach((row) => {
        const tr = document.createElement('tr');
        tr.className = `rec-row is-${row.status}`;
        tr.title = `${row.number}번 문항으로 이동`;

        const statusBadge =
          row.status === 'correct'
            ? '<span class="rec-badge is-correct">O 정답</span>'
            : row.status === 'wrong'
              ? '<span class="rec-badge is-wrong">X 오답</span>'
              : '<span class="rec-badge is-unsolved">미채점</span>';

        const detailText = row.note ? `${row.intent} · 메모: ${row.note}` : row.intent;

        tr.innerHTML = `
          <td class="col-num"><strong>${row.number}</strong>${row.starred ? ' <span class="rec-star">★</span>' : ''}</td>
          <td class="col-pts">${row.points}점</td>
          <td class="col-ans">${row.selectedSymbol}</td>
          <td class="col-ans">${row.status === 'unsolved' ? '-' : row.answerSymbol}</td>
          <td class="col-status">${statusBadge}</td>
          <td class="col-intent"></td>
        `;
        tr.querySelector('.col-intent').textContent = detailText;
        tr.addEventListener('click', () => {
          if (typeof onJumpToQuestion === 'function') {
            onJumpToQuestion(row.number);
          }
        });
        tbody.appendChild(tr);
      });
    }

    return report;
  }

  function buildPrintSheet(printRoot, report, studentName) {
    if (!printRoot || !report) return;
    const today = new Date().toLocaleDateString('ko-KR', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });

    const wrongRows = report.rows.filter((r) => r.status === 'wrong');
    const starredRows = report.rows.filter((r) => r.starred);

    const escapeHtml = (s) =>
      String(s || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');

    const tableRowsHtml = report.rows
      .map((r) => {
        const mark = r.status === 'correct' ? 'O' : r.status === 'wrong' ? 'X' : '-';
        const cls = r.status === 'wrong' ? 'print-wrong' : r.status === 'correct' ? 'print-correct' : '';
        return `
          <tr class="${cls}">
            <td>${r.number}${r.starred ? ' ★' : ''}</td>
            <td>${r.points}점</td>
            <td>${r.selectedSymbol}</td>
            <td>${r.status === 'unsolved' ? '-' : r.answerSymbol}</td>
            <td>${mark}</td>
            <td class="left">${escapeHtml(r.intent)}${r.note ? `<div class="print-note">메모: ${escapeHtml(r.note)}</div>` : ''}</td>
          </tr>
        `;
      })
      .join('');

    printRoot.innerHTML = `
      <div class="print-page">
        <div class="print-header">
          <div>
            <h1>${escapeHtml(report.examTitle)} — 풀이 결과표</h1>
            <p class="print-meta">작성일: ${escapeHtml(today)}${studentName ? ` · 학생: <strong>${escapeHtml(studentName)}</strong>` : ''}</p>
          </div>
          <div class="print-score-box">
            <div class="print-score-val">${report.earnedPoints} / ${report.totalPoints}점</div>
            <div class="print-score-sub">정답 ${report.correct} · 오답 ${report.wrong} · 미채점 ${report.unsolved}</div>
          </div>
        </div>

        ${
          wrongRows.length > 0
            ? `<div class="print-highlight"><strong>오답 문항 (${wrongRows.length}개):</strong> ${wrongRows.map((r) => `${r.number}번`).join(', ')}</div>`
            : ''
        }
        ${
          starredRows.length > 0
            ? `<div class="print-highlight"><strong>★ 다시 볼 문항 (${starredRows.length}개):</strong> ${starredRows.map((r) => `${r.number}번`).join(', ')}</div>`
            : ''
        }

        <table class="print-table">
          <thead>
            <tr>
              <th style="width:58px">번호</th>
              <th style="width:52px">배점</th>
              <th style="width:52px">내 답</th>
              <th style="width:52px">정답</th>
              <th style="width:46px">결과</th>
              <th class="left">출제의도 / 내 메모</th>
            </tr>
          </thead>
          <tbody>
            ${tableRowsHtml}
          </tbody>
        </table>
      </div>
    `;
  }

  function generateReportPngDataUrl(report, studentName) {
    const W = 1200;
    const wrongRows = report.rows.filter((r) => r.status === 'wrong');
    const starredRows = report.rows.filter((r) => r.starred);
    const noteRows = report.rows.filter((r) => r.note);

    const gridRows = Math.ceil(report.rows.length / 5);
    const headerH = 190;
    const summaryH = 110;
    const gridSectionH = 56 + gridRows * 68 + 24;
    const wrongSectionH = wrongRows.length > 0 ? 52 + wrongRows.length * 32 + 20 : 0;
    const noteSectionH = noteRows.length > 0 ? 52 + Math.min(noteRows.length, 8) * 32 + 20 : 0;
    const footerH = 60;
    const H = headerH + summaryH + gridSectionH + wrongSectionH + noteSectionH + footerH;

    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    const fontBase = '"Pretendard", "Malgun Gothic", "Apple SD Gothic Neo", sans-serif';

    // Background
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, W, H);

    // Top banner
    ctx.fillStyle = '#0d9488';
    ctx.fillRect(0, 0, W, headerH);

    ctx.fillStyle = '#ffffff';
    ctx.font = `700 20px ${fontBase}`;
    ctx.fillText('2026 방과후 통합과학 모의고사 · 풀이 결과 리포트', 56, 56);

    ctx.font = `800 34px ${fontBase}`;
    ctx.fillText(report.examTitle, 56, 108);

    const today = new Date().toLocaleDateString('ko-KR');
    const metaText = studentName ? `학생: ${studentName}   |   작성일: ${today}` : `작성일: ${today}`;
    ctx.fillStyle = '#ccfbf1';
    ctx.font = `600 20px ${fontBase}`;
    ctx.fillText(metaText, 56, 152);

    // 4 Stat cards
    const cards = [
      { label: '예상 점수', value: `${report.earnedPoints} / ${report.totalPoints}점`, color: '#0d9488' },
      { label: '채점 완료', value: `${report.checked} / ${report.totalCount}문항`, color: '#1e293b' },
      { label: '정답', value: `${report.correct}개`, color: '#16a34a' },
      { label: '오답 / 별표', value: `${report.wrong}개 / ★${starredRows.length}`, color: '#dc2626' },
    ];
    const cardW = (W - 112 - 48) / 4;
    let curY = headerH + 22;

    cards.forEach((c, i) => {
      const x = 56 + i * (cardW + 16);
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 2;
      roundRect(ctx, x, curY, cardW, 82, 12);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#64748b';
      ctx.font = `600 15px ${fontBase}`;
      ctx.fillText(c.label, x + 18, curY + 28);

      ctx.fillStyle = c.color;
      ctx.font = `800 24px ${fontBase}`;
      ctx.fillText(c.value, x + 18, curY + 64);
    });

    // 1~25 Answer Grid
    curY += summaryH;
    ctx.fillStyle = '#0f172a';
    ctx.font = `800 22px ${fontBase}`;
    ctx.fillText('문항별 채점표 (1 ~ 25번)', 56, curY + 26);

    const cellGap = 12;
    const cellW = (W - 112 - cellGap * 4) / 5;
    const cellH = 56;
    const gridTop = curY + 46;

    report.rows.forEach((row, idx) => {
      const col = idx % 5;
      const rIdx = Math.floor(idx / 5);
      const x = 56 + col * (cellW + cellGap);
      const y = gridTop + rIdx * (cellH + 12);

      let bg = '#ffffff';
      let border = '#cbd5e1';
      let statusCol = '#64748b';
      let statusTxt = '미채점';

      if (row.status === 'correct') {
        bg = '#dcfce7';
        border = '#86efac';
        statusCol = '#166534';
        statusTxt = `O  ${row.selectedSymbol}`;
      } else if (row.status === 'wrong') {
        bg = '#fee2e2';
        border = '#fca5a5';
        statusCol = '#991b1b';
        statusTxt = `X  ${row.selectedSymbol}→${row.answerSymbol}`;
      }

      ctx.fillStyle = bg;
      ctx.strokeStyle = border;
      ctx.lineWidth = 2;
      roundRect(ctx, x, y, cellW, cellH, 10);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#0f172a';
      ctx.font = `800 19px ${fontBase}`;
      ctx.fillText(`${row.number}번`, x + 14, y + 35);

      ctx.fillStyle = statusCol;
      ctx.font = `700 18px ${fontBase}`;
      ctx.fillText(statusTxt, x + 78, y + 35);

      if (row.starred) {
        ctx.fillStyle = '#f59e0b';
        ctx.font = `700 18px ${fontBase}`;
        ctx.fillText('★', x + cellW - 28, y + 35);
      }
    });

    curY = gridTop + gridRows * (cellH + 12) + 20;

    // Wrong question breakdown
    if (wrongRows.length > 0) {
      ctx.fillStyle = '#991b1b';
      ctx.font = `800 20px ${fontBase}`;
      ctx.fillText(`오답 핵심 개념 (${wrongRows.length}문항)`, 56, curY + 24);
      curY += 44;

      wrongRows.forEach((r) => {
        ctx.fillStyle = '#1e293b';
        ctx.font = `600 17px ${fontBase}`;
        const line = `• ${r.number}번 (${r.points}점)  내 답 ${r.selectedSymbol} / 정답 ${r.answerSymbol}  —  ${r.intent}`;
        ctx.fillText(truncateText(ctx, line, W - 112), 62, curY + 18);
        curY += 32;
      });
      curY += 16;
    }

    // Notes summary
    if (noteRows.length > 0) {
      ctx.fillStyle = '#0f766e';
      ctx.font = `800 20px ${fontBase}`;
      ctx.fillText('내 풀이 메모', 56, curY + 24);
      curY += 44;

      noteRows.slice(0, 8).forEach((r) => {
        ctx.fillStyle = '#334155';
        ctx.font = `600 16px ${fontBase}`;
        const line = `• ${r.number}번: ${r.note.replace(/\s+/g, ' ')}`;
        ctx.fillText(truncateText(ctx, line, W - 112), 62, curY + 18);
        curY += 32;
      });
    }

    // Footer
    ctx.fillStyle = '#94a3b8';
    ctx.font = `500 15px ${fontBase}`;
    ctx.fillText('통합과학 기출풀이 인터랙티브 학습지 · science-mock-2026', 56, H - 24);

    return canvas.toDataURL('image/png');
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function truncateText(ctx, text, maxW) {
    if (ctx.measureText(text).width <= maxW) return text;
    let t = text;
    while (t.length > 4 && ctx.measureText(t + '…').width > maxW) {
      t = t.slice(0, -1);
    }
    return t + '…';
  }

  global.ExamReport = {
    computeExamReport,
    renderRecordModal,
    buildPrintSheet,
    generateReportPngDataUrl,
  };
})(window);
