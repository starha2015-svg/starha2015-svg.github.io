/* =========================================================
   대출 금리 비교·갈아타기(대환) 계산기 — refinance.js
   기준: 2026년 12월 금융권 일반 안내
     · 기존 대출 남은 이자: 잔여 원금을 남은 기간·현재 금리·상환 방식으로 계산
     · 새 대출 이자: 잔여 원금을 새 기간·새 금리·새 상환 방식으로 계산
     · 중도상환수수료 = 잔여 원금 × 수수료율 (상환 시점에 적용되는 요율)
     · 부대비용 = 인지세·설정비·보증료 등 합계(직접 입력)
     · 순절약액 = 기존 남은 이자 − 새 이자 − 중도상환수수료 − 부대비용
     · 손익분기 = 매달 납부액 차이를 누적해 갈아타기 비용을 회수하는 개월 수
   외부 라이브러리 없음. 모든 계산은 입력 즉시 브라우저에서 수행.
   ========================================================= */
(function () {
  'use strict';

  var STORE_KEY = 'loanrefinance.v1';
  var TERM_MIN = 1, TERM_MAX = 600;
  var BALANCE_CAP = 1000000000000; /* 1조 원 */
  var RATE_CAP = 100;
  var FEE_CAP = 3;
  var COST_CAP = 1000000000; /* 10억 원 */
  var EVEN_FLOOR = 30000; /* ‘비슷해요’ 판정 최소 기준액 */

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
      preset: 'credit', balance: 20000000, oldRate: 8.5, oldMonths: 36, oldUnit: 'month',
      oldMethod: 'equal', feeRate: 1.0,
      newRate: 5.9, newMonths: 36, newUnit: 'month', newMethod: 'equal', newCost: 0,
      termLinked: true
    },
    jeonse: {
      preset: 'jeonse', balance: 100000000, oldRate: 4.8, oldMonths: 24, oldUnit: 'month',
      oldMethod: 'bullet', feeRate: 0.5,
      newRate: 3.8, newMonths: 24, newUnit: 'month', newMethod: 'bullet', newCost: 100000,
      termLinked: true
    },
    mortgage: {
      preset: 'mortgage', balance: 200000000, oldRate: 5.2, oldMonths: 240, oldUnit: 'month',
      oldMethod: 'equal', feeRate: 1.0,
      newRate: 4.1, newMonths: 240, newUnit: 'month', newMethod: 'equal', newCost: 1000000,
      termLinked: true
    }
  };

  var DEFAULTS = {};
  Object.keys(PRESETS.credit).forEach(function (k) { DEFAULTS[k] = PRESETS.credit[k]; });

  var state = {};
  Object.keys(DEFAULTS).forEach(function (k) { state[k] = DEFAULTS[k]; });

  /* ---------------- 계산 ---------------- */

  function calcSchedule(P, rate, n, method) {
    P = Math.max(0, P);
    rate = Math.max(0, rate);
    n = clamp(Math.round(n), TERM_MIN, TERM_MAX);
    var r = rate / 100 / 12;
    var rows = [];
    var bal = P;
    var pmt = 0;

    if (method === 'equal' && P > 0) {
      if (r === 0) pmt = P / n;
      else {
        var f = Math.pow(1 + r, n);
        pmt = P * r * f / (f - 1);
      }
    }
    var basePrincipal = P / n;

    for (var m = 1; m <= n; m++) {
      var interest = Math.round(bal * r);
      var principal = 0;
      if (m === n) {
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
        balance: bal
      });
    }

    var totalInterest = 0, totalRepay = 0, totalPrincipal = 0;
    for (var i = 0; i < rows.length; i++) {
      totalInterest += rows[i].interest;
      totalRepay += rows[i].payment;
      totalPrincipal += rows[i].principal;
    }

    return {
      method: method, n: n, r: r, rows: rows,
      totalInterest: totalInterest, totalRepay: totalRepay, totalPrincipal: totalPrincipal,
      first: rows[0].payment, firstInterest: rows[0].interest,
      last: rows[n - 1].payment, avg: totalRepay / n
    };
  }

  function compute() {
    var P = Math.max(0, state.balance);
    var oldS = calcSchedule(P, state.oldRate, state.oldMonths, state.oldMethod);
    var newS = calcSchedule(P, state.newRate, state.newMonths, state.newMethod);

    var fee = Math.round(P * Math.max(0, state.feeRate) / 100);
    var cost = Math.round(Math.max(0, state.newCost));
    var switchCost = fee + cost;

    var diffInterest = oldS.totalInterest - newS.totalInterest;
    var net = diffInterest - switchCost;

    var thresh = Math.max(EVEN_FLOOR, oldS.totalInterest * 0.01);
    var verdict;
    if (net >= thresh) verdict = 'gain';
    else if (net <= -thresh) verdict = 'stay';
    else verdict = 'even';

    /* 손익분기: 매달 납부액 차이(기존 − 새)를 누적해 갈아타기 비용을 처음 넘는 회차.
       비용이 없고 손해도 아니면 0개월, 순절약액이 0 이하이면 끝까지 가도 비용을 못 건지므로 미회수로 둔다. */
    var breakeven = null;
    if (switchCost <= 0 && net >= 0) {
      breakeven = { months: 0, zero: true };
    } else if (net > 0) {
      var N = Math.max(oldS.n, newS.n);
      var cum = 0;
      for (var i = 0; i < N; i++) {
        var op = i < oldS.n ? oldS.rows[i].payment : 0;
        var np = i < newS.n ? newS.rows[i].payment : 0;
        cum += op - np;
        if (cum >= switchCost) { breakeven = { months: i + 1, zero: false }; break; }
      }
    }

    var firstDiff = oldS.first - newS.first;
    var avgDiff = oldS.avg - newS.avg;

    return {
      P: P, oldS: oldS, newS: newS, fee: fee, cost: cost, switchCost: switchCost,
      diffInterest: diffInterest, net: net, thresh: thresh, verdict: verdict,
      breakeven: breakeven, firstDiff: firstDiff, avgDiff: avgDiff
    };
  }

  function breakevenText(c) {
    if (c.breakeven) {
      if (c.breakeven.months === 0) {
        return { val: '0개월', sub: c.net > 0 ? '갈아타기 비용 없음 · 바로 이득' : '갈아타기 비용 없음' };
      }
      var m = c.breakeven.months;
      var sub = m >= 12 ? ('약 ' + numStr(m / 12, 1) + '년 · 비용 본전 회수') : '비용 본전 회수 시점';
      return { val: m + '개월', sub: sub };
    }
    return { val: '미회수', sub: '갈아타기 비용을 못 건져요' };
  }

  /* ---------------- 렌더 ---------------- */

  function render() {
    var c = compute();
    var oldS = c.oldS, newS = c.newS;
    var P = c.P, net = c.net;

    /* 결과 카드 */
    var verdictLabel, badgeCls, eyebrow, moneyCls, bigNum;
    if (c.verdict === 'gain') {
      verdictLabel = '갈아타는 게 이득'; badgeCls = 'lv-safe';
      eyebrow = '갈아타면 절약하는 돈'; moneyCls = 'refund'; bigNum = net;
    } else if (c.verdict === 'stay') {
      verdictLabel = '유지가 나아요'; badgeCls = 'lv-danger';
      eyebrow = '갈아타면 더 내는 돈'; moneyCls = 'due'; bigNum = -net;
    } else {
      verdictLabel = '비슷해요'; badgeCls = 'lv-caution';
      eyebrow = '차이 (사실상 비슷)'; moneyCls = 'even'; bigNum = Math.abs(net);
    }
    setText('result-eyebrow', eyebrow);
    var badge = $('verdict-badge');
    if (badge) { badge.textContent = verdictLabel; badge.className = 'v-badge ' + badgeCls; }
    var mv = $('net-save');
    if (mv) { mv.textContent = numStr(Math.round(bigNum), 0); mv.className = 'money-val ' + moneyCls; }

    setHTML('net-formula',
      '기존 남은 이자 <b>' + won(oldS.totalInterest) + '</b> − 새 이자 <b>' + won(newS.totalInterest)
      + '</b> − 갈아타기 비용 <b>' + won(c.switchCost) + '</b>');

    setText('stat-cost', won(c.switchCost));
    setText('stat-cost-sub', '수수료 ' + won(c.fee) + ' + 부대비용 ' + won(c.cost));

    var be = breakevenText(c);
    setText('stat-breakeven', be.val);
    setText('stat-breakeven-sub', be.sub);

    setText('stat-firstdiff', won(Math.abs(c.firstDiff)));
    setText('stat-firstdiff-sub', c.firstDiff > 0 ? '첫 달 · 새 대출이 덜 내요' : (c.firstDiff < 0 ? '첫 달 · 새 대출이 더 내요' : '첫 달 · 차이 없음'));

    setText('stat-avgdiff', won(Math.abs(c.avgDiff)));
    setText('stat-avgdiff-sub', c.avgDiff > 0 ? '월 평균 · 새 대출이 덜 내요' : (c.avgDiff < 0 ? '월 평균 · 새 대출이 더 내요' : '월 평균 · 차이 없음'));

    var vHtml;
    if (c.verdict === 'gain') {
      vHtml = '갈아타면 <b>' + won(net) + '</b> 아껴요'
        + '<span class="vd-sub">중도상환수수료·부대비용을 빼고도 이만큼 남아요 · 2026년 12월 일반 기준이에요.</span>';
    } else if (c.verdict === 'stay') {
      vHtml = '지금은 유지하는 게 나아요'
        + '<span class="vd-sub">갈아타면 수수료·부대비용까지 해서 오히려 ' + won(-net) + ' 더 들어요.</span>';
    } else {
      vHtml = '갈아타도 차이가 크지 않아요'
        + '<span class="vd-sub">순절약액이 ' + won(Math.abs(net)) + '으로 기준(' + won(c.thresh) + ') 안이에요.'
        + (net < 0 ? ' 갈아타면 오히려 ' + won(-net) + ' 더 들어요.' : '') + '</span>';
    }
    setHTML('verdict', vHtml);

    /* 비교 바 */
    var oldTotal = oldS.totalInterest;
    var newTotal = newS.totalInterest + c.switchCost;
    var maxTotal = Math.max(oldTotal, newTotal, 1);
    var elOldInt = $('rf-old-int');
    if (elOldInt) elOldInt.style.width = (oldTotal / maxTotal * 100).toFixed(2) + '%';
    var elNewInt = $('rf-new-int');
    if (elNewInt) elNewInt.style.width = (newS.totalInterest / maxTotal * 100).toFixed(2) + '%';
    var elNewCost = $('rf-new-cost');
    if (elNewCost) elNewCost.style.width = (c.switchCost / maxTotal * 100).toFixed(2) + '%';

    setText('rf-old-val', '총 ' + won(oldTotal));
    setText('rf-old-sub', '남은 이자 ' + won(oldS.totalInterest) + ' · 수수료·부대비용 0원');
    setText('rf-new-val', '총 ' + won(newTotal));
    setText('rf-new-sub', '이자 ' + won(newS.totalInterest) + ' + 수수료·부대비용 ' + won(c.switchCost));
    setText('rf-leg-int', won(oldS.totalInterest) + ' → ' + won(newS.totalInterest));
    setText('rf-leg-cost', won(c.switchCost));
    if (c.diffInterest >= 0) {
      setText('bar-note', '두 막대는 앞으로 더 내는 금액(이자 + 수수료·부대비용)을 같은 기준으로 그렸어요. '
        + '이자 차이 ' + won(c.diffInterest) + '에서 비용 ' + won(c.switchCost) + '을 빼면 '
        + (net >= 0 ? '순절약액 ' + won(net) + '이 남아요.' : '오히려 ' + won(-net) + ' 더 들어요.'));
    } else {
      setText('bar-note', '두 막대는 앞으로 더 내는 금액(이자 + 수수료·부대비용)을 같은 기준으로 그렸어요. '
        + '새 이자가 기존보다 ' + won(-c.diffInterest) + ' 더 비싸고, 여기에 비용 ' + won(c.switchCost) + '까지 더하면 오히려 '
        + won(-net) + ' 더 들어요.');
    }

    /* 팁 */
    renderTips(c);

    /* 상세 내역 */
    renderBreakdown(c);

    /* 비교표 */
    renderTable(c);

    /* 하단 고정바 */
    setText('sb-label', c.verdict === 'gain' ? '순절약액 · 갈아타는 게 이득'
      : (c.verdict === 'stay' ? '더 내는 돈 · 유지가 나아요' : '차이 · 비슷해요'));
    setText('sb-val', numStr(Math.round(bigNum), 0));
    setText('sb-level', '손익분기 ' + be.val + ' · 비용 ' + won(c.switchCost));
  }

  function renderTips(c) {
    var P = c.P, oldS = c.oldS, newS = c.newS;
    var net = c.net, switchCost = c.switchCost;
    var items = [];

    /* 1. 금리 0.5%p 추가 인하 */
    if (state.newRate >= 0.5) {
      var altRate = Math.max(0, state.newRate - 0.5);
      var altS = calcSchedule(P, altRate, state.newMonths, state.newMethod);
      var altNet = oldS.totalInterest - altS.totalInterest - switchCost;
      var gain = altNet - net;
      items.push({
        cls: 'good',
        title: '금리 0.5%p 더 낮추면',
        body: '새 금리를 ' + numStr(state.newRate, 2) + '% → ' + numStr(altRate, 2)
          + '%로 0.5%p만 낮춰도 순절약액이 <em>+' + won(gain) + '</em> 늘어나 <em>'
          + (altNet < 0 ? '−' : '') + won(Math.abs(altNet)) + '</em>이 돼요. 우대금리 조건(급여이체·카드·자동이체)을 챙겨 보세요.'
      });
    } else {
      items.push({
        cls: 'good',
        title: '새 금리가 이미 낮아요',
        body: '새 금리 ' + numStr(state.newRate, 2) + '%는 0.5%p를 더 깎기 어려운 수준이에요. 우대금리·수수료 면제를 확인해 보세요.'
      });
    }

    /* 2. 수수료 면제 시점 */
    if (c.fee > 0) {
      var netNoFee = net + c.fee;
      items.push({
        cls: c.verdict === 'stay' ? 'warn' : '',
        title: '중도상환수수료 ' + won(c.fee),
        body: '대출 후 3년이 지나면 수수료를 면제하는 상품이 많아요. 면제 시점 이후에 갈아타면 수수료 0원으로 계산돼 순절약액이 <em>'
          + (netNoFee < 0 ? '−' : '') + won(Math.abs(netNoFee)) + '</em>이 돼요. ‘0% · 3년 경과 면제’ 칩으로 바꿔 확인해 보세요.'
      });
    } else {
      items.push({
        cls: 'good',
        title: '수수료 0원으로 계산됐어요',
        body: '3년 경과 면제 등으로 수수료가 없다면 갈아타기 비용은 부대비용 ' + won(c.cost)
          + '뿐이에요. 실제 면제 여부는 약정서·은행 앱에서 확인하세요.'
      });
    }

    /* 3. 기간 변화 */
    if (state.newMonths > state.oldMonths) {
      var sameTerm = calcSchedule(P, state.newRate, state.oldMonths, state.newMethod);
      var extraInt = newS.totalInterest - sameTerm.totalInterest;
      items.push({
        cls: 'warn',
        title: '기간을 ' + (state.newMonths - state.oldMonths) + '개월 늘렸어요',
        body: '남은 기간과 같게(' + state.oldMonths + '개월) 하면 새 이자가 <em>' + won(sameTerm.totalInterest)
          + '</em>으로 ' + won(extraInt) + ' 줄어요. 월 평균 납부액은 ' + won(sameTerm.avg) + '으로 늘지만 총 이자가 그만큼 적어요.'
      });
    } else if (state.newMonths < state.oldMonths) {
      var sameTerm2 = calcSchedule(P, state.newRate, state.oldMonths, state.newMethod);
      var moreInt = sameTerm2.totalInterest - newS.totalInterest;
      items.push({
        cls: '',
        title: '기간을 ' + (state.oldMonths - state.newMonths) + '개월 줄였어요',
        body: '같은 금리로 ' + state.oldMonths + '개월에 맞추면 새 이자가 ' + won(moreInt)
          + ' 더 들지만 월 평균 납부액은 ' + won(sameTerm2.avg) + '으로 가벼워져요. 기간을 줄이면 총 이자 부담이 줄어요.'
      });
    } else {
      var extN = Math.min(TERM_MAX, state.newMonths + 12);
      if (extN > state.newMonths) {
        var extS = calcSchedule(P, state.newRate, extN, state.newMethod);
        var extInt = extS.totalInterest - newS.totalInterest;
        items.push({
          cls: '',
          title: '기간을 12개월 늘리면',
          body: '새 기간을 ' + extN + '개월로 늘리면 월 평균 납부액이 ' + won(newS.avg) + ' → ' + won(extS.avg)
            + '으로 ' + won(newS.avg - extS.avg) + ' 줄지만, 총 이자는 <em>+' + won(extInt) + '</em> 늘어요.'
        });
      }
    }

    /* 4. 상환 방식 */
    if (state.newMethod !== 'principal') {
      var prS = calcSchedule(P, state.newRate, state.newMonths, 'principal');
      var dInt = newS.totalInterest - prS.totalInterest;
      if (dInt > 0 && prS.n > 1) {
        var netPr = net + dInt;
        items.push({
          cls: 'good',
          title: '새 대출을 원금균등으로 하면',
          body: '같은 금리·기간에서 원금균등으로 바꾸면 새 이자가 <em>' + won(dInt)
            + '</em> 줄어 순절약액이 ' + (netPr < 0 ? '−' : '') + won(Math.abs(netPr))
            + '이 돼요. 대신 첫 달 납부액이 ' + won(newS.first) + ' → ' + won(prS.first) + '으로 '
            + won(prS.first - newS.first) + ' 늘어요.'
        });
      } else {
        items.push({
          cls: '',
          title: '새 대출 상환 방식',
          body: '지금 고른 방식이 이자 기준으로 이미 유리해요. 금리·기간을 바꿔 가며 다시 비교해 보세요.'
        });
      }
    } else {
      var eqS = calcSchedule(P, state.newRate, state.newMonths, 'equal');
      var prFirstDiff = newS.first - eqS.first;
      items.push({
        cls: '',
        title: '원금균등의 특징',
        body: '원금균등은 이자가 가장 적은 대신 첫 달 납부액이 ' + won(newS.first) + '으로 원리금균등('
          + won(eqS.first) + ')보다 ' + won(prFirstDiff) + ' 많아요. 매달 납부액이 줄어드는 게 부담이면 원리금균등으로 바꿔 보세요.'
      });
    }

    /* 5. 판정·손익분기 */
    if (c.verdict === 'gain') {
      var be5 = c.breakeven;
      items.push({
        cls: 'good',
        title: be5 && be5.months === 0 ? '갈아타기 비용이 없어요' : '손익분기 ' + (be5 ? be5.months + '개월' : '-'),
        body: be5 && be5.months === 0
          ? '수수료·부대비용이 없어 첫 달부터 이득이에요. 다만 실제 상환일·서류 비용은 한 번 더 확인하세요.'
          : '매달 줄어드는 납부액을 모으면 ' + (be5 ? be5.months + '개월' : '-')
            + '째에 수수료·부대비용을 회수해요. 그 전에 또 갈아타면 비용만 나가니 주의하세요.'
      });
    } else if (c.verdict === 'stay') {
      items.push({
        cls: 'warn',
        title: '지금은 유지가 나아요',
        body: '새 이자 ' + won(newS.totalInterest) + ' + 갈아타기 비용 ' + won(switchCost) + '이 기존 남은 이자 '
          + won(oldS.totalInterest) + '보다 <em>' + won(-net) + '</em> 많아요. 새 금리를 더 낮추거나 수수료가 면제될 때 다시 계산해 보세요.'
      });
    } else {
      items.push({
        cls: '',
        title: '차이가 비슷해요',
        body: '순절약액이 ' + won(Math.abs(net)) + '으로 기준(' + won(c.thresh)
          + ') 안이에요. 서류·심사 기간과 신용점수 조회 부담을 생각하면 굳이 갈아타지 않아도 괜찮아요.'
      });
    }

    var html = items.map(function (it) {
      return '<li' + (it.cls ? ' class="' + it.cls + '"' : '') + '>'
        + '<b>' + esc(it.title) + '</b>' + it.body + '</li>';
    }).join('');
    setHTML('boost-list', html);
  }

  function renderBreakdown(c) {
    var P = c.P, o = c.oldS, n = c.newS;
    var rows = [];

    rows.push({
      name: '기존 대출 · 남은 이자',
      desc: won(P) + ' · 연 ' + numStr(state.oldRate, 2) + '% · ' + o.n + '개월 · ' + METHODS[state.oldMethod].name,
      val: won(o.totalInterest)
    });
    rows.push({
      name: '새 대출 · 이자',
      desc: '연 ' + numStr(state.newRate, 2) + '% · ' + n.n + '개월 · ' + METHODS[state.newMethod].name,
      val: won(n.totalInterest)
    });
    rows.push({
      name: '이자 차이',
      desc: '기존 남은 이자 − 새 대출 이자',
      val: (c.diffInterest < 0 ? '−' : '') + won(Math.abs(c.diffInterest)),
      cls: c.diffInterest >= 0 ? 'minus' : 'plus'
    });
    rows.push({
      name: '중도상환수수료',
      desc: state.feeRate > 0 ? '잔여 원금 × ' + numStr(state.feeRate, 2) + '%' : '3년 경과 면제 등 0%',
      val: won(c.fee)
    });
    rows.push({
      name: '부대비용',
      desc: '인지세·설정비·보증료 등 합계',
      val: won(c.cost)
    });
    rows.push({
      name: '총 갈아타기 비용',
      desc: '중도상환수수료 + 부대비용',
      val: won(c.switchCost)
    });
    var be = breakevenText(c);
    rows.push({
      name: '손익분기',
      desc: '월 납부액 차이를 누적해 비용을 회수하는 시점',
      val: be.val
    });
    rows.push({
      name: '월 납부액 차이 (월 평균)',
      desc: '기존 ' + won(o.avg) + ' → 갈아타기 ' + won(n.avg),
      val: c.avgDiff > 0 ? '월 ' + won(c.avgDiff) + ' 덜 냄' : (c.avgDiff < 0 ? '월 ' + won(-c.avgDiff) + ' 더 냄' : '차이 없음')
    });
    rows.push({
      name: '순절약액',
      desc: '이자 차이 − 갈아타기 비용',
      val: (c.net < 0 ? '−' : '') + won(Math.abs(c.net)),
      total: true
    });

    var html = rows.map(function (row) {
      return '<li' + (row.total ? ' class="total"' : '') + '>'
        + '<span class="kv-name">' + esc(row.name)
        + (row.desc ? ' <span class="kv-desc">' + esc(row.desc) + '</span>' : '') + '</span>'
        + '<span class="kv-val' + (row.cls ? ' ' + row.cls : '') + '">' + esc(row.val) + '</span>'
        + '</li>';
    }).join('');
    setHTML('breakdown', html);

    setText('breakdown-note',
      '회차별 이자·원금은 원 단위로 반올림하고 마지막 회차에서 잔여 원금을 정확히 0으로 맞춰요. '
      + '그래서 실제 약정서 금액과 1~3원 정도 차이 날 수 있어요.');
  }

  function renderTable(c) {
    var o = c.oldS, n = c.newS;
    var oldOut = o.totalInterest;
    var newOut = n.totalInterest + c.switchCost;
    var oldBest = oldOut < newOut;
    var newBest = newOut < oldOut;

    var rows = [
      { l: '연 이자율', a: '연 ' + numStr(state.oldRate, 2) + '%', b: '연 ' + numStr(state.newRate, 2) + '%' },
      { l: '기간', a: o.n + '개월', b: n.n + '개월' },
      { l: '상환 방식', a: METHODS[state.oldMethod].name, b: METHODS[state.newMethod].name },
      { l: '남은 이자', a: won(o.totalInterest), b: won(n.totalInterest) },
      { l: '중도상환수수료', a: '—', b: won(c.fee) },
      { l: '부대비용', a: '—', b: won(c.cost) },
      { l: '수수료·부대비용 합계', a: '0원', b: won(c.switchCost) },
      {
        l: '총 지출 (이자 + 비용)', a: won(oldOut), b: won(newOut),
        aCls: oldBest ? 'best' : '', bCls: newBest ? 'best' : ''
      },
      { l: '첫 달 납부액', a: won(o.first), b: won(n.first) },
      { l: '월 평균 납부액', a: won(o.avg), b: won(n.avg) },
      { l: '마지막 달 납부액', a: won(o.last), b: won(n.last) }
    ];

    var html = rows.map(function (r) {
      return '<tr><td>' + esc(r.l) + '</td>'
        + '<td' + (r.aCls ? ' class="' + r.aCls + '"' : '') + '>' + esc(r.a) + '</td>'
        + '<td' + (r.bCls ? ' class="' + r.bCls + '"' : '') + '>' + esc(r.b) + '</td></tr>';
    }).join('');
    setHTML('rf-tbody', html);

    setText('rf-note', '새 대출은 잔여 원금 ' + won(c.P) + ' 전액을 갈아탄다고 가정했어요(추가 대출 없음). '
      + '총 지출은 앞으로 낼 이자에 수수료·부대비용을 더한 금액이라 원금은 빼고 비교했어요.');
  }

  /* ---------------- 복사 ---------------- */

  function copyText() {
    var c = compute();
    var o = c.oldS, n = c.newS;
    var label = c.verdict === 'gain' ? '갈아타는 게 이득' : (c.verdict === 'stay' ? '유지가 나아요' : '비슷해요');
    var be = breakevenText(c);
    var L = [];
    L.push('[대출 갈아타기 계산기 · 2026년 12월 기준]');
    L.push('판정: ' + label);
    L.push('· 순절약액 ' + (c.net < 0 ? '−' : '') + won(Math.abs(c.net)) + ' (기존 남은 이자 − 새 이자 − 수수료·부대비용)');
    L.push('· 기존 대출: ' + won(c.P) + ' · 연 ' + numStr(state.oldRate, 2) + '% · ' + o.n + '개월 · '
      + METHODS[state.oldMethod].name + ' → 남은 이자 ' + won(o.totalInterest));
    L.push('· 새 대출: 연 ' + numStr(state.newRate, 2) + '% · ' + n.n + '개월 · '
      + METHODS[state.newMethod].name + ' → 이자 ' + won(n.totalInterest));
    L.push('· 중도상환수수료 ' + won(c.fee) + ' · 부대비용 ' + won(c.cost) + ' → 갈아타기 비용 ' + won(c.switchCost));
    L.push('· 월 납부액 차이: 첫 달 '
      + (c.firstDiff === 0 ? '차이 없음' : won(Math.abs(c.firstDiff)) + (c.firstDiff > 0 ? ' 덜 냄' : ' 더 냄'))
      + ' · 월 평균 '
      + (c.avgDiff === 0 ? '차이 없음' : won(Math.abs(c.avgDiff)) + (c.avgDiff > 0 ? ' 덜 냄' : ' 더 냄')));
    L.push('· 손익분기: ' + be.val + (be.val === '미회수' ? ' (갈아타기 비용을 못 건짐)' : ''));
    L.push('');
    L.push('starha2015-svg.github.io/loan-refinance.html');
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

      if (d.oldMethod === 'equal' || d.oldMethod === 'principal' || d.oldMethod === 'bullet') state.oldMethod = d.oldMethod;
      if (d.newMethod === 'equal' || d.newMethod === 'principal' || d.newMethod === 'bullet') state.newMethod = d.newMethod;
      if (d.oldUnit === 'month' || d.oldUnit === 'year') state.oldUnit = d.oldUnit;
      if (d.newUnit === 'month' || d.newUnit === 'year') state.newUnit = d.newUnit;
      if (d.preset === 'credit' || d.preset === 'jeonse' || d.preset === 'mortgage' || d.preset === null) state.preset = d.preset;
      else state.preset = null;
      if (d.termLinked !== undefined) state.termLinked = !!d.termLinked;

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

      intKey('balance', 0, BALANCE_CAP);
      intKey('oldMonths', TERM_MIN, TERM_MAX);
      intKey('newMonths', TERM_MIN, TERM_MAX);
      intKey('newCost', 0, COST_CAP);
      numKey('oldRate', 0, RATE_CAP, 2);
      numKey('newRate', 0, RATE_CAP, 2);
      numKey('feeRate', 0, FEE_CAP, 2);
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

  function syncVisibility() {
    var om = clamp(Math.round(state.oldMonths), TERM_MIN, TERM_MAX);
    var nm = clamp(Math.round(state.newMonths), TERM_MIN, TERM_MAX);

    var ou = $('old-term-unit');
    if (ou) ou.textContent = state.oldUnit === 'year' ? '년' : '개월';
    var nu = $('new-term-unit');
    if (nu) nu.textContent = state.newUnit === 'year' ? '년' : '개월';

    setText('old-term-hint', om + '개월' + (om % 12 === 0 ? ' (' + (om / 12) + '년)' : ' (' + numStr(om / 12, 1) + '년)')
      + ' · 총 ' + om + '회 납부');

    var rel;
    if (nm > om) rel = '남은 기간보다 ' + (nm - om) + '개월 길어요';
    else if (nm < om) rel = '남은 기간보다 ' + (om - nm) + '개월 짧아요';
    else rel = '남은 기간과 같아요';
    setText('new-term-hint', nm + '개월' + (nm % 12 === 0 ? ' (' + (nm / 12) + '년)' : ' (' + numStr(nm / 12, 1) + '년)')
      + ' · ' + rel);

    var linkBtn = $('sync-term');
    if (linkBtn) {
      linkBtn.hidden = (state.termLinked && nm === om);
      linkBtn.textContent = '남은 기간(' + om + '개월)과 같게';
    }

    setText('fee-hint', state.feeRate > 0
      ? '대출 후 3년이 지나면 수수료를 면제하는 상품이 많아요. 이미 3년이 지났다면 ‘0% · 3년 경과 면제’ 칩을 눌러 주세요.'
      : '수수료 0원 — 대출 후 3년 경과 면제(또는 면제 상품)로 계산했어요.');
  }

  function syncFields() {
    syncVisibility();

    setNum('c-balance', state.balance, 0);
    setNum('c-oldrate', state.oldRate, 2);
    if (state.oldUnit === 'year') setNum('c-oldterm', state.oldMonths / 12, 2);
    else setNum('c-oldterm', state.oldMonths, 0);
    setNum('c-fee', state.feeRate, 2);
    setNum('c-newrate', state.newRate, 2);
    if (state.newUnit === 'year') setNum('c-newterm', state.newMonths / 12, 2);
    else setNum('c-newterm', state.newMonths, 0);
    setNum('c-cost', state.newCost, 0);
  }

  function syncChipStates() {
    all('[data-oldmethod]').forEach(function (r) { r.checked = (r.value === state.oldMethod); });
    all('[data-newmethod]').forEach(function (r) { r.checked = (r.value === state.newMethod); });
    all('[data-oldunit]').forEach(function (b) {
      b.classList.toggle('is-on', b.getAttribute('data-oldunit') === state.oldUnit);
    });
    all('[data-newunit]').forEach(function (b) {
      b.classList.toggle('is-on', b.getAttribute('data-newunit') === state.newUnit);
    });
    all('[data-preset]').forEach(function (b) {
      b.classList.toggle('is-on', state.preset !== null && b.getAttribute('data-preset') === state.preset);
    });

    toggleChips('data-balance', state.balance);
    toggleChips('data-oldrate', state.oldRate);
    toggleChips('data-oldterm', state.oldMonths);
    toggleChips('data-fee', state.feeRate);
    toggleChips('data-newrate', state.newRate);
    toggleChips('data-newterm', state.newMonths);
    toggleChips('data-cost', state.newCost);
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
    ['c-balance', 'balance', 0, BALANCE_CAP, 0],
    ['c-oldrate', 'oldRate', 0, RATE_CAP, 2],
    ['c-oldterm', 'oldterm', TERM_MIN, TERM_MAX, 0],
    ['c-fee', 'feeRate', 0, FEE_CAP, 2],
    ['c-newrate', 'newRate', 0, RATE_CAP, 2],
    ['c-newterm', 'newterm', TERM_MIN, TERM_MAX, 0],
    ['c-cost', 'newCost', 0, COST_CAP, 0]
  ];

  function bind() {
    NUM_FIELDS.forEach(function (f) {
      var el = $(f[0]);
      if (!el) return;
      var key = f[1], dec = f[4];

      on(el, 'input', function () {
        if (key === 'oldterm') {
          var v1 = parseNum(el.value);
          state.oldMonths = clamp(Math.round(state.oldUnit === 'year' ? v1 * 12 : v1), TERM_MIN, TERM_MAX);
          if (state.termLinked) state.newMonths = state.oldMonths;
        } else if (key === 'newterm') {
          var v2 = parseNum(el.value);
          state.newMonths = clamp(Math.round(state.newUnit === 'year' ? v2 * 12 : v2), TERM_MIN, TERM_MAX);
          state.termLinked = (state.newMonths === state.oldMonths);
        } else if (dec) {
          var p = Math.pow(10, dec);
          state[key] = Math.round(clamp(parseNum(el.value), f[2], f[3]) * p) / p;
        } else {
          state[key] = Math.round(clamp(parseNum(el.value), f[2], f[3]));
        }
        clearPreset();
        if (key === 'oldterm' && state.termLinked) syncFields();
        else syncVisibility();
        syncChipStates();
        commit();
      });

      on(el, 'blur', function () {
        if (key === 'oldterm' || key === 'newterm') {
          syncFields();
          syncChipStates();
        } else {
          el.value = numStr(state[key], dec);
        }
        commit();
      });
      on(el, 'focus', function () { el.select(); });
    });

    /* 기존·새 상환 방식 라디오 */
    all('[data-oldmethod]').forEach(function (r) {
      on(r, 'change', function () {
        if (!this.checked) return;
        if (this.value === state.oldMethod) return;
        state.oldMethod = this.value;
        clearPreset();
        syncChipStates();
        commit();
      });
    });
    all('[data-newmethod]').forEach(function (r) {
      on(r, 'change', function () {
        if (!this.checked) return;
        if (this.value === state.newMethod) return;
        state.newMethod = this.value;
        clearPreset();
        syncChipStates();
        commit();
      });
    });

    /* 기간 단위 (개월/년) — 표시만 바꾸고 기간은 그대로 */
    all('[data-oldunit]').forEach(function (b) {
      on(b, 'click', function () {
        var to = b.getAttribute('data-oldunit');
        if (to === state.oldUnit) return;
        state.oldUnit = to;
        syncFields();
        syncChipStates();
        commit();
      });
    });
    all('[data-newunit]').forEach(function (b) {
      on(b, 'click', function () {
        var to = b.getAttribute('data-newunit');
        if (to === state.newUnit) return;
        state.newUnit = to;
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
          if (key === 'oldMonths' && state.termLinked) state.newMonths = state.oldMonths;
          if (key === 'newMonths') state.termLinked = (state.newMonths === state.oldMonths);
          clearPreset();
          syncInputs();
          commit();
        });
      });
    }

    bindChip('data-balance', 'balance');
    bindChip('data-oldrate', 'oldRate');
    bindChip('data-oldterm', 'oldMonths');
    bindChip('data-fee', 'feeRate');
    bindChip('data-newrate', 'newRate');
    bindChip('data-newterm', 'newMonths');
    bindChip('data-cost', 'newCost');

    /* 새 기간을 남은 기간과 같게 */
    var linkBtn = $('sync-term');
    if (linkBtn) {
      on(linkBtn, 'click', function () {
        state.termLinked = true;
        state.newMonths = state.oldMonths;
        clearPreset();
        syncInputs();
        commit();
        toast('새 기간을 남은 기간과 같게 맞췄어요');
      });
    }

    /* 프리셋 */
    all('[data-preset]').forEach(function (b) {
      on(b, 'click', function () {
        var p = PRESETS[b.getAttribute('data-preset')];
        if (!p) return;
        Object.keys(p).forEach(function (k) { state[k] = p[k]; });
        state.preset = b.getAttribute('data-preset');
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
