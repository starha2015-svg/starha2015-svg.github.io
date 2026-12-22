/* =========================================================
   배달·대리운전 순수익 계산기 — driverprofit.js
   기준: 소득세법 제127조·제129조(사업소득 원천징수 3%),
        지방세법 제103조의13(개인지방소득세 10% → 합계 3.3%)
        · 2026-12-21 오피넷 전국 평균 유가 (휘발유 1,812.30 · 경유 1,804.52원/L)
        · 2026년 최저임금 시간당 10,320원
        · 2027-01-01 지급분부터 인적용역 원천세율 3%→2% (지방세 포함 3.3%→2.2%) 예정
   외부 라이브러리 없음. 모든 계산은 입력 즉시 브라우저에서 수행.
   ========================================================= */
(function () {
  'use strict';

  var STORE_KEY = 'driverprofit.v1';
  var MIN_WAGE_2026 = 10320;
  var WEEKS_PER_MONTH = 4.345;
  var MONEY_CAP = 100000000;
  var FEE_CAP = 100;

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
  function pct(v, d) { return numStr(v, d == null ? 1 : d) + '%'; }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  /* ---------------- 프리셋·기본값 ---------------- */

  var PRESETS = {
    daeri: {
      preset: 'daeri', mode: 'daeri', grossMode: 'day',
      daySales: 120000, monthSales: 2085600,
      callsPerDay: 5, avgFare: 24000,
      weekDays: 4, monthMode: 'weeks', monthDays: 17,
      feeRate: 20, taxRate: 3.3,
      kmPerDay: 0, fuelEff: 30, fuelPrice: 1820,
      transportPerDay: 10000, mealPerDay: 0,
      insurance: 30000, maint: 0, appFee: 0,
      workHours: 5
    },
    delivery: {
      preset: 'delivery', mode: 'delivery', grossMode: 'day',
      daySales: 150000, monthSales: 3258750,
      callsPerDay: 25, avgFare: 6000,
      weekDays: 5, monthMode: 'weeks', monthDays: 22,
      feeRate: 15, taxRate: 3.3,
      kmPerDay: 120, fuelEff: 30, fuelPrice: 1820,
      transportPerDay: 0, mealPerDay: 5000,
      insurance: 80000, maint: 100000, appFee: 10000,
      workHours: 8
    },
    full: {
      preset: 'full', mode: 'delivery', grossMode: 'day',
      daySales: 250000, monthSales: 6517500,
      callsPerDay: 40, avgFare: 6250,
      weekDays: 6, monthMode: 'weeks', monthDays: 26,
      feeRate: 20, taxRate: 3.3,
      kmPerDay: 150, fuelEff: 30, fuelPrice: 1820,
      transportPerDay: 0, mealPerDay: 5000,
      insurance: 100000, maint: 150000, appFee: 20000,
      workHours: 10
    }
  };

  /* 근무 모드 라디오를 바꿀 때 채워 주는 비용 기본값 */
  var MODE_TEMPLATES = {
    daeri: {
      feeRate: 20, kmPerDay: 0, fuelEff: 30, fuelPrice: 1820,
      transportPerDay: 10000, mealPerDay: 0,
      insurance: 30000, maint: 0, appFee: 0, workHours: 5
    },
    delivery: {
      feeRate: 15, kmPerDay: 120, fuelEff: 30, fuelPrice: 1820,
      transportPerDay: 0, mealPerDay: 5000,
      insurance: 80000, maint: 100000, appFee: 10000, workHours: 8
    }
  };

  var DEFAULTS = {};
  Object.keys(PRESETS.daeri).forEach(function (k) { DEFAULTS[k] = PRESETS.daeri[k]; });

  var state = {};
  Object.keys(DEFAULTS).forEach(function (k) { state[k] = DEFAULTS[k]; });

  /* ---------------- 계산 ---------------- */

  function monthlyDaysOf(s) {
    if (s.monthMode === 'days') return Math.max(0, s.monthDays);
    return Math.max(0, s.weekDays * WEEKS_PER_MONTH);
  }

  function calc(s) {
    var mdays = monthlyDaysOf(s);
    var dayGross;
    if (s.grossMode === 'month') dayGross = mdays > 0 ? s.monthSales / mdays : 0;
    else if (s.grossMode === 'call') dayGross = s.callsPerDay * s.avgFare;
    else dayGross = s.daySales;

    var monthGross = (s.grossMode === 'month') ? Math.max(0, s.monthSales) : Math.round(dayGross * mdays);

    var fee = Math.round(monthGross * s.feeRate / 100);
    var afterFee = monthGross - fee;
    var tax = floor10(afterFee * s.taxRate / 100);

    var fuelDay = (s.kmPerDay > 0 && s.fuelEff > 0) ? (s.kmPerDay / s.fuelEff) * s.fuelPrice : 0;
    var varDay = fuelDay + s.transportPerDay + s.mealPerDay;

    var fuelMonth = Math.round(fuelDay * mdays);
    var transMonth = Math.round(s.transportPerDay * mdays);
    var mealMonth = Math.round(s.mealPerDay * mdays);
    var varMonth = fuelMonth + transMonth + mealMonth;

    var fixed = s.insurance + s.maint + s.appFee;
    var net = afterFee - tax - varMonth - fixed;
    var dayNet = mdays > 0 ? net / mdays : 0;

    var hours = mdays * s.workHours;
    var hourly = hours > 0 ? net / hours : 0;
    var retention = monthGross > 0 ? (net / monthGross) * 100 : 0;

    var denom = (1 - s.feeRate / 100) * (1 - s.taxRate / 100);
    var fixedDay = mdays > 0 ? fixed / mdays : 0;
    var bepDay = denom > 0.0001 ? (varDay + fixedDay) / denom : 0;

    return {
      mdays: mdays, dayGross: dayGross, monthGross: monthGross,
      fee: fee, afterFee: afterFee, tax: tax,
      fuelDay: fuelDay, varDay: varDay,
      fuelMonth: fuelMonth, transMonth: transMonth, mealMonth: mealMonth, varMonth: varMonth,
      fixed: fixed, fixedDay: fixedDay,
      net: net, dayNet: dayNet, hours: hours, hourly: hourly,
      retention: retention, denom: denom, bepDay: bepDay
    };
  }

  /* ---------------- 렌더 ---------------- */

  function render() {
    var r = calc(state);

    var netEl = $('net-val');
    if (netEl) {
      netEl.textContent = numStr(r.net, 0);
      netEl.className = 'money-val ' + (r.net < 0 ? 'due' : 'refund');
    }

    var badge = $('tax-badge');
    if (badge) {
      if (state.taxRate > 0) {
        badge.textContent = '세금 ' + numStr(state.taxRate, 1) + '% 반영';
        badge.className = 'v-badge lv-safe';
      } else {
        badge.textContent = '세금 미적용';
        badge.className = 'v-badge lv-caution';
      }
    }

    var exact = '일 순수익 ' + won(r.dayNet)
      + ' · 실수령률 ' + pct(r.retention, 1)
      + (state.workHours > 0 ? ' · 실질 시급 ' + won(r.hourly) : '');
    setText('net-exact', exact);

    setText('gross-lbl', '하루 ' + won(r.dayGross) + ' × ' + numStr(r.mdays, 2) + '일');
    setText('net-lbl', '실수령률 ' + pct(r.retention, 1));
    setText('tc-gross', won(r.monthGross));
    setText('tc-net', won(r.net));

    var bg = $('bar-gross'), bn = $('bar-net');
    if (bg) bg.style.width = r.monthGross > 0 ? '100%' : '0%';
    if (bn) bn.style.width = clamp(Math.max(0, r.retention), 0, 100).toFixed(1) + '%';

    var v = $('verdict');
    if (v) {
      if (r.monthGross <= 0) {
        v.innerHTML = '매출을 넣으면 순수익이 나와요.<span class="vd-sub">2026년 12월 기준이에요.</span>';
      } else if (r.net <= 0) {
        v.innerHTML = '지금 조건이면 한 달에 <b>' + won(-r.net) + '</b> 적자예요.'
          + '<span class="vd-sub">수수료·세금·경비가 매출을 넘어요. 매출을 늘리거나 수수료·고정비를 낮춰 보세요.</span>';
      } else {
        v.innerHTML = '매출의 <b>' + pct(r.retention, 1) + '</b>가 내 몫이에요.'
          + '<span class="vd-sub">수수료 ' + won(r.fee) + ' · 세금 ' + won(r.tax)
          + ' · 변동비 ' + won(r.varMonth) + ' · 고정비 ' + won(r.fixed) + '가 빠졌어요.</span>';
      }
    }

    var bepLine = $('bep-line');
    if (bepLine) {
      if (r.denom <= 0.0001) {
        bepLine.innerHTML = '수수료율과 세율을 합치면 매출이 거의 다 빠져 손익분기를 계산할 수 없어요.';
      } else {
        var bep = Math.ceil(r.bepDay);
        if (r.dayGross <= 0) {
          bepLine.innerHTML = '손익분기 하루 매출은 <b>' + won(bep) + '</b>이에요.';
        } else if (r.dayGross >= bep) {
          var ratio = bep / r.dayGross * 100;
          bepLine.innerHTML = '손익분기 하루 매출은 <b>' + won(bep) + '</b>이에요. 지금 하루 매출 '
            + won(r.dayGross) + '의 ' + pct(ratio, 1) + '면 본전이에요.';
        } else {
          bepLine.innerHTML = '손익분기 하루 매출은 <b>' + won(bep) + '</b>인데 지금은 '
            + won(r.dayGross) + '이라 하루 <b>' + won(bep - Math.round(r.dayGross)) + '</b> 부족해요.';
        }
      }
    }

    setText('sb-val', numStr(r.net, 0));
    setText('sb-level', state.workHours > 0
      ? '실질 시급 ' + won(r.hourly)
      : '실수령률 ' + pct(r.retention, 1));

    renderVarBox(r);
    renderFixBox(r);
    renderShares(r);
    renderBoost(r);
    renderBreakdown(r);
  }

  function renderVarBox(r) {
    var box = $('var-box');
    setText('var-day', won(r.varDay));
    var fuelDesc;
    if (state.kmPerDay <= 0) fuelDesc = '주행 없음(유류비 0원)';
    else if (state.fuelEff <= 0) fuelDesc = '연비가 0이라 유류비 계산 안 함';
    else fuelDesc = '유류비 ' + won(r.fuelDay) + ' (' + numStr(state.kmPerDay, 0) + 'km ÷ '
      + numStr(state.fuelEff, 1) + 'km/L × ' + won(state.fuelPrice) + ')';
    setText('var-sub', fuelDesc + ' + 복귀·교통비 ' + won(state.transportPerDay)
      + ' + 식대 ' + won(state.mealPerDay) + ' → 월 ' + won(r.varMonth)
      + ' (' + numStr(r.mdays, 2) + '일 기준)');
    if (box) box.classList.toggle('is-zero', r.varDay === 0);
  }

  function renderFixBox(r) {
    var box = $('fix-box');
    setText('fix-val', won(r.fixed));
    setText('fix-sub', '보험 ' + won(state.insurance) + ' + 정비·감가 ' + won(state.maint)
      + ' + 프로그램 ' + won(state.appFee) + ' → 하루 약 ' + won(r.fixedDay) + '꼴');
    if (box) box.classList.toggle('is-zero', r.fixed === 0);
  }

  function renderShares(r) {
    var gross = r.monthGross;
    var items = [
      { key: 'take', v: Math.max(0, r.net) },
      { key: 'fee', v: r.fee },
      { key: 'taxw', v: r.tax },
      { key: 'var', v: r.varMonth },
      { key: 'fix', v: r.fixed }
    ];
    var totalPos = 0;
    items.forEach(function (it) { totalPos += it.v; });

    items.forEach(function (it) {
      var w = totalPos > 0 ? (it.v / totalPos) * 100 : 0;
      var el = $('bar-' + it.key);
      if (el) el.style.width = w.toFixed(1) + '%';
      setText('leg-' + it.key, won(it.v));
      var p = gross > 0 ? (it.v / gross) * 100 : 0;
      setText('leg-' + it.key + '-pct', Math.round(p) + '%');
    });

    var note;
    if (r.net < 0) {
      note = '경비가 매출을 넘어 적자예요. 막대는 빠진 돈의 비율만 보여줘요.';
    } else if (gross > 0) {
      note = '월 총매출 ' + won(gross) + '을 100%로 봤을 때 실수령 ' + pct(r.retention, 1)
        + ', 나머지 ' + pct(100 - r.retention, 1) + '가 수수료·세금·경비로 빠졌어요.';
    } else {
      note = '총매출을 100%로 놓고 어디로 얼마나 빠졌는지 본 값이에요.';
    }
    setText('share-note', note);
  }

  function renderBreakdown(r) {
    var rows = [];

    rows.push({
      name: '월 총매출',
      desc: '하루 ' + won(r.dayGross) + ' × ' + numStr(r.mdays, 2) + '일'
        + (state.grossMode === 'call' ? ' (' + numStr(state.callsPerDay, 1) + '건 × ' + won(state.avgFare) + ')' : ''),
      val: won(r.monthGross)
    });
    rows.push({
      name: '− 플랫폼·업체 수수료',
      desc: '총매출 × ' + numStr(state.feeRate, 1) + '%',
      val: won(r.fee), cls: 'minus'
    });
    rows.push({
      name: '= 정산 지급액 (세전)',
      desc: '총매출 − 수수료',
      val: won(r.afterFee)
    });
    rows.push({
      name: '− 원천징수 세금',
      desc: state.taxRate > 0
        ? '지급액 × ' + numStr(state.taxRate, 1) + '% (10원 미만 절사)'
        : '미적용',
      val: won(r.tax), cls: 'minus'
    });

    var fuelDesc;
    if (state.kmPerDay <= 0) fuelDesc = '주행거리 0km';
    else if (state.fuelEff <= 0) fuelDesc = '연비 0';
    else fuelDesc = '하루 ' + won(r.fuelDay) + ' (' + numStr(state.kmPerDay, 0) + 'km ÷ '
      + numStr(state.fuelEff, 1) + 'km/L × ' + won(state.fuelPrice) + ') × ' + numStr(r.mdays, 2) + '일';
    rows.push({ name: '− 유류비', desc: fuelDesc, val: won(r.fuelMonth), cls: 'minus' });
    rows.push({
      name: '− 복귀·교통비',
      desc: '하루 ' + won(state.transportPerDay) + ' × ' + numStr(r.mdays, 2) + '일',
      val: won(r.transMonth), cls: 'minus'
    });
    rows.push({
      name: '− 식대·음료',
      desc: '하루 ' + won(state.mealPerDay) + ' × ' + numStr(r.mdays, 2) + '일',
      val: won(r.mealMonth), cls: 'minus'
    });
    rows.push({ name: '− 보험료', desc: '월 고정비', val: won(state.insurance), cls: 'minus' });
    rows.push({ name: '− 정비·감가', desc: '월 고정비', val: won(state.maint), cls: 'minus' });
    rows.push({ name: '− 프로그램·콜앱', desc: '월 고정비', val: won(state.appFee), cls: 'minus' });

    rows.push({ name: '= 월 순수익 (세후)', val: won(r.net), total: true });
    rows.push({
      name: '일 순수익',
      desc: '월 순수익 ÷ ' + numStr(r.mdays, 2) + '일',
      val: won(r.dayNet)
    });
    rows.push({
      name: '실질 시급',
      desc: state.workHours > 0
        ? '하루 ' + numStr(state.workHours, 1) + '시간 × ' + numStr(r.mdays, 2) + '일 = ' + numStr(r.hours, 1) + '시간'
        : '하루 근무시간을 넣으면 나와요',
      val: state.workHours > 0 ? won(r.hourly) : '-'
    });
    rows.push({
      name: '손익분기 하루 매출',
      desc: '하루 변동비 + 고정비를 순수익률로 나눈 값',
      val: r.denom > 0.0001 ? won(Math.ceil(r.bepDay)) : '-'
    });

    var html = rows.map(function (row) {
      return '<li' + (row.total ? ' class="total"' : '') + '>'
        + '<span class="kv-name">' + esc(row.name)
        + (row.desc ? ' <span class="kv-desc">' + esc(row.desc) + '</span>' : '') + '</span>'
        + '<span class="kv-val' + (row.cls === 'minus' ? ' minus' : '') + '">' + esc(row.val) + '</span>'
        + '</li>';
    }).join('');
    setHTML('breakdown', html);

    var note = '하루 변동비는 유류비 ' + won(r.fuelDay) + ' + 복귀·교통비 ' + won(state.transportPerDay)
      + ' + 식대 ' + won(state.mealPerDay) + '이고, 월 ' + numStr(r.mdays, 2) + '일 기준이에요. ';
    if (state.taxRate > 0) {
      note += '원천징수 ' + won(r.tax) + '은 미리 낸 세금이라 5월 종합소득세 신고에서 경비·공제를 반영해 정산돼요.';
    } else {
      note += '원천징수는 적용하지 않았어요.';
    }
    setText('breakdown-note', note);
  }

  function renderBoost(r) {
    var items = [];

    /* 1. 수수료 */
    if (state.feeRate > 0) {
      var save5;
      var lead;
      if (state.feeRate >= 5) {
        save5 = r.monthGross * 0.05 * (1 - state.taxRate / 100);
        lead = '수수료율을 5%p만 낮춰도(예: ' + numStr(state.feeRate, 0) + '% → '
          + numStr(state.feeRate - 5, 0) + '%) 세금까지 같이 줄어 월 약 <em>' + won(save5) + '</em>이 더 남아요.';
      } else {
        save5 = r.monthGross * (state.feeRate / 100) * (1 - state.taxRate / 100);
        lead = '수수료를 0%로 만들면 세금까지 같이 줄어 월 약 <em>' + won(save5) + '</em>이 더 남아요.';
      }
      items.push({
        cls: state.feeRate >= 20 ? 'warn' : '',
        title: '수수료율 ' + numStr(state.feeRate, 1) + '%면 한 달 ' + won(r.fee),
        body: lead + ' 숫자만 보지 말고 보험료·프로그램비·관리비를 합친 총 공제율로 업체를 비교해 보세요.'
      });
    } else {
      items.push({
        cls: 'good',
        title: '수수료 0% — 공제 없이 받아요',
        body: '수수료가 없으면 매출이 그대로 정산돼요. 대신 보험료·프로그램비·관리비가 따로 나가는지 정산서를 꼭 확인하세요.'
      });
    }

    /* 2. 이동·유류비 */
    var moveDay = r.fuelDay + state.transportPerDay;
    var moveMonth = r.fuelMonth + r.transMonth;
    if (moveDay > 0) {
      var moveShare = r.monthGross > 0 ? (moveMonth / r.monthGross) * 100 : 0;
      var moveBody;
      if (state.kmPerDay > 0 && state.fuelEff > 0) {
        var saveEff = state.kmPerDay * state.fuelPrice
          * (1 / state.fuelEff - 1 / (state.fuelEff + 1));
        moveBody = '유류비 ' + won(r.fuelDay) + ' + 복귀·교통비 ' + won(state.transportPerDay)
          + '이에요. 연비를 1km/L만 올려도 하루 ' + won(saveEff) + ' 아껴요. 급출발·공회전 줄이기, '
          + '타이어 공기압 점검이 5~10% 차이를 만들어요.';
      } else {
        moveBody = '복귀·교통비만 하루 ' + won(state.transportPerDay)
          + '이에요. 셔틀·야간버스·집 가까운 콜 위주로 동선을 짜는 게 순수익에 제일 빨리 와요.';
      }
      items.push({
        cls: moveShare >= 15 ? 'warn' : '',
        title: '이동비만 하루 ' + won(moveDay) + ' · 한 달 ' + won(moveMonth),
        body: moveBody
      });
    } else {
      items.push({
        cls: '',
        title: '이동·유류비 0원 조건이에요',
        body: '도보·자전거처럼 연료비가 없거나 가까운 곳만 도는 경우예요. 하루 주행거리와 복귀비를 실제로 넣으면 순수익이 더 정확해져요.'
      });
    }

    /* 3. 실질 시급 */
    if (state.workHours > 0 && r.mdays > 0) {
      var gap = r.hourly - MIN_WAGE_2026;
      items.push({
        cls: r.hourly >= MIN_WAGE_2026 ? 'good' : 'warn',
        title: '실질 시급 ' + won(r.hourly) + ' — 최저임금보다 '
          + (gap >= 0 ? won(gap) + ' 높아요' : won(-gap) + ' 낮아요'),
        body: '2026년 최저임금은 시간당 ' + numStr(MIN_WAGE_2026, 0) + '원이에요. 하루 '
          + numStr(state.workHours, 1) + '시간 × 월 ' + numStr(r.mdays, 2) + '일(월 '
          + numStr(r.hours, 1) + '시간) 기준이라, 콜 기다린 시간까지 넣으면 시급은 더 낮아질 수 있어요.'
      });
    } else {
      items.push({
        cls: '',
        title: '하루 근무시간을 넣으면 시급이 나와요',
        body: '콜을 기다리는 시간까지 넣어 하루 근무시간을 정하면 실질 시급을 볼 수 있어요. 2026년 최저임금은 시간당 '
          + numStr(MIN_WAGE_2026, 0) + '원이에요.'
      });
    }

    /* 4. 세금 */
    if (state.taxRate > 0) {
      items.push({
        cls: '',
        title: '세금 ' + won(r.tax) + '은 미리 낸 돈이에요',
        body: '지급액의 ' + numStr(state.taxRate, 1) + '%를 원천징수했어요. 다음 해 5월 종합소득세 때 경비·공제를 반영해 정산하니 '
          + '유류비·보험료·정비비 영수증과 월별 정산서를 모아 두세요. 2027년 1월 지급분부터 인적용역 원천징수 세율은 3.3% → 2.2%로 내려갈 예정이에요.'
      });
    } else {
      items.push({
        cls: '',
        title: '원천징수 0% — 세금은 5월에 따로',
        body: '3.3%를 떼지 않았다면 받은 금액이 전부 내 손에 들어오지만, 5월 종합소득세 신고 때 소득에 따라 세금을 내야 해요. '
          + '2027년 1월 지급분부터 인적용역 원천세율은 소득세 2%·지방세 포함 2.2%로 내려가요.'
      });
    }

    /* 5. 손익분기 */
    if (r.denom > 0.0001 && r.monthGross > 0) {
      var bep = Math.ceil(r.bepDay);
      if (r.dayGross >= bep) {
        var ratio = r.dayGross > 0 ? (bep / r.dayGross) * 100 : 0;
        items.push({
          cls: '',
          title: '손익분기 하루 매출 ' + won(bep) + ', 지금의 ' + pct(ratio, 1),
          body: '하루 ' + won(bep) + '만 벌면 수수료·세금·변동비·고정비를 다 빼고 본전이에요. 여기서 넘는 매출은 약 '
            + pct((1 - state.feeRate / 100) * (1 - state.taxRate / 100) * 100, 1)
            + '가 거의 그대로 순수익으로 남아요.'
        });
      } else {
        items.push({
          cls: 'warn',
          title: '하루 ' + won(bep - Math.round(r.dayGross)) + '이 더 필요해요',
          body: '손익분기 하루 매출은 ' + won(bep) + '인데 지금은 ' + won(r.dayGross)
            + '이에요. 매출을 올리거나 수수료·고정비를 낮추기 전에는 매일 적자예요.'
        });
      }
    } else {
      items.push({
        cls: 'warn',
        title: '수수료·세율이 너무 높아요',
        body: '수수료율과 세율을 합치면 매출이 거의 다 빠져 손익분기를 계산할 수 없어요. 수수료율·세율을 다시 확인해 주세요.'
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
    var modeName = state.mode === 'daeri' ? '대리운전' : (state.mode === 'delivery' ? '배달' : '직접 입력');
    var L = [];
    L.push('[배달·대리운전 순수익 계산기 · 2026년 기준]');
    L.push(modeName + ' · 주 ' + state.weekDays + '일(월 ' + numStr(r.mdays, 2) + '일) · 하루 '
      + numStr(state.workHours, 1) + '시간');
    L.push('월 순수익 ' + won(r.net) + ' (실수령률 ' + pct(r.retention, 1) + ')');
    L.push('일 순수익 ' + won(r.dayNet)
      + (state.workHours > 0 ? ' · 실질 시급 ' + won(r.hourly) : ''));
    L.push('');
    L.push('· 월 총매출 ' + won(r.monthGross) + ' (하루 ' + won(r.dayGross) + ' × ' + numStr(r.mdays, 2) + '일)');
    L.push('· 수수료 ' + numStr(state.feeRate, 1) + '% −' + won(r.fee));
    L.push('· 원천징수 ' + numStr(state.taxRate, 1) + '% −' + won(r.tax));
    L.push('· 변동비 −' + won(r.varMonth) + ' (유류 ' + won(r.fuelMonth) + ' · 복귀·교통 '
      + won(r.transMonth) + ' · 식대 ' + won(r.mealMonth) + ')');
    L.push('· 고정비 −' + won(r.fixed) + ' (보험 ' + won(state.insurance) + ' · 정비 '
      + won(state.maint) + ' · 프로그램 ' + won(state.appFee) + ')');
    L.push('· 손익분기 하루 매출 ' + (r.denom > 0.0001 ? won(Math.ceil(r.bepDay)) : '-'));
    L.push('');
    L.push('starha2015-svg.github.io/driver-profit.html');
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

      if (d.mode === 'daeri' || d.mode === 'delivery' || d.mode === 'custom') state.mode = d.mode;
      if (d.grossMode === 'day' || d.grossMode === 'month' || d.grossMode === 'call') state.grossMode = d.grossMode;
      if (d.monthMode === 'weeks' || d.monthMode === 'days') state.monthMode = d.monthMode;
      if (d.preset === 'daeri' || d.preset === 'delivery' || d.preset === 'full' || d.preset === null) state.preset = d.preset;
      else state.preset = null;

      function intKey(k, lo, hi) {
        if (d[k] === undefined) return;
        state[k] = Math.round(clamp(parseNum(d[k]), lo, hi));
      }
      function numKey(k, lo, hi, dec) {
        if (d[k] === undefined) return;
        var v = clamp(parseNum(d[k]), lo, hi);
        state[k] = dec ? Math.round(v * Math.pow(10, dec)) / Math.pow(10, dec) : v;
      }

      intKey('daySales', 0, MONEY_CAP);
      intKey('monthSales', 0, MONEY_CAP);
      intKey('avgFare', 0, 1000000);
      intKey('fuelPrice', 0, 20000);
      intKey('kmPerDay', 0, 2000);
      intKey('transportPerDay', 0, 1000000);
      intKey('mealPerDay', 0, 1000000);
      intKey('insurance', 0, 50000000);
      intKey('maint', 0, 50000000);
      intKey('appFee', 0, 50000000);
      intKey('weekDays', 1, 7);
      intKey('monthDays', 1, 31);

      numKey('callsPerDay', 0, 200, 1);
      numKey('feeRate', 0, FEE_CAP, 1);
      numKey('taxRate', 0, FEE_CAP, 1);
      numKey('fuelEff', 0, 100, 1);
      numKey('workHours', 0, 24, 1);
    } catch (e) { /* 무시 */ }
  }

  /* ---------------- 입력 동기화 ---------------- */

  function setNum(id, v, dec) {
    var el = $(id);
    if (el && document.activeElement !== el) el.value = numStr(v, dec == null ? 0 : dec);
  }

  function toggleChips(attr, val, isNum) {
    all('[' + attr + ']').forEach(function (b) {
      var raw = b.getAttribute(attr);
      var match = isNum ? (Math.abs(Number(raw) - val) < 1e-9) : (raw === val);
      b.classList.toggle('is-on', match);
    });
  }

  function syncVisibility() {
    var gd = $('g-day'), gm = $('g-month'), gc = $('g-call');
    if (gd) gd.hidden = state.grossMode !== 'day';
    if (gm) gm.hidden = state.grossMode !== 'month';
    if (gc) gc.hidden = state.grossMode !== 'call';

    var mf = $('mdays-field'), mw = $('mdays-weeks');
    if (mf) mf.hidden = state.monthMode !== 'days';
    if (mw) mw.hidden = state.monthMode !== 'weeks';

    var md = monthlyDaysOf(state);
    setHTML('mdays-weeks', '월 <b>' + numStr(md, 2) + '일</b> 근무로 계산돼요. (4.345주 = 365 ÷ 7 ÷ 12)');
    setText('week-hint', '주 ' + state.weekDays + '일 · 월 ' + numStr(md, 2) + '일');

    var mh = $('month-help');
    if (mh) {
      mh.textContent = '한 달 매출을 월 근무일수(' + numStr(md, 2) + '일)로 나눠 하루 매출 '
        + won(md > 0 ? state.monthSales / md : 0) + '으로 계산해요.';
    }
  }

  function syncFields() {
    syncVisibility();

    setNum('c-daysales', state.daySales, 0);
    setNum('c-monthsales', state.monthSales, 0);
    setNum('c-calls', state.callsPerDay, 1);
    setNum('c-fare', state.avgFare, 0);
    setNum('c-monthdays', state.monthDays, 0);
    setNum('c-hours', state.workHours, 1);
    setNum('c-fee', state.feeRate, 1);
    setNum('c-tax', state.taxRate, 1);
    setNum('c-km', state.kmPerDay, 0);
    setNum('c-eff', state.fuelEff, 1);
    setNum('c-price', state.fuelPrice, 0);
    setNum('c-transport', state.transportPerDay, 0);
    setNum('c-meal', state.mealPerDay, 0);
    setNum('c-ins', state.insurance, 0);
    setNum('c-maint', state.maint, 0);
    setNum('c-app', state.appFee, 0);
  }

  function syncChipStates() {
    all('[data-mode]').forEach(function (r) { r.checked = (r.value === state.mode); });
    all('[data-grossmode]').forEach(function (b) {
      b.classList.toggle('is-on', b.getAttribute('data-grossmode') === state.grossMode);
    });
    all('[data-monthmode]').forEach(function (b) {
      b.classList.toggle('is-on', b.getAttribute('data-monthmode') === state.monthMode);
    });
    all('[data-preset]').forEach(function (b) {
      b.classList.toggle('is-on', state.preset !== null && b.getAttribute('data-preset') === state.preset);
    });

    toggleChips('data-weekdays', state.weekDays, true);
    toggleChips('data-fee', state.feeRate, true);
    toggleChips('data-tax', state.taxRate, true);
    toggleChips('data-daysales', state.daySales, true);
    toggleChips('data-fare', state.avgFare, true);
    toggleChips('data-km', state.kmPerDay, true);
    toggleChips('data-eff', state.fuelEff, true);
    toggleChips('data-price', state.fuelPrice, true);
    toggleChips('data-transport', state.transportPerDay, true);
    toggleChips('data-meal', state.mealPerDay, true);
    toggleChips('data-ins', state.insurance, true);
    toggleChips('data-maint', state.maint, true);
    toggleChips('data-app', state.appFee, true);
    toggleChips('data-hours', state.workHours, true);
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
    state.preset = null;
    all('[data-preset]').forEach(function (b) { b.classList.remove('is-on'); });
  }

  /* ---------------- bind ---------------- */

  var NUM_FIELDS = [
    ['c-daysales', 'daySales', 0, MONEY_CAP, 0],
    ['c-monthsales', 'monthSales', 0, MONEY_CAP, 0],
    ['c-calls', 'callsPerDay', 0, 200, 1],
    ['c-fare', 'avgFare', 0, 1000000, 0],
    ['c-monthdays', 'monthDays', 1, 31, 0],
    ['c-hours', 'workHours', 0, 24, 1],
    ['c-fee', 'feeRate', 0, FEE_CAP, 1],
    ['c-tax', 'taxRate', 0, FEE_CAP, 1],
    ['c-km', 'kmPerDay', 0, 2000, 0],
    ['c-eff', 'fuelEff', 0, 100, 1],
    ['c-price', 'fuelPrice', 0, 20000, 0],
    ['c-transport', 'transportPerDay', 0, 1000000, 0],
    ['c-meal', 'mealPerDay', 0, 1000000, 0],
    ['c-ins', 'insurance', 0, 50000000, 0],
    ['c-maint', 'maint', 0, 50000000, 0],
    ['c-app', 'appFee', 0, 50000000, 0]
  ];

  function bind() {
    NUM_FIELDS.forEach(function (f) {
      var el = $(f[0]);
      if (!el) return;
      var key = f[1], lo = f[2], hi = f[3], dec = f[4];
      on(el, 'input', function () {
        var v = parseNum(el.value);
        if (dec) v = Math.round(clamp(v, lo, hi) * Math.pow(10, dec)) / Math.pow(10, dec);
        else v = Math.round(clamp(v, lo, hi));
        state[key] = v;
        clearPreset();
        syncChipStates();
        syncVisibility();
        commit();
      });
      on(el, 'blur', function () {
        el.value = numStr(state[key], dec);
        commit();
      });
      on(el, 'focus', function () { el.select(); });
    });

    /* 근무 모드 */
    all('[data-mode]').forEach(function (r) {
      on(r, 'change', function () {
        if (!this.checked) return;
        var to = this.value;
        if (to === state.mode) return;
        state.mode = to;
        if (MODE_TEMPLATES[to]) {
          var t = MODE_TEMPLATES[to];
          Object.keys(t).forEach(function (k) { state[k] = t[k]; });
          toast(to === 'daeri' ? '대리운전 기본값을 넣었어요 · 내 숫자로 바꿔 보세요'
            : '배달 기본값을 넣었어요 · 내 숫자로 바꿔 보세요');
        }
        clearPreset();
        syncInputs();
        commit();
      });
    });

    /* 매출 입력 방식 */
    all('[data-grossmode]').forEach(function (b) {
      on(b, 'click', function () {
        var to = b.getAttribute('data-grossmode');
        if (to === state.grossMode) return;
        var mdays = monthlyDaysOf(state);
        if (to === 'day') {
          if (state.grossMode === 'call') {
            state.daySales = Math.round(state.callsPerDay * state.avgFare);
          } else if (state.grossMode === 'month') {
            state.daySales = mdays > 0 ? Math.round(state.monthSales / mdays) : state.daySales;
          }
        } else if (to === 'month') {
          var dayG = (state.grossMode === 'call') ? state.callsPerDay * state.avgFare : state.daySales;
          state.monthSales = Math.round(dayG * mdays);
        } else if (to === 'call') {
          var dayG2 = (state.grossMode === 'month')
            ? (mdays > 0 ? state.monthSales / mdays : 0)
            : state.daySales;
          var fare = state.avgFare > 0 ? state.avgFare : 24000;
          state.avgFare = fare;
          state.callsPerDay = Math.round((dayG2 / fare) * 10) / 10;
        }
        state.grossMode = to;
        clearPreset();
        syncInputs();
        commit();
      });
    });

    /* 주 근무일수 */
    all('[data-weekdays]').forEach(function (b) {
      on(b, 'click', function () {
        state.weekDays = Number(b.getAttribute('data-weekdays')) || 1;
        if (state.monthMode === 'days') {
          state.monthDays = Math.max(1, Math.round(state.weekDays * WEEKS_PER_MONTH));
        }
        clearPreset();
        syncInputs();
        commit();
      });
    });

    /* 월 환산 방식 */
    all('[data-monthmode]').forEach(function (b) {
      on(b, 'click', function () {
        var to = b.getAttribute('data-monthmode');
        if (to === state.monthMode) return;
        if (to === 'days') {
          state.monthDays = Math.max(1, Math.round(state.weekDays * WEEKS_PER_MONTH));
        }
        state.monthMode = to;
        clearPreset();
        syncInputs();
        commit();
      });
    });

    /* 단순 칩(수수료·세금·매출·단가·변동비·고정비·시간) */
    function bindChip(attr, key, opt) {
      var o = opt || {};
      all('[' + attr + ']').forEach(function (b) {
        on(b, 'click', function () {
          var v = Number(b.getAttribute(attr));
          if (!isFinite(v)) v = 0;
          state[key] = v;
          if (o.extra) o.extra(v);
          clearPreset();
          syncInputs();
          commit();
        });
      });
    }

    bindChip('data-fee', 'feeRate');
    bindChip('data-tax', 'taxRate');
    bindChip('data-daysales', 'daySales');
    bindChip('data-fare', 'avgFare');
    bindChip('data-km', 'kmPerDay');
    bindChip('data-eff', 'fuelEff');
    bindChip('data-price', 'fuelPrice');
    bindChip('data-transport', 'transportPerDay');
    bindChip('data-meal', 'mealPerDay');
    bindChip('data-ins', 'insurance');
    bindChip('data-maint', 'maint');
    bindChip('data-app', 'appFee');
    bindChip('data-hours', 'workHours');

    /* 프리셋 */
    all('[data-preset]').forEach(function (b) {
      on(b, 'click', function () {
        var p = PRESETS[b.getAttribute('data-preset')];
        if (!p) return;
        Object.keys(p).forEach(function (k) { state[k] = p[k]; });
        state.preset = b.getAttribute('data-preset');
        syncInputs();
        commit();
        toast('예시 값을 넣었어요 · 내 숫자로 바꿔 보세요');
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
        state.preset = 'daeri';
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
