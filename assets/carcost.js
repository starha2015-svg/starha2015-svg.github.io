/* =========================================================
   자동차 유지비 계산기 — carcost.js
   기준: 「지방세법」 제127조(세율)·제128조(납기와 연납)·제151조(지방교육세)
        · 같은 법 시행령 제125조 제6항(연납 공제 이자율 연 5%) — 2026년 현행
        · 유가: 오피넷 2026-12-17 전국 평균 (휘발유 1,821.9 · 경유 1,813.8 · LPG 1,178원/L)
        · 전기 충전: 공공충전요금 2026년 8월 개편(완속 295.0 ~ 초급속 393.1원/kWh)
   외부 라이브러리 없음. 모든 계산은 입력 즉시 브라우저에서 수행.
   ========================================================= */
(function () {
  'use strict';

  var STORE_KEY = 'carcost.v1';
  var TAX_YEAR = 2026;
  var KM_CAP = 200000;
  var MONEY_CAP = 50000000;

  /* ---------------- helpers ---------------- */

  function $(id) { return document.getElementById(id); }
  function on(el, ev, fn) { if (el) el.addEventListener(ev, fn); }
  function all(sel) { return Array.prototype.slice.call(document.querySelectorAll(sel)); }
  function setText(id, t) { var el = $(id); if (el) el.textContent = t; }
  function setHTML(id, h) { var el = $(id); if (el) el.innerHTML = h; }
  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }
  function floor10(v) { return Math.floor(v / 10 + 1e-9) * 10; }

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
    var d = (dec == null) ? 0 : dec;
    var neg = v < 0;
    var s = Math.abs(v).toFixed(d);
    if (d > 0) s = s.replace(/0+$/, '').replace(/\.$/, '');
    var parts = s.split('.');
    parts[0] = Number(parts[0] || 0).toLocaleString('ko-KR');
    return (neg ? '−' : '') + parts.join('.');
  }

  function won(v) { return numStr(Math.round(v), 0) + '원'; }
  function manwon(v) { return numStr(Math.round(v / 10000), 0) + '만 원'; }
  function kmStr(v) { return numStr(v, 0) + 'km'; }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  /* ---------------- 연료·세금 정의 ---------------- */

  var FUEL_LABEL = {
    gasoline: '휘발유',
    diesel: '경유',
    lpg: 'LPG',
    hybrid: '하이브리드',
    ev: '전기·수소'
  };

  var PAY_LABEL = {
    regular: '정기(6·12월)',
    jan: '1월 연납',
    mar: '3월 연납',
    jun: '6월 연납',
    sep: '9월 연납'
  };

  /* 연납 공제율 — 연세액 대비 실질 비율 */
  var PAY_RATE = {
    regular: 0,
    jan: 334 / 365 * 0.05,
    mar: 275 / 365 * 0.05,
    jun: 0.025,
    sep: 0.0125
  };

  var PAY_NOTE = {
    regular: '6월·12월 반씩',
    jan: '약 4.58% 공제',
    mar: '약 3.77% 공제',
    jun: '약 2.50% 공제',
    sep: '약 1.25% 공제'
  };

  var EV_TAX = 100000;

  /* ---------------- 세금 계산 ---------------- */

  function ccRateOf(cc) {
    if (cc <= 1000) return 80;
    if (cc <= 1600) return 140;
    return 200;
  }

  function ageOf(year) {
    return Math.max(1, TAX_YEAR - year + 1);
  }

  function reductionOf(age) {
    if (age < 3) return 0;
    return Math.min(0.5, 0.05 * (age - 2));
  }

  function taxOf(s, yearOverride) {
    var year = (yearOverride == null) ? s.year : yearOverride;
    var ev = s.ftype === 'ev';
    var age = ageOf(year);
    var red = ev ? 0 : reductionOf(age);
    var rate = ev ? 0 : ccRateOf(s.cc);
    var raw = ev ? EV_TAX : s.cc * rate;
    var base = floor10(raw * (1 - red));
    var edu = floor10(base * 0.3);
    var annual = base + edu;
    var half = floor10(annual / 2);

    var discount = 0;
    var payableBase = base;
    var payableEdu = edu;
    var pay = s.pay;

    if (pay === 'jan' || pay === 'mar') {
      discount = floor10(base * PAY_RATE[pay]);
      payableBase = base - discount;
      payableEdu = floor10(payableBase * 0.3);
    } else if (pay === 'jun' || pay === 'sep') {
      var baseHalf = floor10(base / 2);
      var r = (pay === 'jun') ? 0.05 : (92 / 184 * 0.05);
      discount = floor10(baseHalf * r);
      payableBase = base - discount;
      payableEdu = floor10(payableBase * 0.3);
    }

    return {
      ev: ev, age: age, red: red, rate: rate, raw: raw,
      base: base, edu: edu, annual: annual, half: half,
      discount: discount, payableBase: payableBase, payableEdu: payableEdu,
      payable: payableBase + payableEdu,
      saving: annual - (payableBase + payableEdu)
    };
  }

  /* ---------------- 합계 ---------------- */

  function oilOf(s) {
    var eff = Math.max(0, s.eff);
    var use = eff > 0 ? s.km / eff : 0;
    return { use: use, cost: use * Math.max(0, s.price) };
  }

  function calc(s) {
    var t = taxOf(s);
    var o = oilOf(s);
    var park = Math.max(0, s.parking) * 12;
    var misc = Math.max(0, s.misc) * 12;
    var total = o.cost + Math.max(0, s.ins) + t.payable + Math.max(0, s.repair) + park + misc;
    var loanYear = s.loanOn ? Math.max(0, s.loan) * 12 : 0;
    return {
      t: t, o: o, park: park, misc: misc,
      total: total,
      month: total / 12,
      perKm: s.km > 0 ? total / s.km : 0,
      loanYear: loanYear,
      totalWithLoan: total + loanYear,
      monthWithLoan: (total + loanYear) / 12,
      fuelShare: total > 0 ? o.cost / total : 0
    };
  }

  /* ---------------- state ---------------- */

  var PRESETS = {
    light: { ftype: 'gas', fuel: 'gasoline', cc: 998, year: 2012, km: 10000, eff: 14, price: 1820, ins: 550000, repair: 300000, parking: 0, misc: 20000 },
    junior: { ftype: 'gas', fuel: 'gasoline', cc: 1598, year: 2022, km: 12000, eff: 13, price: 1820, ins: 850000, repair: 400000, parking: 50000, misc: 30000 },
    mid: { ftype: 'gas', fuel: 'gasoline', cc: 1999, year: 2024, km: 15000, eff: 11, price: 1820, ins: 1000000, repair: 500000, parking: 100000, misc: 40000 }
  };

  var DEFAULTS = {
    ftype: 'gas',
    fuel: 'gasoline',
    cc: 1598,
    year: 2022,
    pay: 'regular',
    mileMode: 'year',
    km: 12000,
    eff: 13,
    price: 1820,
    ins: 850000,
    repair: 400000,
    parking: 50000,
    misc: 30000,
    loanOn: false,
    loan: 300000
  };

  var state = {};
  Object.keys(DEFAULTS).forEach(function (k) { state[k] = DEFAULTS[k]; });

  /* ---------------- 렌더 ---------------- */

  function render() {
    var r = calc(state);
    var t = r.t;

    /* 결과 카드 */
    var shownMonth = state.loanOn ? r.monthWithLoan : r.month;
    setText('month-val', numStr(shownMonth, 0));

    var badge = $('pay-badge');
    if (badge) {
      var on_ = !!state.loanOn;
      badge.textContent = on_ ? '할부 포함' : '할부 제외';
      badge.className = 'v-badge ' + (on_ ? 'lv-caution' : 'lv-safe');
    }

    var exact = '유류비 월 ' + won(r.o.cost / 12)
      + ' · 세금 월 ' + won(t.payable / 12)
      + ' · 보험 월 ' + won(state.ins / 12)
      + ' · 정비·주차 월 ' + won((state.repair + r.park + r.misc) / 12)
      + (state.loanOn ? ' · 할부 월 ' + won(state.loan) : '');
    setText('month-exact', exact);

    setText('pure-lbl', won(r.month));
    setText('loan-lbl', won(r.monthWithLoan));
    setText('tc-pure', won(r.month));
    setText('tc-loan', won(r.monthWithLoan));
    var maxMonth = Math.max(r.month, r.monthWithLoan, 1);
    var bp = $('bar-pure'), bl = $('bar-loan');
    if (bp) bp.style.width = clamp(r.month / maxMonth * 100, 3, 100).toFixed(1) + '%';
    if (bl) bl.style.width = clamp(r.monthWithLoan / maxMonth * 100, 3, 100).toFixed(1) + '%';

    var v = $('verdict');
    if (v) {
      v.innerHTML = '1년에 <b>' + won(r.total) + '</b> · 1km당 <b>' + won(r.perKm) + '</b>'
        + '<span class="vd-sub">한 달 ' + won(r.month) + ' · 자동차세 ' + won(t.payable)
        + ' 포함 · 1년 ' + kmStr(state.km) + ' 주행 기준</span>';
    }

    var pl = $('prepay-line');
    if (pl) {
      if (state.pay === 'regular') {
        var tmp = {}; Object.keys(state).forEach(function (k) { tmp[k] = state[k]; });
        tmp.pay = 'jan';
        var jan = taxOf(tmp);
        pl.innerHTML = '1월에 연납하면 <span class="up">' + won(jan.saving) + '</span> 아껴요.'
          + ' 지금은 6월·12월에 ' + won(t.half) + '씩이에요.';
      } else {
        pl.innerHTML = '연납으로 <span class="up">' + won(t.saving) + '</span> 아꼈어요.'
          + ' 정기 납부였다면 ' + won(t.annual) + '이에요.';
      }
    }

    /* 모바일 하단 바 */
    setText('sb-val', numStr(shownMonth, 0));
    setText('sb-level', '1km당 ' + won(r.perKm));

    renderAgeBox(t);
    renderTaxBox(t);
    renderFuelBox(r);
    renderFixedBox(r);
    renderShares(r);
    renderBoost(r);
    renderBreakdown(r);
  }

  function renderAgeBox(t) {
    var box = $('age-box');
    if (!box) return;
    box.className = 'appl-box';
    if (t.ev) {
      box.innerHTML = '<div class="ab-top"><span class="ab-lbl">차령 ' + t.age + '년 · 경감 없음</span>'
        + '<span class="ab-val">' + won(EV_TAX) + '</span></div>'
        + '<p class="ab-sub">전기·수소차는 배기량이 없어 연 10만 원 정액이에요. 차령 경감이 적용되지 않아 오래 타도 그대로예요.</p>';
      return;
    }
    var redTxt = t.red > 0 ? (Math.round(t.red * 100) + '% 경감') : '경감 없음(3년차부터)';
    box.innerHTML = '<div class="ab-top"><span class="ab-lbl">차령 ' + t.age + '년 · ' + redTxt + '</span>'
      + '<span class="ab-val">' + won(t.base) + '</span></div>'
      + '<p class="ab-sub">' + state.year + '년 등록 → ' + TAX_YEAR + '년 ' + t.age + '년차 · '
      + numStr(state.cc, 0) + 'cc × ' + numStr(t.rate, 0) + '원 = ' + won(t.raw)
      + (t.red > 0 ? ' 에서 ' + Math.round(t.red * 100) + '% 깎아 ' + won(t.base) : '')
      + ' (지방교육세 별도)</p>';
  }

  function renderTaxBox(t) {
    setText('tax-annual', won(t.annual));
    var sub;
    if (state.pay === 'regular') {
      sub = '6월 ' + won(t.half) + ' · 12월 ' + won(t.half) + ' (지방교육세 포함)';
    } else {
      sub = PAY_LABEL[state.pay] + ' 한 번에 ' + won(t.payable) + ' · 공제 ' + won(t.discount)
        + ' (' + PAY_NOTE[state.pay] + ')';
    }
    if (t.annual <= 100000) {
      sub += ' · 연세액이 10만 원 이하라 6월에 한 번에 고지될 수 있어요';
    }
    setText('tax-sub', sub);
  }

  function renderFuelBox(r) {
    setText('fuel-annual', won(r.o.cost));
    var unit = (state.ftype === 'ev') ? 'kWh' : 'L';
    var effUnit = (state.ftype === 'ev') ? 'km/kWh' : 'km/L';
    var sub = kmStr(state.km) + ' ÷ ' + numStr(state.eff, 1) + effUnit + ' = '
      + numStr(r.o.use, 1) + unit + ' × ' + won(state.price)
      + ' · 월 ' + won(r.o.cost / 12);
    setText('fuel-sub', sub);
  }

  function renderFixedBox(r) {
    var fixed = Math.max(0, state.ins) + Math.max(0, state.repair) + r.park + r.misc;
    setText('fixed-annual', won(fixed));
    setText('fixed-sub', '보험 ' + won(state.ins) + ' + 정비 ' + won(state.repair)
      + ' + 주차 ' + won(r.park) + ' + 기타 ' + won(r.misc) + ' (월 ' + won(fixed / 12) + ')');
  }

  function renderShares(r) {
    var total = r.total > 0 ? r.total : 1;
    var parts = [
      { key: 'fuel', v: r.o.cost },
      { key: 'ins', v: Math.max(0, state.ins) },
      { key: 'tax', v: r.t.payable },
      { key: 'etc', v: Math.max(0, state.repair) + r.park + r.misc }
    ];
    parts.forEach(function (p) {
      var pct = p.v / total * 100;
      var el = $('bar-' + p.key);
      if (el) el.style.width = pct.toFixed(1) + '%';
      setText('leg-' + p.key, won(p.v));
      setText('leg-' + p.key + '-pct', Math.round(pct) + '%');
    });
  }

  function renderBreakdown(r) {
    var t = r.t;
    var rows = [];
    var unit = (state.ftype === 'ev') ? 'kWh' : 'L';
    var effUnit = (state.ftype === 'ev') ? 'km/kWh' : 'km/L';

    rows.push({
      name: '유류비',
      desc: kmStr(state.km) + ' ÷ ' + numStr(state.eff, 1) + effUnit + ' = '
        + numStr(r.o.use, 1) + unit + ' × ' + won(state.price),
      val: won(r.o.cost)
    });

    if (t.ev) {
      rows.push({ name: '자동차세', desc: '전기·수소차 정액 (배기량 없음)', val: won(t.base) });
    } else {
      rows.push({
        name: '자동차세',
        desc: numStr(state.cc, 0) + 'cc × ' + numStr(t.rate, 0) + '원'
          + (t.red > 0 ? ' × ' + Math.round((1 - t.red) * 100) + '% (' + Math.round(t.red * 100) + '% 경감)' : ''),
        val: won(t.base)
      });
    }
    rows.push({ name: '지방교육세', desc: '자동차세의 30%', val: won(t.payableEdu) });
    if (t.discount > 0) {
      rows.push({ name: '− 연납 공제', desc: PAY_LABEL[state.pay] + ' ' + PAY_NOTE[state.pay], val: won(t.discount), cls: 'minus' });
    }
    rows.push({ name: '자동차보험료', desc: '1년', val: won(state.ins) });
    rows.push({ name: '정비·소모품', desc: '엔진오일·타이어·와이퍼 등 1년', val: won(state.repair) });
    rows.push({ name: '주차비', desc: '월 ' + won(state.parking) + ' × 12', val: won(r.park) });
    rows.push({ name: '세차·하이패스 등', desc: '월 ' + won(state.misc) + ' × 12', val: won(r.misc) });
    rows.push({ name: '= 1년 유지비', val: won(r.total), total: true });
    rows.push({ name: '월 평균', desc: '1년 유지비 ÷ 12', val: won(r.month) });
    rows.push({ name: '1km당 원가', desc: kmStr(state.km) + ' 기준', val: won(r.perKm) });

    if (state.loanOn) {
      rows.push({ name: '월 할부금', desc: '월 ' + won(state.loan) + ' × 12', val: won(r.loanYear) });
      rows.push({ name: '= 할부 포함 1년', val: won(r.totalWithLoan), total: true });
      rows.push({ name: '할부 포함 월', desc: '1년 ÷ 12', val: won(r.monthWithLoan) });
    }

    var html = rows.map(function (row) {
      return '<li' + (row.total ? ' class="total"' : '') + '>'
        + '<span class="kv-name">' + esc(row.name)
        + (row.desc ? ' <span class="kv-desc">' + esc(row.desc) + '</span>' : '') + '</span>'
        + '<span class="kv-val' + (row.cls === 'minus' ? ' minus' : '') + '">' + esc(row.val) + '</span>'
        + '</li>';
    }).join('');
    setHTML('breakdown', html);

    var note = '유류비는 1년에 ' + numStr(r.o.use, 1) + unit + '를 넣은 셈이에요. '
      + '보험·정비·주차는 넣은 금액 그대로라 실제 할인·할증에 따라 달라질 수 있어요.';
    if (!t.ev && t.red >= 0.5) note += ' 차령 12년 이상이라 자동차세는 50% 경감에서 멈춰요.';
    if (!t.ev && t.red > 0 && t.red < 0.5) note += ' 차령 ' + t.age + '년이라 자동차세가 ' + Math.round(t.red * 100) + '% 깎였어요.';
    setText('breakdown-note', note);
  }

  function renderBoost(r) {
    var t = r.t;
    var items = [];
    var isEV = state.ftype === 'ev';

    /* 1. 연납 */
    if (state.pay === 'regular') {
      var tmp = {}; Object.keys(state).forEach(function (k) { tmp[k] = state[k]; });
      tmp.pay = 'jan';
      var jan = taxOf(tmp);
      items.push({
        cls: 'good',
        title: '1월 연납하면 ' + won(jan.saving) + ' 아껴요',
        body: '연납 공제 이자율 5%에 남은 기간(334/365일)을 곱해 연세액의 약 4.58%를 깎아 줘요. '
          + '지금 자동차세 ' + won(t.annual) + '이면 1월에 ' + won(jan.payable) + '만 내면 돼요. '
          + '3월 3.77%, 6월 2.5%, 9월 1.25%로 갈수록 작아지니 1월이 제일 이득이에요. 위택스에서 1월 16~31일에 신청하면 돼요.'
      });
    } else {
      items.push({
        cls: 'good',
        title: PAY_LABEL[state.pay] + '으로 ' + won(t.saving) + ' 아꼈어요',
        body: '공제 ' + won(t.discount) + '(' + PAY_NOTE[state.pay] + ')에 지방교육세까지 같이 줄어서 '
          + '정기 납부(' + won(t.annual) + ')보다 ' + won(t.saving) + ' 적어요. '
          + '1월 연납이 가장 크고 9월이 가장 작다는 것만 기억하면 돼요.'
      });
    }

    /* 2. 차령 경감 */
    if (isEV) {
      items.push({
        cls: '',
        title: '전기·수소차는 차령 경감이 없어요',
        body: '연 10만 원 정액이라 12년을 타도 그대로예요. 대신 998cc 경차는 12년차에 자동차세가 '
          + won(floor10(998 * 80 * 0.5)) + '까지 내려가요. 오래 탈 차라면 이 차이도 계산에 넣어 보세요.'
      });
    } else if (t.red < 0.5) {
      var next = taxOf(state, state.year - 1);
      items.push({
        cls: '',
        title: '내년엔 자동차세가 ' + won(t.annual - next.annual) + ' 줄어요',
        body: '지금 차령 ' + t.age + '년 · ' + Math.round(t.red * 100) + '% 경감이에요. 내년에 차령 '
          + (t.age + 1) + '년이 되면 ' + Math.round(next.red * 100) + '% 경감이라 연세액이 '
          + won(next.annual) + '이 돼요. 12년차에 50%가 되면 거기서 멈춰요.'
      });
    } else {
      items.push({
        cls: '',
        title: '차령 경감 50%, 여기서 더는 안 줄어요',
        body: '12년 이상은 최대 50%라서 세금이 더 내려가지 않아요. 지금 자동차세 ' + won(t.annual)
          + '은 이 차에서 낼 수 있는 가장 낮은 금액이에요.'
      });
    }

    /* 3. 유류비 */
    var eff = Math.max(1, state.eff);
    var saveEff = state.km * Math.max(0, state.price) * (1 / eff - 1 / (eff + 1));
    var saveKm = 1000 / eff * Math.max(0, state.price);
    items.push({
      cls: r.fuelShare >= 0.45 ? 'warn' : '',
      title: '유류비가 1년 유지비의 ' + Math.round(r.fuelShare * 100) + '%',
      body: '연비를 1km/' + (isEV ? 'kWh' : 'L') + '만 올려도 1년에 ' + won(saveEff) + ' 아껴요. '
        + '주행거리를 1,000km 줄이면 ' + won(saveKm) + '이고요. '
        + '급출발·급가속을 줄이고 타이어 공기압만 제때 맞춰도 5~10%는 차이가 나요.'
    });

    /* 4. 보험 */
    if (state.km <= 15000) {
      items.push({
        cls: '',
        title: '마일리지 특약 대상일 수 있어요',
        body: '1년 ' + kmStr(state.km) + '이면 주행거리 마일리지 특약이 되는 상품이 많아요. '
          + '가입할 때 주행거리를 알려주고 만기 때 실제 거리로 정산하면 보험료 일부를 돌려받아요. '
          + '보험료가 유지비의 ' + Math.round(Math.max(0, state.ins) / Math.max(1, r.total) * 100) + '%라서 몇%만 깎여도 체감이 커요.'
      });
    } else {
      items.push({
        cls: '',
        title: '보험료가 1년 유지비의 ' + Math.round(Math.max(0, state.ins) / Math.max(1, r.total) * 100) + '%',
        body: '주행거리가 길어 마일리지 특약 대상은 아닐 수 있어요. 대신 무사고 할인과 자녀 할인, '
          + '블랙박스·첨단안전장치 할인 같은 특약을 비교하면 같은 보장에 몇만 원 차이가 나요.'
      });
    }

    /* 5. 전기차 비교 */
    if (!isEV) {
      var evUse = state.km / 6;
      var evCost = evUse * 295;
      var diff = r.o.cost - evCost;
      items.push({
        cls: diff > 0 ? 'good' : '',
        title: '같은 거리를 전기차로 가면 ' + won(Math.abs(diff)) + (diff > 0 ? ' 아껴요' : ' 더 들어요'),
        body: '복합 6km/kWh, 완속 295원/kWh로 계산하면 1년 ' + kmStr(state.km) + '에 ' + won(evCost)
          + '예요. 지금 유류비 ' + won(r.o.cost) + '와 비교한 값이고, 자동차세는 전기차가 연 13만 원 정액이에요. '
          + '충전 환경(집 완속충전기 유무)에 따라 실제로는 더 달라져요.'
      });
    } else {
      items.push({
        cls: 'good',
        title: '전기차 유지비, 세금은 연 13만 원',
        body: '자동차세 10만 원 + 지방교육세 3만 원으로 끝나요. 같은 1,999cc 내연기관(신차)이 연 '
          + won(floor10(1999 * 200) + floor10(floor10(1999 * 200) * 0.3)) + '인 것과 비교하면 차이가 커요. '
          + '대신 충전 단가가 유류비를 좌우하니 완속·급속 비중을 넣어 보세요.'
      });
    }

    var html = items.map(function (it) {
      return '<li' + (it.cls ? ' class="' + it.cls + '"' : '') + '>'
        + '<b>' + esc(it.title) + '</b>' + it.body + '</li>';
    }).join('');
    setHTML('boost-list', html);
  }

  /* ---------------- 복사 ---------------- */

  function copyText() {
    var r = calc(state);
    var t = r.t;
    var L = [];
    L.push('[자동차 유지비 계산기 · 2026년 기준]');
    L.push((t.ev ? '전기·수소차' : FUEL_LABEL[state.fuel] + ' ' + numStr(state.cc, 0) + 'cc')
      + ' · ' + state.year + '년 등록(' + t.age + '년차)');
    L.push('한 달 평균 ' + won(r.month) + ' / 1년 ' + won(r.total) + ' / 1km당 ' + won(r.perKm));
    L.push('');
    L.push('· 유류비 ' + won(r.o.cost) + ' (' + kmStr(state.km) + ' ÷ ' + numStr(state.eff, 1)
      + ((state.ftype === 'ev') ? 'km/kWh' : 'km/L') + ' × ' + won(state.price) + ')');
    L.push('· 자동차세 ' + won(t.base) + (t.red > 0 ? ' (' + Math.round(t.red * 100) + '% 경감)' : '')
      + ' + 지방교육세 ' + won(t.payableEdu));
    if (t.discount > 0) L.push('· 연납 공제 −' + won(t.discount) + ' (' + PAY_LABEL[state.pay] + ')');
    L.push('· 자동차보험료 ' + won(state.ins));
    L.push('· 정비·소모품 ' + won(state.repair));
    L.push('· 주차비 ' + won(r.park) + ' · 세차·하이패스 ' + won(r.misc));
    L.push('· 월 평균 ' + won(r.month) + (t.discount > 0 ? ' (연납으로 ' + won(t.saving) + ' 절약)' : ''));
    if (state.loanOn) {
      L.push('');
      L.push('[할부 포함]');
      L.push('· 월 할부금 ' + won(state.loan) + ' → 월 ' + won(r.monthWithLoan) + ' · 1년 ' + won(r.totalWithLoan));
    }
    L.push('');
    L.push('starha2015-svg.github.io/car-cost.html');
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

      if (d.ftype === 'gas' || d.ftype === 'ev') state.ftype = d.ftype;
      if (FUEL_LABEL[d.fuel] && d.fuel !== 'ev') state.fuel = d.fuel;
      if (['regular', 'jan', 'mar', 'jun', 'sep'].indexOf(d.pay) >= 0) state.pay = d.pay;
      if (d.mileMode === 'year' || d.mileMode === 'month') state.mileMode = d.mileMode;

      var ints = { cc: 10000, km: KM_CAP, ins: MONEY_CAP, repair: MONEY_CAP, parking: MONEY_CAP, misc: MONEY_CAP, loan: MONEY_CAP };
      Object.keys(ints).forEach(function (k) {
        if (d[k] === undefined) return;
        state[k] = Math.round(clamp(parseNum(d[k]), 0, ints[k]));
      });
      if (d.eff !== undefined) state.eff = clamp(parseNum(d.eff), 0, 100);
      if (d.price !== undefined) state.price = Math.round(clamp(parseNum(d.price), 0, 20000));
      if (d.year !== undefined) {
        var y = Math.round(parseNum(d.year));
        state.year = clamp(y, 2000, TAX_YEAR);
      }
      state.loanOn = !!d.loanOn;
    } catch (e) { /* 무시 */ }
  }

  /* ---------------- 입력 동기화 ---------------- */

  var NUM_FIELDS = [
    ['c-cc', 'cc'],
    ['c-eff', 'eff'],
    ['c-price', 'price'],
    ['c-ins', 'ins'],
    ['c-repair', 'repair'],
    ['c-parking', 'parking'],
    ['c-misc', 'misc'],
    ['c-loan', 'loan']
  ];

  function setNum(id, v, dec) {
    var el = $(id);
    if (el && document.activeElement !== el) el.value = numStr(v, dec == null ? 0 : dec);
  }

  function syncUnits() {
    var ev = state.ftype === 'ev';
    var gas = $('gas-fields');
    var evBox = $('ev-fields');
    if (gas) gas.hidden = ev;
    if (evBox) evBox.hidden = !ev;

    setText('eff-unit', ev ? 'km/kWh' : 'km/L');
    var pu = $('price-unit');
    if (pu) pu.textContent = ev ? '원/kWh' : '원/L';

    var cg = $('price-chips-gas');
    var ce = $('price-chips-ev');
    if (cg) cg.hidden = ev;
    if (ce) ce.hidden = !ev;

    setText('km-label', state.mileMode === 'month' ? '한 달 주행거리' : '1년 주행거리');

    var lf = $('loan-field');
    if (lf) lf.hidden = !state.loanOn;
  }

  function syncInputs() {
    syncUnits();

    setNum('c-cc', state.cc, 0);
    setNum('c-eff', state.eff, 1);
    setNum('c-price', state.price, 0);
    setNum('c-ins', state.ins, 0);
    setNum('c-repair', state.repair, 0);
    setNum('c-parking', state.parking, 0);
    setNum('c-misc', state.misc, 0);
    setNum('c-loan', state.loan, 0);
    setNum('c-km', state.mileMode === 'month' ? Math.round(state.km / 12) : state.km, 0);

    var sel = $('c-fuel');
    if (sel) sel.value = state.fuel;
    var ys = $('c-year');
    if (ys) ys.value = String(state.year);

    all('[data-ftype]').forEach(function (r) { r.checked = (r.value === state.ftype); });
    all('[data-pay]').forEach(function (r) { r.checked = (r.value === state.pay); });
    all('[data-milemode]').forEach(function (b) {
      b.classList.toggle('is-on', b.getAttribute('data-milemode') === state.mileMode);
    });

    var chk = $('c-loan-on');
    if (chk) chk.checked = !!state.loanOn;

    all('[data-cc]').forEach(function (b) {
      b.classList.toggle('is-on', Number(b.getAttribute('data-cc')) === state.cc);
    });
    all('[data-km]').forEach(function (b) {
      b.classList.toggle('is-on', Number(b.getAttribute('data-km')) === state.km);
    });
    all('[data-price]').forEach(function (b) {
      b.classList.toggle('is-on', Number(b.getAttribute('data-price')) === state.price);
    });
    all('[data-ins]').forEach(function (b) {
      b.classList.toggle('is-on', Number(b.getAttribute('data-ins')) === state.ins);
    });
    all('[data-repair]').forEach(function (b) {
      b.classList.toggle('is-on', Number(b.getAttribute('data-repair')) === state.repair);
    });
    all('[data-parking]').forEach(function (b) {
      b.classList.toggle('is-on', Number(b.getAttribute('data-parking')) === state.parking);
    });
  }

  function commit() {
    save();
    render();
  }

  function clearPreset() {
    all('[data-preset]').forEach(function (b) { b.classList.remove('is-on'); });
  }

  /* ---------------- bind ---------------- */

  function bind() {
    NUM_FIELDS.forEach(function (pair) {
      var el = $(pair[0]);
      var key = pair[1];
      if (!el) return;
      on(el, 'input', function () {
        var v = parseNum(el.value);
        if (key === 'eff') state.eff = clamp(v, 0, 100);
        else if (key === 'price') state.price = Math.round(clamp(v, 0, 20000));
        else if (key === 'cc') state.cc = Math.round(clamp(v, 0, 10000));
        else state[key] = Math.round(clamp(v, 0, MONEY_CAP));
        clearPreset();
        commit();
      });
      on(el, 'blur', function () {
        el.value = numStr(state[key], key === 'eff' ? 1 : 0);
        commit();
      });
      on(el, 'focus', function () { el.select(); });
    });

    var kmEl = $('c-km');
    if (kmEl) {
      on(kmEl, 'input', function () {
        var v = clamp(parseNum(kmEl.value), 0, KM_CAP);
        state.km = state.mileMode === 'month' ? Math.round(v * 12) : v;
        clearPreset();
        commit();
      });
      on(kmEl, 'blur', function () {
        kmEl.value = numStr(state.mileMode === 'month' ? Math.round(state.km / 12) : state.km, 0);
        commit();
      });
      on(kmEl, 'focus', function () { kmEl.select(); });
    }

    all('[data-ftype]').forEach(function (r) {
      on(r, 'change', function () {
        if (!this.checked) return;
        var to = this.value;
        if (to === state.ftype) return;
        state.ftype = to;
        if (to === 'ev') {
          state.eff = 6;
          state.price = 295;
        } else {
          state.eff = 13;
          state.price = 1820;
        }
        clearPreset();
        syncInputs();
        commit();
      });
    });

    var fuelSel = $('c-fuel');
    on(fuelSel, 'change', function () {
      state.fuel = fuelSel.value;
      if (state.fuel === 'diesel') { state.price = 1810; }
      else if (state.fuel === 'lpg') { state.price = 1180; }
      else { state.price = 1820; }
      clearPreset();
      syncInputs();
      commit();
    });

    var yearSel = $('c-year');
    on(yearSel, 'change', function () {
      state.year = Math.round(parseNum(yearSel.value));
      clearPreset();
      commit();
    });

    all('[data-pay]').forEach(function (r) {
      on(r, 'change', function () {
        if (!this.checked) return;
        state.pay = this.value;
        clearPreset();
        commit();
      });
    });

    all('[data-milemode]').forEach(function (b) {
      on(b, 'click', function () {
        state.mileMode = b.getAttribute('data-milemode');
        clearPreset();
        syncInputs();
        commit();
      });
    });

    all('[data-cc]').forEach(function (b) {
      on(b, 'click', function () {
        state.cc = Number(b.getAttribute('data-cc')) || 0;
        clearPreset();
        syncInputs();
        commit();
      });
    });

    all('[data-km]').forEach(function (b) {
      on(b, 'click', function () {
        state.km = Number(b.getAttribute('data-km')) || 0;
        state.mileMode = 'year';
        clearPreset();
        syncInputs();
        commit();
      });
    });

    all('[data-price]').forEach(function (b) {
      on(b, 'click', function () {
        state.price = Number(b.getAttribute('data-price')) || 0;
        clearPreset();
        syncInputs();
        commit();
      });
    });

    all('[data-ins]').forEach(function (b) {
      on(b, 'click', function () {
        state.ins = Number(b.getAttribute('data-ins')) || 0;
        clearPreset();
        syncInputs();
        commit();
      });
    });

    all('[data-repair]').forEach(function (b) {
      on(b, 'click', function () {
        state.repair = Number(b.getAttribute('data-repair')) || 0;
        clearPreset();
        syncInputs();
        commit();
      });
    });

    all('[data-parking]').forEach(function (b) {
      on(b, 'click', function () {
        state.parking = Number(b.getAttribute('data-parking')) || 0;
        clearPreset();
        syncInputs();
        commit();
      });
    });

    var loanChk = $('c-loan-on');
    on(loanChk, 'change', function () {
      state.loanOn = !!loanChk.checked;
      syncUnits();
      commit();
    });

    all('[data-preset]').forEach(function (b) {
      on(b, 'click', function () {
        var p = PRESETS[b.getAttribute('data-preset')];
        if (!p) return;
        Object.keys(p).forEach(function (k) { state[k] = p[k]; });
        state.mileMode = 'year';
        all('[data-preset]').forEach(function (o) { o.classList.remove('is-on'); });
        b.classList.add('is-on');
        syncInputs();
        commit();
        toast('예시 값을 넣었어요 · 내 숫자로 바꿔 보세요');
      });
    });

    all('[data-copy]').forEach(function (b) {
      on(b, 'click', handleCopy);
    });

    all('[data-reset]').forEach(function (b) {
      on(b, 'click', function () {
        var ok = true;
        try { ok = window.confirm('입력한 값을 처음 상태로 되돌릴까요?'); } catch (e) { ok = true; }
        if (!ok) return;
        Object.keys(DEFAULTS).forEach(function (k) { state[k] = DEFAULTS[k]; });
        clearPreset();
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
