/* =========================================================
   중고거래 사기 위험도 자가진단기 — usedtrade.js
   외부 라이브러리 없음. 모든 계산은 입력 즉시 브라우저에서 수행.
   ========================================================= */
(function () {
  'use strict';

  var STORE_KEY = 'usedtradecheck.v1';

  /* ---------------- 기준표 ---------------- */

  var ITEMS = {
    elec:   { label: '전자기기', pts: 8 },
    ticket: { label: '티켓·상품권', pts: 12 },
    luxury: { label: '명품·한정판', pts: 8 },
    game:   { label: '게임·계정', pts: 12 },
    living: { label: '생활용품', pts: 0 },
    etc:    { label: '기타', pts: 4 }
  };

  var PRICES = {
    similar: { label: '시세와 비슷', pts: 0 },
    low:     { label: '10~25% 저렴', pts: 8 },
    half:    { label: '30% 이상 급처·반값', pts: 22 }
  };

  var METHODS = {
    meet:     { label: '만나서 직거래', pts: 0 },
    official: { label: '플랫폼 공식 안전결제', pts: 0 },
    transfer: { label: '계좌이체 선입금', pts: 18 },
    link:     { label: '외부 링크·안전결제 URL', pts: 35 }
  };

  var RISKS = {
    link: {
      pts: 34, fatal: true,
      label: '외부 링크로 “안전결제” 유도',
      why: '앱 밖 링크 결제는 가짜 결제 페이지일 가능성이 커요. 링크는 누르지 말고 앱 안에서 결제하세요.'
    },
    reject: {
      pts: 20,
      label: '앱 안전결제 거절, 계좌이체 요구',
      why: '안전결제를 피하는 건 수수료 때문이 아니라 기록을 남기지 않으려는 경우가 많아요.'
    },
    third: {
      pts: 14,
      label: '지인 물건·회사 경품·입금자명 다르게 요청',
      why: '판매자와 계좌 예금주가 다르면 대포통장을 거치는 3자 사기일 수 있어요.'
    },
    photo: {
      pts: 14,
      label: '인증샷 거절·사진 도용 의심',
      why: '오늘 날짜와 닉네임이 담긴 인증샷을 못 보내면 물건이 없는 경우가 많아요.'
    },
    hurry: {
      pts: 10,
      label: '빠른 입금 재촉',
      why: '결정할 시간을 주지 않는 건 사기의 대표적인 수법이에요.'
    },
    newacct: {
      pts: 10,
      label: '최근 가입·거래 내역 없음·본인인증 미완료',
      why: '새로 만든 계정은 사기 후 버리기 쉬워서 반복 피해가 자주 나와요.'
    },
    lookupNone: {
      pts: 6,
      label: '더치트·경찰청 조회 미확인',
      why: '계좌번호·전화번호로 무료 조회가 되는데, 안 해보고 입금하면 그냥 도박이에요.'
    },
    lookupHit: {
      pts: 30, fatal: true,
      label: '더치트·경찰청 조회에서 주의 이력',
      why: '같은 번호로 사기 신고가 접수돼 있어요. 조회 결과가 나오면 거래를 그만두세요.'
    }
  };

  var SAFETY = {
    meet:     { pts: -12, label: '사람 많은 곳 직거래·실물 확인 후 송금' },
    official: { pts: -12, label: '앱 안 공식 안전결제' },
    clean:    { pts: -10, label: '더치트·경찰청 조회 이상 없음' }
  };

  var LEVELS = [
    {
      key: 'safe', max: 24, label: '안전',
      headline: '크게 걸리는 신호는 없어요.',
      sub: '그래도 입금 전에 인증샷과 계좌 예금주는 한 번 더 확인하세요.'
    },
    {
      key: 'caution', max: 49, label: '주의',
      headline: '몇 가지만 더 확인하면 괜찮아요.',
      sub: '아래 할 일을 먼저 해보고, 애매하면 직거래나 앱 안 안전결제로 바꾸세요.'
    },
    {
      key: 'danger', max: 74, label: '위험',
      headline: '지금은 입금하면 안 돼요.',
      sub: '거래를 잠시 멈추고 아래 확인을 마친 뒤에 다시 판단하세요.'
    },
    {
      key: 'stop', max: 100, label: '고위험',
      headline: '입금하면 거의 못 돌려받아요.',
      sub: '거래를 중단하고 상대를 차단·신고하세요. 이미 보냈다면 아래 “이미 송금했다면” 순서를 바로 따라가세요.'
    }
  ];

  var PRESETS = {
    safe: {
      item: 'elec', amount: 320000, price: 'similar', method: 'meet',
      risks: {},
      safety: { meet: true, official: false, clean: true }
    },
    cheap: {
      item: 'elec', amount: 250000, price: 'half', method: 'transfer',
      risks: { hurry: true, lookupNone: true },
      safety: { meet: false, official: false, clean: false }
    },
    phish: {
      item: 'ticket', amount: 180000, price: 'low', method: 'link',
      risks: { link: true, reject: true, hurry: true },
      safety: { meet: false, official: false, clean: false }
    }
  };

  /* ---------------- helpers ---------------- */

  function $(id) { return document.getElementById(id); }
  function on(el, ev, fn) { if (el) el.addEventListener(ev, fn); }
  function setText(id, text) { var el = $(id); if (el) el.textContent = text; }
  function setHTML(id, html) { var el = $(id); if (el) el.innerHTML = html; }
  function all(sel) { return Array.prototype.slice.call(document.querySelectorAll(sel)); }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

  function parseNum(input) {
    if (typeof input === 'number') return isFinite(input) ? input : 0;
    var s = String(input == null ? '' : input)
      .replace(/[,\s₩원]/g, '')
      .replace(/[^0-9.\-]/g, '');
    var n = parseFloat(s);
    return isFinite(n) ? n : 0;
  }

  function numStr(v, dec) {
    if (!isFinite(v)) return '0';
    var s = Number(v).toFixed(dec == null ? 0 : dec);
    if (s.indexOf('.') !== -1) s = s.replace(/0+$/, '').replace(/\.$/, '');
    var neg = s.charAt(0) === '-';
    if (neg) s = s.slice(1);
    var parts = s.split('.');
    parts[0] = Number(parts[0] || 0).toLocaleString('ko-KR');
    return (neg ? '−' : '') + parts.join('.');
  }

  function won(v) { return isFinite(v) ? numStr(Math.round(v), 0) + '원' : '—'; }

  function signed(v) {
    if (!v) return '0';
    return (v > 0 ? '+' : '−') + numStr(Math.abs(v), 0);
  }

  function levelOf(score) {
    for (var i = 0; i < LEVELS.length; i++) {
      if (score <= LEVELS[i].max) return LEVELS[i];
    }
    return LEVELS[LEVELS.length - 1];
  }

  /* ---------------- state ---------------- */

  function blankRisks() {
    return { link: false, reject: false, third: false, photo: false, hurry: false, newacct: false, lookupNone: false, lookupHit: false };
  }
  function blankSafety() {
    return { meet: false, official: false, clean: false };
  }

  var state = {
    item: 'elec',
    amount: 300000,
    price: 'similar',
    method: 'official',
    risks: blankRisks(),
    safety: { meet: false, official: true, clean: false },
    preset: null
  };

  function freshState() {
    return {
      item: 'elec',
      amount: 300000,
      price: 'similar',
      method: 'official',
      risks: blankRisks(),
      safety: { meet: false, official: true, clean: false },
      preset: null
    };
  }

  /* ---------------- 계산 ---------------- */

  function compute() {
    var item = ITEMS[state.item] || ITEMS.etc;
    var price = PRICES[state.price] || PRICES.similar;
    var method = METHODS[state.method] || METHODS.meet;
    var amount = Math.max(0, Math.round(state.amount || 0));
    var amountPts = amount >= 500000 ? 6 : amount >= 300000 ? 4 : amount >= 100000 ? 2 : 0;

    var rows = [];
    var base = 0;

    rows.push({ label: '품목 · ' + item.label, pts: item.pts });
    rows.push({ label: '가격 · ' + price.label, pts: price.pts });
    rows.push({ label: '거래 방식 · ' + method.label, pts: method.pts });
    rows.push({ label: '금액 · ' + won(amount), pts: amountPts });
    base = item.pts + price.pts + method.pts + amountPts;

    var riskPts = 0;
    Object.keys(RISKS).forEach(function (k) {
      if (!state.risks[k]) return;
      riskPts += RISKS[k].pts;
      rows.push({ label: RISKS[k].label, pts: RISKS[k].pts, risk: true });
    });

    var safePts = 0;
    Object.keys(SAFETY).forEach(function (k) {
      if (!state.safety[k]) return;
      safePts += SAFETY[k].pts;
      rows.push({ label: SAFETY[k].label, pts: SAFETY[k].pts, safe: true });
    });

    var raw = base + riskPts + safePts;

    var floor = 0;
    if (state.risks.link || state.method === 'link') floor = 75;
    if (state.risks.lookupHit) floor = 75;

    var score = clamp(Math.round(raw), 0, 100);
    var floorApplied = floor > 0 && score < floor;
    if (floorApplied) score = floor;
    score = clamp(score, 0, 100);

    return {
      score: score, raw: Math.round(raw), floor: floor, floorApplied: floorApplied,
      amount: amount, amountPts: amountPts, base: base, riskPts: riskPts, safePts: safePts,
      item: item, price: price, method: method, rows: rows
    };
  }

  /* ---------------- 렌더 ---------------- */

  function render() {
    var r = compute();
    var lv = levelOf(r.score);

    var sc = $('score');
    if (sc) { sc.textContent = numStr(r.score, 0); sc.className = 'score-val lv-' + lv.key; }

    var badge = $('v-badge');
    if (badge) { badge.textContent = lv.label; badge.className = 'v-badge lv-' + lv.key; }

    var needle = $('rg-needle');
    if (needle) needle.style.left = r.score + '%';

    setHTML('verdict', esc(lv.headline) + '<span class="vd-sub">' + esc(lv.sub) + '</span>');

    renderReasons(r);
    renderTodo(r, lv);
    renderBreakdown(r);
    renderSticky(r, lv);
    save();
  }

  function renderReasons(r) {
    var items = [];

    Object.keys(RISKS).forEach(function (k) {
      if (!state.risks[k]) return;
      items.push({ pts: RISKS[k].pts, text: RISKS[k].label + ' — ' + RISKS[k].why });
    });
    items.sort(function (a, b) { return b.pts - a.pts; });

    if (state.method === 'link' && !state.risks.link) {
      items.push({ pts: 35, text: '결제를 앱 밖 링크로 한다고 하네요 — 가짜 안전결제 페이지일 수 있어요.' });
    }
    if (state.price === 'half') {
      items.push({ pts: 22, text: '시세보다 30% 이상 싼 급처예요. 반값에는 이유가 있어요.' });
    }
    if (state.method === 'transfer') {
      items.push({ pts: 18, text: '물건을 받기 전에 계좌이체로 돈을 보내는 거래예요.' });
    }

    var html = '';
    var shown = items.slice(0, 4);
    shown.forEach(function (it) {
      html += '<li><span>' + esc(it.text) + '</span></li>';
    });

    if (shown.length === 0) {
      html += '<li class="ok"><span>체크한 위험 신호가 없어요.</span></li>';
      var safeRows = [];
      Object.keys(SAFETY).forEach(function (k) {
        if (state.safety[k]) safeRows.push(SAFETY[k].label);
      });
      if (safeRows.length) {
        html += '<li class="ok"><span>' + esc(safeRows.join(' · ')) + ' — 확인한 항목이 점수를 낮췄어요.</span></li>';
      } else {
        html += '<li class="ok"><span>직거래나 앱 안 공식결제인지, 인증샷은 받았는지 한 번만 더 보세요.</span></li>';
      }
    }

    setHTML('reasons', html);
  }

  function renderTodo(r, lv) {
    var list = [];

    if (lv.key === 'stop') {
      list.push('상대에게 <b>입금하지 말고</b> 대화를 끝내세요. 이미 보냈다면 이 페이지 아래 “이미 송금했다면” 순서를 바로 따라가세요.');
      list.push('상대 계정을 <b>차단·신고</b>하고, 대화는 지우지 말고 그대로 캡처해 두세요.');
    } else if (lv.key === 'danger') {
      list.push('지금 바로 <b>입금하지 말고</b> 보류하세요. 아래 확인을 마칠 때까지 기다리는 게 돈을 지키는 길이에요.');
    } else if (lv.key === 'caution') {
      list.push('체크하지 않은 항목 중 <b>인증샷·계좌 예금주·조회</b>를 먼저 확인하세요.');
    } else if (!(state.method === 'meet' && state.safety.meet)) {
      list.push('직거래라면 <b>사람 많은 곳에서 실물·작동 확인 후</b> 송금하세요.');
    }

    if (state.method === 'link' || state.risks.link) {
      list.push('카톡·문자로 받은 <b>결제 링크는 누르지 말고 삭제</b>하세요. 결제는 앱 안에서만 해요.');
    }
    if (state.method === 'transfer' || state.risks.reject) {
      list.push('<b>계좌이체 대신 앱 안 공식 안전결제나 직거래</b>로 바꾸자고 말해보세요. 바꾸길 거부하면 거래를 그만두세요.');
    }
    if (!state.safety.clean) {
      list.push('더치트(thecheat.co.kr)와 경찰청 사이버안전지킴이 ‘사기번호’에서 <b>계좌번호·전화번호를 조회</b>하세요. 무료예요.');
    }
    if (state.risks.third) {
      list.push('계좌 <b>예금주 이름이 판매자와 같은지</b> 확인하세요. 다르면 입금하지 마세요.');
    }
    if (state.risks.photo) {
      list.push('오늘 날짜와 닉네임을 적은 메모를 물건 옆에 두고 찍은 <b>인증샷</b>을 요청하세요.');
    }
    if (state.risks.hurry) {
      list.push('재촉에는 “<b>하루만 생각해볼게요</b>”라고 답하고 시간을 두세요. 급할수록 사기예요.');
    }
    if (state.risks.newacct) {
      list.push('프로필 <b>가입일·받은 후기·본인인증 배지</b>를 확인하세요.');
    }
    if (state.method === 'meet' && state.safety.meet) {
      list.push('만남은 <b>낮에 사람 많은 곳</b>(역 출구·카페)에서, 물건 작동 확인 후 송금하세요.');
    } else if (lv.key === 'safe') {
      list.push('인증샷(오늘 날짜·닉네임)은 받아두면 나중에 문제 생겼을 때 도움이 돼요.');
    }

    list = list.slice(0, 6);
    list.push('조금이라도 이상하면 <b>거래를 그만두는 게 제일 싸요.</b>');

    var html = '';
    list.forEach(function (t) { html += '<li>' + t + '</li>'; });
    setHTML('todo', html);
    setText('todo-hint', lv.label + ' · 순서대로');
  }

  function renderBreakdown(r) {
    var html = '';
    r.rows.forEach(function (row) {
      var cls = row.pts > 0 ? 'kv-val plus' : (row.pts < 0 ? 'kv-val minus' : 'kv-val');
      html += '<li><span class="kv-name">' + esc(row.label) + '</span>'
        + '<span class="' + cls + '">' + esc(signed(row.pts)) + '</span></li>';
    });
    html += '<li class="total"><span class="kv-name">합계 <span class="kv-desc">'
      + '기본 ' + signed(r.base) + ' · 위험 ' + signed(r.riskPts) + ' · 안전 ' + signed(r.safePts)
      + '</span></span><span class="kv-val">' + numStr(r.score, 0) + '점</span></li>';
    setHTML('breakdown', html);

    var note = $('floor-note');
    if (note) {
      if (r.floorApplied) {
        note.hidden = false;
        note.textContent = '치명 신호가 있어서 최소 ' + r.floor + '점으로 올렸어요. 합계가 ' + numStr(r.raw, 0)
          + '점이어도 외부 링크 결제·조회 이력은 실제 피해로 이어지는 비율이 높아요.';
      } else if (r.raw > 100) {
        note.hidden = false;
        note.textContent = '합계가 ' + numStr(r.raw, 0) + '점이라 최고점인 100점으로 맞췄어요. 위험 신호가 그만큼 많이 겹쳤다는 뜻이에요.';
      } else {
        note.hidden = true;
        note.textContent = '';
      }
    }
  }

  function renderSticky(r, lv) {
    setText('sb-val', numStr(r.score, 0));
    setText('sb-level', lv.label);
  }

  /* ---------------- 입력 UI 동기화 ---------------- */

  function syncInputs() {
    var amt = $('t-amount');
    if (amt && document.activeElement !== amt) amt.value = numStr(state.amount, 0);

    all('[data-method]').forEach(function (el) {
      el.checked = el.getAttribute('data-method') === state.method;
    });

    all('[data-risk]').forEach(function (el) {
      var k = el.getAttribute('data-risk');
      el.checked = !!state.risks[k];
      toggleRow(el, !!state.risks[k]);
    });
    all('[data-safe]').forEach(function (el) {
      var k = el.getAttribute('data-safe');
      el.checked = !!state.safety[k];
      toggleRow(el, !!state.safety[k]);
    });

    syncChips();
  }

  function toggleRow(input, isOn) {
    var label = input.closest ? input.closest('.check') : null;
    if (label) label.classList.toggle('is-on', isOn);
  }

  function syncChips() {
    all('[data-item]').forEach(function (b) {
      b.classList.toggle('is-on', b.getAttribute('data-item') === state.item);
    });
    all('[data-price]').forEach(function (b) {
      b.classList.toggle('is-on', b.getAttribute('data-price') === state.price);
    });
    all('[data-amount]').forEach(function (b) {
      b.classList.toggle('is-on', Number(b.getAttribute('data-amount')) === Math.round(state.amount));
    });
    all('[data-preset]').forEach(function (b) {
      b.classList.toggle('is-on', b.getAttribute('data-preset') === state.preset);
    });
  }

  function touch() { state.preset = null; }

  /* ---------------- 이벤트 ---------------- */

  function bind() {
    var amt = $('t-amount');
    if (amt) {
      on(amt, 'input', function () {
        state.amount = Math.max(0, parseNum(amt.value));
        touch();
        syncChips();
        render();
      });
      on(amt, 'blur', function () {
        amt.value = numStr(parseNum(amt.value), 0);
        state.amount = Math.max(0, parseNum(amt.value));
        render();
      });
      on(amt, 'focus', function () { amt.select(); });
    }

    all('[data-item]').forEach(function (b) {
      on(b, 'click', function () {
        state.item = b.getAttribute('data-item');
        touch(); syncChips(); render();
      });
    });

    all('[data-price]').forEach(function (b) {
      on(b, 'click', function () {
        state.price = b.getAttribute('data-price');
        touch(); syncChips(); render();
      });
    });

    all('[data-amount]').forEach(function (b) {
      on(b, 'click', function () {
        state.amount = Number(b.getAttribute('data-amount')) || 0;
        touch(); syncInputs(); render();
      });
    });

    all('[data-method]').forEach(function (el) {
      on(el, 'change', function () {
        if (!el.checked) return;
        state.method = el.getAttribute('data-method');
        touch(); syncChips(); render();
      });
    });

    all('[data-risk]').forEach(function (el) {
      on(el, 'change', function () {
        var k = el.getAttribute('data-risk');
        state.risks[k] = el.checked;

        /* 서로 모순되는 조회 상태는 하나만 남김 */
        if (el.checked && k === 'lookupNone') {
          state.risks.lookupHit = false;
          state.safety.clean = false;
        }
        if (el.checked && k === 'lookupHit') {
          state.risks.lookupNone = false;
          state.safety.clean = false;
        }

        touch();
        syncInputs();
        render();
      });
    });

    all('[data-safe]').forEach(function (el) {
      on(el, 'change', function () {
        var k = el.getAttribute('data-safe');
        state.safety[k] = el.checked;
        if (el.checked && k === 'clean') {
          state.risks.lookupNone = false;
          state.risks.lookupHit = false;
        }
        touch();
        syncInputs();
        render();
      });
    });

    all('[data-preset]').forEach(function (b) {
      on(b, 'click', function () {
        var p = PRESETS[b.getAttribute('data-preset')];
        if (!p) return;
        state.item = p.item;
        state.amount = p.amount;
        state.price = p.price;
        state.method = p.method;
        state.risks = blankRisks();
        state.safety = blankSafety();
        Object.keys(p.risks || {}).forEach(function (k) { if (k in state.risks) state.risks[k] = !!p.risks[k]; });
        Object.keys(p.safety || {}).forEach(function (k) { if (k in state.safety) state.safety[k] = !!p.safety[k]; });
        state.preset = b.getAttribute('data-preset');
        syncInputs();
        render();
        toast('예시를 불러왔어요 · 내 상황에 맞게 고쳐보세요');
      });
    });

    all('[data-reset]').forEach(function (b) { on(b, 'click', resetAll); });

    document.addEventListener('click', function (e) {
      var btn = e.target.closest ? e.target.closest('[data-copy]') : null;
      if (!btn) return;
      e.preventDefault();
      handleCopy();
    });
  }

  /* ---------------- 복사 ---------------- */

  function copyText() {
    var r = compute();
    var lv = levelOf(r.score);
    var L = [];

    L.push('[중고거래 사기 위험도 자가진단]');
    L.push('위험도 ' + r.score + '점 · ' + lv.label);
    L.push('품목 ' + r.item.label + ' · ' + won(r.amount) + ' · ' + r.price.label + ' · ' + r.method.label);
    L.push('');

    var risks = [];
    Object.keys(RISKS).forEach(function (k) {
      if (state.risks[k]) risks.push('· ' + RISKS[k].label + ' (' + signed(RISKS[k].pts) + ')');
    });
    if (risks.length) {
      L.push('체크한 위험 신호');
      L = L.concat(risks);
    } else {
      L.push('체크한 위험 신호 없음');
    }

    var safe = [];
    Object.keys(SAFETY).forEach(function (k) {
      if (state.safety[k]) safe.push('· ' + SAFETY[k].label);
    });
    if (safe.length) {
      L.push('');
      L.push('확인한 안전 항목');
      L = L.concat(safe);
    }

    L.push('');
    L.push('지금 할 일');
    var steps = all('#todo li').map(function (li) { return li.textContent.trim(); });
    steps.forEach(function (t, i) { L.push((i + 1) + '. ' + t); });

    L.push('');
    L.push('— 자취생 생활 계산기 · starha2015-svg.github.io/used-trade-check.html');
    return L.join('\n');
  }

  function writeClipboard(text) {
    if (navigator.clipboard && window.isSecureContext && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text);
    }
    return new Promise(function (resolve, reject) {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '-1000px';
      ta.style.left = '0';
      document.body.appendChild(ta);
      ta.select();
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (err) { ok = false; }
      document.body.removeChild(ta);
      if (ok) resolve(); else reject(new Error('copy failed'));
    });
  }

  var toastTimer = null;
  function toast(msg) {
    var el = $('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, 2200);
  }

  function handleCopy() {
    var text = copyText();
    writeClipboard(text).then(function () {
      toast('진단 결과를 복사했어요 · 카톡에 붙여넣기');
    }).catch(function () {
      window.prompt('아래 내용을 복사해 주세요', text);
    });
  }

  /* ---------------- 저장/복원 ---------------- */

  function save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) { /* 무시 */ }
  }

  function load() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (!raw) return;
      var d = JSON.parse(raw);
      if (!d || typeof d !== 'object') return;

      if (d.item && ITEMS[d.item]) state.item = d.item;
      if (d.price && PRICES[d.price]) state.price = d.price;
      if (d.method && METHODS[d.method]) state.method = d.method;
      if (d.amount !== undefined && isFinite(parseNum(d.amount))) {
        state.amount = clamp(parseNum(d.amount), 0, 100000000);
      }
      if (d.risks && typeof d.risks === 'object') {
        Object.keys(state.risks).forEach(function (k) {
          if (typeof d.risks[k] === 'boolean') state.risks[k] = d.risks[k];
        });
      }
      if (d.safety && typeof d.safety === 'object') {
        Object.keys(state.safety).forEach(function (k) {
          if (typeof d.safety[k] === 'boolean') state.safety[k] = d.safety[k];
        });
      }
      if (d.preset && PRESETS[d.preset]) state.preset = d.preset;

      /* 저장된 값이 서로 모순되면 정리 */
      if (state.safety.clean) { state.risks.lookupNone = false; state.risks.lookupHit = false; }
      if (state.risks.lookupNone && state.risks.lookupHit) state.risks.lookupHit = false;
    } catch (e) { /* 무시 */ }
  }

  /* ---------------- 초기화 ---------------- */

  function resetAll() {
    if (!window.confirm('입력한 값을 모두 지우고 처음 상태로 돌아갈까요?')) return;
    state = freshState();
    try { localStorage.removeItem(STORE_KEY); } catch (e) { /* 무시 */ }
    syncInputs();
    render();
    toast('처음 상태로 돌아갔어요');
  }

  /* ---------------- init ---------------- */

  function init() {
    load();
    syncInputs();
    bind();
    render();
    syncInputs();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
