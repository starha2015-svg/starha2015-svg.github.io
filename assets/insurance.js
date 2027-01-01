/* =========================================================
   4대보험 · 지역가입자 보험료 계산기 — insurance.js
   기준: 2027년 1월 적용 요율 (2026년 요율과 비교)
     · 국민연금: 2026 9.5%(각 4.75%) → 2027 10.0%(각 5.0%)
       기준소득월액 41만~659만 원 (2026.7~2027.6 고시, 2027.7분부터 미고시)
     · 건강보험: 7.19% (2026·2027 동결, 근로자 3.595%)
       직장 상한(노사 합산) 2026 9,183,480 → 2027 9,431,580 / 하한 20,160
       지역 상한 2026 4,591,740 → 2027 4,715,790 / 하한 20,160
     · 장기요양: 2026 0.9448%(건보의 13.14%) → 2027 0.9994%(건보의 13.90%)
     · 고용보험 실업급여: 2026 1.8%(각 0.9%) → 2027 2.0%(각 1.0%)
       사업주 고용안정·직업능력개발 0.25%(150인 미만) — 사업주만
     · 산재보험: 업종별 평균 1.47% (사업종류별 1.41% + 출퇴근재해 0.06%) — 사업주만
     · 지역가입자 건강보험: 소득월액 × 7.19% + 재산점수 × 211.5원
       재산 기본공제 1억 원, 전월세는 (보증금 + 월세×40) × 30%
   외부 라이브러리 없음. 모든 계산은 입력 즉시 브라우저에서 수행.
   ========================================================= */
