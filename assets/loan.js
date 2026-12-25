/* =========================================================
   대출 원리금균등·원금균등·만기일시 상환 계산기 — loan.js
   기준: 2026년 12월 금융권 일반 안내
     · 원리금균등: P × r × (1+r)^n ÷ ((1+r)^n − 1), r = 연이자율 ÷ 12
     · 원금균등: 원금 ÷ n + 남은 원금 × r
     · 만기일시: 만기까지 원금 × r 이자만, 마지막 달 원금 + 이자
     · 거치기간: 이자만 납부 후 남은 기간(n − 거치)으로 상환
     · 중도상환수수료: 잔여 원금 × 수수료율 × (잔여기간 ÷ 대출기간) 일할 근사
   외부 라이브러리 없음. 모든 계산은 입력 즉시 브라우저에서 수행.
   ========================================================= */
(function () {
  'use strict';

  var STORE_KEY = 'loancalc.v1';
  var TERM_MIN = 1, TERM_MAX = 600;
  var PRINCIPAL_CAP = 1000000000000; /* 1조 원 */
  var RATE_CAP = 100;
  var GRACE_MAX = 60;
  var PREPAY_RATE_CAP = 10;

  var METHODS = {
    equal: {
      name: '원리금균등',
      shortDesc: '매달 납부액이 같은 방식'
    },
    principal: {
      name: '원금균등',
      shortDesc: '매달 원금이 같고 이자가 줄어드는 방식'
    },
    bullet: {
      name: '만기일시',
      shortDesc: '만기까지 이자만 내고 만기에 원금 상환'
    }
  };
  var METHOD_ORDER = ['equal', 'principal', 'bullet'];

  /* ---------------- helpers ---------------- */

  function $(id) { return document.getElementById(id); }
  function on(el, ev, fn) { if (el) el.addEventListener(ev, fn); }
  function all(sel) { return Array.prototype.slice.call(document.querySelectorAll(sel)); }
  function setText(id, t) { var el = $(id); if (el) el.textContent = t; }
  function setHTML(id, h) { var el = $(id); if (el) el.innerHTML = h; }
  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

  function parseNum(input) {
    if (typeof input === 'number') return isFinite(input) ? input : 0;
    var s = String(input == null ? '' : input)
      .replace(/[,\s₩원개월년%]/g, '')
      .replace(/[^0-9.\-]/g, '');
    var n = parseFloat(s);
    return isFinite(n) ? n : 0;
  }

  function numStr(v, dec) {
    if (!isFinite(v)) return '0';
    var d = (dec == null) ? 0 : dec;
    var neg = v < 0;
    var s = Math.abs(v).toFixed(d);
    if (d > 0) s = s.replace(/0+$/, '').replace(/\.$/, '');
    var parts = s.split('.');
    parts[0] = Number(parts[0] || 0).toLocaleString('ko-KR');
    return (neg ? '−' : '') + parts.join('.');
  }

  function won(v) { return numStr(Math.round(v), 0) + '원'; }
  function pct(v, d) { return numStr(v, d == null ? 1 : d) + '%'; }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  /* ---------------- 프리셋·기본값 ---------------- */

  var PRESETS = {
    credit: {
      preset: 'credit', method: 'equal', principal: 10000000, rate: 6.5,
      termMonths: 36, termUnit: 'month', grace: 0,
      prepayOn: false, prepayMonth: 12, prepayRate: 1.0
    },
    jeonse: {
      preset: 'jeonse', method: 'bullet', principal: 100000000, rate: 3.8,
      termMonths: 24, termUnit: 'month', grace: 0,
      prepayOn: false, prepayMonth: 12, prepayRate: 0.7
    },
    mortgage: {
      preset: 'mortgage', method: 'equal', principal: 300000000, rate: 4.2,
      termMonths: 360, termUnit: 'month', grace: 0,
      prepayOn: false, prepayMonth: 12, prepayRate: 1.2
    }
  };

  var DEFAULTS = {};
  Object.keys(PRESETS.credit).forEach(function (k) { DEFAULTS[k] = PRESETS.credit[k]; });

  var state = {};
  Object.keys(DEFAULTS).forEach(function (k) { state[k] = DEFAULTS[k]; });

  var showAll = false;

  /* ---------------- 계산 ---------------- */

  function calcSchedule(P, rate, n, grace, method) {
    P = Math.max(0, P);
    rate = Math.max(0, rate);
    n = clamp(Math.round(n), TERM_MIN, TERM_MAX);
    var g = clamp(Math.round(grace), 0, Math.min(GRACE_MAX, n - 1));
    var n2 = n - g;
    var r = rate / 100 / 12;
    var rows = [];
    var bal = P;
    var pmt = 0;

    if (method === 'equal' && n2 > 0 && P > 0) {
      if (r === 0) pmt = P / n2;
      else {
        var f = Math.pow(1 + r, n2);
        pmt = P * r * f / (f - 1);
      }
    }
    var basePrincipal = n2 > 0 ? P / n2 : 0;

    for (var m = 1; m <= n; m++) {
      var interest = Math.round(bal * r);
      var principal = 0;
      var graceRow = false;

      if (m <= g) {
        graceRow = true;
      } else if (m === n) {
        principal = bal;
      } else if (method === 'equal') {
        principal = Math.min(bal, Math.max(0, Math.round(pmt - interest)));
      } else if (method === 'principal') {
        principal = Math.min(bal, Math.max(0, Math.round(basePrincipal)));
      } /* bullet: 이자만 */

      bal = bal - principal;
      rows.push({
        m: m,
        payment: principal + interest,
        principal: principal,
        interest: interest,
        balance: bal,
        grace: graceRow
      });
    }

    var totalInterest = 0, totalRepay = 0, totalPrincipal = 0;
    for (var i = 0; i < rows.length; i++) {
      totalInterest += rows[i].interest;
      totalRepay += rows[i].payment;
      totalPrincipal += rows[i].principal;
    }

    return {
      method: method, n: n, g: g, n2: n2, r: r, rows: rows,
      totalInterest: totalInterest, totalRepay: totalRepay, totalPrincipal: totalPrincipal,
      first: rows[0].payment, firstInterest: rows[0].interest,
      firstAfterGrace: g > 0 ? rows[g].payment : rows[0].payment,
      last: rows[n - 1].payment,
      avg: totalRepay / n
    };
  }

  function calcPrepay(s, res) {
    var n = res.n;
    if (n <= 1) {
      return { eligible: false, pm: 0, balance: 0, remaining: 0, fee: 0, savedInterest: 0, net: 0, clamped: false };
    }
    var raw = Math.round(s.prepayMonth);
    var pm = clamp(raw, 1, n - 1);
    var balance = res.rows[pm - 1].balance;
    var remaining = n - pm;
    var fee = Math.round(balance * Math.max(0, s.prepayRate) / 100 * (remaining / n));
    var savedInterest = 0;
    for (var i = pm; i < n; i++) savedInterest += res.rows[i].interest;
    return {
      eligible: true, pm: pm, balance: balance, remaining: remaining,
      fee: fee, savedInterest: savedInterest, net: savedInterest - fee,
      clamped: raw > n - 1 || raw < 1
    };
  }

  /* ---------------- 렌더 ---------------- */

  function render() {
    var P = state.principal;
    var res = {};
    METHOD_ORDER.forEach(function (m) {
      res[m] = calcSchedule(P, state.rate, state.termMonths, state.grace, m);
    });
    var c = res[state.method];
    var n = c.n, g = c.g;

    /* 결과 카드 */
    setText('total-interest', numStr(Math.round(c.totalInterest), 0));
    setText('method-badge', METHODS[state.method].name);
    setText('total-repay', won(c.totalRepay));
    setText('interest-ratio', P > 0 ? pct(c.totalInterest / P * 100, 1) : '0%');

    setText('stat-first', won(c.first));
    setText('stat-first-sub', g > 0 ? '거치기간 · 이자만' : '1회차 납부액');
    setText('stat-avg', won(c.avg));
    setText('stat-avg-sub', '총 상환액 ÷ ' + n + '개월');
    setText('stat-total', won(c.totalRepay));
    setText('stat-total-sub', '원금 + 총 이자');
    setText('stat-last', won(c.last));
    setText('stat-last-sub', n + '회차 납부액');

    setHTML('verdict',
      METHODS[state.method].name + ' · ' + n + '개월 동안 총 이자 <b>' + won(c.totalInterest) + '</b>'
      + '<span class="vd-sub">원금의 ' + (P > 0 ? pct(c.totalInterest / P * 100, 1) : '0%')
      + ' · 2026년 12월 기준 일반 안내예요. 실제 금액은 상품 약정에 따라 달라질 수 있어요.</span>');

    /* 원금 vs 이자 비중 바 */
    var total = P + c.totalInterest;
    var pPct = total > 0 ? (P / total) * 100 : 0;
    var iPct = total > 0 ? (c.totalInterest / total) * 100 : 0;
    var bp = $('bar-principal'), bi = $('bar-interest');
    if (bp) bp.style.width = pPct.toFixed(2) + '%';
    if (bi) bi.style.width = iPct.toFixed(2) + '%';
    setText('leg-principal', won(P));
    setText('leg-principal-pct', pct(pPct, 1));
    setText('leg-interest', won(c.totalInterest));
    setText('leg-interest-pct', pct(iPct, 1));
    setText('share-note', '총 상환액 ' + won(total) + '을 100%로 놓고 봤어요. 이자 비중은 '
      + (total > 0 ? pct(iPct, 1) : '0%') + '예요.');

    /* 방식 미리보기 박스 */
    setText('method-box-val', won(c.totalInterest));
    var msub;
    if (state.method === 'equal') {
      if (g > 0) msub = '거치 ' + g + '개월은 이자 ' + won(c.firstInterest) + ', ' + (g + 1)
        + '회차부터 ' + won(c.firstAfterGrace) + '씩 ' + c.n2 + '개월 납부해요.';
      else msub = '매달 약 ' + won(c.first) + ' · ' + n + '개월 내내 거의 같은 금액이에요.';
    } else if (state.method === 'principal') {
      msub = '첫 달 ' + won(c.first) + ' → 마지막 달 ' + won(c.last) + ', 매달 줄어들어요.';
    } else {
      msub = '만기까지 매달 이자 ' + won(c.firstInterest) + ', 마지막 달에 원금까지 '
        + won(c.last) + '을 내요.';
    }
    if (g > 0 && state.method !== 'equal') {
      msub = '거치 ' + g + '개월은 이자 ' + won(c.firstInterest) + '만 내고, ' + (g + 1)
        + '회차부터 ' + won(c.firstAfterGrace) + '씩 상환해요.';
    }
    setText('method-box-sub', msub);

    /* 3가지 방식 한눈에 카드 */
    var minInt = Math.min(res.equal.totalInterest, res.principal.totalInterest, res.bullet.totalInterest);
    var maxInt = Math.max(res.equal.totalInterest, res.principal.totalInterest, res.bullet.totalInterest);
    var hasBest = maxInt > minInt;
    var bestMethod = null;
    if (hasBest) {
      for (var k = 0; k < METHOD_ORDER.length; k++) {
        if (res[METHOD_ORDER[k]].totalInterest === minInt) { bestMethod = METHOD_ORDER[k]; break; }
      }
    }
    METHOD_ORDER.forEach(function (m) {
      var r = res[m];
      var btn = document.querySelector('[data-pick="' + m + '"]');
      if (btn) btn.classList.toggle('is-active', m === state.method);
      setText('cmp-int-' + m, won(r.totalInterest));
      setText('cmp-sub-' + m, '첫 달 ' + won(r.first) + ' · 마지막 달 ' + won(r.last));
      var badgeTxt = '';
      if (m === bestMethod) badgeTxt = '이자 최소';
      if (m === state.method) badgeTxt = badgeTxt ? badgeTxt + ' · 선택됨' : '선택됨';
      setText('cmp-badge-' + m, badgeTxt);
    });

    /* 비교표 */
    var tbody = $('cmp-tbody');
    if (tbody) {
      var tHtml = METHOD_ORDER.map(function (m) {
        var r = res[m];
        var isBest = hasBest && m === bestMethod;
        return '<tr>'
          + '<td>' + esc(METHODS[m].name) + (isBest ? '<span class="min-tag">이자 최소</span>' : '') + '</td>'
          + '<td>' + won(r.first) + '</td>'
          + '<td>' + won(r.last) + '</td>'
          + '<td>' + won(r.avg) + '</td>'
          + '<td' + (isBest ? ' class="best"' : '') + '>' + won(r.totalInterest) + '</td>'
          + '<td>' + won(r.totalRepay) + '</td>'
          + '</tr>';
      }).join('');
      tbody.innerHTML = tHtml;
    }
    setText('cmp-note', '같은 조건(원금 ' + won(P) + ' · 연 ' + numStr(state.rate, 2) + '% · '
      + n + '개월' + (g > 0 ? ' · 거치 ' + g + '개월' : '') + ')에서 세 방식을 비교했어요.'
      + (g > 0 ? ' 거치기간의 첫 달 납부액은 세 방식 모두 이자만 낸 금액이에요.' : ''));

    /* 회차별 스케줄 */
    renderSchedule(c);

    /* 중도상환수수료 */
    var panel = $('prepay-panel');
    if (panel) panel.hidden = !state.prepayOn;
    if (state.prepayOn) {
      var pp = calcPrepay(state, c);
      if (!pp.eligible) {
        setText('prepay-val', '-');
        setText('prepay-sub', '대출 기간이 1개월이면 중도상환할 시점이 없어요.');
      } else {
        setText('prepay-val', won(pp.fee));
        setText('prepay-sub',
          pp.pm + '개월차 상환 기준 · 잔여 원금 ' + won(pp.balance) + ' · 남은 ' + pp.remaining + '개월'
          + ' (수수료율 ' + numStr(state.prepayRate, 2) + '% × ' + pp.remaining + ' ÷ ' + n + ')'
          + (pp.clamped ? ' · 입력한 시점이 기간을 넘어 ' + pp.pm + '개월차로 맞췄어요' : '')
          + ' · 상환 안 하면 낼 남은 이자 ' + won(pp.savedInterest)
          + ' → 수수료를 빼고 약 ' + won(pp.net) + (pp.net >= 0 ? ' 절약' : ' 손해'));
      }
    }

    /* 팁 */
    renderTips(res, c);

    /* 상세 내역 */
    renderBreakdown(c);

    /* 하단 고정바 */
    setText('sb-label', '총 이자 · ' + METHODS[state.method].name);
    setText('sb-val', numStr(Math.round(c.totalInterest), 0));
    setText('sb-level', '월 평균 ' + won(c.avg));
  }

  function renderSchedule(c) {
    var n = c.n;
    var html = '';
    var idxList = [];
    var truncated = false;

    if (!showAll && n > 18) {
      for (var i = 0; i < 12; i++) idxList.push(i);
      for (var j = n - 6; j < n; j++) idxList.push(j);
      truncated = true;
    } else {
      for (var k = 0; k < n; k++) idxList.push(k);
    }

    var prev = -1;
    idxList.forEach(function (idx) {
      if (truncated && prev === 11 && idx === n - 6) {
        html += '<tr class="is-more"><td colspan="5">중간 ' + (n - 18) + '개월 생략</td></tr>';
      }
      prev = idx;
      var r = c.rows[idx];
      var cls = r.grace ? ' class="is-grace"' : (idx === n - 1 ? ' class="is-last"' : '');
      html += '<tr' + cls + '>'
        + '<td>' + r.m + '회차' + (r.grace ? '<span class="g-tag">거치</span>' : '') + '</td>'
        + '<td>' + won(r.payment) + '</td>'
        + '<td>' + won(r.principal) + '</td>'
        + '<td>' + won(r.interest) + '</td>'
        + '<td>' + won(r.balance) + '</td>'
        + '</tr>';
    });

    html += '<tr class="total"><td>합계</td><td>' + won(c.totalRepay) + '</td><td>'
      + won(c.totalPrincipal) + '</td><td>' + won(c.totalInterest) + '</td><td>0원</td></tr>';

    setHTML('sched-body', html);
    setText('sched-hint', truncated
      ? '처음 12개월 + 마지막 6개월 · 총 ' + n + '개월'
      : (n > 18 ? '전체 ' + n + '개월' : '총 ' + n + '개월'));

    var tg = $('sched-toggle');
    if (tg) {
      tg.hidden = !(n > 18);
      tg.textContent = showAll ? '처음 12개월 + 마지막 6개월만 보기' : '전체 ' + n + '개월 보기';
    }
  }

  function renderTips(res, c) {
    var P = state.principal, n = c.n, g = c.g;
    var items = [];

    /* 1. 금리 1%p 인하 */
    if (state.rate > 0) {
      var newRate = Math.max(0, state.rate - 1);
      var alt = calcSchedule(P, newRate, n, g, state.method);
      var save = c.totalInterest - alt.totalInterest;
      items.push({
        cls: 'good',
        title: '금리 1%p 인하 시 이자 절약',
        body: '연 ' + numStr(state.rate, 2) + '% → ' + numStr(newRate, 2) + '%면 총 이자가 <em>'
          + won(save) + '</em> 줄어요. 우대금리 조건(급여이체·카드·자동이체)을 챙기면 같은 효과를 볼 수 있어요.'
      });
    } else {
      items.push({
        cls: '', title: '금리 0%',
        body: '이자는 0원이에요. 수수료·부대비용이 따로 있는지 확인하세요.'
      });
    }

    /* 2. 거치기간 유무 차이 */
    if (state.method === 'bullet') {
      items.push({
        cls: '',
        title: '만기일시와 거치기간',
        body: '만기일시는 원래 만기까지 이자만 내는 구조라 거치기간을 넣어도 총 이자('
          + won(c.totalInterest) + ')가 그대로예요.'
      });
    } else if (g > 0) {
      var noG = calcSchedule(P, state.rate, n, 0, state.method);
      var diffG = c.totalInterest - noG.totalInterest;
      items.push({
        cls: 'warn',
        title: '거치 ' + g + '개월의 차이',
        body: '거치기간 때문에 총 이자가 <em>+' + won(diffG) + '</em> 늘었어요. 거치를 빼면 첫 달부터 '
          + won(noG.first) + '씩 갚아요.'
      });
    } else {
      var hy = Math.min(12, n - 1);
      if (hy > 0) {
        var withG = calcSchedule(P, state.rate, n, hy, state.method);
        var d2 = withG.totalInterest - c.totalInterest;
        items.push({
          cls: '',
          title: '거치기간을 넣으면',
          body: hy + '개월 거치를 넣으면 총 이자가 <em>+' + won(d2) + '</em> 늘어요. 첫 달 납부액은 '
            + won(withG.first) + '으로 가벼워지지만 그만큼 이자를 더 내요.'
        });
      }
    }

    /* 3. 원금균등 대비 이자 차이 */
    var eq = res.equal, pr = res.principal;
    var payLbl = g > 0 ? '거치 후 첫 납부액' : '첫 달 납부액';
    var prFirst = g > 0 ? pr.firstAfterGrace : pr.first;
    var eqFirst = g > 0 ? eq.firstAfterGrace : eq.first;
    var cFirst = g > 0 ? c.firstAfterGrace : c.first;
    if (state.method === 'principal') {
      var d3 = eq.totalInterest - pr.totalInterest;
      items.push({
        cls: 'good',
        title: '원금균등이 이자 가장 적어요',
        body: d3 > 0
          ? '원리금균등보다 총 이자를 <em>' + won(d3) + '</em> 덜 내요. 대신 ' + payLbl + '이 '
            + won(prFirst) + '으로 ' + won(prFirst - eqFirst) + ' 더 들어요.'
          : '원리금균등과 총 이자가 같아요(연 0%). ' + payLbl + '은 ' + won(prFirst) + '이에요.'
      });
    } else {
      var d4 = c.totalInterest - pr.totalInterest;
      var fdiff = prFirst - cFirst;
      items.push({
        cls: d4 > 0 ? 'good' : '',
        title: '원금균등 대비 이자 차이',
        body: d4 > 0
          ? '원금균등으로 바꾸면 총 이자를 <em>' + won(d4) + '</em> 아낄 수 있어요. 대신 ' + payLbl + '이 '
            + won(prFirst) + '으로 ' + won(fdiff) + ' 더 들어요.'
          : '원금균등과 총 이자가 같아요. ' + payLbl + '은 ' + won(prFirst) + '이에요.'
      });
    }

    /* 4. 기간 줄이기 or 이자 비중 */
    if (n > 12) {
      var shortN = Math.max(1, n - 12);
      var altT = calcSchedule(P, state.rate, shortN, Math.min(g, shortN - 1), state.method);
      var saveT = c.totalInterest - altT.totalInterest;
      items.push({
        cls: '',
        title: '기간을 12개월 줄이면',
        body: n + '개월 → ' + shortN + '개월이면 총 이자가 <em>' + won(saveT) + '</em> 줄어요. 대신 월 평균 납부액은 '
          + won(altT.avg) + '으로 늘어요.'
      });
    } else {
      items.push({
        cls: '',
        title: '원금 대비 이자 비중',
        body: '원금 ' + won(P) + '에 이자 <em>' + won(c.totalInterest) + '</em>을 더해 '
          + won(c.totalRepay) + '을 내요.'
      });
    }

    /* 5. 중도상환 */
    if (state.prepayOn) {
      var pp = calcPrepay(state, c);
      if (pp.eligible) {
        items.push({
          cls: pp.net >= 0 ? 'good' : 'warn',
          title: pp.pm + '개월차 중도상환',
          body: '잔여 원금 ' + won(pp.balance) + '에 수수료 ' + won(pp.fee) + '. 남은 이자 '
            + won(pp.savedInterest) + '을 생각하면 수수료를 떼고 <em>' + won(pp.net) + '</em>'
            + (pp.net >= 0 ? ' 아껴요.' : ' 손해예요.')
        });
      }
    } else {
      items.push({
        cls: '',
        title: '중도상환수수료 확인',
        body: '여윳돈이 생기면 중도상환수수료 토글을 켜고 상환 시점·수수료율을 넣어 보세요. 대출 후 3년이 지나면 수수료를 면제하는 상품이 많아요.'
      });
    }

    var html = items.map(function (it) {
      return '<li' + (it.cls ? ' class="' + it.cls + '"' : '') + '>'
        + '<b>' + esc(it.title) + '</b>' + it.body + '</li>';
    }).join('');
    setHTML('boost-list', html);
  }

  function renderBreakdown(c) {
    var P = state.principal, n = c.n, g = c.g;
    var rows = [];

    rows.push({ name: '대출 원금', desc: '연 ' + numStr(state.rate, 2) + '% · ' + n + '개월', val: won(P) });
    rows.push({
      name: '상환 방식', desc: METHODS[state.method].shortDesc,
      val: METHODS[state.method].name
    });
    rows.push({
      name: '거치기간',
      desc: g > 0 ? g + '개월 동안 이자만 납부' : '거치기간 없음',
      val: g > 0 ? g + '개월' : '0개월'
    });
    rows.push({
      name: '첫 달 납부액',
      desc: g > 0 ? '거치기간 · 이자만' : '1회차',
      val: won(c.first)
    });
    if (g > 0) {
      rows.push({
        name: '거치 후 첫 납부액',
        desc: (g + 1) + '회차 · 남은 ' + c.n2 + '개월 기준',
        val: won(c.firstAfterGrace)
      });
    }
    rows.push({
      name: '월 평균 납부액',
      desc: '총 상환액 ÷ ' + n + '개월',
      val: won(c.avg)
    });
    rows.push({
      name: '마지막 달 납부액',
      desc: n + '회차 · 잔여 원금 청산',
      val: won(c.last)
    });
    rows.push({
      name: '총 이자',
      desc: '원금 대비 ' + (P > 0 ? pct(c.totalInterest / P * 100, 1) : '0%'),
      val: won(c.totalInterest)
    });
    rows.push({
      name: '총 상환액',
      desc: '원금 ' + won(P) + ' + 이자 ' + won(c.totalInterest),
      val: won(c.totalRepay), total: true
    });

    if (state.prepayOn) {
      var pp = calcPrepay(state, c);
      if (pp.eligible) {
        rows.push({
          name: '중도상환 예상 수수료',
          desc: pp.pm + '개월차 · 잔여 원금 ' + won(pp.balance) + ' × ' + numStr(state.prepayRate, 2)
            + '% × (' + pp.remaining + ' ÷ ' + n + ')',
          val: won(pp.fee)
        });
        rows.push({
          name: '중도상환 시 남는 이자 절약',
          desc: '남은 이자 ' + won(pp.savedInterest) + ' − 수수료 ' + won(pp.fee),
          val: won(pp.net)
        });
      }
    }

    var html = rows.map(function (row) {
      return '<li' + (row.total ? ' class="total"' : '') + '>'
        + '<span class="kv-name">' + esc(row.name)
        + (row.desc ? ' <span class="kv-desc">' + esc(row.desc) + '</span>' : '') + '</span>'
        + '<span class="kv-val">' + esc(row.val) + '</span>'
        + '</li>';
    }).join('');
    setHTML('breakdown', html);

    setText('breakdown-note',
      '회차별 이자·원금은 원 단위로 반올림하고 마지막 회차에서 잔여 원금을 정확히 0으로 맞춰요. '
      + '그래서 실제 약정서 금액과 1~3원 정도 차이 날 수 있어요.');
  }

  /* ---------------- 복사 ---------------- */

  function copyText() {
    var P = state.principal;
    var res = {};
    METHOD_ORDER.forEach(function (m) {
      res[m] = calcSchedule(P, state.rate, state.termMonths, state.grace, m);
    });
    var c = res[state.method];
    var L = [];
    L.push('[대출 상환 계산기 · 2026년 12월 기준]');
    L.push(METHODS[state.method].name + ' · 원금 ' + won(P) + ' · 연 ' + numStr(state.rate, 2)
      + '% · ' + c.n + '개월' + (c.g > 0 ? ' · 거치 ' + c.g + '개월' : ''));
    L.push('· 첫 달 납부액 ' + won(c.first) + (c.g > 0 ? ' (거치 이자만)' : ''));
    if (c.g > 0) L.push('· 거치 후 첫 납부액 ' + won(c.firstAfterGrace));
    L.push('· 월 평균 납부액 ' + won(c.avg));
    L.push('· 총 이자 ' + won(c.totalInterest) + ' (원금 대비 '
      + (P > 0 ? pct(c.totalInterest / P * 100, 1) : '0%') + ')');
    L.push('· 총 상환액 ' + won(c.totalRepay));
    L.push('');
    L.push('[3가지 상환 방식 비교]');
    METHOD_ORDER.forEach(function (m) {
      var r = res[m];
      L.push('· ' + METHODS[m].name + ' — 총 이자 ' + won(r.totalInterest)
        + ' · 첫 달 ' + won(r.first) + ' · 마지막 달 ' + won(r.last));
    });
    if (state.prepayOn) {
      var pp = calcPrepay(state, c);
      if (pp.eligible) {
        L.push('');
        L.push('[중도상환 ' + pp.pm + '개월차] 잔여 원금 ' + won(pp.balance)
          + ' · 예상 수수료 ' + won(pp.fee) + ' · 남은 이자 ' + won(pp.savedInterest)
          + ' · 수수료 차감 후 ' + won(pp.net) + ' 절약');
      }
    }
    L.push('');
    L.push('starha2015-svg.github.io/loan-repayment.html');
    return L.join('\n');
  }

  function writeClipboard(text) {
    if (navigator.clipboard && window.isSecureContext && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text);
    }
    return new Promise(function (resolve) {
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
      resolve(ok);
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
    writeClipboard(copyText()).then(function () {
      toast('결과를 복사했어요 · 카톡에 붙여넣기');
    }, function () {
      toast('복사가 안 됐어요. 화면 금액을 직접 확인해 주세요');
    });
  }

  /* ---------------- 저장·복원 ---------------- */

  function save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) { /* 무시 */ }
  }

  function load() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (!raw) return;
      var d = JSON.parse(raw);
      if (!d || typeof d !== 'object') return;

      if (d.method === 'equal' || d.method === 'principal' || d.method === 'bullet') state.method = d.method;
      if (d.termUnit === 'month' || d.termUnit === 'year') state.termUnit = d.termUnit;
      if (d.preset === 'credit' || d.preset === 'jeonse' || d.preset === 'mortgage' || d.preset === null) state.preset = d.preset;
      else state.preset = null;
      state.prepayOn = !!d.prepayOn;

      function intKey(k, lo, hi) {
        if (d[k] === undefined) return;
        state[k] = Math.round(clamp(parseNum(d[k]), lo, hi));
      }
      function numKey(k, lo, hi, dec) {
        if (d[k] === undefined) return;
        var v = clamp(parseNum(d[k]), lo, hi);
        var p = Math.pow(10, dec);
        state[k] = Math.round(v * p) / p;
      }

      intKey('principal', 0, PRINCIPAL_CAP);
      intKey('termMonths', TERM_MIN, TERM_MAX);
      intKey('grace', 0, GRACE_MAX);
      intKey('prepayMonth', 1, TERM_MAX);
      numKey('rate', 0, RATE_CAP, 2);
      numKey('prepayRate', 0, PREPAY_RATE_CAP, 2);
    } catch (e) { /* 무시 */ }
  }

  /* ---------------- 입력 동기화 ---------------- */

  function setNum(id, v, dec) {
    var el = $(id);
    if (el && document.activeElement !== el) el.value = numStr(v, dec == null ? 0 : dec);
  }

  function toggleChips(attr, val) {
    all('[' + attr + ']').forEach(function (b) {
      var raw = b.getAttribute(attr);
      b.classList.toggle('is-on', Math.abs(Number(raw) - val) < 1e-9);
    });
  }

  function termOfYears(v) { return clamp(Math.round(v * 12), TERM_MIN, TERM_MAX); }

  function syncVisibility() {
    var n = clamp(Math.round(state.termMonths), TERM_MIN, TERM_MAX);
    var g = clamp(Math.round(state.grace), 0, Math.min(GRACE_MAX, n - 1));

    var unitLbl = $('term-unit');
    if (unitLbl) unitLbl.textContent = state.termUnit === 'year' ? '년' : '개월';
    setText('term-hint', n + '개월' + (n % 12 === 0 ? ' (' + (n / 12) + '년)' : ' (' + numStr(n / 12, 1) + '년)')
      + ' · 총 ' + n + '회 납부 · 거치 최대 ' + Math.min(GRACE_MAX, n - 1) + '개월');

    var panel = $('prepay-panel');
    if (panel) panel.hidden = !state.prepayOn;
  }

  function syncFields() {
    syncVisibility();

    setNum('c-principal', state.principal, 0);
    setNum('c-rate', state.rate, 2);
    if (state.termUnit === 'year') setNum('c-term', state.termMonths / 12, 2);
    else setNum('c-term', state.termMonths, 0);
    setNum('c-grace', state.grace, 0);
    setNum('c-prepay-month', state.prepayMonth, 0);
    setNum('c-prepay-rate', state.prepayRate, 2);

    var sw = $('sw-prepay');
    if (sw) sw.checked = !!state.prepayOn;
  }

  function syncChipStates() {
    all('[data-method]').forEach(function (r) { r.checked = (r.value === state.method); });
    all('[data-termunit]').forEach(function (b) {
      b.classList.toggle('is-on', b.getAttribute('data-termunit') === state.termUnit);
    });
    all('[data-preset]').forEach(function (b) {
      b.classList.toggle('is-on', state.preset !== null && b.getAttribute('data-preset') === state.preset);
    });

    toggleChips('data-principal', state.principal);
    toggleChips('data-rate', state.rate);
    toggleChips('data-term', state.termMonths);
    toggleChips('data-grace', state.grace);
    toggleChips('data-prepay-month', state.prepayMonth);
    toggleChips('data-prepay-rate', state.prepayRate);
  }

  function syncInputs() {
    syncFields();
    syncChipStates();
  }

  function commit() {
    save();
    render();
  }

  function clearPreset() {
    if (state.preset === null) return;
    state.preset = null;
    all('[data-preset]').forEach(function (b) { b.classList.remove('is-on'); });
  }

  /* ---------------- bind ---------------- */

  var NUM_FIELDS = [
    ['c-principal', 'principal', 0, PRINCIPAL_CAP, 0],
    ['c-rate', 'rate', 0, RATE_CAP, 2],
    ['c-term', 'term', 1, TERM_MAX, 0], /* 단위에 따라 개월/년 처리 (별도) */
    ['c-grace', 'grace', 0, GRACE_MAX, 0],
    ['c-prepay-month', 'prepayMonth', 1, TERM_MAX, 0],
    ['c-prepay-rate', 'prepayRate', 0, PREPAY_RATE_CAP, 2]
  ];

  function bind() {
    NUM_FIELDS.forEach(function (f) {
      var el = $(f[0]);
      if (!el) return;
      var key = f[1], dec = f[4];

      on(el, 'input', function () {
        if (key === 'term') {
          var v = parseNum(el.value);
          state.termMonths = (state.termUnit === 'year') ? termOfYears(v) : Math.round(clamp(v, TERM_MIN, TERM_MAX));
          /* 입력 중에는 거치·중도상환 시점을 건드리지 않아요(자리를 고쳐 쓸 때 값이 깎이는 것 방지).
             계산·표시에서는 calcSchedule·calcPrepay가 기간 안으로 자동으로 맞춰요. */
        } else if (key === 'grace') {
          var maxG = Math.min(GRACE_MAX, Math.round(state.termMonths) - 1);
          state.grace = Math.round(clamp(parseNum(el.value), 0, Math.max(0, maxG)));
        } else if (key === 'prepayMonth') {
          var maxP = Math.max(1, Math.round(state.termMonths) - 1);
          state.prepayMonth = Math.round(clamp(parseNum(el.value), 1, maxP));
        } else if (dec) {
          var p = Math.pow(10, dec);
          state[key] = Math.round(clamp(parseNum(el.value), f[2], f[3]) * p) / p;
        } else {
          state[key] = Math.round(clamp(parseNum(el.value), f[2], f[3]));
        }
        clearPreset();
        syncVisibility();
        syncChipStates();
        commit();
      });

      on(el, 'blur', function () {
        if (key === 'term') {
          var maxG = Math.min(GRACE_MAX, state.termMonths - 1);
          if (state.grace > maxG) state.grace = maxG;
          var maxP = Math.max(1, state.termMonths - 1);
          if (state.prepayMonth > maxP) state.prepayMonth = maxP;
          syncFields();
          syncChipStates();
        } else {
          el.value = numStr(state[key], dec);
        }
        commit();
      });
      on(el, 'focus', function () { el.select(); });
    });

    /* 상환 방식 라디오 */
    all('[data-method]').forEach(function (r) {
      on(r, 'change', function () {
        if (!this.checked) return;
        if (this.value === state.method) return;
        state.method = this.value;
        clearPreset();
        syncChipStates();
        commit();
      });
    });

    /* 기간 단위 (개월/년) — 표시만 바꾸고 기간은 그대로 */
    all('[data-termunit]').forEach(function (b) {
      on(b, 'click', function () {
        var to = b.getAttribute('data-termunit');
        if (to === state.termUnit) return;
        state.termUnit = to;
        syncFields();
        syncChipStates();
        commit();
      });
    });

    /* 단순 칩 */
    function bindChip(attr, key) {
      all('[' + attr + ']').forEach(function (b) {
        on(b, 'click', function () {
          var v = Number(b.getAttribute(attr));
          if (!isFinite(v)) v = 0;
          state[key] = v;
          if (key === 'termMonths') {
            var maxG = Math.min(GRACE_MAX, state.termMonths - 1);
            if (state.grace > maxG) state.grace = maxG;
            var maxP = Math.max(1, state.termMonths - 1);
            if (state.prepayMonth > maxP) state.prepayMonth = maxP;
          }
          clearPreset();
          syncInputs();
          commit();
        });
      });
    }

    bindChip('data-principal', 'principal');
    bindChip('data-rate', 'rate');
    bindChip('data-term', 'termMonths');
    bindChip('data-grace', 'grace');
    bindChip('data-prepay-month', 'prepayMonth');
    bindChip('data-prepay-rate', 'prepayRate');

    /* 중도상환수수료 토글 */
    var sw = $('sw-prepay');
    if (sw) {
      on(sw, 'change', function () {
        state.prepayOn = !!sw.checked;
        clearPreset();
        syncVisibility();
        commit();
      });
    }

    /* 3가지 방식 한눈에 카드 클릭 → 방식 변경 */
    all('[data-pick]').forEach(function (b) {
      on(b, 'click', function () {
        var m = b.getAttribute('data-pick');
        if (m === state.method) return;
        state.method = m;
        clearPreset();
        syncChipStates();
        commit();
      });
    });

    /* 스케줄 전체 보기 토글 */
    var tg = $('sched-toggle');
    if (tg) {
      on(tg, 'click', function () {
        showAll = !showAll;
        render();
      });
    }

    /* 프리셋 */
    all('[data-preset]').forEach(function (b) {
      on(b, 'click', function () {
        var p = PRESETS[b.getAttribute('data-preset')];
        if (!p) return;
        Object.keys(p).forEach(function (k) { state[k] = p[k]; });
        state.preset = b.getAttribute('data-preset');
        showAll = false;
        syncInputs();
        commit();
        toast('예시 조건을 넣었어요 · 내 조건으로 바꿔 보세요');
      });
    });

    /* 복사 */
    all('[data-copy]').forEach(function (b) {
      on(b, 'click', handleCopy);
    });

    /* 초기화 */
    all('[data-reset]').forEach(function (b) {
      on(b, 'click', function () {
        var ok = true;
        try { ok = window.confirm('입력한 값을 처음 상태로 되돌릴까요?'); } catch (e) { ok = true; }
        if (!ok) return;
        Object.keys(DEFAULTS).forEach(function (k) { state[k] = DEFAULTS[k]; });
        state.preset = 'credit';
        showAll = false;
        try { localStorage.removeItem(STORE_KEY); } catch (e) { /* 무시 */ }
        syncInputs();
        render();
        toast('처음 상태로 돌아갔어요');
      });
    });
  }

  /* ---------------- init ---------------- */

  function init() {
    load();
    syncInputs();
    bind();
    render();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
