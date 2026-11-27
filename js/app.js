(function () {
  'use strict';

  const KEY = 'umarBayan.v1';
  const AUDIO_PATH = 'audio/umar-bayan.mp3';
  const CACHE = 'umar-bayan-audio';
  const SPEEDS = [0.75, 1, 1.25, 1.5];

  const ICON_PLAY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>';
  const ICON_PAUSE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 5h4v14H6zm8 0h4v14h-4z"/></svg>';
  const ICON_PREV = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6h2v12H6zm12 0v12l-8.5-6z"/></svg>';
  const ICON_NEXT = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M16 6h2v12h-2zM6 6l8.5 6L6 18z"/></svg>';

  const $ = (id) => document.getElementById(id);
  const audio = $('audio');
  const audioUrl = new URL(AUDIO_PATH, location.href).href;

  let chapters = [];
  let lines = [];
  let chStarts = [];
  let lineStarts = [];
  let tlItems = [];

  let state = { t: 0, speed: 1, scores: {} };
  let metaLoaded = false;
  let curCh = 0;
  let curLine = -1;
  let wordEls = [];
  let wordState = null;
  let fullEls = [];
  let fullBuilt = false;
  let lastMarked = -1;
  let dragging = false;
  let sleepEnd = 0;
  let raf = 0;

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = text;
    return n;
  }

  function fmt(sec) {
    let s = isFinite(sec) && sec > 0 ? Math.floor(sec) : 0;
    const m = Math.floor(s / 60);
    const r = s % 60;
    return m + ':' + (r < 10 ? '0' : '') + r;
  }

  // last index whose value is <= t, or -1
  function upperBound(arr, t) {
    let lo = 0, hi = arr.length - 1, ans = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (arr[mid] <= t) { ans = mid; lo = mid + 1; } else { hi = mid - 1; }
    }
    return ans;
  }

  function chapterAt(t) {
    const i = upperBound(chStarts, t);
    return i < 0 ? 0 : i;
  }

  function lineAt(t) {
    const i = upperBound(lineStarts, t);
    return i < 0 ? 0 : i;
  }

  function shuffle(a) {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = a[i]; a[i] = a[j]; a[j] = tmp;
    }
    return a;
  }

  /* ---------- saved progress ---------- */

  function loadState() {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return;
      const s = JSON.parse(raw);
      if (!s || typeof s !== 'object') return;
      if (typeof s.t === 'number' && s.t >= 0) state.t = s.t;
      if (SPEEDS.indexOf(s.speed) >= 0) state.speed = s.speed;
      if (s.scores && typeof s.scores === 'object') state.scores = s.scores;
    } catch (e) { /* ignore broken saved data */ }
  }

  function saveState() {
    if (metaLoaded) state.t = Math.round(audio.currentTime * 10) / 10;
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* storage full or blocked */ }
  }

  /* ---------- timeline and chapter state ---------- */

  function buildTimeline() {
    const tl = $('timeline');
    tl.textContent = '';
    tlItems = [];
    chapters.forEach((ch, i) => {
      const li = el('li');
      const btn = el('button', 'ch');
      btn.type = 'button';
      const meta = el('span', 'meta');
      meta.appendChild(el('span', 't', ch.title));
      meta.appendChild(el('span', 's', ch.sub));
      meta.appendChild(el('span', 'x', fmt(ch.start) + ' - ' + fmt(ch.end)));
      const qLabel = el('span', 'q', '');
      meta.appendChild(qLabel);
      btn.appendChild(el('span', 'dot', String(i + 1)));
      btn.appendChild(meta);
      btn.addEventListener('click', () => jumpTo(i, true));
      li.appendChild(btn);
      const notes = el('ul', 'notes');
      notes.hidden = true;
      (ch.notes || []).forEach((n) => notes.appendChild(el('li', null, n)));
      li.appendChild(notes);
      tl.appendChild(li);
      tlItems.push({ li, btn, q: qLabel, notes });
    });
    renderTimeline();
  }

  function renderTimeline() {
    let done = 0;
    chapters.forEach((ch, i) => {
      const it = tlItems[i];
      if (!it) return;
      const sc = state.scores[ch.key];
      if (sc) done++;
      it.li.classList.toggle('done', !!sc);
      it.li.classList.toggle('now', i === curCh);
      it.btn.setAttribute('aria-current', i === curCh ? 'step' : 'false');
      it.q.textContent = sc ? 'Quiz: ' + sc.s + ' / ' + sc.t + ' sahi' : 'Quiz abhi baaqi hai';
      it.notes.hidden = i !== curCh;
    });
    $('progressTxt').textContent = done + ' / ' + chapters.length + ' bab';
    $('progressBar').style.width = (chapters.length ? (done / chapters.length) * 100 : 0) + '%';
  }

  function setCurCh(i) {
    const ch = chapters[i];
    if (!ch) return;
    curCh = i;
    $('nowNum').textContent = String(i + 1);
    $('nowName').textContent = ch.title;
    $('hint').textContent = ch.sub;
    $('dockTitle').textContent = ch.title;
    renderTimeline();
    updateMediaSession();
  }

  /* ---------- live Urdu line and word highlight ---------- */

  function renderLive(i) {
    curLine = i;
    const box = $('liveLine');
    box.textContent = '';
    wordEls = [];
    wordState = null;
    const L = lines[i];
    if (!L) return;
    const words = L[4] || [];
    if (!words.length) {
      box.textContent = L[3];
      return;
    }
    words.forEach((w, k) => {
      const s = el('span', null, w[0]);
      box.appendChild(s);
      wordEls.push(s);
      if (k < words.length - 1) box.appendChild(document.createTextNode(' '));
    });
  }

  function highlight(t) {
    if (curLine < 0 || !wordEls.length) return;
    const words = lines[curLine][4] || [];
    let j = -1;
    for (let k = 0; k < words.length; k++) {
      if (t >= words[k][1]) j = k; else break;
    }
    const on = j >= 0 && t < words[j][2] ? j : -1;
    const dn = on >= 0 ? on - 1 : j;
    if (wordState && wordState[0] === on && wordState[1] === dn) return;
    wordState = [on, dn];
    for (let m = 0; m < wordEls.length; m++) {
      const c = m <= dn ? 'done' : (m === on ? 'on' : '');
      if (wordEls[m].className !== c) wordEls[m].className = c;
    }
  }

  function syncLine(t, scroll) {
    if (!lines.length) return;
    const li = lineAt(t);
    if (li !== curLine) {
      renderLive(li);
      markFull(scroll);
    }
  }

  /* ---------- full text panel ---------- */

  function buildFull() {
    const box = $('fullText');
    box.textContent = '';
    fullEls = [];
    lastMarked = -1;
    let lastCh = -1;
    lines.forEach((L, i) => {
      if (L[2] !== lastCh) {
        lastCh = L[2];
        const c = chapters[lastCh];
        if (c) box.appendChild(el('p', 'bh', c.title + ' - ' + c.sub));
      }
      const p = el('p', null, L[3]);
      p.addEventListener('click', () => seekLine(i));
      box.appendChild(p);
      fullEls[i] = p;
    });
    fullBuilt = true;
  }

  function markFull(scroll) {
    if (!fullBuilt) return;
    const prev = fullEls[lastMarked];
    if (prev) prev.classList.remove('cur');
    const p = fullEls[curLine];
    if (p) {
      p.classList.add('cur');
      const box = $('fullText');
      if (scroll && !box.hidden) box.scrollTop = p.offsetTop - box.clientHeight / 3;
    }
    lastMarked = curLine;
  }

  function seekLine(i) {
    if (!lines[i]) return;
    audio.currentTime = lines[i][0];
    playAudio();
  }

  $('toggleText').addEventListener('click', function () {
    const box = $('fullText');
    const opening = box.hidden;
    if (opening && !fullBuilt) buildFull();
    box.hidden = !opening;
    this.setAttribute('aria-expanded', String(opening));
    this.textContent = opening ? 'Poora text chhupayein' : 'Poora bab ka text dikhayein';
    if (opening) markFull(true);
  });

  /* ---------- playback ---------- */

  function setPlayIcons(playing) {
    const h = playing ? ICON_PAUSE : ICON_PLAY;
    $('play').innerHTML = h;
    $('dockPlay').innerHTML = h;
  }

  function playAudio() {
    const p = audio.play();
    if (p && typeof p.catch === 'function') {
      p.catch(() => { $('hint').textContent = 'Play dobara dabayein.'; });
    }
  }

  function togglePlay() {
    if (audio.paused) playAudio(); else audio.pause();
  }

  function jumpTo(i, andPlay) {
    if (i < 0 || i >= chapters.length) return;
    audio.currentTime = chapters[i].start;
    setCurCh(i);
    if (andPlay !== false) playAudio();
  }

  function prevBab() {
    const ch = chapters[curCh];
    if (ch && audio.currentTime - ch.start > 3) jumpTo(curCh);
    else jumpTo(curCh - 1);
  }

  function updateTimes(t) {
    if (!dragging) {
      $('seek').value = t;
      $('tCur').textContent = fmt(t);
    }
    $('tTot').textContent = fmt(audio.duration);
    const ch = chapters[curCh];
    if (ch && ch.end > ch.start) {
      const f = Math.min(1, Math.max(0, (t - ch.start) / (ch.end - ch.start)));
      $('dockBar').style.transform = 'scaleX(' + f.toFixed(4) + ')';
    }
  }

  function onTime() {
    if (!chapters.length) return;
    const t = audio.currentTime;
    const ci = chapterAt(t);
    if (ci > curCh) {
      // natural move into the next chapter: the one just finished gets its quiz
      const finished = ci - 1;
      setCurCh(ci);
      if (!audio.paused) {
        openQuiz(finished, true);
        return;
      }
    }
    syncLine(t, !audio.paused);
    highlight(t);
    updateTimes(t);
  }

  function loop() {
    raf = 0;
    if (audio.paused) return;
    const t = audio.currentTime;
    syncLine(t, true);
    highlight(t);
    raf = requestAnimationFrame(loop);
  }

  function startLoop() {
    if (!raf) raf = requestAnimationFrame(loop);
  }

  audio.addEventListener('play', () => { setPlayIcons(true); startLoop(); });
  audio.addEventListener('pause', () => { setPlayIcons(false); saveState(); });
  audio.addEventListener('ended', () => {
    setPlayIcons(false);
    saveState();
    if (chapters.length && curCh === chapters.length - 1) openQuiz(curCh, false);
  });
  audio.addEventListener('timeupdate', onTime);
  audio.addEventListener('seeking', () => {
    if (chapters.length) setCurCh(chapterAt(audio.currentTime));
  });
  audio.addEventListener('seeked', onTime);
  audio.addEventListener('ratechange', () => { audio.playbackRate = state.speed; });

  function onMeta() {
    metaLoaded = true;
    if (isFinite(audio.duration)) {
      $('seek').max = audio.duration;
      $('tTot').textContent = fmt(audio.duration);
    }
    audio.playbackRate = state.speed;
    if (state.t > 5 && isFinite(audio.duration) && state.t < audio.duration - 2) {
      audio.currentTime = state.t;
    }
    onTime();
  }
  audio.addEventListener('loadedmetadata', onMeta);

  $('play').addEventListener('click', togglePlay);
  $('dockPlay').addEventListener('click', togglePlay);
  $('back15').addEventListener('click', () => {
    audio.currentTime = Math.max(0, audio.currentTime - 15);
  });
  $('fwd15').addEventListener('click', () => {
    const d = isFinite(audio.duration) ? audio.duration : Infinity;
    audio.currentTime = Math.min(d, audio.currentTime + 15);
  });
  $('prevBab').addEventListener('click', prevBab);
  $('nextBab').addEventListener('click', () => jumpTo(curCh + 1, true));

  const seek = $('seek');
  seek.addEventListener('input', () => {
    dragging = true;
    $('tCur').textContent = fmt(Number(seek.value));
  });
  seek.addEventListener('change', () => {
    audio.currentTime = Number(seek.value);
    dragging = false;
    onTime();
  });

  $('speed').addEventListener('change', function () {
    const v = parseFloat(this.value);
    state.speed = SPEEDS.indexOf(v) >= 0 ? v : 1;
    audio.playbackRate = state.speed;
    saveState();
  });

  /* ---------- sleep timer ---------- */

  $('sleep').addEventListener('change', function () {
    const m = parseInt(this.value, 10) || 0;
    sleepEnd = m ? Date.now() + m * 60000 : 0;
    $('sleepMsg').textContent = m ? m + ' min ka timer laga hai. Uske baad audio ruk jayega.' : '';
  });

  setInterval(() => {
    if (!sleepEnd) return;
    const left = sleepEnd - Date.now();
    if (left <= 0) {
      sleepEnd = 0;
      audio.pause();
      $('sleep').value = '0';
      $('sleepMsg').textContent = 'Neend ka timer khatam hua, audio ruk gaya.';
      return;
    }
    $('sleepMsg').textContent = 'Baaqi: ' + Math.ceil(left / 60000) + ' min';
  }, 1000);

  /* ---------- quiz ---------- */

  function openQuiz(i, resume) {
    const ch = chapters[i];
    if (!ch || !ch.quiz || !ch.quiz.length) return;
    if (!audio.paused) audio.pause();
    const dlg = $('quiz');
    $('quizTitle').textContent = ch.title + ' ka chhota quiz';
    const body = $('quizBody');
    body.textContent = '';
    const total = ch.quiz.length;
    let answered = 0;
    let right = 0;

    ch.quiz.forEach((item, qi) => {
      const box = el('div', 'q-box');
      box.appendChild(el('p', 'q-text', (qi + 1) + '. ' + item.q));
      const ul = el('ul', 'q-opts');
      const fb = el('p', 'q-fb');
      const btns = [];
      let locked = false;
      shuffle(item.o.map((_, k) => k)).forEach((k) => {
        const li = el('li');
        const b = el('button', 'q-opt', item.o[k]);
        b.type = 'button';
        btns.push({ k, b });
        b.addEventListener('click', () => {
          if (locked) return;
          locked = true;
          answered++;
          const ok = k === item.a;
          if (ok) right++;
          b.classList.add(ok ? 'right' : 'wrong');
          if (!ok) btns.forEach((x) => { if (x.k === item.a) x.b.classList.add('right'); });
          fb.textContent = ok ? 'Sahi jawab!' : 'Ghalat. Sahi jawab: ' + item.o[item.a];
          fb.className = 'q-fb ' + (ok ? 'ok' : 'bad');
          if (answered === total) finishQuiz(i, right, total, body, resume);
        });
        li.appendChild(b);
        ul.appendChild(li);
      });
      box.appendChild(ul);
      box.appendChild(fb);
      body.appendChild(box);
    });

    if (typeof dlg.showModal === 'function') {
      if (!dlg.open) dlg.showModal();
    } else {
      dlg.setAttribute('open', '');
    }
  }

  function finishQuiz(i, right, total, body, resume) {
    const key = chapters[i].key;
    const prev = state.scores[key];
    if (!prev || right > prev.s) state.scores[key] = { s: right, t: total };
    saveState();
    renderTimeline();

    body.appendChild(el('p', 'q-text', 'Aap ne ' + total + ' mein se ' + right + ' sahi jawab diye.'));
    const acts = el('div', 'q-actions');
    if (resume) {
      const go = el('button', 'btn', 'Aage sunein');
      go.type = 'button';
      go.addEventListener('click', () => { $('quiz').close(); playAudio(); });
      acts.appendChild(go);
    }
    const close = el('button', 'btn ghost', 'Band karein');
    close.type = 'button';
    close.addEventListener('click', () => $('quiz').close());
    acts.appendChild(close);
    body.appendChild(acts);
  }

  $('quizBtn').addEventListener('click', () => openQuiz(curCh, false));

  /* ---------- offline audio copy ---------- */

  function checkOffline() {
    if (!('caches' in window)) {
      $('offlineBtn').disabled = true;
      $('offlineMsg').textContent = 'Is browser mein offline save ki sahulat nahi hai.';
      return;
    }
    caches.open(CACHE)
      .then((c) => c.match(audioUrl))
      .then((hit) => {
        if (hit) {
          $('offlineMsg').textContent = 'Offline mein save ho chuka hai.';
          $('offlineBtn').textContent = 'Offline save ho chuka hai (dobara save karein)';
        }
      })
      .catch(() => {});
  }

  $('offlineBtn').addEventListener('click', function () {
    const btn = this;
    if (!('caches' in window)) return;
    btn.disabled = true;
    $('offlineMsg').textContent = 'Save ho raha hai... internet chalu rakhein.';
    fetch(audioUrl, { cache: 'no-store' })
      .then((res) => {
        if (!res.ok) throw new Error('download');
        return res.blob();
      })
      .then((blob) => caches.open(CACHE).then((c) => c.put(audioUrl, new Response(blob, {
        headers: { 'Content-Type': 'audio/mpeg' }
      }))))
      .then(() => {
        $('offlineMsg').textContent = 'Save ho gaya. Ab internet ke baghair bhi sun sakte hain.';
        btn.textContent = 'Offline save ho chuka hai (dobara save karein)';
      })
      .catch(() => {
        $('offlineMsg').textContent = 'Save nahi ho saka. Internet check karke dobara koshish karein.';
      })
      .then(() => { btn.disabled = false; });
  });

  /* ---------- lock screen controls ---------- */

  function updateMediaSession() {
    if (!('mediaSession' in navigator) || typeof MediaMetadata === 'undefined') return;
    const ch = chapters[curCh];
    if (!ch) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: ch.title,
        artist: 'Hazrat Umar (RA) ka bayan',
        album: ch.sub,
        artwork: [{ src: 'icon.svg', sizes: '512x512', type: 'image/svg+xml' }]
      });
    } catch (e) { /* optional */ }
  }

  function setupMediaSession() {
    if (!('mediaSession' in navigator)) return;
    const handlers = {
      play: playAudio,
      pause: () => audio.pause(),
      seekbackward: (d) => { audio.currentTime = Math.max(0, audio.currentTime - ((d && d.seekOffset) || 15)); },
      seekforward: (d) => {
        const dur = isFinite(audio.duration) ? audio.duration : Infinity;
        audio.currentTime = Math.min(dur, audio.currentTime + ((d && d.seekOffset) || 15));
      },
      previoustrack: prevBab,
      nexttrack: () => jumpTo(curCh + 1, true)
    };
    Object.keys(handlers).forEach((k) => {
      try { navigator.mediaSession.setActionHandler(k, handlers[k]); } catch (e) { /* not supported */ }
    });
  }

  /* ---------- progress save triggers ---------- */

  setInterval(() => { if (!audio.paused) saveState(); }, 3000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') saveState();
  });
  window.addEventListener('pagehide', saveState);

  /* ---------- start ---------- */

  loadState();
  setPlayIcons(false);
  $('prevBab').innerHTML = ICON_PREV;
  $('nextBab').innerHTML = ICON_NEXT;
  $('speed').value = String(state.speed);
  audio.playbackRate = state.speed;
  setupMediaSession();
  checkOffline();

  Promise.all([
    fetch('data/chapters.json', { cache: 'no-cache' }).then((r) => { if (!r.ok) throw new Error('chapters'); return r.json(); }),
    fetch('data/lines.json', { cache: 'no-cache' }).then((r) => { if (!r.ok) throw new Error('lines'); return r.json(); })
  ]).then((res) => {
    chapters = res[0].chapters || [];
    lines = res[1] || [];
    chStarts = chapters.map((c) => c.start);
    lineStarts = lines.map((L) => L[0]);
    buildTimeline();
    setCurCh(chapterAt(audio.currentTime));
    onTime();
  }).catch(() => {
    $('hint').textContent = 'Bab ki maloomat load nahi ho saki. Internet check karke page dobara kholein.';
  });

  if (audio.readyState >= 1) onMeta();

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('sw.js').catch(() => {});
    });
  }
})();