(function () {
  'use strict';

  var STORE_KEY = 'insurancecalc.v1';
  var PENSION_MIN = 410000;
  var PENSION_MAX = 6590000;
  var PROP_DEDUCT = 100000000;
  var MONEY_CAP = 1000000000000; /* 1조 원 */
  var SALARY_CAP = 1000000000;   /* 10억 원 */

  /* 재산등급별 점수 — 국민건강보험법 시행령 [별표 4] (2024.5.7 개정, 60등급)
     각 항목: [재산금액 상한(만원), 점수] — 공제 후 금액 기준 */
  var PROP_GRADES = [
    [450, 22], [900, 44], [1350, 66], [1800, 97], [2250, 122], [2700, 146],
    [3150, 171], [3600, 195], [4050, 219], [4500, 244], [5020, 268], [5590, 294],
    [6220, 320], [6930, 344], [7710, 365], [8590, 386], [9570, 412], [10700, 439],
    [11900, 465], [13300, 490], [14800, 516], [16400, 535], [18300, 559], [20400, 586],
    [22700, 611], [25300, 637], [28100, 659], [31300, 681], [34900, 706], [38800, 731],
    [43200, 757], [48100, 785], [53600, 812], [59700, 841], [66500, 881], [74000, 921],
    [82400, 961], [91800, 1001], [103000, 1041], [114000, 1091], [127000, 1141], [142000, 1191],
    [158000, 1241], [176000, 1291], [196000, 1341], [218000, 1391], [242000, 1451], [270000, 1511],
    [300000, 1571], [330000, 1641], [363000, 1711], [399300, 1781], [439230, 1851], [483153, 1921],
    [531468, 1991], [584615, 2061], [643077, 2131], [707385, 2201], [778124, 2271], [Infinity, 2341]
  ];

  var TERMS = {
    2026: {
      year: 2026,
      pensionTotal: 9.5, pensionHalf: 4.75,
      health: 7.19, healthHalf: 3.595,
      ltcRate: 0.9448, ltcOfHealthPct: 13.14,
      unempEmp: 0.9, unempEr: 0.9, stabEr: 0.25,
      healthCapTotal: 9183480, healthFloorTotal: 20160,
      localCap: 4591740, localFloor: 20160,
      pointValue: 211.5
    },
    2027: {
      year: 2027,
      pensionTotal: 10.0, pensionHalf: 5.0,
      health: 7.19, healthHalf: 3.595,
      ltcRate: 0.9994, ltcOfHealthPct: 13.90,
      unempEmp: 1.0, unempEr: 1.0, stabEr: 0.25,
      healthCapTotal: 9431580, healthFloorTotal: 20160,
      localCap: 4715790, localFloor: 20160,
      pointValue: 211.5
    }
  };

  var INCOME_TYPES = {
    business: { name: '사업소득·프리랜서', ratio: 1, shortName: '사업소득', desc: '필요경비 뺀 사업소득 100% 반영' },
    work: { name: '근로소득 (알바 등)', ratio: 0.5, shortName: '근로소득', desc: '근로소득 50%만 반영' },
    pension: { name: '연금소득', ratio: 0.5, shortName: '연금소득', desc: '연금소득 50%만 반영' }
  };

  var INJURY_PRESETS = {
    '1.47': '업종 평균',
    '3.5': '건설업',
    '0.5': '금융·보험업'
  };

  /* ---------------- helpers ---------------- */

  function $(id) { return document.getElementById(id); }
  function on(el, ev, fn) { if (el) el.addEventListener(ev, fn); }
  function all(sel) { return Array.prototype.slice.call(document.querySelectorAll(sel)); }
  function setText(id, t) { var el = $(id); if (el) el.textContent = t; }
  function setHTML(id, h) { var el = $(id); if (el) el.innerHTML = h; }
  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }
  function floor10(v) { return Math.floor((v + 1e-7) / 10) * 10; }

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
  function pct(v, maxDec, minDec) {
    if (!isFinite(v)) return '0%';
    var mx = (maxDec == null) ? 2 : maxDec;
    var mn = (minDec == null) ? mx : minDec;
    var s = Number(v).toFixed(mx);
    if (mx > mn) {
      var parts = s.split('.');
      var frac = parts[1] || '';
      while (frac.length > mn && frac.charAt(frac.length - 1) === '0') frac = frac.slice(0, -1);
      s = frac.length ? parts[0] + '.' + frac : parts[0];
    }
    return s + '%';
  }
  function manwon(v) { return numStr(Math.round(v / 10000), 0); }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function gradeFor(excessWon) {
    if (excessWon <= 0) return { grade: 0, score: 0 };
    var man = excessWon / 10000;
    for (var i = 0; i < PROP_GRADES.length; i++) {
      if (man <= PROP_GRADES[i][0] + 1e-9) return { grade: i + 1, score: PROP_GRADES[i][1] };
    }
    return { grade: 60, score: 2341 };
  }

  /* ---------------- 프리셋·기본값 ---------------- */

  var PRESETS = {
    newbie: {
      preset: 'newbie', mode: 'employee', year: 2027,
      salary: 2800000, injuryRate: 1.47,
      annualIncome: 36000000, incomeType: 'business',
      property: 0, deposit: 0, rent: 0
    },
    freelancer: {
      preset: 'freelancer', mode: 'local', year: 2027,
      salary: 2800000, injuryRate: 1.47,
      annualIncome: 36000000, incomeType: 'business',
      property: 0, deposit: 0, rent: 0
    },
    owner: {
      preset: 'owner', mode: 'local', year: 2027,
      salary: 2800000, injuryRate: 1.47,
      annualIncome: 48000000, incomeType: 'business',
      property: 200000000, deposit: 0, rent: 0
    }
  };

  var DEFAULTS = {};
  Object.keys(PRESETS.newbie).forEach(function (k) { DEFAULTS[k] = PRESETS.newbie[k]; });

  var state = {};
  Object.keys(DEFAULTS).forEach(function (k) { state[k] = DEFAULTS[k]; });

  /* ---------------- 계산 ---------------- */

  function calcEmployee(salary, year, injuryRate) {
    var R = TERMS[year] || TERMS[2027];
    salary = Math.max(0, salary);
    var base = Math.floor(clamp(salary, PENSION_MIN, PENSION_MAX) / 1000) * 1000;

    var pensionEmp = floor10(base * R.pensionHalf / 100);
    var pensionEr = floor10(base * R.pensionHalf / 100);
    var pensionTotal = pensionEmp + pensionEr;

    var healthTotal = floor10(salary * R.health / 100);
    var capped = false, floored = false;
    if (healthTotal > R.healthCapTotal) { healthTotal = R.healthCapTotal; capped = true; }
    if (healthTotal < R.healthFloorTotal) { healthTotal = R.healthFloorTotal; floored = true; }
    var healthEmp = floor10(healthTotal / 2);
    var healthEr = healthTotal - healthEmp;

    var ltcTotal = floor10(healthTotal * R.ltcRate / R.health);
    var ltcEmp = floor10(ltcTotal / 2);
    var ltcEr = ltcTotal - ltcEmp;

    var unempEmp = floor10(salary * R.unempEmp / 100);
    var unempEr = floor10(salary * R.unempEr / 100);
    var stabEr = floor10(salary * R.stabEr / 100);
    var injuryEr = floor10(salary * injuryRate / 100);

    var empTotal = pensionEmp + healthEmp + ltcEmp + unempEmp;
    var erTotal = pensionEr + healthEr + ltcEr + unempEr + stabEr + injuryEr;
    var rate = salary > 0 ? empTotal / salary * 100 : 0;

    return {
      salary: salary, base: base,
      pensionEmp: pensionEmp, pensionEr: pensionEr, pensionTotal: pensionTotal,
      healthTotal: healthTotal, healthEmp: healthEmp, healthEr: healthEr,
      ltcTotal: ltcTotal, ltcEmp: ltcEmp, ltcEr: ltcEr,
      unempEmp: unempEmp, unempEr: unempEr, stabEr: stabEr, injuryEr: injuryEr,
      empTotal: empTotal, erTotal: erTotal, totalAll: empTotal + erTotal,
      rate: rate, capped: capped, floored: floored,
      cappable: base < PENSION_MAX && salary > PENSION_MAX,
      net: salary - empTotal
    };
  }

  function calcLocal(annualIncome, incomeType, propertyBase, deposit, rent, year) {
    var R = TERMS[year] || TERMS[2027];
    var it = INCOME_TYPES[incomeType] || INCOME_TYPES.business;
    annualIncome = Math.max(0, annualIncome);

    /* 재산: 재산세 과세표준 + 전월세 평가액 − 1억 원 공제 → 등급·점수 */
    var rentBase = Math.max(0, deposit) + Math.max(0, rent) * 40;
    var rentEval = rentBase * 0.30;
    var propertyTotal = Math.max(0, propertyBase) + rentEval;
    var excess = Math.max(0, propertyTotal - PROP_DEDUCT);
    var g = gradeFor(excess);
    var propertyPart = g.score * R.pointValue;

    /* 소득분: 소득월액 × 7.19% (근로·연금 50% 반영). 소득월액 28만 원 이하면 하한 20,160원 */
    var monthlyIncome = annualIncome / 12;
    var evalIncome = monthlyIncome * it.ratio;
    var incomePart = (evalIncome <= 280000) ? R.localFloor : evalIncome * R.health / 100;
    var incomePartShown = evalIncome * R.health / 100;

    var healthRaw = incomePart + propertyPart;
    var health = floor10(healthRaw);
    var capped = false;
    if (health > R.localCap) { health = R.localCap; capped = true; }
    if (health < R.localFloor) health = R.localFloor;

    var ltc = floor10(health * R.ltcRate / R.health);

    /* 국민연금 지역가입자: 기준소득월액(41만~659만) × 보험료율 전액 본인 */
    var penBase = Math.floor(clamp(annualIncome / 12, PENSION_MIN, PENSION_MAX) / 1000) * 1000;
    var pension = floor10(penBase * R.pensionTotal / 100);

    var total = pension + health + ltc;

    return {
      annualIncome: annualIncome, monthlyIncome: monthlyIncome, incomeType: incomeType,
      ratio: it.ratio, evalIncome: evalIncome,
      rentBase: rentBase, rentEval: rentEval, propertyTotal: propertyTotal,
      excess: excess, grade: g.grade, score: g.score,
      propertyPart: propertyPart, incomePart: incomePart, incomePartShown: incomePartShown,
      health: health, healthRaw: healthRaw, capped: capped,
      ltc: ltc, penBase: penBase, pension: pension,
      total: total, annualTotal: total * 12
    };
  }

  /* 피부양자 가능성 (소득·재산 요건 — 국민건강보험법 시행규칙 별표 1의2) */
  function pibuCheck(annualIncome, incomeType, propertyBase) {
    var incomeOK = annualIncome <= 20000000;
    var business = (incomeType === 'business');
    var businessOK = !business || annualIncome <= 5000000;
    var propBase = Math.max(0, propertyBase);
    var propOK = propBase <= 540000000 || (propBase <= 900000000 && annualIncome <= 10000000);

    var reasons = [];
    if (!incomeOK) reasons.push('연소득 ' + won(annualIncome) + '이 2,000만 원을 넘어요');
    if (!businessOK) reasons.push('사업소득이 연 500만 원을 넘어요(사업자등록이 없어도 사업소득 기준 초과)');
    if (!propOK) {
      if (propBase > 900000000) reasons.push('재산세 과세표준 ' + won(propBase) + '이 9억 원을 넘어요');
      else reasons.push('재산세 과세표준이 5.4억 원을 넘는데 연소득이 1,000만 원을 넘어요');
    }

    var level;
    if (incomeOK && businessOK && propOK) level = 'ok';
    else if (annualIncome <= 20000000 && propBase <= 900000000) level = 'warn';
    else level = 'off';

    return {
      level: level, incomeOK: incomeOK, businessOK: businessOK, propOK: propOK,
      reasons: reasons, propBase: propBase
    };
  }

  /* ---------------- 렌더 ---------------- */

  function render() {
    var R = TERMS[state.year];
    var otherYear = state.year === 2027 ? 2026 : 2027;
    var thisE = calcEmployee(state.salary, state.year, state.injuryRate);
    var thisL = calcLocal(state.annualIncome, state.incomeType, state.property, state.deposit, state.rent, state.year);
    var otherE = calcEmployee(state.salary, otherYear, state.injuryRate);
    var otherL = calcLocal(state.annualIncome, state.incomeType, state.property, state.deposit, state.rent, otherYear);

    /* 연도 안내 */
    setText('year-hint', state.year === 2027
      ? '2027년 1월 1일부터 국민연금 10.0% · 장기요양 0.9994%(건보의 13.90%) · 고용보험 2.0% 적용 (건강보험 7.19%는 동결)'
      : '2026년 요율 — 국민연금 9.5% · 건강보험 7.19% · 장기요양 0.9448%(건보의 13.14%) · 고용보험 1.8%');

    var isEmp = state.mode === 'employee';
    var c = isEmp ? thisE : thisL;
    var o = isEmp ? otherE : otherL;

    var badge = $('mode-badge');
    if (badge) badge.textContent = isEmp ? '직장가입자 · 근로자 부담' : '지역가입자 · 전액 본인';
    setText('result-eyebrow', isEmp ? '월급에서 빠지는 4대보험료' : '한 달에 내는 보험료 (전액 본인)');

    var big = isEmp ? c.empTotal : c.total;
    setText('big-val', numStr(big, 0));

    var bh = $('breakdown-hint');
    if (bh) bh.textContent = state.year + '년 1월 기준';
    setHTML('big-formula', isEmp
      ? '월급 <b>' + won(thisE.salary) + '</b> × 근로자 부담 — 국민연금 + 건강 + 장기요양 + 고용보험'
      : '국민연금 ' + won(thisL.pension) + ' + 건강보험 ' + won(thisL.health) + ' + 장기요양 ' + won(thisL.ltc));

    /* 통계 4칸 */
    if (isEmp) {
      setText('stat1-lbl', '국민연금 · 근로자 ' + pct(R.pensionHalf, 2, 1));
      setText('stat1-val', won(thisE.pensionEmp));
      setText('stat1-sub', '기준소득월액 ' + won(thisE.base) + (thisE.floored ? ' (하한)' : '') + (thisE.cappable || thisE.salary > PENSION_MAX ? ' (상한)' : '') + ' × ' + pct(R.pensionHalf, 2, 1));

      setText('stat2-lbl', '건강보험 + 장기요양');
      setText('stat2-val', won(thisE.healthEmp + thisE.ltcEmp));
      setText('stat2-sub', '건강 ' + won(thisE.healthEmp) + ' + 장기요양 ' + won(thisE.ltcEmp));

      setText('stat3-lbl', '고용보험 · 근로자');
      setText('stat3-val', won(thisE.unempEmp));
      setText('stat3-sub', '실업급여 ' + pct(R.unempEmp, 1, 1) + ' — 회사는 ' + pct(R.unempEr, 1, 1) + ' + 고용안정 ' + pct(R.stabEr, 2, 2) + ' = ' + pct(R.unempEr + R.stabEr, 2, 2) + ' 더 내요');

      setText('stat4-lbl', '회사(사업주) 부담 합계');
      setText('stat4-val', won(thisE.erTotal));
      setText('stat4-sub', '연금·건강 각 ' + pct(R.pensionHalf, 2, 1) + ' · 장기요양 ' + pct(R.ltcRate / 2, 4, 4) + ' + 고용 ' + pct(R.unempEr + R.stabEr, 2, 2) + ' + 산재 ' + pct(state.injuryRate, 2, 1));

      var diffE = thisE.empTotal - otherE.empTotal;
      setHTML('verdict', '4대보험료 떼고 <b>세전 실수령 ' + won(thisE.net) + '</b> (월급의 ' + pct(thisE.rate, 2, 2) + '가 보험료)'
        + '<span class="vd-sub">' + state.year + '년 요율 기준이에요. ' + otherYear + '년 요율'
        + (state.year === 2027 ? '이었다면 ' : '이면 ') + won(otherE.empTotal)
        + (diffE === 0 ? '로 차이 없어요.' : (diffE > 0 ? ' — ' + won(diffE) + ' 더 내요.' : ' — ' + won(-diffE) + ' 덜 내요.'))
        + ' 소득세·지방소득세는 여기서 더 빠져요.</span>');

      setText('sb-label', '4대보험료 합계 · 근로자 부담');
      setText('sb-val', numStr(thisE.empTotal, 0));
      setText('sb-level', '월급 대비 ' + pct(thisE.rate, 2, 2) + ' · 회사 부담 ' + won(thisE.erTotal));
    } else {
      setText('stat1-lbl', '국민연금 · 지역 ' + pct(R.pensionTotal, 1, 1));
      setText('stat1-val', won(thisL.pension));
      setText('stat1-sub', '기준소득월액 ' + won(thisL.penBase) + ' × ' + pct(R.pensionTotal, 1, 1));

      setText('stat2-lbl', '건강보험료');
      setText('stat2-val', won(thisL.health));
      setText('stat2-sub', '소득분 ' + won(floor10(thisL.incomePart)) + ' + 재산분 ' + won(floor10(thisL.propertyPart)));

      setText('stat3-lbl', '장기요양보험료');
      setText('stat3-val', won(thisL.ltc));
      setText('stat3-sub', '건강보험료의 ' + pct(R.ltcOfHealthPct, 2, 2) + ' (' + pct(R.ltcRate, 4, 4) + ')');

      setText('stat4-lbl', '재산점수 · 재산보험료');
      setText('stat4-val', thisL.grade > 0 ? (thisL.grade + '등급 · ' + numStr(thisL.score, 0) + '점') : '0점');
      setText('stat4-sub', thisL.grade > 0
        ? '공제 후 ' + won(thisL.excess) + ' × ' + numStr(R.pointValue, 1) + '원 = ' + won(floor10(thisL.propertyPart))
        : '재산 공제 1억 원 안이라 재산보험료 0원');

      var diffL = thisL.total - otherL.total;
      setHTML('verdict', '월 <b>' + won(thisL.total) + '</b> · 연 <b>' + won(thisL.annualTotal) + '</b> 부담해요'
        + '<span class="vd-sub">' + state.year + '년 요율 기준 — ' + otherYear + '년 요율'
        + (state.year === 2027 ? '이었다면 ' : '이면 ') + won(otherL.total)
        + (diffL === 0 ? '로 차이 없어요.' : (diffL > 0 ? '보다 월 ' + won(diffL) + ' 더 내요.' : '보다 월 ' + won(-diffL) + ' 덜 내요.'))
        + ' 고용보험·산재보험은 프리랜서·자영업자면 보통 내지 않아요.</span>');

      setText('sb-label', '월 보험료 합계 · 전액 본인');
      setText('sb-val', numStr(thisL.total, 0));
      setText('sb-level', '연 ' + won(thisL.annualTotal) + ' · 직장이면 본인 ' + won(calcEmployee(state.annualIncome / 12, state.year, state.injuryRate).empTotal));
    }

    /* 재산 계산 힌트 */
    if (isEmp) {
      /* 직장 모드에서는 숨김 */
    } else {
      var propHint;
      if (thisL.rentEval > 0) {
        propHint = '전월세 평가 ' + won(thisL.rentEval) + ' (보증금 ' + won(state.deposit) + ' + 월세 ' + won(state.rent) + '×40)'
          + ' → 재산 합계 ' + won(thisL.propertyTotal) + ' − 공제 1억 원 = ' + won(thisL.excess)
          + (thisL.grade > 0 ? ' → ' + thisL.grade + '등급 ' + thisL.score + '점 (' + won(floor10(thisL.propertyPart)) + ')' : ' → 공제 안이라 0원');
      } else {
        propHint = '재산 합계 ' + won(thisL.propertyTotal) + ' − 공제 1억 원 = ' + won(thisL.excess)
          + (thisL.grade > 0 ? ' → ' + thisL.grade + '등급 ' + thisL.score + '점 (' + won(floor10(thisL.propertyPart)) + ')' : ' → 1억 원 이하라 재산보험료 0원');
      }
      if (thisL.capped) propHint += ' · 지역가입자 월 상한(' + won(R.localCap) + ') 적용';
      setText('prop-hint', propHint);
    }

    renderPibu(thisL);
    renderTips(isEmp, thisE, thisL, otherE, otherL, otherYear, R);
    renderBreakdown(isEmp, thisE, thisL, R);
    renderCompare();
    renderYearTable(isEmp);
  }

  function renderPibu(L) {
    var p = pibuCheck(L.annualIncome, L.incomeType, state.property);
    var box = $('pibu-box');
    if (!box) return;
    var cls = p.level === 'ok' ? 'ok' : (p.level === 'warn' ? 'warn' : 'off');
    box.className = 'judge ' + cls;
    var title, body;
    if (p.level === 'ok') {
      title = '피부양자 가능성 있어요';
      body = '연소득 2,000만 원 이하 · 사업소득 요건 · 재산세 과표 5.4억 원 이하를 모두 충족해요. '
        + '직장가입자인 가족의 배우자·직계존비속 등 부양요건이 맞으면 피부양자로 등록해 지역 건강보험료를 아낄 수 있어요. '
        + '최종 자격은 공단 조회로 확인하세요.';
    } else if (p.level === 'warn') {
      title = '피부양자는 조건 확인이 필요해요';
      body = p.reasons.join(' · ') + '. 소득·재산이 경계라면 해마다 11월 반영 때 자격이 빠질 수 있어요. '
        + '국민연금은 피부양자여도 소득이 있으면 따로 내요.';
    } else {
      title = '피부양자로는 어려워요';
      body = p.reasons.join(' · ') + '. 지역가입자로 직접 건강보험료를 내야 해요. '
        + '피부양자 재산 요건은 재산세 과세표준(주택·건물·토지 등) 기준이라 전월세 보증금은 들어가지 않아요.';
    }
    setText('pibu-title', title);
    setHTML('pibu-body', body
      + '<br><span style="font-size:11.5px">소득 ' + (p.incomeOK ? '✓ 2,000만 원 이하' : '✗ 2,000만 원 초과')
      + ' · 사업소득 ' + (p.businessOK ? '✓' : '✗ 500만 원 초과')
      + ' · 재산 과표 ' + (p.propOK ? '✓' : '✗') + ' (' + won(p.propBase) + ')</span>');
  }

  /* ---------------- 팁 ---------------- */

  function renderTips(isEmp, E, L, Eo, Lo, otherYear, R) {
    var items = [];
    var diff = isEmp ? (E.empTotal - Eo.empTotal) : (L.total - Lo.total);
    var otherLabel = otherYear + '년';

    /* 1. 요율 인상 영향 */
    items.push({
      cls: diff > 0 ? 'warn' : 'good',
      title: state.year + '년 요율 vs ' + otherLabel,
      body: otherLabel + ' 요율로 계산하면 월 <em>' + won(isEmp ? Eo.empTotal : Lo.total) + '</em>인데, '
        + state.year + '년에는 <em>' + won(isEmp ? E.empTotal : L.total) + '</em>이에요. '
        + (diff > 0 ? '월 <em>' + won(diff) + '</em>(연 ' + won(diff * 12) + ') 더 내요. '
          : (diff < 0 ? '월 ' + won(-diff) + ' 덜 내요. ' : '차이 없어요. '))
        + '국민연금 0.5%p, 장기요양 0.055%p, 고용보험 실업급여 0.1%p가 오른 영향이에요.'
    });

    if (isEmp) {
      /* 2. 국민연금 상·하한 */
      if (E.salary > PENSION_MAX) {
        items.push({
          cls: '',
          title: '국민연금은 상한에서 멈춰요',
          body: '월급 ' + won(E.salary) + '이 기준소득월액 상한 659만 원을 넘어, 국민연금은 상한(659만 원) 기준 '
            + won(E.pensionEmp) + '만 내요. 상한을 넘는 월급 ' + won(E.salary - PENSION_MAX) + '에는 연금이 더 붙지 않아요.'
        });
      } else if (E.salary < PENSION_MIN) {
        items.push({
          cls: '',
          title: '국민연금 하한이 적용됐어요',
          body: '월급이 기준소득월액 하한 41만 원보다 낮아 41만 원 기준으로 계산했어요. 국민연금은 하한(' + won(PENSION_MIN) + ')부터 시작해요.'
        });
      } else {
        var room = PENSION_MAX - E.salary;
        items.push({
          cls: '',
          title: '국민연금 상한까지 여유',
          body: '기준소득월액 상한 659만 원까지 ' + won(room) + ' 여유가 있어요. 월급이 오르면 그만큼 국민연금도 오르고, 상한을 넘으면 연금은 월 '
            + won(floor10(PENSION_MAX * R.pensionHalf / 100)) + '에서 더 늘지 않아요.'
        });
      }

      /* 3. 회사가 내주는 돈 */
      items.push({
        cls: 'good',
        title: '회사가 따로 내는 돈은 월 ' + won(E.erTotal),
        body: '월급 ' + won(E.salary) + '에 회사 부담 ' + won(E.erTotal) + '을 더하면 회사가 쓰는 인건비는 월 <em>'
          + won(E.salary + E.erTotal) + '</em>(연 ' + won((E.salary + E.erTotal) * 12) + ')이에요. '
          + '고용보험 중 고용안정 ' + pct(R.stabEr, 2, 2) + '와 산재 ' + pct(state.injuryRate, 2, 1) + '는 회사만 내는 몫이에요.'
      });

      /* 4. 같은 연소득 지역가입자 비교 */
      var annual = E.salary * 12;
      var loc = calcLocal(annual, state.incomeType, state.property, state.deposit, state.rent, state.year);
      var gap = loc.total - E.empTotal;
      items.push({
        cls: gap > 0 ? 'warn' : '',
        title: '같은 연소득으로 프리랜서가 되면',
        body: '연 ' + won(annual) + ' 소득의 지역가입자(사업소득·재산 입력값 기준)는 월 <em>' + won(loc.total) + '</em>이에요. '
          + '직장가입자 본인 부담 ' + won(E.empTotal) + '보다 ' + (gap >= 0 ? won(gap) + ' 많아요' : won(-gap) + ' 적어요')
          + '. 회사가 내주던 몫을 내가 내야 하기 때문이에요.'
      });

      /* 5. 실수령·부담률 */
      items.push({
        cls: '',
        title: '부담률 ' + pct(E.rate, 2, 2) + ' · 4대보험 후 실수령 ' + won(E.net),
        body: '월급 ' + won(E.salary) + '에서 4대보험료 ' + won(E.empTotal) + '을 빼면 ' + won(E.net)
          + '이에요. 여기서 소득세·지방소득세를 더 빼니 통장에 들어오는 실수령은 이보다 조금 더 적어요.'
      });
    } else {
      /* 2. 피부양자 */
      var p = pibuCheck(L.annualIncome, L.incomeType, state.property);
      if (p.level === 'ok') {
        items.push({
          cls: 'good',
          title: '피부양자 가능성 있어요',
          body: '연소득 2,000만 원 이하, 사업소득 요건(연 500만 원 이하 또는 없음), 재산세 과표 5.4억 원 이하를 모두 충족해요. '
            + '직장가입자인 가족(배우자·직계존비속 등)의 부양요건만 맞으면 피부양자로 등록해 건강보험료를 안 낼 수 있어요. 최종 판정은 공단 조회로 확인하세요.'
        });
      } else if (p.level === 'warn') {
        items.push({
          cls: 'warn',
          title: '피부양자는 조건 확인이 필요해요',
          body: p.reasons.join(' · ') + '. 소득·재산이 경계라면 해마다 11월 소득·재산 반영 때 피부양자 자격이 빠질 수 있어요.'
        });
      } else {
        items.push({
          cls: 'warn',
          title: '피부양자로는 어려워요',
          body: p.reasons.join(' · ') + '. 이 경우 지역가입자로 직접 보험료를 내야 해요.'
        });
      }

      /* 3. 재산 공제·전월세 */
      if (L.propertyTotal <= PROP_DEDUCT) {
        var left = PROP_DEDUCT - L.propertyTotal;
        items.push({
          cls: '',
          title: '재산 공제 1억 원 안이에요',
          body: '재산 합계 ' + won(L.propertyTotal) + '이라 기본공제 1억 원까지 ' + won(left)
            + ' 남아요. 전세 보증금은 30%만 재산으로 잡혀요(예: 전세 2억 → 6,000만 원). 재산이 공제를 넘으면 등급별 점수 × 211.5원이 붙어요.'
        });
      } else {
        var nextStep = '';
        var excess = L.excess;
        /* 다음 등급까지 얼마 더 있으면 점수가 오르는지 */
        for (var gi = 0; gi < PROP_GRADES.length; gi++) {
          if (excess / 10000 <= PROP_GRADES[gi][0] + 1e-9) {
            var upperWon = PROP_GRADES[gi][0] * 10000;
            if (isFinite(upperWon) && upperWon > excess && gi < PROP_GRADES.length - 1) {
              nextStep = ' 재산이 ' + won(upperWon - excess) + ' 더 늘면 ' + (gi + 2) + '등급(' + PROP_GRADES[gi + 1][1] + '점)으로 올라가요.';
            }
            break;
          }
        }
        items.push({
          cls: '',
          title: '재산보험료 ' + won(floor10(L.propertyPart)) + ' (' + L.grade + '등급 ' + L.score + '점)',
          body: '재산 합계 ' + won(L.propertyTotal) + ' − 공제 1억 원 = ' + won(L.excess) + ' → ' + L.grade + '등급 '
            + L.score + '점 × ' + numStr(R.pointValue, 1) + '원. 재산을 줄이거나 전세로 옮기면 등급이 내려갈 수 있어요.' + nextStep
        });
      }

      /* 4. 국민연금 지역가입자 */
      if (L.penBase >= PENSION_MAX) {
        items.push({
          cls: '',
          title: '국민연금 상한 기준이에요',
          body: '연소득이 높아 기준소득월액 상한 659만 원이 적용돼 국민연금은 월 ' + won(L.pension) + '에서 더 늘지 않아요.'
        });
      } else if (L.penBase <= PENSION_MIN) {
        items.push({
          cls: '',
          title: '국민연금 하한 기준이에요',
          body: '소득이 적어도 국민연금은 하한 기준소득월액 41만 원으로 월 ' + won(L.pension) + '이 나와요. 소득이 정말 없으면 납부예외를 신청할 수 있어요.'
        });
      } else {
        items.push({
          cls: '',
          title: '국민연금은 소득의 ' + pct(R.pensionTotal, 1, 1) + ' 전액 본인',
          body: '기준소득월액 ' + won(L.penBase) + ' × ' + pct(R.pensionTotal, 1, 1) + ' = 월 ' + won(L.pension)
            + '이에요. 직장가입자는 회사와 절반씩 내지만 지역가입자는 전액 본인이 내요.'
        });
      }

      /* 5. 직장가입자와 비교 */
      var eSame = calcEmployee(L.annualIncome / 12, state.year, state.injuryRate);
      var gap2 = L.total - eSame.empTotal;
      items.push({
        cls: 'warn',
        title: '같은 소득 직장가입자와 비교',
        body: '연 ' + won(L.annualIncome) + '이면 직장가입자 본인 부담은 월 ' + won(eSame.empTotal) + ', 회사 부담은 ' + won(eSame.erTotal)
          + '이에요. 지역가입자는 회사 몫까지 본인이 내서 직장가입자 본인 부담보다 월 <em>' + won(gap2 > 0 ? gap2 : 0)
          + '</em> 더 내고, 연으로는 ' + won((gap2 > 0 ? gap2 : 0) * 12) + ' 차이예요.'
      });
    }

    var html = items.map(function (it) {
      return '<li' + (it.cls ? ' class="' + it.cls + '"' : '') + '>'
        + '<b>' + esc(it.title) + '</b>' + it.body + '</li>';
    }).join('');
    setHTML('boost-list', html);
  }

  /* ---------------- 상세 내역 ---------------- */

  function renderBreakdown(isEmp, E, L, R) {
    var rows = [];

    if (isEmp) {
      rows.push({
        name: '월급 (보수월액)',
        desc: '비과세를 뺀 세전 월급',
        val: won(E.salary)
      });
      rows.push({
        name: '국민연금 (근로자 ' + pct(R.pensionHalf, 2, 1) + ')',
        desc: '기준소득월액 ' + won(E.base) + ' × ' + pct(R.pensionHalf, 2, 1)
          + (E.salary > PENSION_MAX ? ' · 상한 659만 원 적용' : '') + (E.salary < PENSION_MIN ? ' · 하한 41만 원 적용' : ''),
        val: won(E.pensionEmp)
      });
      rows.push({
        name: '건강보험 (근로자 ' + pct(R.healthHalf, 3, 3) + ')',
        desc: '보수월액 × 7.19%의 절반' + (E.capped ? ' · 상한 적용' : ''),
        val: won(E.healthEmp)
      });
      rows.push({
        name: '장기요양 (근로자)',
        desc: '건강보험료 총액 ' + won(E.healthTotal) + ' × ' + pct(R.ltcOfHealthPct, 2, 2) + '의 절반',
        val: won(E.ltcEmp)
      });
      rows.push({
        name: '고용보험 (근로자)',
        desc: '실업급여 ' + pct(R.unempEmp, 1, 1) + ' (회사가 같은 금액을 따로 냄)',
        val: won(E.unempEmp)
      });
      rows.push({
        name: '근로자 부담 합계',
        desc: '월급에서 빠지는 4대보험료',
        val: won(E.empTotal),
        total: true
      });
      rows.push({
        name: '회사 부담 — 국민연금·건강·장기요양',
        desc: '국민연금 ' + won(E.pensionEr) + ' + 건강 ' + won(E.healthEr) + ' + 장기요양 ' + won(E.ltcEr),
        val: won(E.pensionEr + E.healthEr + E.ltcEr)
      });
      rows.push({
        name: '회사 부담 — 고용보험·산재',
        desc: '실업급여 ' + won(E.unempEr) + ' + 고용안정 ' + won(E.stabEr) + ' + 산재 ' + pct(state.injuryRate, 2, 1) + ' ' + won(E.injuryEr),
        val: won(E.unempEr + E.stabEr + E.injuryEr)
      });
      rows.push({
        name: '회사 부담 합계',
        desc: '월급 외에 회사가 더 내는 보험료',
        val: won(E.erTotal)
      });
      rows.push({
        name: '회사가 쓰는 월 인건비',
        desc: '월급 + 회사 부담',
        val: won(E.totalAll)
      });
      rows.push({
        name: '4대보험 떼고 세전 실수령',
        desc: '월급 − 근로자 부담 (소득세·지방소득세 전)',
        val: won(E.net)
      });
      setText('breakdown-note', '모든 보험료는 10원 미만을 버리고 계산해요. 국민연금은 2026.7~2027.6 고시 기준소득월액 41만~659만 원을 적용했고, '
        + '2027년 7월부터의 상·하한은 아직 고시 전이라 2027년에도 같은 상·하한을 썼어요.');
    } else {
      rows.push({
        name: '연소득',
        desc: (INCOME_TYPES[state.incomeType] || INCOME_TYPES.business).name + ' — 건강보험 반영률 ' + pct(L.ratio * 100, 0, 0)
          + (L.ratio < 1 ? ' (근로·연금 50%)' : ' (사업소득 100%)'),
        val: won(L.annualIncome)
      });
      rows.push({
        name: '소득월액 (평가액)',
        desc: '연소득 ÷ 12 × ' + pct(L.ratio * 100, 0, 0),
        val: won(L.evalIncome)
      });
      rows.push({
        name: '국민연금 (지역 ' + pct(R.pensionTotal, 1, 1) + ')',
        desc: '기준소득월액 ' + won(L.penBase) + ' × ' + pct(R.pensionTotal, 1, 1) + ' — 전액 본인'
          + (L.penBase >= PENSION_MAX ? ' · 상한 659만 원 적용' : '') + (L.annualIncome / 12 < PENSION_MIN ? ' · 하한 41만 원 적용' : ''),
        val: won(L.pension)
      });
      rows.push({
        name: '건강보험 — 소득분',
        desc: L.evalIncome <= 280000
          ? '소득월액 28만 원 이하 → 하한 소득분 적용'
          : '소득월액 ' + won(L.evalIncome) + ' × 7.19%',
        val: won(floor10(L.incomePart))
      });
      rows.push({
        name: '건강보험 — 재산분',
        desc: L.grade > 0
          ? '재산 ' + won(L.propertyTotal) + ' − 1억 = ' + won(L.excess) + ' → ' + L.grade + '등급 ' + L.score + '점 × ' + numStr(R.pointValue, 1) + '원'
          : '재산 합계 ' + won(L.propertyTotal) + ' − 1억 원 공제 → 0원',
        val: won(floor10(L.propertyPart))
      });
      rows.push({
        name: '건강보험료 합계',
        desc: '소득분 + 재산분' + (L.capped ? ' · 지역가입자 월 상한 적용' : ''),
        val: won(L.health)
      });
      rows.push({
        name: '장기요양보험료',
        desc: '건강보험료 ' + won(L.health) + ' × ' + pct(R.ltcOfHealthPct, 2, 2) + ' (' + pct(R.ltcRate, 4, 4) + ')',
        val: won(L.ltc)
      });
      rows.push({
        name: '월 보험료 합계',
        desc: '국민연금 + 건강보험 + 장기요양 (전액 본인)',
        val: won(L.total),
        total: true
      });
      rows.push({
        name: '연간 부담',
        desc: '월 보험료 × 12',
        val: won(L.annualTotal)
      });
      setText('breakdown-note', '지역가입자 건강보험료는 세대 단위로 매기지만, 여기서는 내 소득·재산만 넣은 1인 세대 기준으로 계산해요. '
        + '고용보험·산재보험은 프리랜서·자영업자면 보통 해당 없어요(예술인·노무제공자·일부 근로자는 예외). 모든 금액은 10원 미만 버림이에요.');
    }

    var html = rows.map(function (row) {
      return '<li' + (row.total ? ' class="total"' : '') + '>'
        + '<span class="kv-name">' + esc(row.name)
        + (row.desc ? ' <span class="kv-desc">' + esc(row.desc) + '</span>' : '') + '</span>'
        + '<span class="kv-val">' + esc(row.val) + '</span>'
        + '</li>';
    }).join('');
    setHTML('breakdown', html);
  }

  /* ---------------- 직장 vs 지역 비교표 ---------------- */

  function renderCompare() {
    var annual = state.mode === 'employee' ? state.salary * 12 : state.annualIncome;
    var E = calcEmployee(annual / 12, state.year, state.injuryRate);
    var L = calcLocal(annual, state.incomeType, state.property, state.deposit, state.rent, state.year);

    var monthlyBestE = E.empTotal <= L.total;
    var annualBestE = E.empTotal * 12 <= L.total * 12;

    var rows = [
      { l: '기준 연소득', a: won(annual), b: won(annual) },
      { l: '국민연금 (본인 · 월)', a: won(E.pensionEmp), b: won(L.pension) },
      { l: '건강보험 (본인 · 월)', a: won(E.healthEmp), b: won(L.health) },
      { l: '장기요양 (본인 · 월)', a: won(E.ltcEmp), b: won(L.ltc) },
      { l: '고용보험 (본인 · 월)', a: won(E.unempEmp), b: '해당 없음' },
      { l: '산재보험 (사업주 · 월)', a: won(E.injuryEr), b: '해당 없음' },
      {
        l: '본인 월 부담 합계', a: won(E.empTotal), b: won(L.total),
        aCls: monthlyBestE ? 'best' : '', bCls: monthlyBestE ? '' : 'best', total: true
      },
      {
        l: '본인 연간 부담', a: won(E.empTotal * 12), b: won(L.total * 12),
        aCls: annualBestE ? 'best' : '', bCls: annualBestE ? '' : 'best'
      },
      { l: '회사(사업주) 부담 (월)', a: won(E.erTotal), b: '없음 (전액 본인)' },
      { l: '회사 포함 총 부담 (월)', a: won(E.totalAll), b: won(L.total) }
    ];

    var html = rows.map(function (r) {
      return '<tr' + (r.total ? ' class="total"' : '') + '><td>' + esc(r.l) + '</td>'
        + '<td' + (r.aCls ? ' class="' + r.aCls + '"' : '') + '>' + esc(r.a) + '</td>'
        + '<td' + (r.bCls ? ' class="' + r.bCls + '"' : '') + '>' + esc(r.b) + '</td></tr>';
    }).join('');
    setHTML('cmp-tbody', html);

    var gap = L.total - E.empTotal;
    var note = '같은 연소득 ' + won(annual) + ' 기준이에요. 직장가입자는 본인 몫 ' + won(E.empTotal)
      + '에 회사가 ' + won(E.erTotal) + '을 따로 내고, 지역가입자는 회사 몫 없이 '
      + won(L.total) + '을 전액 본인이 내요. '
      + (gap > 0 ? '그래서 지역가입자가 월 ' + won(gap) + ' 더 내요.'
        : (gap < 0 ? '이 조건에서는 지역가입자가 월 ' + won(-gap) + ' 적어요.' : '이 조건에서는 둘이 같아요.'))
      + (state.mode === 'employee' ? ' 지역가입자 쪽은 ‘지역가입자·프리랜서’ 탭에서 넣은 소득 유형·재산이 적용돼요.' : '');
    setText('cmp-note', note);
  }

  /* ---------------- 2026 vs 2027 비교표 ---------------- */

  function renderYearTable(isEmp) {
    var R27 = TERMS[2027], R26 = TERMS[2026];
    var E27 = calcEmployee(state.salary, 2027, state.injuryRate);
    var E26 = calcEmployee(state.salary, 2026, state.injuryRate);
    var L27 = calcLocal(state.annualIncome, state.incomeType, state.property, state.deposit, state.rent, 2027);
    var L26 = calcLocal(state.annualIncome, state.incomeType, state.property, state.deposit, state.rent, 2026);
    var rows = [];

    if (isEmp) {
      rows.push({ l: '국민연금 (근로자)', a: pct(R26.pensionHalf, 2, 1), b: pct(R27.pensionHalf, 2, 1), c: diffCell(E27.pensionEmp - E26.pensionEmp) });
      rows.push({ l: '건강보험 (근로자)', a: pct(R26.healthHalf, 3, 3), b: pct(R27.healthHalf, 3, 3), c: diffCell(E27.healthEmp - E26.healthEmp) });
      rows.push({ l: '장기요양 (근로자)', a: pct(R26.ltcOfHealthPct, 2, 2) + ' · ' + pct(R26.ltcRate, 4, 4), b: pct(R27.ltcOfHealthPct, 2, 2) + ' · ' + pct(R27.ltcRate, 4, 4), c: diffCell(E27.ltcEmp - E26.ltcEmp) });
      rows.push({ l: '고용보험 실업급여 (근로자)', a: pct(R26.unempEmp, 1, 1), b: pct(R27.unempEmp, 1, 1), c: diffCell(E27.unempEmp - E26.unempEmp) });
      rows.push({ l: '근로자 부담 합계 (월)', a: won(E26.empTotal), b: won(E27.empTotal), c: diffCell(E27.empTotal - E26.empTotal), total: true });
      rows.push({ l: '(참고) 회사 부담 합계 (월)', a: won(E26.erTotal), b: won(E27.erTotal), c: diffCell(E27.erTotal - E26.erTotal) });
    } else {
      rows.push({ l: '국민연금 (지역 전액)', a: pct(R26.pensionTotal, 1, 1), b: pct(R27.pensionTotal, 1, 1), c: diffCell(L27.pension - L26.pension) });
      rows.push({ l: '건강보험 (7.19% 동결)', a: '7.19%', b: '7.19%', c: diffCell(L27.health - L26.health) });
      rows.push({ l: '장기요양', a: pct(R26.ltcOfHealthPct, 2, 2) + ' · ' + pct(R26.ltcRate, 4, 4), b: pct(R27.ltcOfHealthPct, 2, 2) + ' · ' + pct(R27.ltcRate, 4, 4), c: diffCell(L27.ltc - L26.ltc) });
      rows.push({ l: '지역가입자 재산 점수당 금액', a: numStr(R26.pointValue, 1) + '원', b: numStr(R27.pointValue, 1) + '원', c: '0원 (동일)' });
      rows.push({ l: '월 보험료 합계 (전액 본인)', a: won(L26.total), b: won(L27.total), c: diffCell(L27.total - L26.total), total: true });
    }

    var html = rows.map(function (r) {
      return '<tr' + (r.total ? ' class="total"' : '') + '>'
        + '<td>' + esc(r.l) + '</td>'
        + '<td>' + esc(r.a) + '</td>'
        + '<td>' + esc(r.b) + '</td>'
        + '<td>' + r.c + '</td></tr>';
    }).join('');
    setHTML('year-tbody', html);
    setText('year-note', state.mode === 'employee'
      ? '왼쪽 요율은 2026년, 오른쪽은 2027년 1월 1일부터 적용되는 요율이에요. 금액은 지금 입력한 월급 ' + won(E27.salary) + ' 기준이에요.'
      : '왼쪽 요율은 2026년, 오른쪽은 2027년 1월 1일부터 적용되는 요율이에요. 금액은 지금 입력한 연소득 ' + won(L27.annualIncome) + '·재산 기준이에요.');
  }

  function diffCell(d) {
    if (d === 0) return '0원';
    return (d > 0 ? '+' : '−') + won(Math.abs(d));
  }

  /* ---------------- 복사 ---------------- */

  function copyText() {
    var isEmp = state.mode === 'employee';
    var R = TERMS[state.year];
    var L = [];
    if (isEmp) {
      var E = calcEmployee(state.salary, state.year, state.injuryRate);
      L.push('[4대보험 계산기 · 직장가입자 · ' + state.year + '년 1월 기준]');
      L.push('월급(보수월액): ' + won(E.salary));
      L.push('· 국민연금 ' + won(E.pensionEmp) + ' (' + pct(R.pensionHalf, 2, 1) + ', 기준소득월액 ' + won(E.base) + ')');
      L.push('· 건강보험 ' + won(E.healthEmp) + ' (' + pct(R.healthHalf, 3, 3) + ')');
      L.push('· 장기요양 ' + won(E.ltcEmp) + ' (' + pct(R.ltcOfHealthPct, 2, 2) + ')');
      L.push('· 고용보험 ' + won(E.unempEmp) + ' (' + pct(R.unempEmp, 1, 1) + ')');
      L.push('· 근로자 부담 합계: 월 ' + won(E.empTotal) + ' (월급의 ' + pct(E.rate, 2, 2) + ')');
      L.push('· 4대보험 후 세전 실수령: ' + won(E.net));
      L.push('· 회사(사업주) 부담: 월 ' + won(E.erTotal) + ' (산재 ' + pct(state.injuryRate, 2, 1) + ' 포함)');
    } else {
      var lc = calcLocal(state.annualIncome, state.incomeType, state.property, state.deposit, state.rent, state.year);
      L.push('[4대보험 계산기 · 지역가입자·프리랜서 · ' + state.year + '년 1월 기준]');
      L.push('연소득: ' + won(lc.annualIncome) + ' (' + (INCOME_TYPES[state.incomeType] || INCOME_TYPES.business).name + ', 반영 ' + pct(lc.ratio * 100, 0, 0) + ')');
      L.push('· 국민연금 ' + won(lc.pension) + ' (기준소득월액 ' + won(lc.penBase) + ' × ' + pct(R.pensionTotal, 1, 1) + ')');
      L.push('· 건강보험 ' + won(lc.health) + ' (소득분 ' + won(floor10(lc.incomePart)) + ' + 재산분 ' + won(floor10(lc.propertyPart)) + ' · ' + lc.grade + '등급 ' + lc.score + '점)');
      L.push('· 장기요양 ' + won(lc.ltc) + ' (' + pct(R.ltcOfHealthPct, 2, 2) + ')');
      L.push('· 월 보험료 합계: ' + won(lc.total) + ' (전액 본인)');
      L.push('· 연간 부담: ' + won(lc.annualTotal));
      var p = pibuCheck(lc.annualIncome, lc.incomeType, state.property);
      L.push('· 피부양자 가능성: ' + (p.level === 'ok' ? '가능성 있음' : (p.level === 'warn' ? '조건 확인 필요' : '어려움')));
    }
    L.push('');
    L.push('starha2015-svg.github.io/insurance-local.html');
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

      if (d.mode === 'employee' || d.mode === 'local') state.mode = d.mode;
      if (d.year === 2026 || d.year === 2027) state.year = d.year;
      if (d.incomeType === 'business' || d.incomeType === 'work' || d.incomeType === 'pension') state.incomeType = d.incomeType;
      if (d.preset === 'newbie' || d.preset === 'freelancer' || d.preset === 'owner' || d.preset === null) state.preset = d.preset;
      else state.preset = null;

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

      intKey('salary', 0, SALARY_CAP);
      intKey('annualIncome', 0, MONEY_CAP);
      intKey('property', 0, MONEY_CAP);
      intKey('deposit', 0, MONEY_CAP);
      intKey('rent', 0, 100000000);
      numKey('injuryRate', 0, 20, 2);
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
    var isEmp = state.mode === 'employee';
    var pe = $('panel-emp'), pl = $('panel-loc');
    if (pe) pe.hidden = !isEmp;
    if (pl) pl.hidden = isEmp;
    var pc = $('pibu-card');
    if (pc) pc.hidden = isEmp;

    all('[data-mode-tab]').forEach(function (b) {
      var sel = b.getAttribute('data-mode-tab') === state.mode;
      b.setAttribute('aria-selected', sel ? 'true' : 'false');
      b.tabIndex = sel ? 0 : -1;
    });
    all('[data-incometype]').forEach(function (r) { r.checked = (r.value === state.incomeType); });
    all('[data-year]').forEach(function (b) {
      b.classList.toggle('is-on', Number(b.getAttribute('data-year')) === state.year);
    });
  }

  function syncFields() {
    setNum('c-salary', state.salary, 0);
    setNum('c-income', state.annualIncome, 0);
    setNum('c-property', state.property, 0);
    setNum('c-deposit', state.deposit, 0);
    setNum('c-rent', state.rent, 0);
    setNum('c-injury', state.injuryRate, 2);
  }

  function syncChipStates() {
    all('[data-preset]').forEach(function (b) {
      b.classList.toggle('is-on', state.preset !== null && b.getAttribute('data-preset') === state.preset);
    });
    toggleChips('data-salary', state.salary);
    toggleChips('data-income', state.annualIncome);
    toggleChips('data-property', state.property);
    toggleChips('data-deposit', state.deposit);
    toggleChips('data-rent', state.rent);
    toggleChips('data-injury', state.injuryRate);
  }

  function syncInputs() {
    syncVisibility();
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
    ['c-salary', 'salary', 0, SALARY_CAP, 0],
    ['c-income', 'annualIncome', 0, MONEY_CAP, 0],
    ['c-property', 'property', 0, MONEY_CAP, 0],
    ['c-deposit', 'deposit', 0, MONEY_CAP, 0],
    ['c-rent', 'rent', 0, 100000000, 0],
    ['c-injury', 'injuryRate', 0, 20, 2]
  ];

  function bind() {
    /* 모드 탭 */
    all('[data-mode-tab]').forEach(function (b) {
      on(b, 'click', function () {
        var m = b.getAttribute('data-mode-tab');
        if (m === state.mode) return;
        state.mode = m;
        clearPreset();
        syncInputs();
        commit();
      });
    });

    /* 연도 seg */
    all('[data-year]').forEach(function (b) {
      on(b, 'click', function () {
        var y = Number(b.getAttribute('data-year'));
        if (y === state.year) return;
        state.year = y;
        clearPreset();
        syncInputs();
        commit();
      });
    });

    NUM_FIELDS.forEach(function (f) {
      var el = $(f[0]);
      if (!el) return;
      var key = f[1], dec = f[4];

      on(el, 'input', function () {
        if (dec) {
          var p = Math.pow(10, dec);
          state[key] = Math.round(clamp(parseNum(el.value), f[2], f[3]) * p) / p;
        } else {
          state[key] = Math.round(clamp(parseNum(el.value), f[2], f[3]));
        }
        clearPreset();
        syncChipStates();
        commit();
      });

      on(el, 'blur', function () {
        el.value = numStr(state[key], dec);
        commit();
      });
      on(el, 'focus', function () { el.select(); });
    });

    /* 소득 유형 라디오 */
    all('[data-incometype]').forEach(function (r) {
      on(r, 'change', function () {
        if (!this.checked) return;
        if (this.value === state.incomeType) return;
        state.incomeType = this.value;
        clearPreset();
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
          clearPreset();
          syncInputs();
          commit();
        });
      });
    }

    bindChip('data-salary', 'salary');
    bindChip('data-income', 'annualIncome');
    bindChip('data-property', 'property');
    bindChip('data-deposit', 'deposit');
    bindChip('data-rent', 'rent');
    bindChip('data-injury', 'injuryRate');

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
        state.preset = 'newbie';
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
