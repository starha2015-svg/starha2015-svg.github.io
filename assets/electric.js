/* =========================================================
   전기요금 누진제·겨울 난방 전기세 계산기 — electric.js
   기준: 한국전력 주택용 전력 요금표(2026년 10월 1일 적용)
        · 기후환경요금 9원/kWh · 연료비조정단가 2026년 4분기 +5원/kWh
        · 전력산업기반기금 2.7%(2025년 7월 사용분부터) · 부가세 10%
   외부 라이브러리 없음. 모든 계산은 입력 즉시 브라우저에서 수행.
   ========================================================= */
(function () {
  'use strict';

  var STORE_KEY = 'electricbill.v1';
  var CAP = 20000;              /* kWh 입력 상한 */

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
  function kWhStr(v) { return numStr(v, 1) + 'kWh'; }
  function rateStr(v) { return numStr(v, 1) + '원'; }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  /* ---------------- 요금표 (2026년 10월 1일 적용) ---------------- */

  var TARIFF = {
    low: {
      label: '주택용 저압',
      basic: [910, 1600, 7300],
      rate: [120.0, 214.6, 307.3],
      sup: 736.2
    },
    high: {
      label: '주택용 고압',
      basic: [730, 1260, 6060],
      rate: [105.0, 174.0, 242.3],
      sup: 601.3
    }
  };

  var CLIMATE_RATE = 9;         /* 기후환경요금 원/kWh */
  var FUND_RATE = 0.027;        /* 전력산업기반기금 (2025.7 사용분부터) */
  var SUPER_FROM = 1000;        /* 슈퍼유저 기준 kWh */

  var DISCOUNT_CAP = { family: 16000, w16: 16000, w10: 10000, w8: 8000 };
  var DISCOUNT_SUMMER = { w16: 20000, w10: 12000, w8: 10000 };

  var APPL = {
    none:    { label: '쓰지 않음',            w: 0 },
    blanket: { label: '전기장판',             w: 180 },
    heater:  { label: 'PTC 온풍기·히터',      w: 1500 },
    dryer:   { label: '미니건조기',           w: 700 },
    ac:      { label: '에어컨',               w: 1200 },
    pc:      { label: '게이밍 PC',            w: 400 }
  };

  var SEASON_LABEL = {
    other: '기타계절(3~6·9~11월)',
    winter: '동계(12~2월)',
    summer: '하계(7~8월)'
  };

  /* ---------------- 계산 ---------------- */

  function bounds(season) {
    return season === 'summer' ? [300, 450] : [200, 400];
  }

  function isSuperSeason(season) {
    return season === 'summer' || season === 'winter';
  }

  function discountAmount(total, s) {
    if (!s.discount || s.discount === 'none') return 0;
    var summer = s.season === 'summer';
    if (s.discount === 'family') {
      return Math.min(Math.floor(total * 0.30), 16000);
    }
    var cap = (summer && DISCOUNT_SUMMER[s.discount]) ? DISCOUNT_SUMMER[s.discount] : DISCOUNT_CAP[s.discount];
    return Math.min(Math.floor(total), Math.floor(cap));
  }

  function calc(s, usage) {
    var u = Math.max(0, usage);
    var t = TARIFF[s.home] || TARIFF.low;
    var bd = bounds(s.season);

    var basic, tier;
    if (u <= bd[0]) { basic = t.basic[0]; tier = 1; }
    else if (u <= bd[1]) { basic = t.basic[1]; tier = 2; }
    else { basic = t.basic[2]; tier = 3; }

    var k1 = Math.min(u, bd[0]);
    var k2 = Math.min(Math.max(u - bd[0], 0), bd[1] - bd[0]);
    var over = Math.max(u - bd[1], 0);
    var kSuper = isSuperSeason(s.season) ? Math.max(u - SUPER_FROM, 0) : 0;
    var k3 = over - kSuper;

    var e1 = k1 * t.rate[0];
    var e2 = k2 * t.rate[1];
    var e3 = k3 * t.rate[2];
    var es = kSuper * t.sup;
    var energy = Math.floor(e1 + e2 + e3 + es);

    var climate = Math.floor(u * CLIMATE_RATE);
    var fuelAmt = Math.floor(u * s.fuel);
    var total = basic + energy + climate + fuelAmt;

    var discount = discountAmount(total, s);
    var base = Math.max(0, total - discount);
    var vat = Math.round(base * 0.10);
    var fund = Math.floor(base * FUND_RATE / 10) * 10;
    var charge = Math.floor((base + vat + fund) / 10) * 10;

    return {
      usage: u, home: s.home, season: s.season,
      tier: tier, superUser: kSuper > 0,
      bounds: bd, basic: basic,
      k1: k1, k2: k2, k3: k3, kSuper: kSuper,
      e1: e1, e2: e2, e3: e3, es: es, energy: energy,
      climate: climate, fuelAmt: fuelAmt, total: total,
      discount: discount, base: base, vat: vat, fund: fund, charge: charge,
      avg: u > 0 ? charge / u : 0,
      /* 지금 1kWh를 더 쓸 때(또는 줄일 때) 붙는 단가: 1,000kWh를 넘었으면 슈퍼유저 단가 */
      topRate: (tier === 3 && kSuper > 0) ? t.sup : t.rate[tier - 1],
      marginal: ((tier === 3 && kSuper > 0) ? t.sup : t.rate[tier - 1]) + CLIMATE_RATE + (s.fuel || 0)
    };
  }

  function addedKwh(s) {
    if (!s.appliance || s.appliance === 'none') return 0;
    var w = Math.max(0, s.watt);
    var h = Math.max(0, s.hours);
    var d = Math.max(0, s.days);
    return w * h * d / 1000;
  }

  /* ---------------- state ---------------- */

  var PRESETS = {
    studio: { home: 'low',  season: 'winter', usage: 180, discount: 'none' },
    winter: { home: 'low',  season: 'winter', usage: 420, discount: 'none' },
    apt:    { home: 'high', season: 'winter', usage: 350, discount: 'none' }
  };

  var DEFAULTS = {
    home: 'low',
    season: 'winter',
    usage: 180,
    appliance: 'heater',
    watt: 1500,
    hours: 4,
    days: 30,
    discount: 'none',
    fuel: 5
  };

  var state = {};
  Object.keys(DEFAULTS).forEach(function (k) { state[k] = DEFAULTS[k]; });

  /* ---------------- 렌더 ---------------- */

  function tierLabel(r) {
    if (r.superUser) return '3단계 · 슈퍼유저';
    return r.tier + '단계';
  }

  function tierClass(r) {
    if (r.superUser) return 'lv-stop';
    if (r.tier === 3) return 'lv-danger';
    if (r.tier === 2) return 'lv-caution';
    return 'lv-safe';
  }

  function render() {
    var r = calc(state, state.usage);
    var add = addedKwh(state);
    var rAfter = calc(state, state.usage + add);

    /* 결과 카드 */
    setText('bill-val', numStr(r.charge, 0));

    var badge = $('tier-badge');
    if (badge) {
      badge.textContent = tierLabel(r);
      badge.className = 'v-badge ' + tierClass(r);
    }

    var exact = '기본·전력량·기후·연료 ' + won(r.total);
    if (r.discount > 0) exact += ' − 복지할인 ' + won(r.discount);
    exact += ' + 부가세 ' + won(r.vat) + ' + 전력기금 ' + won(r.fund);
    setText('bill-exact', exact);

    /* 누진 단계 미터 */
    var bd = r.bounds;
    var scaleMax = Math.max(600, Math.ceil((r.usage + 40) / 100) * 100);
    var w1 = bd[0] / scaleMax * 100;
    var w2 = (bd[1] - bd[0]) / scaleMax * 100;
    var w3 = (scaleMax - bd[1]) / scaleMax * 100;
    var seg1 = $('ts1'), seg2 = $('ts2'), seg3 = $('ts3');
    if (seg1) seg1.style.width = w1.toFixed(1) + '%';
    if (seg2) seg2.style.width = w2.toFixed(1) + '%';
    if (seg3) seg3.style.width = w3.toFixed(1) + '%';
    var needle = $('tier-needle');
    if (needle) needle.style.left = clamp(r.usage / scaleMax * 100, 0, 100).toFixed(1) + '%';
    setText('ts-l0', '0');
    setText('ts-l1', numStr(bd[0], 0));
    setText('ts-l2', numStr(bd[1], 0));
    setText('ts-l3', numStr(scaleMax, 0));

    /* 한 줄 판정 */
    var v = $('verdict');
    if (v) {
      var line, sub;
      if (r.tier === 1) {
        var left1 = bd[0] - r.usage;
        line = left1 <= 0
          ? '딱 1단계 끝이에요. <b>1kWh</b>만 더 쓰면 2단계로 넘어가요.'
          : '1단계 안이에요. <b>' + kWhStr(left1) + '</b> 더 쓰면 2단계로 올라가요.';
        sub = 'kWh당 평균 ' + numStr(r.avg, 0) + '원꼴 · 지금은 1kWh 더 쓸 때 약 ' + won(r.marginal) + '씩 붙어요.';
      } else if (r.tier === 2) {
        var left2 = bd[1] - r.usage;
        line = left2 <= 0
          ? '딱 2단계 끝이에요. <b>1kWh</b>만 더 쓰면 3단계로 넘어가요.'
          : '2단계예요. 3단계까지 <b>' + kWhStr(left2) + '</b> 남았어요.';
        sub = 'kWh당 평균 ' + numStr(r.avg, 0) + '원꼴 · 넘어가면 1kWh당 약 ' + won(r.marginal) + '씩 붙어요.';
      } else {
        line = '3단계예요. 여기서 1kWh 더 쓸 때마다 약 <b>' + won(r.marginal) + '</b>씩 붙어요.';
        sub = 'kWh당 평균 ' + numStr(r.avg, 0) + '원꼴'
          + (r.superUser ? ' · 1,000kWh 넘은 ' + kWhStr(r.kSuper) + '는 슈퍼유저 단가예요.' : '');
      }
      v.innerHTML = line + '<span class="vd-sub">' + esc(sub) + '</span>';
    }

    /* 모바일 하단 바 */
    setText('sb-val', numStr(r.charge, 0));
    setText('sb-level', tierLabel(r));

    renderAppliance(r, rAfter, add);
    renderBoost(r, add);
    renderBreakdown(r);
  }

  function renderAppliance(r, rAfter, add) {
    var box = $('appl-now-kwh');
    if (box) box.textContent = kWhStr(r.usage);
    setText('appl-after-kwh', kWhStr(rAfter.usage));
    setText('c-now', won(r.charge));
    setText('c-after', won(rAfter.charge));

    var maxV = Math.max(r.charge, rAfter.charge, 1);
    var b1 = $('bar-now'), b2 = $('bar-after');
    if (b1) b1.style.width = (r.charge / maxV * 100).toFixed(1) + '%';
    if (b2) b2.style.width = (rAfter.charge / maxV * 100).toFixed(1) + '%';

    var diff = rAfter.charge - r.charge;
    var dEl = $('appl-diff');
    if (dEl) {
      if (add <= 0) {
        dEl.innerHTML = '가전을 고르면 <b>이만큼 더 나오는지</b> 바로 계산해 드려요.';
      } else {
        var rate = (diff / add);
        var tierJump = rAfter.tier > r.tier;
        var superJump = !r.superUser && rAfter.superUser;
        dEl.innerHTML = '+ ' + kWhStr(add) + ' 쓰면 한 달에 <span class="up">+'
          + numStr(diff, 0) + '원</span> 더 나와요.'
          + '<br>추가된 1kWh당 평균 ' + numStr(rate, 0) + '원꼴'
          + (tierJump
            ? ' · 누진 ' + r.tier + '단계 → ' + rAfter.tier + '단계로 올라가서 붙는 몫이 커졌어요.'
            : superJump
              ? ' · 1,000kWh를 넘어 슈퍼유저 단가(736.2원)가 붙었어요.'
              : ' · 같은 ' + (r.superUser ? '슈퍼유저 구간' : r.tier + '단계') + ' 안이라 구간 단가가 안 올라요(부가세·기금 포함 금액).');
      }
    }

    /* 입력 카드 쪽 요약 박스 */
    var jb = $('appl-judge');
    if (jb) {
      if (add <= 0) {
        jb.className = 'appl-box is-zero';
        jb.innerHTML = '<div class="ab-top"><span class="ab-lbl">추가되는 사용량</span>'
          + '<span class="ab-val">0kWh</span></div>'
          + '<p class="ab-sub">가전을 고르고 하루 사용시간·일수를 넣으면 한 달에 몇 kWh가 늘어나는지 계산해요.</p>';
      } else {
        var extra = diff;
        jb.className = 'appl-box';
        jb.innerHTML = '<div class="ab-top"><span class="ab-lbl">한 달 추가 사용량</span>'
          + '<span class="ab-val">' + kWhStr(add) + '</span></div>'
          + '<p class="ab-sub">' + esc(APPL[state.appliance] ? APPL[state.appliance].label : '가전')
          + ' ' + numStr(state.watt, 0) + 'W × ' + numStr(state.hours, 1) + '시간 × ' + numStr(state.days, 0) + '일 = '
          + kWhStr(add) + ' · 예상 추가 요금 <b>' + won(extra) + '</b></p>';
      }
    }
  }

  function renderBreakdown(r) {
    var rows = [];
    var t = TARIFF[r.home];
    var bd = r.bounds;

    rows.push({
      name: '기본요금',
      desc: r.tier + '단계 (' + (r.tier === 1 ? bd[0] + 'kWh 이하' : r.tier === 2 ? bd[0] + '~' + bd[1] + 'kWh' : bd[1] + 'kWh 초과') + ')',
      val: won(r.basic)
    });
    if (r.k1 > 0) {
      rows.push({
        name: '1단계 전력량요금',
        desc: kWhStr(r.k1) + ' × ' + rateStr(t.rate[0]),
        val: won(r.e1)
      });
    }
    if (r.k2 > 0) {
      rows.push({
        name: '2단계 전력량요금',
        desc: kWhStr(r.k2) + ' × ' + rateStr(t.rate[1]),
        val: won(r.e2)
      });
    }
    if (r.k3 > 0) {
      rows.push({
        name: '3단계 전력량요금',
        desc: kWhStr(r.k3) + ' × ' + rateStr(t.rate[2]),
        val: won(r.e3)
      });
    }
    if (r.kSuper > 0) {
      rows.push({
        name: '슈퍼유저 요금',
        desc: kWhStr(r.kSuper) + ' × ' + rateStr(t.sup) + ' (1,000kWh 초과분)',
        val: won(r.es)
      });
    }
    rows.push({ name: '기후환경요금', desc: kWhStr(r.usage) + ' × ' + rateStr(CLIMATE_RATE), val: won(r.climate) });
    rows.push({ name: '연료비조정액', desc: kWhStr(r.usage) + ' × ' + (state.fuel >= 0 ? '+' : '−') + rateStr(Math.abs(state.fuel)), val: won(r.fuelAmt) });
    rows.push({ name: '= 전기요금계', val: won(r.total), total: true });
    if (r.discount > 0) {
      rows.push({
        name: '− 복지할인',
        desc: r.season === 'summer' ? '여름철 한도 적용' : '한도 적용',
        val: won(r.discount),
        cls: 'minus'
      });
    }
    rows.push({ name: '부가가치세', desc: '요금계의 10% · 원 미만 반올림', val: won(r.vat) });
    rows.push({ name: '전력산업기반기금', desc: '요금계의 2.7% · 10원 미만 절사', val: won(r.fund) });
    rows.push({ name: '= 청구 금액', desc: '10원 미만 절사', val: won(r.charge), total: true });

    var html = rows.map(function (row) {
      var cls = [];
      if (row.total) cls.push('total');
      return '<li' + (cls.length ? ' class="' + cls.join(' ') + '"' : '') + '>'
        + '<span class="kv-name">' + esc(row.name)
        + (row.desc ? ' <span class="kv-desc">' + esc(row.desc) + '</span>' : '') + '</span>'
        + '<span class="kv-val' + (row.cls === 'minus' ? ' minus' : '') + '">' + esc(row.val) + '</span>'
        + '</li>';
    }).join('');
    setHTML('breakdown', html);

    var note = '전기요금계는 기본요금 + 전력량요금 + 기후환경요금 + 연료비조정액이에요. '
      + '전력량요금은 구간별로 나눠 더하고 원 미만을 버렸어요.';
    if (r.usage > 0) note += ' kWh당 평균 ' + numStr(r.avg, 0) + '원꼴이에요.';
    if (r.discount > 0) note += ' 복지할인은 전기요금계에서 먼저 빼고 부가세·기금을 계산했어요.';
    setText('breakdown-note', note);
  }

  function renderBoost(r, add) {
    var items = [];
    var bd = r.bounds;
    var t = TARIFF[r.home];

    /* 1. 구간 위치와 경계 */
    if (r.tier === 1) {
      var leftTo2 = bd[0] - r.usage;
      items.push({
        cls: 'good',
        title: leftTo2 <= 0 ? '딱 1단계 끝 — 1kWh만 더 쓰면 2단계' : '1단계 — ' + kWhStr(leftTo2) + ' 여유 있어요',
        body: '1단계는 ' + bd[0] + 'kWh까지라 kWh당 ' + rateStr(t.rate[0]) + '으로 가장 싸요. '
          + (leftTo2 <= 0
            ? '딱 1단계 끝에 걸려 있어요. 1kWh만 더 쓰면 기본요금이 ' + won(t.basic[1] - t.basic[0])
              + ' 오르고, 그다음부터는 kWh당 ' + rateStr(t.rate[1]) + '이 붙어요.'
            : '여기서 ' + kWhStr(leftTo2) + '를 더 쓰면 기본요금이 ' + won(t.basic[1] - t.basic[0])
              + ' 오르고, 그다음부터는 kWh당 ' + rateStr(t.rate[1]) + '이 붙어요.')
      });
    } else if (r.tier === 2) {
      var leftTo3 = bd[1] - r.usage;
      var jumpBase = t.basic[2] - t.basic[1];
      items.push({
        cls: leftTo3 <= 40 ? 'warn' : '',
        title: leftTo3 <= 0 ? '딱 2단계 끝 — 1kWh만 더 쓰면 3단계' : '3단계까지 ' + kWhStr(leftTo3) + ' 남았어요',
        body: '넘어가면 기본요금이 ' + won(jumpBase) + ' 뛰고 전력량 단가가 ' + rateStr(t.rate[1])
          + '에서 ' + rateStr(t.rate[2]) + '으로 올라요. 지금은 1kWh 더 쓸 때 약 ' + won(r.marginal) + '씩 붙는 셈이에요.'
      });
    } else {
      var back = r.usage - bd[1];
      var saveBack = r.charge - calc(state, bd[1]).charge;
      items.push({
        cls: 'warn',
        title: '이미 3단계 — ' + kWhStr(back) + ' 넘었어요',
        body: '1kWh 줄일 때마다 약 ' + won(r.marginal) + '씩 줄어요. '
          + kWhStr(back) + '를 줄여 2단계(' + bd[1] + 'kWh)까지 내리면 한 달에 약 <em>' + won(saveBack) + '</em> 아껴요.'
      });
    }

    /* 2. 슈퍼유저 */
    if (isSuperSeason(r.season)) {
      if (r.superUser) {
        items.push({
          cls: 'warn',
          title: '슈퍼유저 구간 ' + kWhStr(r.kSuper) + '',
          body: '7~8월과 12~2월에는 한 달 1,000kWh를 넘는 부분에 ' + rateStr(t.sup)
            + '이 붙어요. 1,000kWh 아래로 내리면 이 몫이 통째로 빠져요.'
        });
      } else if (r.usage >= 850) {
        items.push({
          cls: 'warn',
          title: '슈퍼유저까지 ' + kWhStr(1000 - r.usage) + '',
          body: '1,000kWh를 넘으면 넘는 부분에 ' + rateStr(t.sup) + '이 붙어요.'
        });
      }
    } else {
      items.push({
        cls: '',
        title: '슈퍼유저는 하계·동계에만',
        body: '1,000kWh를 넘는 부분에 붙는 슈퍼유저 요금(' + rateStr(t.sup) + ')은 7~8월과 12~2월에만 적용돼요.'
      });
    }

    /* 3. 가전 시뮬레이터 결과 */
    if (add > 0) {
      var rAfter = calc(state, state.usage + add);
      var diff = rAfter.charge - r.charge;
      var tierJump = rAfter.tier > r.tier;
      var superJump = !r.superUser && rAfter.superUser;
      items.push({
        cls: (tierJump || superJump) ? 'warn' : '',
        title: '가전 하나 더 쓰면 +' + numStr(diff, 0) + '원',
        body: (APPL[state.appliance] ? APPL[state.appliance].label : '가전') + ' ' + numStr(state.watt, 0) + 'W를 하루 '
          + numStr(state.hours, 1) + '시간, ' + numStr(state.days, 0) + '일 쓰면 ' + kWhStr(add) + '가 늘어요. '
          + (tierJump
            ? '누진 ' + r.tier + '단계에서 ' + rAfter.tier + '단계로 올라가면서 추가된 1kWh당 ' + numStr(diff / add, 0) + '원꼴이 됐어요.'
            : superJump
              ? '1,000kWh를 넘어서 슈퍼유저 단가가 붙었고, 추가된 1kWh당 ' + numStr(diff / add, 0) + '원꼴이 됐어요.'
              : '같은 ' + (r.superUser ? '슈퍼유저 구간' : r.tier + '단계') + ' 안이라 추가된 1kWh당 ' + numStr(diff / add, 0) + '원꼴이에요(부가세·기금 포함).')
      });
    }

    /* 4. 복지할인 */
    if (!r.discount) {
      items.push({
        cls: '',
        title: '복지할인, 신청했는지 확인해 보세요',
        body: '생계·의료급여 수급자, 심한 장애인, 유공자는 월 16,000원(여름철 20,000원), 주거·교육급여 수급자는 월 10,000원, '
          + '차상위계층은 월 8,000원을 깎아 줘요. 자녀 3명 이상·가구원 5명 이상·출산 가구는 요금의 30%(월 16,000원 한도)예요. '
          + '자격이 돼도 신청하지 않으면 적용되지 않으니 한전 123이나 한전ON에서 신청하세요.'
      });
    } else {
      items.push({
        cls: 'good',
        title: '복지할인 ' + won(r.discount) + ' 반영했어요',
        body: '할인은 전기요금계에서 먼저 빠지고, 부가세와 전력기금은 할인 후 금액에 붙어요. '
          + (r.season === 'summer' ? '지금은 여름철 한도(6월 1일~8월 31일)를 넣었어요.' : '여름철(6월 1일~8월 31일)에는 한도가 올라가요.')
      });
    }

    /* 5. 실제 1kWh 가격 */
    items.push({
      cls: '',
      title: '고지서의 1kWh는 단가보다 비싸요',
      body: '구간 단가에 기후환경요금 ' + rateStr(CLIMATE_RATE) + '과 연료비조정 ' + (state.fuel >= 0 ? '+' : '−') + rateStr(Math.abs(state.fuel))
        + '이 더 붙고, 마지막에 부가세 10%·전력기금 2.7%가 붙어요. 지금 쓰는 양에서는 1kWh당 약 ' + won(r.marginal * 1.127) + '꼴이에요.'
    });

    var html = items.map(function (it) {
      return '<li' + (it.cls ? ' class="' + it.cls + '"' : '') + '>'
        + '<b>' + esc(it.title) + '</b>' + it.body + '</li>';
    }).join('');
    setHTML('boost-list', html);
  }

  /* ---------------- 복사 ---------------- */

  function copyText() {
    var r = calc(state, state.usage);
    var add = addedKwh(state);
    var rAfter = calc(state, state.usage + add);
    var L = [];
    L.push('[전기요금 계산기 · 2026년 한전 주택용 요금표]');
    L.push(TARIFF[r.home].label + ' · ' + SEASON_LABEL[r.season] + ' · ' + kWhStr(r.usage));
    L.push('예상 청구액 ' + won(r.charge) + ' (' + tierLabel(r) + ', kWh당 평균 ' + numStr(r.avg, 0) + '원)');
    L.push('');
    L.push('· 기본요금 ' + won(r.basic));
    if (r.k1 > 0) L.push('· 1단계 ' + kWhStr(r.k1) + ' × ' + rateStr(TARIFF[r.home].rate[0]) + ' = ' + won(r.e1));
    if (r.k2 > 0) L.push('· 2단계 ' + kWhStr(r.k2) + ' × ' + rateStr(TARIFF[r.home].rate[1]) + ' = ' + won(r.e2));
    if (r.k3 > 0) L.push('· 3단계 ' + kWhStr(r.k3) + ' × ' + rateStr(TARIFF[r.home].rate[2]) + ' = ' + won(r.e3));
    if (r.kSuper > 0) L.push('· 슈퍼유저 ' + kWhStr(r.kSuper) + ' × ' + rateStr(TARIFF[r.home].sup) + ' = ' + won(r.es));
    L.push('· 기후환경요금 ' + won(r.climate) + ' · 연료비조정액 ' + won(r.fuelAmt));
    L.push('· 전기요금계 ' + won(r.total));
    if (r.discount > 0) L.push('· 복지할인 −' + won(r.discount));
    L.push('· 부가가치세 ' + won(r.vat) + ' · 전력기금 ' + won(r.fund));
    if (add > 0) {
      L.push('');
      L.push('[' + (APPL[state.appliance] ? APPL[state.appliance].label : '가전') + ' 더 쓰면]');
      L.push(numStr(state.watt, 0) + 'W × ' + numStr(state.hours, 1) + '시간 × ' + numStr(state.days, 0) + '일 = ' + kWhStr(add));
      L.push(rAfter.usage + 'kWh → ' + won(rAfter.charge) + ' (한 달 +' + numStr(rAfter.charge - r.charge, 0) + '원)');
    }
    L.push('');
    L.push('starha2015-svg.github.io/electric-bill.html');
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

      ['usage', 'watt', 'hours', 'days', 'fuel'].forEach(function (k) {
        if (d[k] === undefined) return;
        state[k] = (k === 'fuel')
          ? clamp(parseNum(d[k]), -10, 10)
          : clamp(parseNum(d[k]), 0, k === 'usage' ? CAP : 100000);
      });
      if (d.home === 'low' || d.home === 'high') state.home = d.home;
      if (d.season === 'other' || d.season === 'winter' || d.season === 'summer') state.season = d.season;
      if (d.appliance && APPL[d.appliance]) state.appliance = d.appliance;
      if (d.discount && DISCOUNT_CAP[d.discount]) state.discount = d.discount;
      else if (d.discount === 'none' || d.discount === '') state.discount = 'none';
    } catch (e) { /* 무시 */ }
  }

  /* ---------------- 입력 동기화 ---------------- */

  var NUM_FIELDS = [
    ['g-usage', 'usage'],
    ['g-watt', 'watt'],
    ['g-hours', 'hours'],
    ['g-days', 'days'],
    ['g-fuel', 'fuel']
  ];

  function setNum(id, v, dec) {
    var el = $(id);
    if (el && document.activeElement !== el) el.value = numStr(v, dec == null ? 0 : dec);
  }

  function syncInputs() {
    setNum('g-usage', state.usage, 1);
    setNum('g-watt', state.watt, 0);
    setNum('g-hours', state.hours, 1);
    setNum('g-days', state.days, 0);
    setNum('g-fuel', state.fuel, 1);

    all('[data-home]').forEach(function (r) {
      r.checked = (r.value === state.home);
    });
    all('[data-season]').forEach(function (r) {
      r.checked = (r.value === state.season);
    });
    all('[data-discount]').forEach(function (r) {
      r.checked = (r.value === state.discount);
    });
    var sel = $('g-appl');
    if (sel) sel.value = state.appliance;

    all('[data-usage]').forEach(function (b) {
      b.classList.toggle('is-on', Number(b.getAttribute('data-usage')) === state.usage);
    });
    all('[data-hours]').forEach(function (b) {
      b.classList.toggle('is-on', Number(b.getAttribute('data-hours')) === state.hours);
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
        state[key] = (key === 'fuel')
          ? clamp(parseNum(el.value), -10, 10)
          : clamp(parseNum(el.value), 0, key === 'usage' ? CAP : 100000);
        clearPreset();
        commit();
      });
      on(el, 'blur', function () {
        el.value = numStr(state[key], key === 'usage' || key === 'hours' || key === 'fuel' ? 1 : 0);
        commit();
      });
      on(el, 'focus', function () { el.select(); });
    });

    all('[data-home]').forEach(function (r) {
      on(r, 'change', function () {
        if (!this.checked) return;
        state.home = this.value;
        clearPreset();
        commit();
      });
    });

    all('[data-season]').forEach(function (r) {
      on(r, 'change', function () {
        if (!this.checked) return;
        state.season = this.value;
        clearPreset();
        commit();
      });
    });

    all('[data-discount]').forEach(function (r) {
      on(r, 'change', function () {
        if (!this.checked) return;
        state.discount = this.value;
        clearPreset();
        commit();
      });
    });

    var sel = $('g-appl');
    on(sel, 'change', function () {
      state.appliance = sel.value;
      var a = APPL[state.appliance];
      if (a && a.w > 0) state.watt = a.w;
      clearPreset();
      syncInputs();
      commit();
    });

    all('[data-usage]').forEach(function (b) {
      on(b, 'click', function () {
        state.usage = Number(b.getAttribute('data-usage')) || 0;
        clearPreset();
        syncInputs();
        commit();
      });
    });

    all('[data-hours]').forEach(function (b) {
      on(b, 'click', function () {
        state.hours = Number(b.getAttribute('data-hours')) || 0;
        clearPreset();
        syncInputs();
        commit();
      });
    });

    all('[data-preset]').forEach(function (b) {
      on(b, 'click', function () {
        var p = PRESETS[b.getAttribute('data-preset')];
        if (!p) return;
        Object.keys(p).forEach(function (k) { state[k] = p[k]; });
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
