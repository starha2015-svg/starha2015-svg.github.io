/* =========================================================
   원룸 관리비·공과금 N빵 계산기 — utility.js
   외부 라이브러리 없음. 모든 계산은 입력 즉시 브라우저에서 수행.
   탭 1: 균등 N빵 + 선결제 정산
   탭 2: 거주일수(일할)·비율 정산
   ========================================================= */
(function () {
  'use strict';

  var STORE_KEY = 'utilitycalc.v1';

  var EXPENSES = [
    { key: 'rent', label: '월세' },
    { key: 'mgmt', label: '관리비' },
    { key: 'elec', label: '전기요금' },
    { key: 'gas', label: '가스·난방' },
    { key: 'water', label: '수도요금' },
    { key: 'etc', label: '인터넷·기타' }
  ];

  var DEFAULT_NAMES = ['나', '지훈', '수아', '민재', '하늘', '예린'];

  var PRESETS = {
    two: { count: 2, rent: 0, mgmt: 80000, elec: 35000, gas: 20000, water: 8000, etc: 22000 },
    winter: { count: 2, rent: 450000, mgmt: 120000, elec: 45000, gas: 120000, water: 10000, etc: 22000 },
    share3: { count: 3, rent: 900000, mgmt: 180000, elec: 60000, gas: 40000, water: 15000, etc: 33000 }
  };

  var RMODE_LABEL = { round: '반올림', ceil: '올림', floor: '내림' };
  var BAR_COLORS = ['#0B2545', '#0FC7A6', '#6C8FB4', '#F2B84B', '#E4695E', '#8B7BD8'];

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
      .replace(/[,\s₩원%일]/g, '')
      .replace(/[^0-9.\-]/g, '');
    var n = parseFloat(s);
    return isFinite(n) ? n : 0;
  }

  function trimZeros(s) {
    if (s.indexOf('.') !== -1) s = s.replace(/0+$/, '').replace(/\.$/, '');
    return s;
  }

  function numStr(v, dec) {
    if (!isFinite(v)) return '0';
    var s = trimZeros(Number(v).toFixed(dec == null ? 2 : dec));
    var neg = s.charAt(0) === '-';
    if (neg) s = s.slice(1);
    var parts = s.split('.');
    parts[0] = Number(parts[0] || 0).toLocaleString('ko-KR');
    return (neg ? '−' : '') + parts.join('.');
  }

  function won(v) {
    if (!isFinite(v)) return '—';
    return numStr(Math.round(v), 0) + '원';
  }

  function pct(v, dec) { return numStr(v, dec == null ? 1 : dec) + '%'; }

  function applyRound(v, unit, mode) {
    var u = unit > 0 ? unit : 1;
    if (mode === 'ceil') return Math.ceil(v / u) * u;
    if (mode === 'floor') return Math.floor(v / u) * u;
    return Math.round(v / u) * u;
  }

  function sumArr(arr) {
    var s = 0;
    for (var i = 0; i < arr.length; i++) s += arr[i] || 0;
    return s;
  }

  /* ---------------- state ---------------- */

  var state = {
    tab: 'split',
    count: 2,
    names: DEFAULT_NAMES.slice(),
    rent: 0, mgmt: 80000, elec: 35000, gas: 20000, water: 8000, etc: 22000,
    payers: { rent: 0, mgmt: 0, elec: 0, gas: 0, water: 0, etc: 0 },
    unit: 100,
    rmode: 'ceil',
    total: 300000,
    mode: 'days',
    days: [30, 18, 30, 30, 30, 30],
    pcts: [50, 50, 0, 0, 0, 0]
  };

  function displayName(i) {
    var n = (state.names[i] || '').trim();
    if (n) return n;
    return i === 0 ? '나' : '친구' + i;
  }

  /* ---------------- 탭 1 계산 ---------------- */

  function computeSplit() {
    var n = clamp(Math.round(state.count), 2, 6);

    var items = EXPENSES.map(function (e) {
      var amt = Math.max(0, Math.round(state[e.key] || 0));
      return {
        key: e.key,
        label: e.label,
        amount: amt,
        payer: clamp(Math.round(state.payers[e.key] || 0), 0, n - 1)
      };
    });

    var total = 0;
    items.forEach(function (it) { total += it.amount; });

    var raw = n > 0 ? total / n : 0;
    var share = applyRound(raw, state.unit, state.rmode);

    /* 끝전은 총무(첫 번째)가 맞춤. 총무가 마이너스가 되면 다른 사람에게서 덜어냄 */
    var per = [];
    for (var i = 0; i < n; i++) per.push(share);
    var diff = total - share * n;
    per[0] += diff;
    var k = 1;
    while (per[0] < 0 && k < n) {
      var take = Math.min(-per[0], per[k]);
      per[k] -= take;
      per[0] += take;
      k++;
    }

    var paid = [];
    for (i = 0; i < n; i++) paid.push(0);
    items.forEach(function (it) { paid[it.payer] += it.amount; });

    var net = [];
    for (i = 0; i < n; i++) net.push(paid[i] - per[i]);

    /* 누가 누구에게 보낼지 (음수 = 보낼 사람, 양수 = 받을 사람) */
    var debtors = [], creditors = [];
    for (i = 0; i < n; i++) {
      if (net[i] < 0) debtors.push({ i: i, left: -net[i] });
      else if (net[i] > 0) creditors.push({ i: i, left: net[i] });
    }
    var payments = [];
    var ci = 0;
    debtors.forEach(function (d) {
      while (d.left > 0 && ci < creditors.length) {
        var c = creditors[ci];
        var amt = Math.min(d.left, c.left);
        if (amt > 0) {
          payments.push({ from: d.i, to: c.i, amount: amt });
          d.left -= amt;
          c.left -= amt;
        }
        if (c.left <= 0) ci++;
      }
    });

    return {
      n: n, items: items, total: total, raw: raw, share: share,
      per: per, paid: paid, net: net, payments: payments
    };
  }

  /* ---------------- 탭 2 계산 ---------------- */

  function computeDaily() {
    var n = clamp(Math.round(state.count), 2, 6);
    var T = Math.max(0, Math.round(state.total));

    var weights = [];
    var i;
    for (i = 0; i < n; i++) {
      var w = state.mode === 'pct' ? state.pcts[i] : state.days[i];
      weights.push(Math.max(0, Number(w) || 0));
    }

    var sumW = sumArr(weights);
    var shares = [];
    var rawArr = [];
    for (i = 0; i < n; i++) { shares.push(0); rawArr.push(0); }

    if (sumW > 0) {
      for (i = 0; i < n; i++) {
        rawArr[i] = T * weights[i] / sumW;
        shares[i] = applyRound(rawArr[i], state.unit, state.rmode);
      }
      /* 합이 총액과 맞도록 끝전 조정 (비중이 큰 사람부터) */
      var diff = T - sumArr(shares);
      var order = [];
      for (i = 0; i < n; i++) order.push(i);
      order.sort(function (a, b) { return weights[b] - weights[a] || a - b; });

      var guard = 0;
      while (diff > 0 && guard < 40) {
        shares[order[guard % n]] += (state.unit > 0 ? state.unit : 1);
        diff -= (state.unit > 0 ? state.unit : 1);
        guard++;
      }
      guard = 0;
      var oi = 0;
      while (diff < 0 && guard < 40) {
        var idx = order[oi % n];
        var cut = Math.min(-diff, shares[idx]);
        if (cut > 0) { shares[idx] -= cut; diff += cut; }
        oi++;
        guard++;
      }
    }

    return { n: n, T: T, weights: weights, sumW: sumW, rawArr: rawArr, shares: shares };
  }

  /* ---------------- 탭1 렌더 ---------------- */

  function renderSplit() {
    var r = computeSplit();

    setText('u-per', numStr(r.share, 0));
    setText('u-badge', r.n + '명 · ' + state.unit + '원 ' + RMODE_LABEL[state.rmode]);
    setText('u-item-hint', r.n + '명 기준');

    if (r.total <= 0) {
      setText('u-exact', '금액을 넣으면 바로 계산돼요');
      setHTML('u-formula', '관리비·전기·가스·수도·인터넷 금액을 넣어 주세요.');
    } else {
      var rawTxt = Math.abs(r.raw - Math.round(r.raw)) < 0.005 ? numStr(r.raw, 0) : numStr(r.raw, 2);
      setText('u-exact', '총 ' + won(r.total) + ' ÷ ' + r.n + '명 = ' + rawTxt + '원');

      var expr = r.items.filter(function (it) { return it.amount > 0; })
        .map(function (it) { return it.label + ' ' + won(it.amount); })
        .join(' + ');
      var adjust = r.per[0] - r.share;
      var tail = adjust === 0
        ? '1인당 ' + won(r.share) + ' · 끝전 딱 맞아떨어졌어요'
        : '1인당 ' + won(r.share) + ' · ' + state.unit + '원 ' + RMODE_LABEL[state.rmode]
          + '이라 총무(' + esc(displayName(0)) + ')는 ' + won(r.per[0])
          + ' (' + (adjust > 0 ? '+' : '') + won(adjust) + ')';
      setHTML('u-formula', esc(expr) + ' = <b>' + won(r.total) + '</b><span class="fx">' + tail + '</span>');
    }

    /* 누가 누구에게 */
    var payUl = $('u-pay-list');
    if (payUl) {
      if (r.total <= 0) {
        payUl.innerHTML = '<li class="pay-empty">금액을 넣으면 누가 누구에게 얼마 보낼지 나와요.</li>';
      } else if (r.payments.length === 0) {
        payUl.innerHTML = '<li class="pay-empty">보낼 돈이 없어요. 각자 낸 만큼 부담해서 정산이 끝났어요.</li>';
      } else {
        payUl.innerHTML = r.payments.map(function (p) {
          return '<li><span>' + esc(displayName(p.from)) + '</span>'
            + '<span class="pay-arrow">→</span>'
            + '<span>' + esc(displayName(p.to)) + '</span>'
            + '<span class="pay-amt">' + won(p.amount) + '</span></li>';
        }).join('');
      }
    }

    setText('u-pay-hint', r.total > 0 ? '총무 ' + displayName(0) + ' 기준' : '총무 기준');

    var others = [];
    for (var i = 1; i < r.n; i++) {
      if (r.paid[i] > 0) others.push(displayName(i) + ' ' + won(r.paid[i]));
    }
    setText('u-pay-note', r.total > 0
      ? '총무가 먼저 낸 돈 ' + won(r.paid[0]) + ' · 부담 ' + won(r.per[0])
        + (others.length ? ' · ' + others.join(', ') + ' 선결제' : '')
      : '항목마다 먼저 낸 사람을 바꿀 수 있어요.');

    /* 항목별 1인당 */
    var kv = $('u-items');
    if (kv) {
      var rows = '';
      r.items.forEach(function (it) {
        if (it.amount <= 0) return;
        var perItem = Math.round(it.amount / r.n);
        var desc = won(it.amount) + (it.payer !== 0 ? ' · ' + esc(displayName(it.payer)) + ' 선결제' : '');
        rows += '<li><span class="kv-name">' + esc(it.label) + '<span class="kv-desc">' + desc + '</span></span>'
          + '<span class="kv-val">' + won(perItem) + '</span></li>';
      });
      rows += '<li class="total"><span class="kv-name">총 정산 금액 <span class="kv-desc">'
        + r.items.filter(function (it) { return it.amount > 0; }).length + '개 항목 · ' + r.n + '명</span></span>'
        + '<span class="kv-val">' + won(r.total) + '</span></li>';
      kv.innerHTML = rows;
    }

    setHTML('u-fx-line', r.total > 0
      ? '1인당 = ' + won(r.total) + ' ÷ ' + r.n + '명 = <b>' + won(r.raw) + '</b>'
        + ' → ' + state.unit + '원 ' + RMODE_LABEL[state.rmode] + ' <b>' + won(r.share) + '</b>'
      : '1인당 = 총액 ÷ 인원수');
    setText('u-fx-sub', r.total > 0 && r.per[0] !== r.share
      ? '끝전 차액 ' + (r.per[0] - r.share > 0 ? '+' : '') + won(r.per[0] - r.share)
        + '은 총무(' + displayName(0) + ') 몫에서 조정했어요. 사람별 금액을 다 더하면 ' + won(r.total) + '이 돼요.'
      : '항목별 1인당 금액은 원 단위로 반올림해서 표시했어요. 합계는 총무 몫에서 맞춰요.');
  }

  /* ---------------- 탭2 렌더 ---------------- */

  function renderDaily() {
    var r = computeDaily();
    var name0 = displayName(0);

    setText('d-me-name', '(' + name0 + ')');
    setText('d-per', numStr(r.shares[0], 0));
    setText('d-badge', r.n + '명 · ' + (state.mode === 'days' ? '일할' : '비율')
      + ' · ' + state.unit + '원 ' + RMODE_LABEL[state.rmode]);
    setText('d-count-hint', r.n + '명');

    if (r.T <= 0) {
      setText('d-exact', '나눌 금액을 넣으면 바로 계산돼요');
      setHTML('d-formula', '관리비·공과금 총액을 넣어 주세요.');
    } else if (r.sumW <= 0) {
      setText('d-exact', '거주일수나 비율을 넣어 주세요');
      setHTML('d-formula', '사람마다 거주일수(또는 비율)를 넣으면 나눠드려요.');
    } else {
      setText('d-exact', '총 ' + won(r.T) + ' · ' + weightSummary(r));
      var list = [];
      for (var i = 0; i < r.n; i++) {
        list.push(esc(displayName(i)) + ' ' + (state.mode === 'pct'
          ? weightText(r, i)
          : weightText(r, i) + '(' + pct(sharePct(r, i)) + ')'));
      }
      setHTML('d-formula', list.join(' · '));
    }

    /* 비율 바 */
    var bar = $('d-bar');
    if (bar) {
      var html = '';
      for (i = 0; i < r.n; i++) {
        var w = (r.T > 0 && r.sumW > 0) ? (r.shares[i] / r.T * 100) : 0;
        html += '<span class="s' + i + '" style="width:' + Math.max(0, Math.min(100, w)) + '%"></span>';
      }
      bar.innerHTML = html;
    }

    /* 사람별 표 */
    var kv = $('d-rows');
    if (kv) {
      var rows = '';
      for (i = 0; i < r.n; i++) {
        rows += '<li><span class="kv-name">'
          + '<span class="split-dot" style="background:' + BAR_COLORS[i % BAR_COLORS.length] + '"></span>'
          + esc(displayName(i))
          + (i === 0 ? ' <span class="kv-desc" style="display:inline;color:var(--mint-d)">총무</span>' : '')
          + '<span class="kv-desc">'
          + (state.mode === 'pct' ? '비율 ' + weightText(r, i) : weightText(r, i) + ' · ' + pct(sharePct(r, i)))
          + '</span></span>'
          + '<span class="kv-val">' + won(r.shares[i]) + '</span></li>';
      }
      rows += '<li class="total"><span class="kv-name">합계 <span class="kv-desc">'
        + (state.mode === 'days' ? '전체 거주일수 ' + numStr(r.sumW, 0) + '일' : '비율 합 ' + pct(r.sumW))
        + '</span></span><span class="kv-val">' + won(sumArr(r.shares)) + '</span></li>';
      kv.innerHTML = rows;
    }

    /* 사람별 비율 라벨(입력줄 옆) */
    for (i = 0; i < r.n; i++) {
      var p = $('d-pct-' + i);
      if (p) p.textContent = r.sumW > 0 ? pct(sharePct(r, i)) : '—';
    }

    setHTML('d-fx-line', r.T > 0 && r.sumW > 0
      ? '내 부담액 = ' + won(r.T) + ' × (' + weightText(r, 0) + ' ÷ '
        + (state.mode === 'days' ? '전체 ' + numStr(r.sumW, 0) + '일' : '비율 합 ' + pct(r.sumW)) + ')'
        + ' = <b>' + won(r.T * r.weights[0] / r.sumW) + '</b>'
        + ' → ' + state.unit + '원 ' + RMODE_LABEL[state.rmode] + ' <b>' + won(r.shares[0]) + '</b>'
      : '1인당 = 총액 × (내 거주일수 ÷ 전체 거주일수)');
    setText('d-fx-sub', r.T > 0 && r.sumW > 0
      ? '모든 사람 금액을 더하면 ' + won(sumArr(r.shares)) + '이 돼요. 끝전 차액은 비중이 큰 사람 몫에서 조정했어요.'
      : '두 사람이 겹쳐서 사는 기간이 있어도 입력한 날짜 수 합계로 나누니까 그대로 넣으면 돼요.');
  }

  function sharePct(r, i) {
    if (r.sumW <= 0) return 0;
    return r.weights[i] / r.sumW * 100;
  }

  function weightText(r, i) {
    if (state.mode === 'days') return numStr(Math.round(r.weights[i]), 0) + '일';
    return numStr(Math.round(r.weights[i] * 10) / 10, 1).replace(/\.0$/, '') + '%';
  }

  function weightSummary(r) {
    if (state.mode === 'days') return '전체 거주일수 ' + numStr(r.sumW, 0) + '일';
    return '비율 합 ' + pct(r.sumW);
  }

  function renderResults() {
    renderSplit();
    renderDaily();
    updateSticky();
    save();
  }

  function renderAll() {
    renderResults();
    syncChips();
  }

  /* ---------------- 인원/이름/사람별 입력 ---------------- */

  function renderNames() {
    var box = $('u-names');
    if (!box) return;
    var html = '';
    for (var i = 0; i < state.count; i++) {
      html += '<label class="name-row">'
        + '<span class="name-tag' + (i === 0 ? ' chief' : '') + '">' + (i === 0 ? '총무' : (i + 1) + '번째') + '</span>'
        + '<input class="name-input" type="text" data-name="' + i + '" maxlength="6" autocomplete="off"'
        + ' value="' + esc(state.names[i] || '') + '" aria-label="' + (i === 0 ? '총무' : (i + 1) + '번째 사람') + ' 이름">'
        + '</label>';
    }
    box.innerHTML = html;
  }

  function renderMembers() {
    var box = $('u-members');
    if (!box) return;
    var mode = state.mode;
    var html = '';
    for (var i = 0; i < state.count; i++) {
      var w = mode === 'pct' ? state.pcts[i] : state.days[i];
      html += '<div class="split-row">'
        + '<input class="name-input" type="text" data-name="' + i + '" maxlength="6" autocomplete="off"'
        + ' value="' + esc(state.names[i] || '') + '" aria-label="' + (i + 1) + '번째 사람 이름">'
        + '<span class="input-wrap"><input type="text" inputmode="decimal" data-weight="' + i + '"'
        + ' value="' + numStr(w || 0, mode === 'pct' ? 1 : 0) + '" aria-label="' + (i + 1) + '번째 사람 '
        + (mode === 'pct' ? '비율' : '거주일수') + '"><span class="unit">' + (mode === 'pct' ? '%' : '일') + '</span></span>'
        + '<span class="share-pct" id="d-pct-' + i + '">—</span>'
        + '</div>';
    }
    box.innerHTML = html;
  }

  function refreshPayerOptions() {
    all('[data-payer]').forEach(function (sel) {
      var key = sel.getAttribute('data-payer');
      var cur = clamp(Math.round(state.payers[key] || 0), 0, state.count - 1);
      state.payers[key] = cur;
      var html = '';
      for (var i = 0; i < state.count; i++) {
        html += '<option value="' + i + '">' + esc(displayName(i)) + (i === 0 ? ' (총무)' : '') + '</option>';
      }
      sel.innerHTML = html;
      sel.value = String(cur);
      sel.classList.toggle('is-other', cur !== 0);
    });
  }

  function syncNameInputs(except) {
    all('[data-name]').forEach(function (el) {
      if (el === except) return;
      var i = Number(el.getAttribute('data-name'));
      var v = state.names[i] || '';
      if (el.value !== v) el.value = v;
    });
  }

  function updateRoundHint() {
    setText('u-round-hint',
      '1인당 금액을 ' + state.unit + '원 단위로 ' + RMODE_LABEL[state.rmode]
      + '하고, 차액은 총무가 맞춰요.'
      + (state.unit === 1 ? ' 1원까지 맞추면 이체할 때 번거로울 수 있어요.' : ''));
  }

  function updateModeHint() {
    setText('d-people-title', state.mode === 'days' ? '사람별 거주일수' : '사람별 비율');
    setText('d-mode-hint', state.mode === 'days'
      ? '한 달 내내 산 사람은 30일, 13일에 들어온 사람은 18일처럼 실제로 산 날짜 수를 넣어요. 전체 합계로 나눠요.'
      : '방 크기가 다르거나 한 사람이 더 쓴다면 6:4처럼 비율을 넣어요. 합이 100%가 아니어도 입력한 비율끼리 나눠요.');
    setText('d-people-hint', state.mode === 'days'
      ? '두 사람이 겹쳐서 살아도 괜찮아요. 입력한 날짜 수 합계로 나누니까 그대로 넣으면 돼요.'
      : '예: 똑같이 50 / 50, 방 크기 차이로 60 / 40. 합이 100이 아니어도 비율대로 나눠요.');
  }

  /* ---------------- 탭 ---------------- */

  function setTab(tab) {
    state.tab = tab === 'daily' ? 'daily' : 'split';
    all('[data-tabbtn]').forEach(function (btn) {
      btn.setAttribute('aria-selected', btn.getAttribute('data-tabbtn') === state.tab ? 'true' : 'false');
    });
    all('[data-tabpanel]').forEach(function (p) {
      p.hidden = p.getAttribute('data-tabpanel') !== state.tab;
    });
    updateSticky();
    save();
  }

  function updateSticky() {
    var label = $('sb-label'), val = $('sb-val');
    if (!label || !val) return;
    if (state.tab === 'daily') {
      var d = computeDaily();
      label.textContent = '내 부담액';
      val.textContent = numStr(d.shares[0], 0);
    } else {
      var s = computeSplit();
      label.textContent = '1인당 부담액';
      val.textContent = numStr(s.share, 0);
    }
  }

  /* ---------------- 복사 ---------------- */

  var FOOT = '— 자취생 생활 계산기 · starha2015-svg.github.io/utility-split.html';

  function splitCopyText() {
    var r = computeSplit();
    var L = ['[관리비·공과금 정산 · ' + r.n + '명]'];
    L.push('총 ' + won(r.total) + ' → 1인당 ' + won(r.share)
      + (r.per[0] !== r.share ? ' (총무 ' + won(r.per[0]) + ')' : ''));
    L.push('');
    r.items.forEach(function (it) {
      if (it.amount <= 0) return;
      L.push('· ' + it.label + ' ' + won(it.amount)
        + (it.payer !== 0 ? ' (' + displayName(it.payer) + ' 선결제)' : ''));
    });
    L.push('');
    if (r.payments.length === 0) {
      L.push('▶ 보낼 돈 없음 — 각자 낸 만큼 부담했어요');
    } else {
      r.payments.forEach(function (p) {
        L.push('▶ ' + displayName(p.from) + ' → ' + displayName(p.to) + ' ' + won(p.amount));
      });
    }
    L.push('총무(' + displayName(0) + ') 선결제 ' + won(r.paid[0]) + ' · 총무 부담 ' + won(r.per[0]));
    L.push('끝전 ' + state.unit + '원 ' + RMODE_LABEL[state.rmode] + ' · 차액은 총무 몫에서 조정');
    L.push(FOOT);
    return L.join('\n');
  }

  function dailyCopyText() {
    var r = computeDaily();
    var L = ['[관리비·공과금 ' + (state.mode === 'days' ? '일할' : '비율') + ' 정산]'];
    L.push('총 ' + won(r.T) + ' · ' + (r.sumW > 0 ? weightSummary(r) : '금액/거주일수를 넣어 주세요'));
    L.push('');
    for (var i = 0; i < r.n; i++) {
      L.push('· ' + displayName(i) + ' ' + weightText(r, i)
        + (r.sumW > 0 ? ' (' + pct(sharePct(r, i)) + ')' : '')
        + ' → ' + won(r.shares[i]));
    }
    L.push('');
    L.push('끝전 ' + state.unit + '원 ' + RMODE_LABEL[state.rmode] + ' · 차액은 비중이 큰 사람 몫에서 조정');
    L.push(FOOT);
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
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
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

  function handleCopy(which) {
    var t = which === 'current' || !which ? state.tab : which;
    var text = t === 'daily' ? dailyCopyText() : splitCopyText();
    writeClipboard(text).then(function () {
      toast('정산 내역을 복사했어요 · 카톡에 붙여넣기');
    }).catch(function () {
      window.prompt('아래 내용을 복사해 주세요', text);
    });
  }

  /* ---------------- 칩 상태 ---------------- */

  function syncChips() {
    all('[data-count]').forEach(function (b) {
      b.classList.toggle('is-on', Number(b.getAttribute('data-count')) === state.count);
    });
    all('[data-unit]').forEach(function (b) {
      b.classList.toggle('is-on', Number(b.getAttribute('data-unit')) === state.unit);
    });
    all('[data-rmode]').forEach(function (b) {
      b.classList.toggle('is-on', b.getAttribute('data-rmode') === state.rmode);
    });
    all('[data-tmode]').forEach(function (b) {
      b.classList.toggle('is-on', b.getAttribute('data-tmode') === state.mode);
    });
    all('[data-dtotal]').forEach(function (b) {
      b.classList.toggle('is-on', Number(b.getAttribute('data-dtotal')) === Math.round(state.total));
    });
  }

  /* ---------------- 입력값 동기화 ---------------- */

  function syncInputsFromState() {
    var map = {
      'u-rent': state.rent, 'u-mgmt': state.mgmt, 'u-elec': state.elec,
      'u-gas': state.gas, 'u-water': state.water, 'u-etc': state.etc,
      'd-total': state.total
    };
    Object.keys(map).forEach(function (id) {
      var el = $(id);
      if (el) el.value = numStr(map[id], 0);
    });
  }

  function bindNumberInput(id, set) {
    var el = $(id);
    if (!el) return;
    on(el, 'input', function () {
      set(parseNum(el.value));
      renderResults();
    });
    on(el, 'blur', function () {
      el.value = numStr(parseNum(el.value), 0);
      renderResults();
    });
    on(el, 'focus', function () { el.select(); });
  }

  /* ---------------- 이벤트 ---------------- */

  function bindInputs() {
    bindNumberInput('u-rent', function (v) { state.rent = v; });
    bindNumberInput('u-mgmt', function (v) { state.mgmt = v; });
    bindNumberInput('u-elec', function (v) { state.elec = v; });
    bindNumberInput('u-gas', function (v) { state.gas = v; });
    bindNumberInput('u-water', function (v) { state.water = v; });
    bindNumberInput('u-etc', function (v) { state.etc = v; });
    bindNumberInput('d-total', function (v) { state.total = v; });

    /* 인원수 */
    all('[data-count]').forEach(function (btn) {
      on(btn, 'click', function () {
        state.count = clamp(Number(btn.getAttribute('data-count')) || 2, 2, 6);
        renderNames();
        renderMembers();
        refreshPayerOptions();
        syncChips();
        renderResults();
      });
    });

    /* 끝전 단위 */
    all('[data-unit]').forEach(function (btn) {
      on(btn, 'click', function () {
        state.unit = Number(btn.getAttribute('data-unit')) || 1;
        updateRoundHint();
        syncChips();
        renderResults();
      });
    });

    /* 끝전 방식 */
    all('[data-rmode]').forEach(function (btn) {
      on(btn, 'click', function () {
        state.rmode = btn.getAttribute('data-rmode') || 'round';
        updateRoundHint();
        syncChips();
        renderResults();
      });
    });

    /* 탭2 방식 */
    all('[data-tmode]').forEach(function (btn) {
      on(btn, 'click', function () {
        var mode = btn.getAttribute('data-tmode') === 'pct' ? 'pct' : 'days';
        if (mode === state.mode) return;
        convertWeights(mode);
        state.mode = mode;
        renderMembers();
        updateModeHint();
        syncChips();
        renderResults();
      });
    });

    /* 탭2 총액 칩 */
    all('[data-dtotal]').forEach(function (btn) {
      on(btn, 'click', function () {
        state.total = Number(btn.getAttribute('data-dtotal')) || 0;
        syncInputsFromState();
        syncChips();
        renderResults();
      });
    });

    /* 프리셋 */
    all('[data-preset]').forEach(function (btn) {
      on(btn, 'click', function () {
        var p = PRESETS[btn.getAttribute('data-preset')];
        if (!p) return;
        state.count = clamp(p.count, 2, 6);
        EXPENSES.forEach(function (e) {
          state[e.key] = p[e.key] || 0;
          state.payers[e.key] = 0;
        });
        syncInputsFromState();
        renderNames();
        renderMembers();
        refreshPayerOptions();
        syncChips();
        renderResults();
      });
    });

    /* 이름 입력 (탭1·탭2 공통) */
    document.addEventListener('input', function (e) {
      var el = e.target;
      if (!el || !el.getAttribute) return;

      if (el.getAttribute('data-name') !== null) {
        var i = Number(el.getAttribute('data-name'));
        state.names[i] = el.value;
        syncNameInputs(el);
        refreshPayerOptions();
        renderResults();
        return;
      }

      if (el.getAttribute('data-weight') !== null) {
        var j = Number(el.getAttribute('data-weight'));
        var v = Math.max(0, parseNum(el.value));
        if (state.mode === 'pct') state.pcts[j] = v;
        else state.days[j] = v;
        renderResults();
      }
    });

    /* 사람별 입력 blur 포맷 */
    document.addEventListener('blur', function (e) {
      var el = e.target;
      if (!el || !el.getAttribute) return;
      if (el.getAttribute('data-weight') !== null) {
        el.value = numStr(parseNum(el.value), state.mode === 'pct' ? 1 : 0);
        renderResults();
      }
    }, true);

    /* 먼저 낸 사람 */
    all('[data-payer]').forEach(function (sel) {
      on(sel, 'change', function () {
        var key = sel.getAttribute('data-payer');
        state.payers[key] = clamp(Number(sel.value) || 0, 0, state.count - 1);
        sel.classList.toggle('is-other', state.payers[key] !== 0);
        renderResults();
      });
    });

    /* 탭 */
    all('[data-tabbtn]').forEach(function (btn) {
      on(btn, 'click', function () { setTab(btn.getAttribute('data-tabbtn')); });
    });

    /* 초기화 */
    all('[data-reset]').forEach(function (btn) {
      on(btn, 'click', resetAll);
    });

    /* 복사 */
    document.addEventListener('click', function (e) {
      var btn = e.target.closest ? e.target.closest('[data-copy]') : null;
      if (!btn) return;
      e.preventDefault();
      handleCopy(btn.getAttribute('data-copy'));
    });
  }

  /* 일할 ↔ 비율 전환할 때 값 변환 */
  function convertWeights(mode) {
    var n = state.count;
    var i;
    if (mode === 'pct') {
      var sumD = sumArr(state.days.slice(0, n));
      if (sumD <= 0) {
        for (i = 0; i < n; i++) state.pcts[i] = Math.round(100 / n * 10) / 10;
      } else {
        var tot = 0, maxI = 0;
        for (i = 0; i < n; i++) {
          state.pcts[i] = Math.round(state.days[i] / sumD * 1000) / 10;
          if (state.pcts[i] > state.pcts[maxI]) maxI = i;
          tot += state.pcts[i];
        }
        /* 반올림으로 합이 100%에서 벗어나면 비중이 가장 큰 사람에서 맞춤 */
        state.pcts[maxI] = Math.round((state.pcts[maxI] + (100 - tot)) * 10) / 10;
      }
    } else {
      var sumP = sumArr(state.pcts.slice(0, n));
      for (i = 0; i < n; i++) {
        state.days[i] = sumP > 0
          ? Math.max(0, Math.round(state.pcts[i] / sumP * 30))
          : 30;
      }
    }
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

      if (d.tab === 'split' || d.tab === 'daily') state.tab = d.tab;
      if (d.count !== undefined) state.count = clamp(Math.round(parseNum(d.count)), 2, 6);
      if (d.unit === 1 || d.unit === 10 || d.unit === 100) state.unit = d.unit;
      if (d.rmode === 'round' || d.rmode === 'ceil' || d.rmode === 'floor') state.rmode = d.rmode;
      if (d.mode === 'days' || d.mode === 'pct') state.mode = d.mode;

      if (Array.isArray(d.names)) {
        for (var i = 0; i < 6; i++) {
          if (typeof d.names[i] === 'string') state.names[i] = d.names[i].slice(0, 6);
        }
      }

      EXPENSES.forEach(function (e) {
        if (d[e.key] !== undefined && isFinite(parseNum(d[e.key]))) state[e.key] = Math.max(0, parseNum(d[e.key]));
      });
      if (d.total !== undefined && isFinite(parseNum(d.total))) state.total = Math.max(0, parseNum(d.total));

      if (d.payers && typeof d.payers === 'object') {
        EXPENSES.forEach(function (e) {
          if (d.payers[e.key] !== undefined) {
            state.payers[e.key] = clamp(Math.round(parseNum(d.payers[e.key])), 0, state.count - 1);
          }
        });
      }

      if (Array.isArray(d.days)) {
        for (i = 0; i < 6; i++) {
          if (d.days[i] !== undefined && isFinite(parseNum(d.days[i]))) state.days[i] = Math.max(0, parseNum(d.days[i]));
        }
      }
      if (Array.isArray(d.pcts)) {
        for (i = 0; i < 6; i++) {
          if (d.pcts[i] !== undefined && isFinite(parseNum(d.pcts[i]))) state.pcts[i] = Math.max(0, parseNum(d.pcts[i]));
        }
      }
    } catch (e) { /* 무시 */ }
  }

  /* ---------------- 초기화 ---------------- */

  function freshState() {
    return {
      tab: state.tab,
      count: 2,
      names: DEFAULT_NAMES.slice(),
      rent: 0, mgmt: 80000, elec: 35000, gas: 20000, water: 8000, etc: 22000,
      payers: { rent: 0, mgmt: 0, elec: 0, gas: 0, water: 0, etc: 0 },
      unit: 100,
      rmode: 'ceil',
      total: 300000,
      mode: 'days',
      days: [30, 18, 30, 30, 30, 30],
      pcts: [50, 50, 0, 0, 0, 0]
    };
  }

  function resetAll() {
    if (!window.confirm('입력한 값을 모두 지우고 처음 상태로 돌아갈까요?')) return;
    state = freshState();
    try { localStorage.removeItem(STORE_KEY); } catch (e) { /* 무시 */ }
    syncInputsFromState();
    renderNames();
    renderMembers();
    refreshPayerOptions();
    updateRoundHint();
    updateModeHint();
    setTab(state.tab);
    renderAll();
    toast('처음 상태로 돌아갔어요');
  }

  /* ---------------- init ---------------- */

  function init() {
    load();
    syncInputsFromState();
    renderNames();
    renderMembers();
    refreshPayerOptions();
    bindInputs();
    updateRoundHint();
    updateModeHint();
    setTab(state.tab);
    renderAll();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
