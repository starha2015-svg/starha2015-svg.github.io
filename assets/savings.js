/* =========================================================
   일반 적금 · 청년도약계좌 · 청년미래적금 계산기 — savings.js
   외부 라이브러리 없음. 모든 계산은 입력 즉시 브라우저에서 수행.
   기준: 2026년 12월 (청년도약계좌 신규가입 2025.12.31 종료 /
         청년미래적금 2026년 2차 모집 마감, 36개월 만기)
   ========================================================= */
(function () {
  'use strict';

  var STORE_KEY = 'savingscalc.v1';

  /* 이자소득세 — 일반과세 15.4%(소득 14 + 지방 1.4), 세금우대 9.5%, 비과세 0 */
  var TAX = { normal: 0.154, reduced: 0.095, none: 0 };
  var TAX_LABEL = { normal: '일반과세 15.4%', reduced: '세금우대 9.5%', none: '비과세 0%' };

  /* 청년도약계좌 — 만기 60개월, 월 70만 원 한도.
     정부기여금: 구간Ⅰ 한도까지 매칭비율 + 초과분 3.0% (2025.1월 납입분부터) */
  var YOUTH_CAP = 700000;
  var YOUTH_BASE = 4.5;   /* 기여금 이자 산정용 기본금리 */
  var YOUTH_BRACKETS = [
    { key: 'b1', label: '총급여 2,400만 원 이하', limit: 400000, rate: 0.060, extra: 0.03 },
    { key: 'b2', label: '총급여 3,600만 원 이하', limit: 500000, rate: 0.046, extra: 0.03 },
    { key: 'b3', label: '총급여 4,800만 원 이하', limit: 600000, rate: 0.037, extra: 0.03 },
    { key: 'b4', label: '총급여 6,000만 원 이하', limit: 700000, rate: 0.030, extra: 0 },
    { key: 'b5', label: '총급여 7,500만 원 이하', limit: 0, rate: 0, extra: 0 }
  ];

  /* 청년미래적금 — 만기 36개월, 월 50만 원 한도 */
  var FUTURE_CAP = 500000;
  var FUTURE_BASE = 5.0;
  var FUTURE_MONTHS = 36;
  var FUTURE_TYPES = [
    { key: 'general', label: '일반형 6%', rate: 0.06, max: 30000 },
    { key: 'prefer', label: '우대형 12%', rate: 0.12, max: 60000 },
    { key: 'none', label: '기여금 미대상', rate: 0, max: 0 }
  ];

  /* ---------------- helpers ---------------- */

  function $(id) { return document.getElementById(id); }
  function on(el, ev, fn) { if (el) el.addEventListener(ev, fn); }
  function setText(id, text) { var el = $(id); if (el) el.textContent = text; }

  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

  function parseNum(input) {
    if (typeof input === 'number') return isFinite(input) ? input : 0;
    var s = String(input == null ? '' : input)
      .replace(/[,\s₩원%]/g, '')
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
    var s = trimZeros(v.toFixed(dec == null ? 2 : dec));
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

  function manwon(v) {
    /* 40만 원, 1,800만 원처럼 짧게 */
    if (v >= 10000 && v % 10000 === 0) return numStr(v / 10000, 0) + '만 원';
    return won(v);
  }

  function pct(v, dec) { return numStr(v, dec == null ? 1 : dec) + '%'; }

  /* ---------------- 이자 계산 ----------------
     매달 초 납입 기준. 단리: 첫 달이 n개월, 마지막 달이 1개월 → M × i × n(n+1)/2
     월복리: M × (1+i) × ((1+i)^n − 1)/i − M×n          */
  function interestOf(M, n, rate, mode) {
    if (!(M > 0) || !(n > 0) || !(rate > 0)) return 0;
    var i = rate / 12;
    if (mode === 'compound') return M * (1 + i) * (Math.pow(1 + i, n) - 1) / i - M * n;
    return M * i * n * (n + 1) / 2;
  }

  function bracketByKey(key) {
    for (var k = 0; k < YOUTH_BRACKETS.length; k++) {
      if (YOUTH_BRACKETS[k].key === key) return YOUTH_BRACKETS[k];
    }
    return YOUTH_BRACKETS[0];
  }

  function typeByKey(key) {
    for (var k = 0; k < FUTURE_TYPES.length; k++) {
      if (FUTURE_TYPES[k].key === key) return FUTURE_TYPES[k];
    }
    return FUTURE_TYPES[0];
  }

  /* 청년도약계좌 월 정부기여금 (원 단위 절사) */
  function youthGrant(M, br) {
    if (!br || br.rate === 0) return 0;
    var base = Math.min(M, br.limit) * br.rate;
    var over = Math.max(0, M - br.limit) * (br.extra || 0);
    return Math.floor(base + over);
  }

  /* 청년미래적금 월 정부기여금 */
  function futureGrant(M, tp) {
    if (!tp || tp.rate === 0) return 0;
    return Math.floor(Math.min(M * tp.rate, tp.max));
  }

  /* ---------------- state ---------------- */

  var state = {
    tab: 'gen',
    gen: { monthly: 300000, months: 12, rate: 3.5, mode: 'simple', tax: 'normal' },
    youth: { monthly: 700000, months: 60, rate: 4.5, bracket: 'b1' },
    future: { monthly: 500000, rate: 7, type: 'general' }
  };

  /* ---------------- 계산 ---------------- */

  function computeGen() {
    var g = state.gen;
    var M = Math.max(0, Math.round(g.monthly));
    var n = Math.round(clamp(g.months, 1, 600));
    var rate = clamp(g.rate, 0, 30);

    var principal = M * n;
    var interest = Math.round(interestOf(M, n, rate / 100, g.mode));
    var taxRate = TAX[g.tax] == null ? 0 : TAX[g.tax];
    var tax = Math.round(interest * taxRate);
    var netInterest = interest - tax;
    var total = principal + netInterest;

    return {
      M: M, n: n, rate: rate, mode: g.mode, tax: g.tax, taxRate: taxRate,
      principal: principal, interest: interest, tax: tax, netInterest: netInterest,
      total: total,
      returnPct: principal > 0 ? netInterest / principal * 100 : 0,
      yearPct: principal > 0 && n > 0 ? netInterest / principal * 100 * 12 / n : 0
    };
  }

  function computeYouth() {
    var y = state.youth;
    var M = Math.round(clamp(y.monthly, 0, YOUTH_CAP));
    var n = Math.round(clamp(y.months, 1, 60));
    var rate = clamp(y.rate, 0, 15);
    var br = bracketByKey(y.bracket);

    var grant = youthGrant(M, br);
    var principal = M * n;
    var interest = Math.round(interestOf(M, n, rate / 100, 'simple'));
    var grantTotal = grant * n;
    var grantInterest = Math.round(interestOf(grant, n, YOUTH_BASE / 100, 'simple'));
    var total = principal + interest + grantTotal + grantInterest;

    var ordinaryTax = Math.round(interest * TAX.normal);
    var ordinaryNet = principal + interest - ordinaryTax;
    var extra = total - ordinaryNet;

    /* 3년(36개월) 채우고 해지 — 기본금리 수준 이자 + 기여금 60% */
    var n36 = 36;
    var i36 = Math.round(interestOf(M, n36, YOUTH_BASE / 100, 'simple'));
    var g36 = grant * n36;
    var gi36 = Math.round(interestOf(grant, n36, YOUTH_BASE / 100, 'simple'));
    var t36 = M * n36 + i36 + Math.round(g36 * 0.6) + gi36;

    return {
      M: M, n: n, rate: rate, br: br, grant: grant,
      principal: principal, interest: interest, grantTotal: grantTotal,
      grantInterest: grantInterest, total: total,
      ordinaryTax: ordinaryTax, ordinaryNet: ordinaryNet, extra: extra,
      t36: t36,
      returnPct: principal > 0 ? (interest + grantTotal + grantInterest) / principal * 100 : 0
    };
  }

  function computeFuture() {
    var f = state.future;
    var M = Math.round(clamp(f.monthly, 0, FUTURE_CAP));
    var n = FUTURE_MONTHS;
    var rate = clamp(f.rate, 0, 15);
    var tp = typeByKey(f.type);

    var grant = futureGrant(M, tp);
    var principal = M * n;
    var interest = Math.round(interestOf(M, n, rate / 100, 'simple'));
    var grantTotal = grant * n;
    var grantInterest = Math.round(interestOf(grant, n, FUTURE_BASE / 100, 'simple'));
    var total = principal + interest + grantTotal + grantInterest;

    var ordinaryTax = Math.round(interest * TAX.normal);
    var ordinaryNet = principal + interest - ordinaryTax;
    var extra = total - ordinaryNet;

    return {
      M: M, n: n, rate: rate, tp: tp, grant: grant,
      principal: principal, interest: interest, grantTotal: grantTotal,
      grantInterest: grantInterest, total: total,
      ordinaryTax: ordinaryTax, ordinaryNet: ordinaryNet, extra: extra,
      returnPct: principal > 0 ? (interest + grantTotal + grantInterest) / principal * 100 : 0
    };
  }

  /* ---------------- 렌더 ---------------- */

  function setBar(id, value, total) {
    var el = $(id);
    if (!el) return;
    var w = total > 0 ? (value / total * 100) : 0;
    el.style.width = Math.max(0, Math.min(100, w)) + '%';
  }

  function renderGen() {
    var r = computeGen();

    setText('g-net', numStr(r.total, 0));
    setText('g-badge', TAX_LABEL[r.tax]);
    setText('g-exact', '세전 ' + won(r.principal + r.interest) + ' − 이자소득세 ' + won(r.tax));
    setText('g-period-hint', r.n + '개월 기준');

    var modeTxt = r.mode === 'compound' ? '월복리' : '단리';
    setText('g-formula',
      '월 ' + won(r.M) + '씩 ' + r.n + '개월 · 연 ' + pct(r.rate) + ' ' + modeTxt
      + ' → 세전 이자 ' + won(r.interest) + ', 이자소득세 ' + won(r.tax));

    setText('g-desc-principal', manwon(r.M) + ' × ' + r.n + '개월');
    setText('g-val-principal', won(r.principal));
    setText('g-desc-interest', modeTxt + ' · 연 ' + pct(r.rate));
    setText('g-val-interest', won(r.interest));
    setText('g-desc-tax', (r.taxRate * 100).toFixed(1) + '% · 이자에만');
    setText('g-val-tax', r.tax > 0 ? '−' + won(r.tax) : '0원');
    setText('g-val-netint', won(r.netInterest));
    setText('g-val-total', won(r.total));
    setText('g-desc-return', '세후 이자 ÷ 원금 · 전 기간 (연 환산 ' + pct(r.yearPct) + ')');
    setText('g-val-return', pct(r.returnPct));

    setBar('g-bar-principal', r.principal, r.total);
    setBar('g-bar-interest', r.netInterest, r.total);
    setText('g-leg-principal', won(r.principal));
    setText('g-leg-interest', won(r.netInterest));
    setText('g-leg-principal-pct', r.total > 0 ? pct(r.principal / r.total * 100, 0) : '0%');
    setText('g-leg-interest-pct', r.total > 0 ? pct(r.netInterest / r.total * 100, 0) : '0%');

    var fx = r.mode === 'compound'
      ? '만기 = 월 ' + numStr(r.M, 0) + ' × (1 + ' + pct(r.rate) + ' ÷ 12) × ((1 + i)^n − 1) ÷ i'
        + ' − 원금 = <b>' + won(r.total) + '</b>'
      : '이자 = 월 ' + numStr(r.M, 0) + ' × ' + pct(r.rate) + ' ÷ 12 × ' + r.n + '×' + (r.n + 1) + ' ÷ 2'
        + ' = <b>' + won(r.interest) + '</b>';
    setHTML('g-fx-line', fx);
    setText('g-fx-sub', r.mode === 'compound'
      ? 'i = 연이율 ÷ 12, n = ' + r.n + '개월 · 매달 초 납입 기준'
      : '원금 ' + won(r.principal) + ' + 세후 이자 ' + won(r.netInterest) + ' = ' + won(r.total));
  }

  function renderYouth() {
    var r = computeYouth();
    var br = r.br;

    setText('y-net', numStr(r.total, 0));
    setText('y-badge', r.n + '개월 · ' + (r.grant > 0 ? '기여금 포함' : '비과세만'));
    setText('y-exact', '원금 ' + won(r.principal) + ' + 이자 ' + won(r.interest)
      + ' + 기여금 ' + won(r.grantTotal) + ' + 기여금 이자 ' + won(r.grantInterest));
    setText('y-period-hint', r.n + '개월 기준');

    setText('y-formula',
      '월 ' + won(r.M) + ' × ' + r.n + '개월 · 연 ' + pct(r.rate)
      + ' · ' + br.label + (r.grant > 0 ? ' (월 기여금 ' + won(r.grant) + ')' : ' (기여금 없음)'));

    setText('y-desc-principal', manwon(r.M) + ' × ' + r.n + '개월');
    setText('y-val-principal', won(r.principal));
    setText('y-desc-interest', '비과세 · 연 ' + pct(r.rate) + ' 단리');
    setText('y-val-interest', won(r.interest));
    setText('y-desc-grant', '월 ' + won(r.grant) + ' × ' + r.n + '개월');
    setText('y-val-grant', won(r.grantTotal));
    setText('y-val-grantint', won(r.grantInterest));
    setText('y-val-total', won(r.total));
    setText('y-val-ordinary', won(r.ordinaryNet));
    setText('y-desc-extra', '비과세 ' + won(r.ordinaryTax) + ' + 기여금 ' + won(r.grantTotal + r.grantInterest));
    setText('y-val-extra', '+' + won(r.extra));
    setText('y-val-3y', won(r.t36));
    setText('y-desc-return', '이자 + 기여금 ÷ 원금 (원금의 ' + pct(r.returnPct) + ')');
    setText('y-val-return', r.returnPct > 0 ? '+' + pct(r.returnPct) : pct(0));

    setBar('y-bar-principal', r.principal, r.total);
    setBar('y-bar-interest', r.interest, r.total);
    setBar('y-bar-grant', r.grantTotal + r.grantInterest, r.total);
    setText('y-leg-principal', won(r.principal));
    setText('y-leg-interest', won(r.interest));
    setText('y-leg-grant', won(r.grantTotal + r.grantInterest));
    setText('y-leg-principal-pct', r.total > 0 ? pct(r.principal / r.total * 100, 0) : '0%');
    setText('y-leg-interest-pct', r.total > 0 ? pct(r.interest / r.total * 100, 0) : '0%');
    setText('y-leg-grant-pct', r.total > 0 ? pct((r.grantTotal + r.grantInterest) / r.total * 100, 0) : '0%');

    setHTML('y-fx-line',
      '만기 = 원금 <b>' + won(r.principal) + '</b> + 이자 <b>' + won(r.interest)
      + '</b> + 기여금 <b>' + won(r.grantTotal) + '</b> + 기여금 이자 <b>' + won(r.grantInterest) + '</b>');
    setText('y-fx-sub', grantFormulaYouth(r.M, br) + ' · 이자 = 월 납입액 × ' + pct(r.rate) + ' ÷ 12 × '
      + r.n + '×' + (r.n + 1) + ' ÷ 2');

    var capHint = $('y-cap-hint');
    if (capHint) {
      capHint.innerHTML = Math.round(state.youth.monthly) > YOUTH_CAP
        ? '한 달 70만 원까지만 넣을 수 있어서 <b>70만 원으로 계산</b>했어요.'
        : '한 달에 70만 원까지만 넣을 수 있어요. 1년이면 840만 원.';
    }
  }

  function grantFormulaYouth(M, br) {
    if (!br || br.rate === 0) return '기여금 = 0원 (총급여 7,500만 원 이하 구간은 비과세만)';
    if (br.key === 'b4') {
      return '기여금 = ' + manwon(M) + ' × 3.0% = ' + won(youthGrant(M, br));
    }
    var over = Math.max(0, M - br.limit);
    var s = '기여금 = ' + manwon(Math.min(M, br.limit)) + ' × ' + (br.rate * 100).toFixed(1) + '%';
    if (over > 0) s += ' + ' + manwon(over) + ' × 3.0%';
    return s + ' = ' + won(youthGrant(M, br));
  }

  function renderFuture() {
    var r = computeFuture();
    var tp = r.tp;

    setText('f-net', numStr(r.total, 0));
    setText('f-badge', r.tp.key === 'none' ? '36개월 · 비과세만' : '36개월 · 기여금 ' + (tp.rate * 100) + '%');
    setText('f-exact', '원금 ' + won(r.principal) + ' + 이자 ' + won(r.interest)
      + ' + 기여금 ' + won(r.grantTotal) + ' + 기여금 이자 ' + won(r.grantInterest));

    setText('f-formula',
      '월 ' + won(r.M) + ' × 36개월 · 연 ' + pct(r.rate) + ' · ' + tp.label
      + (r.grant > 0 ? ' (월 기여금 ' + won(r.grant) + ')' : ''));

    setText('f-desc-principal', manwon(r.M) + ' × 36개월');
    setText('f-val-principal', won(r.principal));
    setText('f-desc-interest', '비과세 · 연 ' + pct(r.rate) + ' 단리');
    setText('f-val-interest', won(r.interest));
    setText('f-desc-grant', '월 ' + won(r.grant) + ' × 36개월');
    setText('f-val-grant', won(r.grantTotal));
    setText('f-val-grantint', won(r.grantInterest));
    setText('f-val-total', won(r.total));
    setText('f-val-ordinary', won(r.ordinaryNet));
    setText('f-desc-extra', '비과세 ' + won(r.ordinaryTax) + ' + 기여금 ' + won(r.grantTotal + r.grantInterest));
    setText('f-val-extra', '+' + won(r.extra));
    setText('f-desc-return', '이자 + 기여금 ÷ 원금 (원금의 ' + pct(r.returnPct) + ')');
    setText('f-val-return', r.returnPct > 0 ? '+' + pct(r.returnPct) : pct(0));

    setBar('f-bar-principal', r.principal, r.total);
    setBar('f-bar-interest', r.interest, r.total);
    setBar('f-bar-grant', r.grantTotal + r.grantInterest, r.total);
    setText('f-leg-principal', won(r.principal));
    setText('f-leg-interest', won(r.interest));
    setText('f-leg-grant', won(r.grantTotal + r.grantInterest));
    setText('f-leg-principal-pct', r.total > 0 ? pct(r.principal / r.total * 100, 0) : '0%');
    setText('f-leg-interest-pct', r.total > 0 ? pct(r.interest / r.total * 100, 0) : '0%');
    setText('f-leg-grant-pct', r.total > 0 ? pct((r.grantTotal + r.grantInterest) / r.total * 100, 0) : '0%');

    setHTML('f-fx-line',
      '만기 = 원금 <b>' + won(r.principal) + '</b> + 이자 <b>' + won(r.interest)
      + '</b> + 기여금 <b>' + won(r.grantTotal) + '</b> + 기여금 이자 <b>' + won(r.grantInterest) + '</b>');
    setText('f-fx-sub',
      (r.grant > 0
        ? '기여금 = ' + manwon(r.M) + ' × ' + (tp.rate * 100) + '% = ' + won(r.grant)
        : '기여금 = 0원 (비과세만)')
      + ' · 이자 = 월 납입액 × ' + pct(r.rate) + ' ÷ 12 × 36×37 ÷ 2');

    var capHint = $('f-cap-hint');
    if (capHint) {
      capHint.innerHTML = Math.round(state.future.monthly) > FUTURE_CAP
        ? '한 달 50만 원까지만 넣을 수 있어서 <b>50만 원으로 계산</b>했어요.'
        : '한 달 50만 원, 1년에 600만 원까지예요. 3년 만기면 원금 1,800만 원.';
    }
  }

  function setHTML(id, html) { var el = $(id); if (el) el.innerHTML = html; }

  function renderAll() {
    renderGen();
    renderYouth();
    renderFuture();
    updateSticky();
    syncChips();
  }

  /* ---------------- 탭 ---------------- */

  function setTab(tab) {
    state.tab = (tab === 'youth' || tab === 'future') ? tab : 'gen';
    Array.prototype.forEach.call(document.querySelectorAll('[data-tabbtn]'), function (btn) {
      var isOn = btn.getAttribute('data-tabbtn') === state.tab;
      btn.setAttribute('aria-selected', isOn ? 'true' : 'false');
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-tabpanel]'), function (p) {
      p.hidden = p.getAttribute('data-tabpanel') !== state.tab;
    });
    updateSticky();
    save();
  }

  function updateSticky() {
    var label = $('sb-label'), val = $('sb-val');
    if (!label || !val) return;
    if (state.tab === 'youth') {
      var y = computeYouth();
      label.textContent = '만기 예상 수령액';
      val.textContent = numStr(y.total, 0);
    } else if (state.tab === 'future') {
      var f = computeFuture();
      label.textContent = '만기 예상 수령액';
      val.textContent = numStr(f.total, 0);
    } else {
      var g = computeGen();
      label.textContent = '세후 실수령액';
      val.textContent = numStr(g.total, 0);
    }
  }

  /* ---------------- 복사 ---------------- */

  var FOOT = '— 청년 적금 계산기 · starha2015-svg.github.io/savings-youth.html';

  function genCopyText() {
    var r = computeGen();
    var L = ['[일반 적금 이자 계산]'];
    L.push('월 ' + won(r.M) + ' × ' + r.n + '개월 · 연 ' + pct(r.rate) + ' '
      + (r.mode === 'compound' ? '월복리' : '단리') + ' · ' + TAX_LABEL[r.tax]);
    L.push('원금 ' + won(r.principal) + ' + 세전 이자 ' + won(r.interest) + ' − 이자소득세 ' + won(r.tax));
    L.push('▶ 세후 수령액 ' + won(r.total) + ' (세후 이자 ' + won(r.netInterest) + ')');
    L.push('실질 수익률 ' + pct(r.returnPct) + ' (전 기간) · 연 환산 ' + pct(r.yearPct));
    L.push(FOOT);
    return L.join('\n');
  }

  function youthCopyText() {
    var r = computeYouth();
    var L = ['[청년도약계좌 만기 예상]'];
    L.push('월 ' + won(r.M) + ' × ' + r.n + '개월 · 연 ' + pct(r.rate) + ' · ' + r.br.label
      + ' (월 기여금 ' + won(r.grant) + ')');
    L.push('원금 ' + won(r.principal) + ' + 은행 이자 ' + won(r.interest) + '(비과세)');
    L.push('정부기여금 ' + won(r.grantTotal) + ' + 기여금 이자 ' + won(r.grantInterest));
    L.push('▶ 만기 예상 수령액 ' + won(r.total));
    L.push('일반과세 적금 세후 ' + won(r.ordinaryNet) + ' 대비 +' + won(r.extra));
    L.push('3년(36개월) 채우고 해지 시 ' + won(r.t36) + ' (기본금리 4.5% · 기여금 60% 가정)');
    L.push(FOOT);
    return L.join('\n');
  }

  function futureCopyText() {
    var r = computeFuture();
    var L = ['[청년미래적금 만기 예상]'];
    L.push('월 ' + won(r.M) + ' × 36개월 · 연 ' + pct(r.rate) + ' · ' + r.tp.label
      + (r.grant > 0 ? ' (월 기여금 ' + won(r.grant) + ')' : ''));
    L.push('원금 ' + won(r.principal) + ' + 은행 이자 ' + won(r.interest) + '(비과세)');
    L.push('정부기여금 ' + won(r.grantTotal) + ' + 기여금 이자 ' + won(r.grantInterest));
    L.push('▶ 만기 예상 수령액 ' + won(r.total));
    L.push('일반과세 적금 세후 ' + won(r.ordinaryNet) + ' 대비 +' + won(r.extra));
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
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, 2000);
  }

  function handleCopy(which) {
    var t = which;
    if (t === 'current' || !t) t = state.tab;
    var text = t === 'youth' ? youthCopyText() : t === 'future' ? futureCopyText() : genCopyText();
    writeClipboard(text).then(function () {
      toast('결과를 복사했어요 · 카톡에 붙여넣기');
    }).catch(function () {
      window.prompt('아래 내용을 복사해 주세요', text);
    });
  }

  /* ---------------- 칩 상태 ---------------- */

  function syncChips() {
    var map = [
      ['data-gmonthly', state.gen.monthly],
      ['data-gmonths', state.gen.months],
      ['data-grate', state.gen.rate],
      ['data-ymonthly', state.youth.monthly],
      ['data-ymonths', state.youth.months],
      ['data-yrate', state.youth.rate],
      ['data-fmonthly', state.future.monthly],
      ['data-frate', state.future.rate]
    ];
    map.forEach(function (pair) {
      var attr = pair[0], val = pair[1];
      Array.prototype.forEach.call(document.querySelectorAll('[' + attr + ']'), function (b) {
        var on1 = Math.abs(parseNum(b.getAttribute(attr)) - val) < 0.001;
        b.classList.toggle('is-on', on1);
      });
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-gmode]'), function (b) {
      b.classList.toggle('is-on', b.getAttribute('data-gmode') === state.gen.mode);
    });
  }

  /* ---------------- 입력 바인딩 ---------------- */

  function bindNumberInput(id, set) {
    var el = $(id);
    if (!el) return;
    on(el, 'input', function () {
      set(parseNum(el.value));
      renderAll();
    });
    on(el, 'blur', function () {
      var v = parseNum(el.value);
      el.value = id === 'g-rate' || id === 'y-rate' || id === 'f-rate' ? numStr(v, 2) : numStr(v, 0);
      renderAll();
    });
    on(el, 'focus', function () { el.select(); });
  }

  function bindChipGroup(attr, apply) {
    Array.prototype.forEach.call(document.querySelectorAll('[' + attr + ']'), function (btn) {
      on(btn, 'click', function () {
        apply(parseNum(btn.getAttribute(attr)));
        syncInputsFromState();
        renderAll();
      });
    });
  }

  function bindInputs() {
    /* ---- 1. 일반 적금 ---- */
    bindNumberInput('g-monthly', function (v) { state.gen.monthly = v; });
    bindNumberInput('g-months', function (v) { state.gen.months = v; });
    bindNumberInput('g-rate', function (v) { state.gen.rate = v; });

    bindChipGroup('data-gmonthly', function (v) { state.gen.monthly = v; });
    bindChipGroup('data-gmonths', function (v) { state.gen.months = v; });
    bindChipGroup('data-grate', function (v) { state.gen.rate = v; });

    Array.prototype.forEach.call(document.querySelectorAll('[data-gmode]'), function (btn) {
      on(btn, 'click', function () {
        state.gen.mode = btn.getAttribute('data-gmode') === 'compound' ? 'compound' : 'simple';
        setText('g-mode-hint', state.gen.mode === 'compound'
          ? '월복리는 이자에 이자가 붙는 방식이에요. 적금보다 예금·복리 상품에 가까워요.'
          : '시중 적금은 대부분 단리예요. 매달 넣은 돈마다 남은 개월 수만큼만 이자가 붙어요.');
        syncInputsFromState();
        renderAll();
      });
    });

    Array.prototype.forEach.call(document.querySelectorAll('input[name="g-tax"]'), function (el) {
      on(el, 'change', function () {
        if (!el.checked) return;
        state.gen.tax = el.value;
        renderAll();
      });
    });

    /* ---- 2. 청년도약계좌 ---- */
    bindNumberInput('y-monthly', function (v) { state.youth.monthly = v; });
    bindNumberInput('y-months', function (v) { state.youth.months = v; });
    bindNumberInput('y-rate', function (v) { state.youth.rate = v; });

    bindChipGroup('data-ymonthly', function (v) { state.youth.monthly = v; });
    bindChipGroup('data-ymonths', function (v) { state.youth.months = v; });
    bindChipGroup('data-yrate', function (v) { state.youth.rate = v; });

    Array.prototype.forEach.call(document.querySelectorAll('input[name="y-bracket"]'), function (el) {
      on(el, 'change', function () {
        if (!el.checked) return;
        state.youth.bracket = el.value;
        renderAll();
      });
    });

    /* ---- 3. 청년미래적금 ---- */
    bindNumberInput('f-monthly', function (v) { state.future.monthly = v; });
    bindNumberInput('f-rate', function (v) { state.future.rate = v; });

    bindChipGroup('data-fmonthly', function (v) { state.future.monthly = v; });
    bindChipGroup('data-frate', function (v) { state.future.rate = v; });

    Array.prototype.forEach.call(document.querySelectorAll('input[name="f-type"]'), function (el) {
      on(el, 'change', function () {
        if (!el.checked) return;
        state.future.type = el.value;
        renderAll();
      });
    });

    /* ---- 탭 / 바로가기 ---- */
    Array.prototype.forEach.call(document.querySelectorAll('[data-tabbtn]'), function (btn) {
      on(btn, 'click', function () { setTab(btn.getAttribute('data-tabbtn')); });
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-jump]'), function (btn) {
      on(btn, 'click', function () {
        setTab(btn.getAttribute('data-jump'));
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
    });

    /* ---- 복사 ---- */
    document.addEventListener('click', function (e) {
      var btn = e.target.closest ? e.target.closest('[data-copy]') : null;
      if (!btn) return;
      e.preventDefault();
      handleCopy(btn.getAttribute('data-copy'));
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

      if (d.tab === 'gen' || d.tab === 'youth' || d.tab === 'future') state.tab = d.tab;

      if (d.gen && typeof d.gen === 'object') {
        ['monthly', 'months', 'rate'].forEach(function (k) {
          if (d.gen[k] !== undefined && isFinite(parseNum(d.gen[k]))) state.gen[k] = parseNum(d.gen[k]);
        });
        if (d.gen.mode === 'simple' || d.gen.mode === 'compound') state.gen.mode = d.gen.mode;
        if (d.gen.tax === 'normal' || d.gen.tax === 'reduced' || d.gen.tax === 'none') state.gen.tax = d.gen.tax;
      }
      if (d.youth && typeof d.youth === 'object') {
        ['monthly', 'months', 'rate'].forEach(function (k) {
          if (d.youth[k] !== undefined && isFinite(parseNum(d.youth[k]))) state.youth[k] = parseNum(d.youth[k]);
        });
        if (typeof d.youth.bracket === 'string' && bracketByKey(d.youth.bracket).key === d.youth.bracket) {
          state.youth.bracket = d.youth.bracket;
        }
      }
      if (d.future && typeof d.future === 'object') {
        ['monthly', 'rate'].forEach(function (k) {
          if (d.future[k] !== undefined && isFinite(parseNum(d.future[k]))) state.future[k] = parseNum(d.future[k]);
        });
        if (typeof d.future.type === 'string' && typeByKey(d.future.type).key === d.future.type) {
          state.future.type = d.future.type;
        }
      }
    } catch (e) { /* 무시 */ }
  }

  function syncInputsFromState() {
    var map = {
      'g-monthly': numStr(state.gen.monthly, 0),
      'g-months': numStr(state.gen.months, 0),
      'g-rate': numStr(state.gen.rate, 2),
      'y-monthly': numStr(state.youth.monthly, 0),
      'y-months': numStr(state.youth.months, 0),
      'y-rate': numStr(state.youth.rate, 2),
      'f-monthly': numStr(state.future.monthly, 0),
      'f-rate': numStr(state.future.rate, 2)
    };
    Object.keys(map).forEach(function (id) {
      var el = $(id);
      if (el) el.value = map[id];
    });

    Array.prototype.forEach.call(document.querySelectorAll('input[name="g-tax"]'), function (el) {
      el.checked = el.value === state.gen.tax;
    });
    Array.prototype.forEach.call(document.querySelectorAll('input[name="y-bracket"]'), function (el) {
      el.checked = el.value === state.youth.bracket;
    });
    Array.prototype.forEach.call(document.querySelectorAll('input[name="f-type"]'), function (el) {
      el.checked = el.value === state.future.type;
    });
  }

  /* ---------------- init ---------------- */

  function init() {
    load();
    syncInputsFromState();
    bindInputs();
    setTab(state.tab);
    renderAll();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
