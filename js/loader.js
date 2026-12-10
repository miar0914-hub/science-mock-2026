/**
 * loader.js
 * HTTP(GitHub Pages / 로컬 서버)와 오프라인 직접 실행(file://) 모두에서
 * manifest 및 회차 데이터를 투명하게 로드합니다.
 */
(function (global) {
  'use strict';

  let cachedManifest = null;
  const cachedExams = new Map();

  function isFileProtocol() {
    return global.location && global.location.protocol === 'file:';
  }

  function loadScriptOnce(src) {
    return new Promise((resolve, reject) => {
      const existing = document.querySelector(`script[data-dynamic-src="${src}"]`);
      if (existing && existing.dataset.loaded === 'true') {
        resolve();
        return;
      }
      const script = document.createElement('script');
      script.src = src;
      script.dataset.dynamicSrc = src;
      script.onload = () => {
        script.dataset.loaded = 'true';
        resolve();
      };
      script.onerror = () => reject(new Error(`스크립트를 불러올 수 없습니다: ${src}`));
      document.head.appendChild(script);
    });
  }

  async function loadManifest() {
    if (cachedManifest) return cachedManifest;

    if (!isFileProtocol()) {
      try {
        const res = await fetch('data/manifest.json', { cache: 'no-cache' });
        if (res.ok) {
          cachedManifest = await res.json();
          return cachedManifest;
        }
      } catch (_err) {
        // Fallback to script tag below
      }
    }

    if (global.EXAM_MANIFEST) {
      cachedManifest = global.EXAM_MANIFEST;
      return cachedManifest;
    }

    await loadScriptOnce('data/manifest.js');
    if (!global.EXAM_MANIFEST) {
      throw new Error('회차 목록(manifest)을 불러오지 못했습니다.');
    }
    cachedManifest = global.EXAM_MANIFEST;
    return cachedManifest;
  }

  async function loadExam(examMeta) {
    if (!examMeta || !examMeta.id) {
      throw new Error('유효하지 않은 회차 정보입니다.');
    }
    if (cachedExams.has(examMeta.id)) {
      return cachedExams.get(examMeta.id);
    }

    if (!isFileProtocol() && examMeta.dataPath) {
      try {
        const res = await fetch(examMeta.dataPath, { cache: 'no-cache' });
        if (res.ok) {
          const data = await res.json();
          cachedExams.set(examMeta.id, data);
          return data;
        }
      } catch (_err) {
        // Fallback to script tag below
      }
    }

    if (global.EXAM_DATA && global.EXAM_DATA[examMeta.id]) {
      const data = global.EXAM_DATA[examMeta.id];
      cachedExams.set(examMeta.id, data);
      return data;
    }

    if (examMeta.scriptPath) {
      await loadScriptOnce(examMeta.scriptPath);
      if (global.EXAM_DATA && global.EXAM_DATA[examMeta.id]) {
        const data = global.EXAM_DATA[examMeta.id];
        cachedExams.set(examMeta.id, data);
        return data;
      }
    }

    throw new Error(`회차 데이터를 불러오지 못했습니다: ${examMeta.title || examMeta.id}`);
  }

  function resolveAssetUrl(relativePath) {
    if (!relativePath) return '';
    if (/^https?:\/\//i.test(relativePath)) return relativePath;
    const base = (cachedManifest && cachedManifest.assetBaseUrl) ? cachedManifest.assetBaseUrl.replace(/\/+$/, '') : '';
    if (!base) return relativePath;
    return `${base}/${relativePath.replace(/^\/+/, '')}`;
  }

  global.ExamLoader = {
    loadManifest,
    loadExam,
    resolveAssetUrl,
  };
})(window);
