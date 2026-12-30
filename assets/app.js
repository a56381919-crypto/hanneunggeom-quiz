/* 한능검퀴즈 — 앱 로직 (정적 PWA, localStorage 다중 프로필) */
(function () {
  'use strict';

  var ERAS = window.ERAS || [];
  var LECTURES = window.LECTURES || [];
  var BASIC = window.QUESTIONS_BASIC || [];
  var ADVANCED = window.QUESTIONS_ADVANCED || [];
  var TIMELINE = window.TIMELINE || [];
  var COMPARISONS = window.COMPARISONS || [];

  var LEC = {}, ERA = {}, QB = {}, QA = {};
  LECTURES.forEach(function (l) { LEC[l.id] = l; });
  ERAS.forEach(function (e) { ERA[e.id] = e; });
  BASIC.forEach(function (q) { QB[q.id] = q; });
  ADVANCED.forEach(function (q) { QA[q.id] = q; });

  function qById(id) { return QB[id] || QA[id]; }
  function qMode(id) { return QB[id] ? 'basic' : 'advanced'; }
  function pool(mode) { return mode === 'basic' ? BASIC : ADVANCED; }
  function eraOf(q) { return LEC[q.lecture].era; }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function dateStr(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function todayStr() { return dateStr(new Date()); }
  function yesterdayStr() { var d = new Date(); d.setDate(d.getDate() - 1); return dateStr(d); }
  function fmtDateTime(ts) {
    var d = new Date(ts);
    return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }
  function shuffle(arr) {
    for (var i = arr.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    return arr;
  }

  /* ---------- 저장소 ---------- */
  var K_PROFILES = 'hng.profiles';
  var K_CURRENT = 'hng.current';
  var K_STATE = 'hng.state.';

  function defaultState() {
    return {
      mode: 'basic', stats: {}, wrong: {}, lectures: {}, exams: [],
      streak: { last: null, count: 0 }, lastLecture: null
    };
  }
  function loadProfiles() {
    var arr = null;
    try { arr = JSON.parse(localStorage.getItem(K_PROFILES) || 'null'); } catch (e) { arr = null; }
    if (!Array.isArray(arr) || !arr.length) {
      arr = [{ id: 'p1', name: '기본 사용자' }];
      try { localStorage.setItem(K_PROFILES, JSON.stringify(arr)); localStorage.setItem(K_CURRENT, 'p1'); } catch (e) {}
    }
    return arr;
  }
  function loadState(pid) {
    var st = null;
    try { st = JSON.parse(localStorage.getItem(K_STATE + pid) || 'null'); } catch (e) { st = null; }
    var fresh = defaultState();
    if (!st || typeof st !== 'object') return fresh;
    // 누락/손상 필드 보정
    if (st.mode !== 'basic' && st.mode !== 'advanced') st.mode = 'basic';
    ['stats', 'wrong', 'lectures'].forEach(function (k) {
      if (!st[k] || typeof st[k] !== 'object' || Array.isArray(st[k])) st[k] = {};
    });
    if (!Array.isArray(st.exams)) st.exams = [];
    if (!st.streak || typeof st.streak !== 'object') st.streak = { last: null, count: 0 };
    if (typeof st.lastLecture !== 'number') st.lastLecture = null;
    return st;
  }
  function saveProfiles() { try { localStorage.setItem(K_PROFILES, JSON.stringify(S.profiles)); } catch (e) {} }
  function saveState() { try { localStorage.setItem(K_STATE + S.curId, JSON.stringify(S.st)); } catch (e) {} }

  var S = {
    profiles: [], curId: null, st: defaultState(),
    view: 'home',
    ui: {
      lecEra: 'all', lecSearch: '', lecTab: 'summary', lectureId: null,
      tlEra: 'all', tlSearch: '', cmpEra: 'all', cmpSearch: '', cmpTab: 'timeline',
      recMode: 'all', recEra: 'all',
      examSetup: { mode: 'basic', count: 10, timer: true },
      exam: null, examResult: null, run: null, modal: null
    }
  };

  /* ---------- 학습 기록 ---------- */
  function touchStreak() {
    var st = S.st.streak || (S.st.streak = { last: null, count: 0 });
    var today = todayStr();
    if (st.last === today) return;
    if (st.last === yesterdayStr()) st.count = (st.count || 0) + 1;
    else st.count = 1;
    st.last = today;
  }
  function currentStreak() {
    var st = S.st.streak;
    if (!st || !st.last) return 0;
    if (st.last === todayStr() || st.last === yesterdayStr()) return st.count || 0;
    return 0;
  }
  function recordAnswer(q, chosen, opts) {
    opts = opts || {};
    var rec = S.st.stats[q.id] || (S.st.stats[q.id] = { tries: 0, correct: 0 });
    var ok = chosen === q.answer;
    rec.tries++; if (ok) rec.correct++;
    if (!ok) {
      var w = S.st.wrong[q.id] || (S.st.wrong[q.id] = { count: 0, at: 0 });
      w.count++; w.at = Date.now();
    }
    touchStreak();
    if (!opts.noSave) saveState();
    return ok;
  }
  function modeStats(mode) {
    var qs = pool(mode), answered = 0, tries = 0, correct = 0, lecSet = {};
    qs.forEach(function (q) {
      var r = S.st.stats[q.id];
      if (r && r.tries > 0) { answered++; tries += r.tries; correct += r.correct; lecSet[q.lecture] = 1; }
    });
    return {
      answered: answered, total: qs.length, tries: tries, correct: correct,
      rate: tries ? Math.round(correct / tries * 100) : 0,
      lecturesDone: Object.keys(lecSet).length
    };
  }
  function lectureStats(lecId, mode) {
    var qs = pool(mode).filter(function (q) { return q.lecture === lecId; });
    var attempted = 0, tries = 0, correct = 0;
    qs.forEach(function (q) {
      var r = S.st.stats[q.id];
      if (r && r.tries > 0) { attempted++; tries += r.tries; correct += r.correct; }
    });
    return {
      total: qs.length, attempted: attempted,
      done: qs.length > 0 && attempted === qs.length,
      rate: tries ? Math.round(correct / tries * 100) : null
    };
  }
  function wrongList(mode) {
    var out = [];
    Object.keys(S.st.wrong).forEach(function (qid) {
      var q = qById(qid); if (!q) return;
      if (mode && qMode(qid) !== mode) return;
      var w = S.st.wrong[qid] || {};
      out.push({ qid: qid, q: q, mode: qMode(qid), count: w.count || 1, at: w.at || 0 });
    });
    out.sort(function (a, b) { return b.at - a.at; });
    return out;
  }

  /* ---------- 모의고사 ---------- */
  function gradeFor(mode, score) {
    if (mode === 'basic') {
      if (score >= 80) return { grade: '4급', msg: '기본 개념이 탄탄해요. 심화에도 도전해 볼 만해요!', pass: true };
      if (score >= 70) return { grade: '5급', msg: '좋아요. 틀린 강좌만 다시 보면 4급도 금방이에요.', pass: true };
      if (score >= 60) return { grade: '6급', msg: '합격선이에요. 핵심 정리로 빈틈을 채워 봐요.', pass: true };
      return { grade: '재도전', msg: '괜찮아요. 해설을 읽고 오답노트로 다시 쌓아 가요.', pass: false };
    }
    if (score >= 80) return { grade: '1급', msg: '최고 등급이에요. 심화 개념까지 흔들림이 없어요!', pass: true };
    if (score >= 70) return { grade: '2급', msg: '훌륭해요. 헷갈리는 비교 카드로 마무리해 봐요.', pass: true };
    if (score >= 60) return { grade: '3급', msg: '합격선이에요. 사료 문제를 더 연습해 봐요.', pass: true };
    return { grade: '재도전', msg: '어려운 문제였어요. 해설을 꼼꼼히 읽고 다시 도전해요.', pass: false };
  }
  function examLimitMin(mode, count) {
    if (count === 50) return mode === 'basic' ? 70 : 80;
    if (count === 25) return mode === 'basic' ? 35 : 40;
    return mode === 'basic' ? 14 : 16;
  }
  function sampleExam(mode, count) {
    var all = pool(mode);
    var groups = ERAS.map(function (e) {
      return shuffle(all.filter(function (q) { return LEC[q.lecture].era === e.id; }));
    });
    var out = [], guard = 0, gi = 0;
    while (out.length < count && guard < 10000) {
      var g = groups[gi % groups.length]; gi++;
      if (g.length) out.push(g.pop());
      guard++;
      var remain = groups.some(function (x) { return x.length; });
      if (!remain) break;
    }
    return shuffle(out).slice(0, count);
  }

  /* ---------- 아이콘·탭 ---------- */
  var TABS = [
    { id: 'home', label: '홈', icon: '<svg viewBox="0 0 24 24"><path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 10v9.5h13V10"/><path d="M10 19.5v-5h4v5"/></svg>' },
    { id: 'lectures', label: '강좌', icon: '<svg viewBox="0 0 24 24"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5z"/><path d="M4 20.5A2.5 2.5 0 0 0 6.5 23H20v-5"/><path d="M8 8h8M8 12h5"/></svg>' },
    { id: 'exam', label: '모의고사', icon: '<svg viewBox="0 0 24 24"><rect x="4" y="3" width="16" height="18" rx="2.5"/><path d="M8 8h8M8 12h8M8 16h4"/></svg>' },
    { id: 'compare', label: '연표·비교', icon: '<svg viewBox="0 0 24 24"><path d="M4 6h16M4 12h16M4 18h16"/><circle cx="8" cy="6" r="1.7" fill="currentColor" stroke="none"/><circle cx="15" cy="12" r="1.7" fill="currentColor" stroke="none"/><circle cx="10" cy="18" r="1.7" fill="currentColor" stroke="none"/></svg>' },
    { id: 'records', label: '오답·기록', icon: '<svg viewBox="0 0 24 24"><path d="M5 4h11l3 3v13H5z"/><path d="M9 10h6M9 14h6"/><path d="m8.5 17.5 1.5 1.5 3-3"/></svg>' }
  ];
  function activeTab() {
    if (S.view === 'lecture' || S.view === 'run') {
      if (S.view === 'run' && S.ui.run && S.ui.run.back === 'records') return 'records';
      if (S.view === 'run' && S.ui.run && S.ui.run.back === 'home') return 'home';
      return S.view === 'lecture' ? 'lectures' : 'lectures';
    }
    if (S.view === 'examRun' || S.view === 'examResult') return 'exam';
    return S.view;
  }
  function renderTopbar(show) {
    var tb = document.getElementById('topbar');
    if (!show) { tb.style.display = 'none'; tb.innerHTML = ''; return; }
    tb.style.display = 'block';
    var p = null;
    for (var i = 0; i < S.profiles.length; i++) if (S.profiles[i].id === S.curId) p = S.profiles[i];
    if (!p) p = { name: '프로필' };
    tb.innerHTML = '<div class="topbar-inner">' +
      '<div class="brand"><span class="brand-mark" aria-hidden="true">한</span><h1>한능검퀴즈</h1></div>' +
      '<button class="profile-chip" data-action="open-profile" id="profile-chip" aria-label="프로필 전환">' +
      '<span class="pname">' + esc(p.name) + '</span><span class="caret" aria-hidden="true">▾</span></button>' +
      '</div>';
  }
  function renderTabbar(show) {
    var tb = document.getElementById('tabbar');
    if (!show) { tb.style.display = 'none'; tb.innerHTML = ''; return; }
    tb.style.display = 'flex';
    var act = activeTab();
    tb.innerHTML = '<div class="tabbar-inner">' + TABS.map(function (t) {
      return '<button class="tab" data-action="nav" data-view="' + t.id + '"' +
        (act === t.id ? ' aria-current="page"' : '') + ' id="tab-' + t.id + '">' +
        t.icon + '<span>' + t.label + '</span></button>';
    }).join('') + '</div>';
  }

  /* ---------- 홈 ---------- */
  function renderHome() {
    var mode = S.st.mode;
    var stats = modeStats(mode);
    var wrongs = wrongList(mode);
    var last = S.st.lastLecture ? LEC[S.st.lastLecture] : null;
    var modeLabel = mode === 'basic' ? '기본(4~6급)' : '심화(1~3급)';
    return '' +
      '<div class="hero">' +
        '<div class="segment" role="group" aria-label="학습 모드">' +
          '<button type="button" data-action="set-mode" data-mode="basic" id="mode-basic" aria-pressed="' + (mode === 'basic') + '">기본<small>4~6급 · 4지선다</small></button>' +
          '<button type="button" data-action="set-mode" data-mode="advanced" id="mode-advanced" aria-pressed="' + (mode === 'advanced') + '">심화<small>1~3급 · 5지선다</small></button>' +
        '</div>' +
        '<p class="hero-note">한국사능력검정시험 40강을 차근차근 — 지금은 ' + modeLabel + ' 모드</p>' +
      '</div>' +
      '<div class="section-title">오늘의 빠른 퀴즈</div>' +
      '<div class="quick-grid">' +
        '<button class="quick-card" data-action="quick-random" id="quick-random">' +
          '<span class="quick-ico" aria-hidden="true">⚡</span>' +
          '<span class="quick-txt"><strong>랜덤 퀴즈 10문항</strong><span>' + (mode === 'basic' ? '4지선다' : '5지선다') + ' · 40강 전체에서 고르게</span></span>' +
        '</button>' +
        '<button class="quick-card gold" data-action="quick-wrong" id="quick-wrong"' + (wrongs.length ? '' : ' disabled') + '>' +
          '<span class="quick-ico" aria-hidden="true">🎯</span>' +
          '<span class="quick-txt"><strong>틀렸던 문제 집중</strong><span>' + (wrongs.length ? '오답 ' + wrongs.length + '문항 중 최대 10문항' : '아직 오답이 없어요') + '</span></span>' +
        '</button>' +
      '</div>' +
      '<div class="section-title">내 학습 현황 <small>' + (mode === 'basic' ? '기본' : '심화') + ' 모드</small></div>' +
      '<div class="stats-grid" id="home-stats">' +
        '<div class="stat"><b id="stat-answered">' + stats.answered + '</b><span>푼 문항</span></div>' +
        '<div class="stat"><b id="stat-rate">' + (stats.answered ? stats.rate + '%' : '–') + '</b><span>정답률</span></div>' +
        '<div class="stat"><b id="stat-lectures">' + stats.lecturesDone + '</b><span>학습 강좌 / 40</span></div>' +
        '<div class="stat"><b id="stat-streak">' + currentStreak() + '</b><span>연속 학습일</span></div>' +
      '</div>' +
      (last ? '<div class="section-title">이어 풀기</div>' +
        '<button class="continue-card" data-action="open-lecture" data-lec="' + last.id + '" id="continue-lecture">' +
          '<span class="c-num">' + last.id + '강</span>' +
          '<span class="c-txt"><small>' + esc(ERA[last.era].name) + ' · ' + esc(last.keywords.join(' · ')) + '</small><strong>' + esc(last.title) + '</strong></span>' +
          '<span class="c-arrow" aria-hidden="true">›</span>' +
        '</button>' : '') +
      '<p class="footer-note">한국사능력검정시험 출제 기준과 공개된 시대별 학습 흐름을 바탕으로 자체 제작한 학습용 퀴즈입니다.</p>';
  }

  /* ---------- 강좌 목록 ---------- */
  function filteredLectures() {
    var fe = S.ui.lecEra, q = S.ui.lecSearch.trim().toLowerCase();
    return LECTURES.filter(function (l) {
      if (fe !== 'all' && l.era !== fe) return false;
      if (!q) return true;
      if (String(l.id) === q || (l.id + '강') === q) return true;
      if (l.title.toLowerCase().indexOf(q) >= 0) return true;
      if (ERA[l.era].name.toLowerCase().indexOf(q) >= 0) return true;
      return l.keywords.some(function (k) { return k.toLowerCase().indexOf(q) >= 0; });
    });
  }
  function renderLectureCards() {
    var mode = S.st.mode;
    var list = filteredLectures();
    if (!list.length) return '<div class="empty-state">검색 결과가 없어요.</div>';
    return list.map(function (l) {
      var st = lectureStats(l.id, mode);
      var starred = !!(S.st.lectures[l.id] && S.st.lectures[l.id].starred);
      return '<button class="lec-card' + (st.done ? ' done' : '') + '" data-action="open-lecture" data-lec="' + l.id + '">' +
        '<span class="lec-num">' + l.id + '강</span>' +
        '<span class="lec-body">' +
          '<span class="lec-top"><span class="lec-era">' + esc(ERA[l.era].name) + '</span>' +
            (starred ? '<span class="badge gold">★ 암기</span>' : '') +
            (st.done ? '<span class="badge green" data-badge="done">완료</span>' : '') + '</span>' +
          '<strong>' + esc(l.title) + '</strong>' +
          '<span class="lec-kw">' + esc(l.keywords.join(' · ')) + '</span>' +
          '<span class="lec-meta"><span class="badge">' + (mode === 'basic' ? '기본' : '심화') + ' ' + st.total + '문항</span>' +
            (st.rate !== null
              ? '<span class="badge ' + (st.rate >= 80 ? 'green' : (st.rate >= 60 ? 'gold' : 'red')) + '">정답률 ' + st.rate + '%</span>'
              : '<span class="badge">아직 안 풂</span>') +
          '</span>' +
        '</span></button>';
    }).join('');
  }
  function renderLectures() {
    var mode = S.st.mode;
    return '' +
      '<div class="subhead" style="margin-bottom:8px">' +
        '<div class="subhead-title"><small>1~40강 · ' + (mode === 'basic' ? '기본 4~6급' : '심화 1~3급') + '</small><strong style="font-size:23px">강좌</strong></div>' +
      '</div>' +
      '<div class="chips" role="group" aria-label="시대 필터">' +
        '<button class="chip" data-action="lec-era" data-era="all" aria-pressed="' + (S.ui.lecEra === 'all') + '">전체</button>' +
        ERAS.map(function (e) {
          return '<button class="chip" data-action="lec-era" data-era="' + e.id + '" aria-pressed="' + (S.ui.lecEra === e.id) + '">' + esc(e.short) + '</button>';
        }).join('') +
      '</div>' +
      '<div class="search-wrap"><input id="lec-search" type="search" inputmode="search" autocomplete="off" placeholder="강좌 제목·키워드·번호 검색" value="' + esc(S.ui.lecSearch) + '" aria-label="강좌 검색"></div>' +
      '<div class="lec-grid" id="lec-grid">' + renderLectureCards() + '</div>';
  }

  /* ---------- 강좌 상세 ---------- */
  function renderLectureDetail() {
    var l = LEC[S.ui.lectureId];
    if (!l) return '<div class="empty-state">강좌를 찾을 수 없어요.</div>';
    var mode = S.st.mode;
    var qs = pool(mode).filter(function (q) { return q.lecture === l.id; });
    var st = lectureStats(l.id, mode);
    var starred = !!(S.st.lectures[l.id] && S.st.lectures[l.id].starred);
    var tab = S.ui.lecTab;
    var body;
    if (tab === 'summary') {
      body = '<ul class="summary-list">' + l.summary.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ul>' +
        '<div class="years-card"><h4>대표 연표·키워드</h4><ul>' + l.years.map(function (y) { return '<li>' + esc(y) + '</li>'; }).join('') + '</ul></div>' +
        '<div class="lecture-kw-row" style="margin-top:12px">' + l.keywords.map(function (k) { return '<span class="tag">#' + esc(k) + '</span>'; }).join('') + '</div>' +
        '<button class="star-btn" data-action="toggle-star" data-lec="' + l.id + '" aria-pressed="' + starred + '">' +
          (starred ? '★ 암기 완료 · 다시 볼게요' : '☆ 암기 완료로 표시') + '</button>';
    } else {
      body = '<div class="small muted" style="margin:0 2px 10px">' + (mode === 'basic' ? '기본 4지선다' : '심화 5지선다') +
        ' · 즉시 채점 · ' + qs.length + '문항' + (st.done ? ' · 완료' : '') + '</div>' +
        '<button class="btn primary" data-action="start-lecture-quiz" id="start-lecture-quiz" style="width:100%">' +
        (st.attempted ? '다시 풀기' : '퀴즈 풀기') + ' (' + qs.length + '문항)</button>';
    }
    return '' +
      '<div class="subhead">' +
        '<button class="back-btn" data-action="back-lectures" aria-label="강좌 목록으로">‹</button>' +
        '<div class="subhead-title"><small>' + l.id + '강 · ' + esc(ERA[l.era].name) + '</small><strong>' + esc(l.title) + '</strong></div>' +
      '</div>' +
      '<div class="segment" role="tablist" style="margin-bottom:12px">' +
        '<button role="tab" data-action="lec-tab" data-tab="summary" id="lec-tab-summary" aria-pressed="' + (tab === 'summary') + '">핵심 정리</button>' +
        '<button role="tab" data-action="lec-tab" data-tab="quiz" id="lec-tab-quiz" aria-pressed="' + (tab === 'quiz') + '">퀴즈 풀기</button>' +
      '</div>' + body;
  }

  /* ---------- 문제 카드(공용) ---------- */
  function badgesFor(q) {
    var l = LEC[q.lecture];
    return '<span class="badge ' + (qMode(q.id) === 'basic' ? 'green' : 'gold') + '">' + (qMode(q.id) === 'basic' ? '기본' : '심화') + '</span>' +
      '<span class="badge">' + esc(ERA[l.era].short) + '</span>' +
      '<span class="badge">' + l.id + '강</span>';
  }
  function sourceBox(q) {
    if (!q.source) return '';
    return '<div class="source-box"><span class="s-label">사료 · 자료</span>' + esc(q.source) + '</div>';
  }
  function optionsHtml(q, opts) {
    // opts: { interactive, chosen, answered }
    return '<div class="options" role="group" aria-label="보기">' + q.options.map(function (o, i) {
      var cls = 'opt', mark = '';
      if (opts.answered) {
        if (i === q.answer) { cls += ' correct'; mark = '<span class="opt-mark">정답</span>'; }
        else if (i === opts.chosen) { cls += ' wrong'; mark = '<span class="opt-mark">내 선택</span>'; }
      } else if (opts.interactive && opts.chosen === i) {
        cls += ' selected';
      }
      var num = i + 1;
      var act = opts.interactive
        ? ' data-action="' + opts.action + '" data-i="' + i + '"' + (opts.answered ? ' disabled' : '')
        : ' type="button"';
      return '<button type="button" class="' + cls + '"' + act + ' data-opt="' + i + '">' +
        '<span class="num">' + num + '</span><span class="opt-txt">' + esc(o) + '</span>' + mark + '</button>';
    }).join('') + '</div>';
  }

  /* ---------- 즉시 채점 퀴즈(강좌·오답·랜덤) ---------- */
  function startRun(o) {
    S.ui.run = {
      kind: o.kind, title: o.title, sub: o.sub || '', qids: o.qids,
      idx: 0, chosen: null, answered: false, results: [], done: false,
      back: o.back || 'lectures', lectureId: o.lectureId || null
    };
    S.view = 'run';
    render();
    window.scrollTo(0, 0);
  }
  function renderRun() {
    var run = S.ui.run;
    if (!run) return '';
    if (run.done) {
      var total = run.qids.length;
      var correct = run.results.filter(Boolean).length;
      var wrongItems = [];
      run.qids.forEach(function (qid, i) { if (!run.results[i]) wrongItems.push(qById(qid)); });
      return '' +
        '<div class="subhead">' +
          '<button class="back-btn" data-action="run-close" aria-label="닫기">‹</button>' +
          '<div class="subhead-title"><small>' + esc(run.sub || '퀴즈 결과') + '</small><strong>' + esc(run.title) + '</strong></div>' +
        '</div>' +
        '<div class="card result-hero" id="run-summary">' +
          '<div class="score-big" id="run-score">' + correct + '<small> / ' + total + '</small></div>' +
          '<div class="result-sub">' + total + '문항 중 ' + correct + '문항 정답' + (wrongItems.length ? ' · 틀린 문제는 오답노트에 저장했어요' : ' · 모두 맞혔어요!') + '</div>' +
        '</div>' +
        (wrongItems.length ? '<div class="section-title">틀린 문제 해설</div><div class="wrong-review">' +
          wrongItems.map(function (q) {
            return '<div class="q-card"><div class="q-top">' + badgesFor(q) + '</div>' + sourceBox(q) +
              '<div class="q-text">' + esc(q.question) + '</div>' +
              optionsHtml(q, { answered: true, chosen: null, interactive: false }) +
              '<div class="feedback no"><strong>해설 · 정답 ' + (q.answer + 1) + '번</strong>' + esc(q.explanation) + '</div></div>';
          }).join('') + '</div>' : '') +
        '<div class="actions-row">' +
          '<button class="btn" data-action="run-restart">다시 풀기</button>' +
          '<button class="btn primary" data-action="run-close" id="run-close-btn">돌아가기</button>' +
        '</div>';
    }
    var q = qById(run.qids[run.idx]);
    var total = run.qids.length;
    var pct = Math.round(((run.idx + (run.answered ? 1 : 0)) / total) * 100);
    var fb = '';
    if (run.answered) {
      var ok = run.chosen === q.answer;
      fb = '<div class="feedback ' + (ok ? 'ok' : 'no') + '" id="run-feedback">' +
        '<strong>' + (ok ? '정답이에요!' : '아쉬워요 · 정답은 ' + (q.answer + 1) + '번') + '</strong>' +
        esc(q.explanation) + '</div>';
    }
    return '' +
      '<div class="subhead">' +
        '<button class="back-btn" data-action="run-close" aria-label="닫기">‹</button>' +
        '<div class="subhead-title"><small>' + esc(run.sub || '') + '</small><strong>' + esc(run.title) + '</strong></div>' +
      '</div>' +
      '<div class="run-head"><span class="count" id="run-count">' + (run.idx + 1) + ' / ' + total + '</span>' +
        '<div class="progress"><i style="width:' + pct + '%"></i></div></div>' +
      '<div class="q-card" id="run-card">' +
        '<div class="q-top">' + badgesFor(q) + '</div>' +
        sourceBox(q) +
        '<div class="q-text" id="run-question">' + esc(q.question) + '</div>' +
        optionsHtml(q, { answered: run.answered, chosen: run.chosen, interactive: true, action: 'run-pick' }) +
        fb +
        (run.answered ? '<div class="actions-row"><button class="btn primary" data-action="run-next" id="run-next">' + (run.idx + 1 < total ? '다음 문제' : '결과 보기') + '</button></div>' : '') +
      '</div>';
  }

  /* ---------- 모의고사 설정 ---------- */
  function renderExamSetup() {
    var setup = S.ui.examSetup;
    var mode = setup.mode || S.st.mode;
    var count = setup.count;
    var limit = examLimitMin(mode, count);
    var have = pool(mode).length;
    var recent = S.st.exams.slice(0, 1)[0];
    return '' +
      '<div class="subhead" style="margin-bottom:10px">' +
        '<div class="subhead-title"><small>실전처럼 · 중복 없이 시대 고르게</small><strong style="font-size:23px">모의고사</strong></div>' +
      '</div>' +
      '<div class="card">' +
        '<div class="setup-block">' +
          '<div class="setup-label">모드 <small>' + (mode === 'basic' ? '4지선다 · 70분 기준' : '5지선다 · 80분 기준') + '</small></div>' +
          '<div class="segment" role="group" aria-label="모의고사 모드">' +
            '<button type="button" data-action="exam-mode" data-mode="basic" id="exam-mode-basic" aria-pressed="' + (mode === 'basic') + '">기본<small>4~6급 · 4지선다</small></button>' +
            '<button type="button" data-action="exam-mode" data-mode="advanced" id="exam-mode-advanced" aria-pressed="' + (mode === 'advanced') + '">심화<small>1~3급 · 5지선다</small></button>' +
          '</div>' +
        '</div>' +
        '<div class="setup-block">' +
          '<div class="setup-label">문항 수 <small>보유 ' + have + '문항</small></div>' +
          '<div class="count-row" role="group" aria-label="문항 수">' +
            '<button type="button" class="count-btn" data-action="exam-count" data-count="10" id="exam-count-10" aria-pressed="' + (count === 10) + '"><strong>10문항</strong><span>빠른 점검</span></button>' +
            '<button type="button" class="count-btn" data-action="exam-count" data-count="25" id="exam-count-25" aria-pressed="' + (count === 25) + '"><strong>25문항</strong><span>하프</span></button>' +
            '<button type="button" class="count-btn" data-action="exam-count" data-count="50" id="exam-count-50" aria-pressed="' + (count === 50) + '"><strong>50문항</strong><span>실전</span></button>' +
          '</div>' +
        '</div>' +
        '<div class="setup-block">' +
          '<div class="switch-row">' +
            '<div class="sw-txt"><strong>제한 시간</strong><span>' + (setup.timer ? limit + '분 타이머 (50문항 ' + examLimitMin(mode, 50) + '분 기준)' : '무제한 — 시간에 쫓기지 않고 풀어요') + '</span></div>' +
            '<button type="button" class="switch" data-action="exam-timer" id="exam-timer-toggle" aria-pressed="' + setup.timer + '" aria-label="제한 시간 켜기/끄기"><i></i></button>' +
          '</div>' +
        '</div>' +
      '</div>' +
      '<button class="btn primary" data-action="exam-start" id="exam-start" style="width:100%;margin-top:14px">모의고사 시작 · ' + (mode === 'basic' ? '기본' : '심화') + ' ' + count + '문항</button>' +
      (recent ? '<div class="section-title">최근 모의고사</div><div class="exam-history"><div class="history-row">' +
        '<span class="badge ' + (recent.mode === 'basic' ? 'green' : 'gold') + '">' + (recent.mode === 'basic' ? '기본' : '심화') + '</span>' +
        '<span class="h-date">' + fmtDateTime(recent.at) + ' · ' + recent.count + '문항</span>' +
        '<strong>' + recent.score + '점 · ' + esc(recent.grade) + '</strong></div></div>' : '') +
      '<p class="footer-note">채점 기준 · 기본: 80점↑ 4급 / 70점↑ 5급 / 60점↑ 6급<br>심화: 80점↑ 1급 / 70점↑ 2급 / 60점↑ 3급</p>';
  }

  /* ---------- 모의고사 응시 ---------- */
  var timerHandle = null;
  function stopTimer() { if (timerHandle) { clearInterval(timerHandle); timerHandle = null; } }
  function startTimer() { stopTimer(); timerHandle = setInterval(tickExam, 500); tickExam(); }
  function timerText(ex) {
    if (!ex) return '';
    if (ex.endsAt) {
      var rem = Math.max(0, ex.endsAt - Date.now());
      return '남은 시간 ' + pad2(Math.floor(rem / 60000)) + ':' + pad2(Math.floor((rem % 60000) / 1000));
    }
    var el2 = Math.max(0, Math.floor((Date.now() - ex.startedAt) / 1000));
    return '시간 ' + pad2(Math.floor(el2 / 60)) + ':' + pad2(el2 % 60);
  }
  function tickExam() {
    var ex = S.ui.exam;
    if (!ex || ex.submitted || S.view !== 'examRun') { stopTimer(); return; }
    var el = document.getElementById('exam-timer');
    if (!el) return;
    el.textContent = timerText(ex);
    if (ex.endsAt) {
      var rem = Math.max(0, ex.endsAt - Date.now());
      el.classList.toggle('warn', rem < 300000);
      if (rem <= 0) submitExam(true);
    }
  }
  function startExam() {
    var setup = S.ui.examSetup;
    var mode = setup.mode || S.st.mode;
    var count = setup.count;
    var qids = sampleExam(mode, count).map(function (q) { return q.id; });
    while (qids.length < count) qids.push(pool(mode)[qids.length % pool(mode).length].id);
    var limitMin = setup.timer ? examLimitMin(mode, count) : null;
    S.ui.exam = {
      mode: mode, count: count, qids: qids,
      answers: new Array(count).fill(null), flagged: new Array(count).fill(false),
      idx: 0, limitMin: limitMin, startedAt: Date.now(),
      endsAt: limitMin ? Date.now() + limitMin * 60000 : null,
      submitted: false, gridOpen: false
    };
    S.view = 'examRun';
    render();
    window.scrollTo(0, 0);
    startTimer();
  }
  function renderExamRun() {
    var ex = S.ui.exam;
    if (!ex) return '';
    var q = qById(ex.qids[ex.idx]);
    var total = ex.count;
    var answeredCount = ex.answers.filter(function (a) { return a !== null; }).length;
    var grid = '';
    if (ex.gridOpen) {
      grid = '<div class="grid-panel" id="exam-grid">' + ex.qids.map(function (qid, i) {
        var cls = 'grid-num' + (ex.answers[i] !== null ? ' answered' : '') + (i === ex.idx ? ' current' : '') + (ex.flagged[i] ? ' flagged' : '');
        return '<button type="button" class="' + cls + '" data-action="exam-goto" data-i="' + i + '" aria-label="' + (i + 1) + '번 문제">' + (i + 1) + '</button>';
      }).join('') + '</div>' +
      '<div class="grid-legend"><span><i style="background:var(--green-soft);border:1px solid #B7D0C4"></i>푼 문제</span><span><i style="background:var(--paper);border:1px solid var(--line)"></i>안 푼 문제</span><span><i style="background:var(--gold-soft);border:1px solid var(--gold)"></i>별표</span></div>';
    }
    var opts = optionsHtml(q, { interactive: true, chosen: ex.answers[ex.idx], answered: false, action: 'exam-pick' });
    return '' +
      '<div class="exam-bar">' +
        '<button type="button" class="btn small" data-action="exam-toggle-grid" id="exam-grid-toggle" aria-expanded="' + ex.gridOpen + '">번호표 ' + answeredCount + '/' + total + '</button>' +
        '<span class="exam-timer" id="exam-timer">' + timerText(ex) + '</span>' +
        '<span class="grow"></span>' +
        '<button type="button" class="btn small" data-action="exam-submit-open" id="exam-submit">제출</button>' +
      '</div>' +
      grid +
      '<div class="q-card" id="exam-card">' +
        '<div class="q-top">' + badgesFor(q) +
          '<button type="button" class="flag-btn" data-action="exam-flag" id="exam-flag" aria-pressed="' + !!ex.flagged[ex.idx] + '">' + (ex.flagged[ex.idx] ? '★ 별표함' : '☆ 별표') + '</button>' +
        '</div>' +
        sourceBox(q) +
        '<div class="q-text" id="exam-question"><span style="color:var(--green-2)">' + (ex.idx + 1) + '번.</span> ' + esc(q.question) + '</div>' +
        opts +
      '</div>' +
      '<div class="actions-row">' +
        '<button type="button" class="btn" data-action="exam-prev" id="exam-prev"' + (ex.idx === 0 ? ' disabled' : '') + '>이전</button>' +
        (ex.idx + 1 < total
          ? '<button type="button" class="btn primary" data-action="exam-next" id="exam-next">다음</button>'
          : '<button type="button" class="btn primary" data-action="exam-submit-open" id="exam-submit-end">제출하기</button>') +
      '</div>';
  }
  function openSubmitModal() {
    var ex = S.ui.exam;
    if (!ex) return;
    var unanswered = ex.answers.filter(function (a) { return a === null; }).length;
    var flagged = ex.flagged.filter(Boolean).length;
    var msg = unanswered > 0
      ? '아직 풀지 않은 문제가 ' + unanswered + '문항 있어요. 그래도 제출할까요?'
      : '모든 문제를 풀었어요. 제출하고 채점할까요?';
    if (flagged > 0) msg += ' (별표 ' + flagged + '문항)';
    openModal('<h3>모의고사 제출</h3><p class="modal-msg">' + msg + '</p>' +
      '<div class="actions-row" style="margin-top:0"><button class="btn" data-action="close-modal" id="submit-cancel">계속 풀기</button>' +
      '<button class="btn primary" data-action="exam-submit-confirm" id="submit-confirm">제출하기</button></div>');
  }
  function submitExam(auto) {
    var ex = S.ui.exam;
    if (!ex || ex.submitted) return;
    ex.submitted = true;
    stopTimer();
    S.ui.modal = null;
    var correct = 0, eraStat = {}, wrongQs = [];
    ex.qids.forEach(function (qid, i) {
      var q = qById(qid);
      var chosen = ex.answers[i];
      var ok = recordAnswer(q, chosen, { noSave: true });
      if (ok) correct++;
      var e = eraOf(q);
      if (!eraStat[e]) eraStat[e] = { total: 0, correct: 0 };
      eraStat[e].total++; if (ok) eraStat[e].correct++;
      if (!ok) wrongQs.push({ q: q, chosen: chosen });
    });
    var score = Math.round(correct / ex.count * 100);
    var g = gradeFor(ex.mode, score);
    S.st.exams.unshift({ at: Date.now(), mode: ex.mode, count: ex.count, score: score, grade: g.grade, correct: correct });
    if (S.st.exams.length > 30) S.st.exams.length = 30;
    saveState();
    S.ui.examResult = {
      mode: ex.mode, count: ex.count, score: score, grade: g.grade, msg: g.msg, pass: g.pass,
      correct: correct, auto: !!auto, eraStat: eraStat, wrongQs: wrongQs,
      durationSec: Math.round((Date.now() - ex.startedAt) / 1000)
    };
    S.ui.exam = null;
    S.view = 'examResult';
    render();
    window.scrollTo(0, 0);
  }
  function reviewCard(q, chosen) {
    return '<div class="q-card" data-review-id="' + q.id + '">' +
      '<div class="q-top">' + badgesFor(q) + '</div>' +
      sourceBox(q) +
      '<div class="q-text">' + esc(q.question) + '</div>' +
      optionsHtml(q, { answered: true, chosen: chosen, interactive: false }) +
      '<div class="feedback no"><strong>해설 · 정답 ' + (q.answer + 1) + '번' + (chosen === null ? ' (선택 안 함)' : '') + '</strong>' + esc(q.explanation) + '</div>' +
      '</div>';
  }
  function renderExamResult() {
    var r = S.ui.examResult;
    if (!r) return '';
    var modeName = r.mode === 'basic' ? '기본 4~6급' : '심화 1~3급';
    var rows = ERAS.filter(function (e) { return r.eraStat[e.id]; }).map(function (e) {
      var s = r.eraStat[e.id];
      var pct = Math.round(s.correct / s.total * 100);
      return '<div class="era-bar-row"><span class="ename">' + esc(e.short) + '</span>' +
        '<div class="era-bar"><i style="width:' + pct + '%"></i></div>' +
        '<span class="pct">' + pct + '% <small class="muted">' + s.correct + '/' + s.total + '</small></span></div>';
    }).join('');
    var mins = Math.floor(r.durationSec / 60), secs = r.durationSec % 60;
    return '' +
      '<div class="subhead"><div class="subhead-title"><small>' + modeName + ' · ' + r.count + '문항' + (r.auto ? ' · 시간 종료로 자동 제출' : '') + '</small><strong style="font-size:21px">모의고사 결과</strong></div></div>' +
      '<div class="card result-hero" id="exam-result-hero">' +
        '<div class="score-big" id="result-score">' + r.score + '<small>점</small></div>' +
        '<div class="grade-badge' + (r.pass ? '' : ' retry') + '" id="result-grade">' + esc(r.grade) + '</div>' +
        '<div class="result-sub" id="result-msg">' + esc(r.msg) + '</div>' +
        '<div class="result-sub">정답 ' + r.correct + ' / ' + r.count + ' · 풀이 ' + mins + '분 ' + pad2(secs) + '초</div>' +
      '</div>' +
      '<div class="section-title">시대별 정답률</div>' +
      '<div class="card era-bars" id="era-bars">' + rows + '</div>' +
      '<div class="section-title">틀린 문제 <small>' + r.wrongQs.length + '문항 · 오답노트에 저장됨</small></div>' +
      (r.wrongQs.length
        ? '<div class="wrong-review" id="result-wrong">' + r.wrongQs.map(function (w) { return reviewCard(w.q, w.chosen); }).join('') + '</div>'
        : '<div class="empty-state">틀린 문제가 없어요. 완벽해요! 🎉</div>') +
      '<div class="actions-row">' +
        '<button class="btn" data-action="result-retry" id="result-retry">다시 풀기</button>' +
        '<button class="btn" data-action="nav" data-view="records" id="result-wrongnotes">오답노트</button>' +
        '<button class="btn primary" data-action="nav" data-view="exam" id="result-examhome">모의고사 홈</button>' +
      '</div>';
  }

  /* ---------- 연표·비교 ---------- */
  function renderTimelineList() {
    var fe = S.ui.tlEra, q = S.ui.tlSearch.trim().toLowerCase();
    var list = TIMELINE.filter(function (t) {
      if (fe !== 'all' && t.era !== fe) return false;
      if (!q) return true;
      return (t.year + ' ' + t.title + ' ' + t.desc).toLowerCase().indexOf(q) >= 0;
    });
    if (!list.length) return '<div class="empty-state">검색 결과가 없어요.</div>';
    return list.map(function (t) {
      return '<div class="tl-item"><div class="tl-year">' + esc(t.year) + '</div>' +
        '<div class="tl-body"><strong>' + esc(t.title) + '</strong><span>' + esc(t.desc) + '</span></div></div>';
    }).join('');
  }
  function renderCompareList() {
    var fe = S.ui.cmpEra, q = S.ui.cmpSearch.trim().toLowerCase();
    var list = COMPARISONS.filter(function (c) {
      if (fe !== 'all' && c.era !== fe) return false;
      if (!q) return true;
      var hay = (c.title + ' ' + c.headers.join(' ') + ' ' + c.rows.map(function (r) { return r.join(' '); }).join(' ') + ' ' + (c.note || '')).toLowerCase();
      return hay.indexOf(q) >= 0;
    });
    if (!list.length) return '<div class="empty-state">검색 결과가 없어요.</div>';
    return list.map(function (c) {
      var n = c.headers.length;
      return '<div class="card cmp-card" data-cmp-id="' + c.id + '">' +
        '<h3>' + esc(c.title) + ' <span class="badge gold">' + esc(ERA[c.era].name) + '</span></h3>' +
        '<div class="cmp-table-wrap"><table class="cmp-table n' + n + '"><thead><tr>' +
          c.headers.map(function (h) { return '<th>' + esc(h) + '</th>'; }).join('') +
        '</tr></thead><tbody>' +
          c.rows.map(function (row) { return '<tr>' + row.map(function (cell) { return '<td>' + esc(cell) + '</td>'; }).join('') + '</tr>'; }).join('') +
        '</tbody></table></div>' +
        (n === 5 ? '<div class="small muted" style="margin-top:6px">표는 옆으로 밀어서 볼 수 있어요 →</div>' : '') +
        (c.note ? '<div class="cmp-note">' + esc(c.note) + '</div>' : '') +
      '</div>';
    }).join('');
  }
  function renderCompare() {
    var tab = S.ui.cmpTab;
    var body;
    if (tab === 'timeline') {
      var tlCount = TIMELINE.filter(function (t) {
        if (S.ui.tlEra !== 'all' && t.era !== S.ui.tlEra) return false;
        var q = S.ui.tlSearch.trim().toLowerCase();
        return !q || (t.year + ' ' + t.title + ' ' + t.desc).toLowerCase().indexOf(q) >= 0;
      }).length;
      body = '<div class="chips" role="group" aria-label="연표 시대 필터">' +
        '<button class="chip" data-action="tl-era" data-era="all" aria-pressed="' + (S.ui.tlEra === 'all') + '">전체</button>' +
        ERAS.map(function (e) { return '<button class="chip" data-action="tl-era" data-era="' + e.id + '" aria-pressed="' + (S.ui.tlEra === e.id) + '">' + esc(e.short) + '</button>'; }).join('') +
        '</div>' +
        '<div class="search-wrap"><input id="tl-search" type="search" inputmode="search" autocomplete="off" placeholder="연도·사건 검색 (예: 1592, 갑오)" value="' + esc(S.ui.tlSearch) + '" aria-label="연표 검색"></div>' +
        '<div class="small muted" style="margin:0 2px 6px" id="tl-count">' + tlCount + '건</div>' +
        '<div class="timeline" id="timeline-list">' + renderTimelineList() + '</div>';
    } else {
      body = '<div class="chips" role="group" aria-label="비교 시대 필터">' +
        '<button class="chip gold" data-action="cmp-era" data-era="all" aria-pressed="' + (S.ui.cmpEra === 'all') + '">전체</button>' +
        ERAS.map(function (e) { return '<button class="chip gold" data-action="cmp-era" data-era="' + e.id + '" aria-pressed="' + (S.ui.cmpEra === e.id) + '">' + esc(e.short) + '</button>'; }).join('') +
        '</div>' +
        '<div class="search-wrap"><input id="cmp-search" type="search" inputmode="search" autocomplete="off" placeholder="비교 주제·내용 검색 (예: 대동법)" value="' + esc(S.ui.cmpSearch) + '" aria-label="비교 검색"></div>' +
        '<div id="compare-list">' + renderCompareList() + '</div>';
    }
    return '' +
      '<div class="subhead" style="margin-bottom:10px">' +
        '<div class="subhead-title"><small>한눈에 정리 · 검색과 시대 필터</small><strong style="font-size:23px">연표·비교</strong></div>' +
      '</div>' +
      '<div class="segment" role="tablist" style="margin-bottom:12px">' +
        '<button role="tab" data-action="cmp-tab" data-tab="timeline" id="cmp-tab-timeline" aria-pressed="' + (tab === 'timeline') + '">핵심 연표</button>' +
        '<button role="tab" data-action="cmp-tab" data-tab="comparison" id="cmp-tab-comparison" aria-pressed="' + (tab === 'comparison') + '">헷갈리는 비교</button>' +
      '</div>' + body;
  }

  /* ---------- 오답·기록 ---------- */
  function filteredWrong() {
    return wrongList(null).filter(function (w) {
      if (S.ui.recMode !== 'all' && w.mode !== S.ui.recMode) return false;
      if (S.ui.recEra !== 'all' && eraOf(w.q) !== S.ui.recEra) return false;
      return true;
    });
  }
  function renderWrongItems(list) {
    if (!list.length) return '<div class="empty-state">이 조건의 오답이 없어요. 잘하고 있어요! 🌿</div>';
    return list.map(function (w) {
      var q = w.q;
      return '<div class="wrong-item" data-wrong-id="' + q.id + '">' +
        '<div class="q-top">' + badgesFor(q) +
          '<span class="badge red">틀린 횟수 ' + w.count + '</span></div>' +
        '<div class="q-text">' + esc(q.question) + '</div>' +
        (q.source ? '<div class="small muted" style="margin-bottom:4px">자료: ' + esc(q.source.replace(/\n/g, ' / ')) + '</div>' : '') +
        '<div class="feedback no"><strong>정답 ' + (q.answer + 1) + '번 · ' + esc(q.options[q.answer]) + '</strong>' + esc(q.explanation) + '</div>' +
        '<div class="w-actions"><button class="btn small" data-action="wrong-complete" data-qid="' + q.id + '">복습 완료</button>' +
        '<button class="btn small" data-action="open-lecture-from-wrong" data-lec="' + q.lecture + '">' + q.lecture + '강 정리 보기</button></div>' +
      '</div>';
    }).join('');
  }
  function renderRecords() {
    var fw = filteredWrong();
    var totalWrong = wrongList(null).length;
    var ps = S.profiles;
    var modeLabel = S.st.mode === 'basic' ? '기본' : '심화';
    return '' +
      '<div class="subhead" style="margin-bottom:10px">' +
        '<div class="subhead-title"><small>' + esc(ps.filter(function (p) { return p.id === S.curId; })[0].name) + ' · ' + modeLabel + ' 모드</small><strong style="font-size:23px">오답·기록</strong></div>' +
      '</div>' +
      '<div class="section-title" style="margin-top:4px">오답노트 <small>전체 ' + totalWrong + '문항</small></div>' +
      '<div class="chips" role="group" aria-label="오답 모드 필터">' +
        '<button class="chip" data-action="rec-mode" data-mode="all" aria-pressed="' + (S.ui.recMode === 'all') + '">전체</button>' +
        '<button class="chip" data-action="rec-mode" data-mode="basic" aria-pressed="' + (S.ui.recMode === 'basic') + '">기본</button>' +
        '<button class="chip" data-action="rec-mode" data-mode="advanced" aria-pressed="' + (S.ui.recMode === 'advanced') + '">심화</button>' +
      '</div>' +
      '<div class="chips" role="group" aria-label="오답 시대 필터">' +
        '<button class="chip gold" data-action="rec-era" data-era="all" aria-pressed="' + (S.ui.recEra === 'all') + '">전체 시대</button>' +
        ERAS.map(function (e) { return '<button class="chip gold" data-action="rec-era" data-era="' + e.id + '" aria-pressed="' + (S.ui.recEra === e.id) + '">' + esc(e.short) + '</button>'; }).join('') +
      '</div>' +
      '<button class="btn primary" data-action="wrong-retry" id="wrong-retry" style="width:100%;margin:4px 0 12px"' + (fw.length ? '' : ' disabled') + '>오답 다시 풀기 (' + fw.length + '문항)</button>' +
      '<div class="wrong-review" id="wrong-list" style="margin-bottom:6px">' + renderWrongItems(fw) + '</div>' +

      '<div class="section-title">최근 모의고사</div>' +
      (S.st.exams.length
        ? '<div class="exam-history" id="exam-history">' + S.st.exams.slice(0, 10).map(function (h) {
            return '<div class="history-row"><span class="badge ' + (h.mode === 'basic' ? 'green' : 'gold') + '">' + (h.mode === 'basic' ? '기본' : '심화') + '</span>' +
              '<span class="h-date">' + fmtDateTime(h.at) + ' · ' + h.count + '문항</span><strong>' + h.score + '점 · ' + esc(h.grade) + '</strong></div>';
          }).join('') + '</div>'
        : '<div class="empty-state">아직 모의고사 기록이 없어요.</div>') +

      '<div class="section-title">프로필 관리</div>' +
      '<div class="card" id="profile-manage">' +
        ps.map(function (p) {
          return '<div class="profile-row"><span class="p-name">' + esc(p.name) + (p.id === S.curId ? ' <span class="badge green">현재</span>' : '') + '</span>' +
            (p.id !== S.curId ? '<button class="btn small" data-action="switch-profile" data-pid="' + p.id + '">전환</button>' : '') +
            '<button class="btn small" data-action="rename-profile-open" data-pid="' + p.id + '">이름 변경</button>' +
            (ps.length > 1 ? '<button class="btn small danger" data-action="delete-profile-open" data-pid="' + p.id + '">삭제</button>' : '') +
            '</div>';
        }).join('') +
        '<div class="add-profile"><input id="new-profile-name" type="text" maxlength="12" placeholder="새 프로필 이름 (예: 엄마, 하율)" aria-label="새 프로필 이름">' +
        '<button class="btn primary small" data-action="add-profile-inline" id="add-profile-inline">추가</button></div>' +
        '<p class="small muted" style="margin-top:8px">프로필마다 오답·모의고사·암기 표시가 따로 저장돼요.</p>' +
      '</div>' +
      '<div class="section-title">학습 기록 초기화</div>' +
      '<button class="btn danger" data-action="reset-records-open" id="reset-records" style="width:100%">현재 프로필 기록 초기화</button>' +
      '<p class="footer-note">한국사능력검정시험 출제 기준과 공개된 시대별 학습 흐름을 바탕으로 자체 제작한 학습용 퀴즈입니다.</p>';
  }

  /* ---------- 모달 ---------- */
  function openModal(html) {
    S.ui.modal = html;
    renderModal();
  }
  function closeModal() {
    S.ui.modal = null;
    renderModal();
  }
  function renderModal() {
    var root = document.getElementById('modal-root');
    if (!S.ui.modal) { root.innerHTML = ''; return; }
    root.innerHTML = '<div class="modal-backdrop" data-action="modal-backdrop"><div class="modal" role="dialog" aria-modal="true">' + S.ui.modal + '</div></div>';
  }
  function openProfileSheet() {
    var ps = S.profiles;
    var html = '<h3>프로필</h3>' +
      '<p class="modal-msg small" style="margin-bottom:8px">프로필마다 학습 기록이 따로 저장돼요. 예: 엄마, 하율, 하민처럼 가족 이름을 넣어 보세요.</p>' +
      '<div>' + ps.map(function (p) {
        return '<div class="profile-row"><span class="p-name">' + esc(p.name) + (p.id === S.curId ? ' <span class="badge green">현재</span>' : '') + '</span>' +
          (p.id !== S.curId ? '<button class="btn small" data-action="switch-profile" data-pid="' + p.id + '">전환</button>' : '') +
          '<button class="btn small" data-action="rename-profile-open" data-pid="' + p.id + '">이름 변경</button>' +
          (ps.length > 1 ? '<button class="btn small danger" data-action="delete-profile-open" data-pid="' + p.id + '">삭제</button>' : '') +
          '</div>';
      }).join('') + '</div>' +
      '<div class="add-profile"><input id="new-profile-name" type="text" maxlength="12" placeholder="새 프로필 이름" aria-label="새 프로필 이름">' +
      '<button class="btn primary small" data-action="add-profile" id="add-profile-btn">추가</button></div>' +
      '<button class="btn modal-close" data-action="close-modal">닫기</button>';
    openModal(html);
    setTimeout(function () { var el = document.getElementById('new-profile-name'); if (el) el.focus(); }, 30);
  }
  function openRenameModal(pid) {
    var p = S.profiles.filter(function (x) { return x.id === pid; })[0];
    if (!p) return;
    openModal('<h3>이름 변경</h3>' +
      '<div class="add-profile" style="margin-top:4px"><input id="rename-profile-name" type="text" maxlength="12" value="' + esc(p.name) + '" aria-label="프로필 이름"></div>' +
      '<div class="actions-row"><button class="btn" data-action="close-modal">취소</button>' +
      '<button class="btn primary" data-action="rename-profile-save" data-pid="' + pid + '" id="rename-save">저장</button></div>');
    setTimeout(function () { var el = document.getElementById('rename-profile-name'); if (el) { el.focus(); try { el.select(); } catch (e) {} } }, 30);
  }
  function openDeleteModal(pid) {
    var p = S.profiles.filter(function (x) { return x.id === pid; })[0];
    if (!p) return;
    openModal('<h3>프로필 삭제</h3><p class="modal-msg">‘' + esc(p.name) + '’ 프로필과 그 학습 기록을 지울까요? 되돌릴 수 없어요.</p>' +
      '<div class="actions-row"><button class="btn" data-action="close-modal">취소</button>' +
      '<button class="btn danger" data-action="delete-profile-confirm" data-pid="' + pid + '" id="delete-confirm">삭제</button></div>');
  }
  function openResetModal() {
    openModal('<h3>학습 기록 초기화</h3><p class="modal-msg">현재 프로필의 오답노트·모의고사 기록·암기 표시·학습 현황을 모두 지울까요? 프로필과 이름은 그대로 남아요.</p>' +
      '<div class="actions-row"><button class="btn" data-action="close-modal">취소</button>' +
      '<button class="btn danger" data-action="reset-records-confirm" id="reset-confirm">초기화</button></div>');
  }

  /* ---------- 프로필 동작 ---------- */
  function switchProfile(pid) {
    if (!S.profiles.some(function (p) { return p.id === pid; })) return;
    S.curId = pid;
    try { localStorage.setItem(K_CURRENT, pid); } catch (e) {}
    S.st = loadState(pid);
    S.ui.examSetup.mode = S.st.mode;
    S.ui.lectureId = S.st.lastLecture;
    S.ui.exam = null; S.ui.run = null; S.ui.examResult = null;
    closeModal();
    S.view = 'home';
    render();
    var p = S.profiles.filter(function (x) { return x.id === pid; })[0];
    toast((p ? p.name : '') + ' 프로필로 바꿨어요');
  }
  function addProfile(inputId) {
    var el = document.getElementById(inputId || 'new-profile-name');
    var name = el ? el.value.trim().replace(/\s+/g, ' ') : '';
    if (!name) { toast('프로필 이름을 입력해 주세요'); if (el) el.focus(); return; }
    if (name.length > 12) name = name.slice(0, 12);
    var pid = 'p' + Date.now().toString(36);
    S.profiles.push({ id: pid, name: name });
    saveProfiles();
    try { localStorage.setItem(K_STATE + pid, JSON.stringify(defaultState())); } catch (e) {}
    switchProfile(pid);
  }
  function renameProfile(pid) {
    var el = document.getElementById('rename-profile-name');
    var name = el ? el.value.trim().replace(/\s+/g, ' ') : '';
    if (!name) { toast('이름을 입력해 주세요'); if (el) el.focus(); return; }
    var p = S.profiles.filter(function (x) { return x.id === pid; })[0];
    if (!p) return;
    p.name = name.slice(0, 12);
    saveProfiles();
    closeModal();
    render();
    toast('이름을 바꿨어요');
  }
  function deleteProfile(pid) {
    if (S.profiles.length <= 1) { closeModal(); return; }
    S.profiles = S.profiles.filter(function (p) { return p.id !== pid; });
    saveProfiles();
    try { localStorage.removeItem(K_STATE + pid); } catch (e) {}
    if (S.curId === pid) {
      S.curId = S.profiles[0].id;
      try { localStorage.setItem(K_CURRENT, S.curId); } catch (e) {}
      S.st = loadState(S.curId);
      S.ui.examSetup.mode = S.st.mode;
      S.ui.lectureId = S.st.lastLecture;
      S.view = 'home';
    }
    closeModal();
    render();
    toast('프로필을 삭제했어요');
  }

  /* ---------- 토스트 ---------- */
  var toastTimer = null;
  function toast(msg) {
    var el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, 1900);
  }

  /* ---------- 렌더 ---------- */
  function go(view) {
    S.ui.modal = null;
    if (view === 'exam') {
      if (!S.ui.examSetup.mode) S.ui.examSetup.mode = S.st.mode;
    }
    S.view = view;
    render();
    window.scrollTo(0, 0);
  }
  function render() {
    var mainViews = { home: 1, lectures: 1, exam: 1, compare: 1, records: 1 };
    var isMain = !!mainViews[S.view];
    renderTopbar(isMain);
    renderTabbar(isMain);
    var main = document.getElementById('main');
    main.className = isMain ? '' : 'no-tabbar';
    var html = '';
    switch (S.view) {
      case 'home': html = renderHome(); break;
      case 'lectures': html = renderLectures(); break;
      case 'lecture': html = renderLectureDetail(); break;
      case 'run': html = renderRun(); break;
      case 'exam': html = renderExamSetup(); break;
      case 'examRun': html = renderExamRun(); break;
      case 'examResult': html = renderExamResult(); break;
      case 'compare': html = renderCompare(); break;
      case 'records': html = renderRecords(); break;
      default: html = renderHome();
    }
    main.innerHTML = html;
    renderModal();
  }
  function rerenderKeepFocus(id) {
    var el = document.getElementById(id);
    var pos = el && typeof el.selectionStart === 'number' ? el.selectionStart : null;
    render();
    var el2 = document.getElementById(id);
    if (el2) {
      el2.focus();
      if (pos !== null) { try { el2.setSelectionRange(pos, pos); } catch (e) {} }
    }
  }

  /* ---------- 클릭 처리 ---------- */
  document.addEventListener('click', function (e) {
    var t = e.target.closest ? e.target.closest('[data-action]') : null;
    if (!t) return;
    var a = t.getAttribute('data-action');

    switch (a) {
      case 'modal-backdrop':
        if (e.target === t) closeModal();
        return;
      case 'close-modal': closeModal(); return;

      /* 탭·모드 */
      case 'nav':
        if (S.ui.exam && S.view === 'examRun') return;
        go(t.getAttribute('data-view'));
        return;
      case 'set-mode': {
        var m = t.getAttribute('data-mode');
        if (m === 'basic' || m === 'advanced') {
          S.st.mode = m;
          saveState();
          render();
        }
        return;
      }
      case 'open-profile': openProfileSheet(); return;
      case 'switch-profile': switchProfile(t.getAttribute('data-pid')); return;
      case 'add-profile': addProfile('new-profile-name'); return;
      case 'add-profile-inline': addProfile('new-profile-name'); return;
      case 'rename-profile-open': openRenameModal(t.getAttribute('data-pid')); return;
      case 'rename-profile-save': renameProfile(t.getAttribute('data-pid')); return;
      case 'delete-profile-open': openDeleteModal(t.getAttribute('data-pid')); return;
      case 'delete-profile-confirm': deleteProfile(t.getAttribute('data-pid')); return;

      /* 홈 */
      case 'quick-random': {
        var qids = shuffle(pool(S.st.mode).slice()).slice(0, 10).map(function (q) { return q.id; });
        startRun({ kind: 'quick', title: '랜덤 퀴즈 10문항', sub: (S.st.mode === 'basic' ? '기본 4지선다' : '심화 5지선다') + ' · 40강 전체', qids: qids, back: 'home' });
        return;
      }
      case 'quick-wrong': {
        var wl = shuffle(wrongList(S.st.mode).slice()).slice(0, 10).map(function (w) { return w.qid; });
        if (!wl.length) { toast('아직 오답이 없어요'); return; }
        startRun({ kind: 'quick', title: '틀렸던 문제 집중', sub: '오답 ' + wl.length + '문항', qids: wl, back: 'home' });
        return;
      }

      /* 강좌 */
      case 'lec-era': S.ui.lecEra = t.getAttribute('data-era'); render(); return;
      case 'open-lecture': {
        var lid = parseInt(t.getAttribute('data-lec'), 10);
        if (!LEC[lid]) return;
        S.ui.lectureId = lid;
        S.ui.lecTab = 'summary';
        S.st.lastLecture = lid;
        saveState();
        S.view = 'lecture';
        render();
        window.scrollTo(0, 0);
        return;
      }
      case 'open-lecture-from-wrong': {
        var lid2 = parseInt(t.getAttribute('data-lec'), 10);
        if (!LEC[lid2]) return;
        S.ui.lectureId = lid2;
        S.ui.lecTab = 'summary';
        S.st.lastLecture = lid2;
        saveState();
        S.view = 'lecture';
        render();
        window.scrollTo(0, 0);
        return;
      }
      case 'back-lectures': S.view = 'lectures'; render(); window.scrollTo(0, 0); return;
      case 'lec-tab': S.ui.lecTab = t.getAttribute('data-tab'); render(); return;
      case 'toggle-star': {
        var lid3 = parseInt(t.getAttribute('data-lec'), 10);
        var rec = S.st.lectures[lid3] || (S.st.lectures[lid3] = {});
        rec.starred = !rec.starred;
        saveState();
        render();
        toast(rec.starred ? '암기 완료로 표시했어요 ★' : '암기 표시를 풀었어요');
        return;
      }
      case 'start-lecture-quiz': {
        var lid4 = S.ui.lectureId;
        var l = LEC[lid4];
        if (!l) return;
        var lqs = pool(S.st.mode).filter(function (q) { return q.lecture === lid4; }).map(function (q) { return q.id; });
        startRun({ kind: 'lecture', title: l.title, sub: lid4 + '강 · 즉시 채점', qids: lqs, back: 'lecture', lectureId: lid4 });
        return;
      }

      /* 즉시 채점 퀴즈 */
      case 'run-pick': {
        var run = S.ui.run;
        if (!run || run.answered) return;
        var idx = parseInt(t.getAttribute('data-i'), 10);
        var q = qById(run.qids[run.idx]);
        var ok = recordAnswer(q, idx);
        run.chosen = idx;
        run.answered = true;
        run.results[run.idx] = ok;
        render();
        return;
      }
      case 'run-next': {
        var run2 = S.ui.run;
        if (!run2) return;
        if (run2.idx + 1 < run2.qids.length) {
          run2.idx++; run2.chosen = null; run2.answered = false;
          render(); window.scrollTo(0, 0);
        } else {
          run2.done = true;
          render(); window.scrollTo(0, 0);
        }
        return;
      }
      case 'run-restart': {
        var run3 = S.ui.run;
        if (!run3) return;
        run3.idx = 0; run3.chosen = null; run3.answered = false; run3.results = []; run3.done = false;
        render(); window.scrollTo(0, 0);
        return;
      }
      case 'run-close': {
        var run4 = S.ui.run;
        if (!run4) return;
        var back = run4.back;
        var kind = run4.kind;
        S.ui.run = null;
        if (back === 'lecture' && S.ui.lectureId) {
          S.ui.lecTab = 'summary';
          S.view = 'lecture';
        } else if (back === 'home') {
          S.view = 'home';
        } else {
          S.view = back || 'lectures';
        }
        render(); window.scrollTo(0, 0);
        return;
      }

      /* 모의고사 설정 */
      case 'exam-mode': S.ui.examSetup.mode = t.getAttribute('data-mode'); render(); return;
      case 'exam-count': S.ui.examSetup.count = parseInt(t.getAttribute('data-count'), 10); render(); return;
      case 'exam-timer': S.ui.examSetup.timer = !S.ui.examSetup.timer; render(); return;
      case 'exam-start': startExam(); return;

      /* 모의고사 응시 */
      case 'exam-pick': {
        var ex = S.ui.exam;
        if (!ex || ex.submitted) return;
        ex.answers[ex.idx] = parseInt(t.getAttribute('data-i'), 10);
        render();
        return;
      }
      case 'exam-prev': {
        var ex2 = S.ui.exam;
        if (!ex2 || ex2.idx === 0) return;
        ex2.idx--; render(); window.scrollTo(0, 0);
        return;
      }
      case 'exam-next': {
        var ex3 = S.ui.exam;
        if (!ex3 || ex3.idx + 1 >= ex3.count) return;
        ex3.idx++; render(); window.scrollTo(0, 0);
        return;
      }
      case 'exam-goto': {
        var ex4 = S.ui.exam;
        if (!ex4) return;
        ex4.idx = parseInt(t.getAttribute('data-i'), 10); render(); window.scrollTo(0, 0);
        return;
      }
      case 'exam-toggle-grid': {
        var ex5 = S.ui.exam;
        if (!ex5) return;
        ex5.gridOpen = !ex5.gridOpen; render();
        return;
      }
      case 'exam-flag': {
        var ex6 = S.ui.exam;
        if (!ex6) return;
        ex6.flagged[ex6.idx] = !ex6.flagged[ex6.idx]; render();
        return;
      }
      case 'exam-submit-open': openSubmitModal(); return;
      case 'exam-submit-confirm': submitExam(false); return;

      /* 결과 */
      case 'result-retry': {
        var r = S.ui.examResult;
        if (r) { S.ui.examSetup.mode = r.mode; S.ui.examSetup.count = r.count; }
        startExam();
        return;
      }

      /* 연표·비교 */
      case 'cmp-tab': S.ui.cmpTab = t.getAttribute('data-tab'); render(); return;
      case 'tl-era': S.ui.tlEra = t.getAttribute('data-era'); render(); return;
      case 'cmp-era': S.ui.cmpEra = t.getAttribute('data-era'); render(); return;

      /* 오답·기록 */
      case 'rec-mode': S.ui.recMode = t.getAttribute('data-mode'); render(); return;
      case 'rec-era': S.ui.recEra = t.getAttribute('data-era'); render(); return;
      case 'wrong-complete': {
        var qid = t.getAttribute('data-qid');
        if (S.st.wrong[qid]) {
          delete S.st.wrong[qid];
          saveState();
          render();
          toast('복습 완료! 오답노트에서 지웠어요');
        }
        return;
      }
      case 'wrong-retry': {
        var list = shuffle(filteredWrong().slice()).slice(0, 20);
        if (!list.length) { toast('오답이 없어요'); return; }
        startRun({ kind: 'wrong', title: '오답 다시 풀기', sub: '오답 ' + list.length + '문항 · 즉시 채점', qids: list.map(function (w) { return w.qid; }), back: 'records' });
        return;
      }
      case 'reset-records-open': openResetModal(); return;
      case 'reset-records-confirm': {
        var keepMode = S.st.mode;
        S.st = defaultState();
        S.st.mode = keepMode;
        saveState();
        closeModal();
        render();
        toast('학습 기록을 초기화했어요');
        return;
      }
    }
  });

  /* ---------- 입력 처리 ---------- */
  document.addEventListener('input', function (e) {
    var id = e.target && e.target.id;
    if (id === 'lec-search') { S.ui.lecSearch = e.target.value; rerenderKeepFocus('lec-search'); }
    else if (id === 'tl-search') { S.ui.tlSearch = e.target.value; rerenderKeepFocus('tl-search'); }
    else if (id === 'cmp-search') { S.ui.cmpSearch = e.target.value; rerenderKeepFocus('cmp-search'); }
  });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter') return;
    var id = e.target && e.target.id;
    if (id === 'new-profile-name') { e.preventDefault(); addProfile('new-profile-name'); }
    else if (id === 'rename-profile-name') {
      e.preventDefault();
      var btn = document.getElementById('rename-save');
      if (btn) renameProfile(btn.getAttribute('data-pid'));
    }
  });

  /* ---------- 시작 ---------- */
  function init() {
    S.profiles = loadProfiles();
    var cur = null;
    try { cur = localStorage.getItem(K_CURRENT); } catch (e) {}
    if (!S.profiles.some(function (p) { return p.id === cur; })) {
      cur = S.profiles[0].id;
      try { localStorage.setItem(K_CURRENT, cur); } catch (e) {}
    }
    S.curId = cur;
    S.st = loadState(cur);
    S.ui.examSetup.mode = S.st.mode;
    S.ui.lectureId = S.st.lastLecture;
    render();
    if ('serviceWorker' in navigator) {
      window.addEventListener('load', function () {
        navigator.serviceWorker.register('sw.js').catch(function () {});
      });
    }
  }
  init();
})();
