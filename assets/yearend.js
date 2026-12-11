/* =========================================================
   연말정산 환급금 계산기 — yearend.js
   2026년 귀속(2027년 1~2월 연말정산) 기준.
   외부 라이브러리 없음. 모든 계산은 입력 즉시 브라우저에서 수행.
   ========================================================= */
(function () {
  'use strict';

  var STORE_KEY = 'yearendtax.v1';
  var CAP = 1000000000;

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

  function pct(r) {
    var s = (r * 100).toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
    return s + '%';
  }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  /* ---------------- 2026년 귀속 기준 ---------------- */

  /* 종합소득세 기본세율 (소득세법 제55조) */
  var BRACKETS = [
    { upTo: 14000000, rate: 0.06, prog: 0 },
    { upTo: 50000000, rate: 0.15, prog: 1260000 },
    { upTo: 88000000, rate: 0.24, prog: 5760000 },
    { upTo: 150000000, rate: 0.35, prog: 15440000 },
    { upTo: 300000000, rate: 0.38, prog: 19940000 },
    { upTo: 500000000, rate: 0.40, prog: 25940000 },
    { upTo: 1000000000, rate: 0.42, prog: 35940000 },
    { upTo: Infinity, rate: 0.45, prog: 65940000 }
  ];

  /* 근로소득공제 (소득세법 제47조): 총급여 구간별, 한도 2,000만원 */
  function earnedDed(g) {
    if (g <= 0) return 0;
    var d;
    if (g <= 5000000) d = g * 0.70;
    else if (g <= 15000000) d = 3500000 + (g - 5000000) * 0.40;
    else if (g <= 45000000) d = 7500000 + (g - 15000000) * 0.15;
    else if (g <= 100000000) d = 12000000 + (g - 45000000) * 0.05;
    else d = 14750000 + (g - 100000000) * 0.02;
    return Math.min(20000000, g, Math.floor(d));
  }

  function earnedDedDesc(g) {
    if (g <= 5000000) return '총급여의 70%';
    if (g <= 15000000) return '350만원 + 500만원 초과분 40%';
    if (g <= 45000000) return '750만원 + 1,500만원 초과분 15%';
    if (g <= 100000000) return '1,200만원 + 4,500만원 초과분 5%';
    return '1,475만원 + 1억원 초과분 2% (한도 2,000만원)';
  }

  /* 2026년 4대보험 근로자 부담 간이 추정
     국민연금 4.75%(기준소득월액 상한 659만) + 건강보험 3.595%
     + 장기요양(건강보험의 13.14%) + 고용보험 0.9% */
  function insuranceEstimate(g) {
    if (g <= 0) return 0;
    var monthly = g / 12;
    var penBase = clamp(Math.floor(monthly / 1000) * 1000, 410000, 6590000);
    var pen = penBase * 0.0475 * 12;
    var health = g * 0.03595;
    var ltc = health * 0.1314;
    var emp = g * 0.009;
    return Math.round(pen + health + ltc + emp);
  }

  /* 신용카드 등 사용금액 소득공제 (조특법 제126조의2, 2026년 귀속)
     문턱: 총급여 25% 초과분 / 공제율: 신용 15%, 체크·현금 30%, 대중교통·전통시장 40%
     기본한도: 총급여 7,000만 이하 300만(자녀 1명 350만·2명 이상 400만),
               7,000만 초과 250만(275만·300만)
     추가한도: 대중교통·전통시장 공제액 합계, 7,000만 이하 300만 / 초과 200만 */
  function cardDeduction(g, card, debit, bus, market, kids) {
    card = Math.max(0, card); debit = Math.max(0, debit);
    bus = Math.max(0, bus); market = Math.max(0, market);

    var totalUse = card + debit + bus + market;
    var threshold = Math.floor(g * 0.25);
    var low = g <= 70000000;

    var baseLimit = low ? 3000000 : 2500000;
    if (kids === 1) baseLimit += low ? 500000 : 250000;
    else if (kids >= 2) baseLimit += low ? 1000000 : 500000;
    var addCap = low ? 3000000 : 2000000;

    var res = {
      totalUse: totalUse, threshold: threshold, baseLimit: baseLimit,
      addCap: addCap, ded: 0, basic: 0, extra: 0, amount: 0
    };
    if (totalUse <= threshold) return res;

    /* 최저사용금액(문턱) 몫을 낮은 공제율부터 차감 — 국세청 신용카드 소득공제 계산식 */
    var minus;
    if (card >= threshold) {
      minus = threshold * 0.15;
    } else if (card + debit >= threshold) {
      minus = card * 0.15 + (threshold - card) * 0.30;
    } else {
      minus = card * 0.15 + debit * 0.30 + (threshold - card - debit) * 0.40;
    }

    var ded = card * 0.15 + debit * 0.30 + bus * 0.40 + market * 0.40 - minus;
    ded = Math.max(0, Math.floor(ded));

    var basic = Math.min(ded, baseLimit);
    var pool = Math.floor(bus * 0.40 + market * 0.40);
    var extra = Math.min(Math.max(0, ded - baseLimit), Math.min(pool, addCap));

    res.ded = ded;
    res.basic = basic;
    res.extra = extra;
    res.amount = basic + extra;
    return res;
  }

  /* 근로소득세액공제 (소득세법 제59조) */
  function payrollCreditRaw(tax) {
    if (tax <= 0) return 0;
    if (tax <= 1300000) return tax * 0.55;
    return 715000 + (tax - 1300000) * 0.30;
  }

  function payrollCreditLimit(g) {
    if (g <= 33000000) return 740000;
    if (g <= 70000000) return Math.max(660000, 740000 - (g - 33000000) * 0.008);
    if (g <= 120000000) return Math.max(500000, 660000 - (g - 70000000) * 0.5);
    return Math.max(200000, 500000 - (g - 120000000) * 0.5);
  }

  function bracketOf(base) {
    for (var i = 0; i < BRACKETS.length; i++) {
      if (base <= BRACKETS[i].upTo) return BRACKETS[i];
    }
    return BRACKETS[BRACKETS.length - 1];
  }

  function rentCreditRate(g, homeless) {
    if (!homeless) return 0;
    if (g <= 55000000) return 0.17;
    if (g <= 80000000) return 0.15;
    return 0;
  }

  /* ---------------- state ---------------- */

  var PRESETS = {
    junior: {
      gross: 32000000, deps: 0, kids: 0,
      insAuto: true, insurance: 0,
      card: 3000000, debit: 3600000, bus: 1200000, market: 600000,
      homeless: true, rent: 6600000, housing: 0, pension: 1200000,
      prepaidAuto: true, prepaid: 0
    },
    mid: {
      gross: 48000000, deps: 2, kids: 1,
      insAuto: true, insurance: 0,
      card: 18000000, debit: 4800000, bus: 1800000, market: 1200000,
      homeless: true, rent: 8400000, housing: 2400000, pension: 3600000,
      prepaidAuto: true, prepaid: 0
    },
    high: {
      gross: 70000000, deps: 0, kids: 0,
      insAuto: true, insurance: 0,
      card: 24000000, debit: 6000000, bus: 2400000, market: 1200000,
      homeless: true, rent: 10200000, housing: 3000000, pension: 6000000,
      prepaidAuto: true, prepaid: 0
    }
  };

  var state = {
    gross: 32000000, deps: 0, kids: 0,
    insAuto: true, insurance: 0,
    card: 3000000, debit: 3600000, bus: 1200000, market: 600000,
    homeless: true, rent: 6600000, housing: 0, pension: 1200000,
    prepaidAuto: true, prepaid: 0
  };

  /* ---------------- 계산 ---------------- */

  function estimatePrepaid(g, deps) {
    var ed = earnedDed(g);
    var ei = Math.max(0, g - ed);
    var ded = Math.round((1 + deps) * 1500000 + insuranceEstimate(g));
    var base = Math.max(0, Math.floor(ei - ded));
    var br = bracketOf(base);
    var tax = base > 0 ? Math.max(0, Math.floor(base * br.rate - br.prog)) : 0;
    var credit = Math.floor(Math.min(payrollCreditRaw(tax), payrollCreditLimit(g)));
    return Math.max(0, Math.floor(tax - credit - 130000));
  }

  function calc(s) {
    var g = Math.max(0, s.gross);
    var ed = earnedDed(g);
    var ei = Math.max(0, g - ed);

    var basicDed = (1 + s.deps) * 1500000;
    var ins = s.insAuto ? insuranceEstimate(g) : Math.max(0, Math.floor(s.insurance));
    var cd = cardDeduction(g, s.card, s.debit, s.bus, s.market, s.kids);
    var housingDed = (s.homeless && g <= 70000000)
      ? Math.round(Math.min(Math.max(0, s.housing), 3000000) * 0.40)
      : 0;

    var dedTotal = Math.round(basicDed + ins + cd.amount + housingDed);
    var taxBase = Math.max(0, Math.floor(ei - dedTotal));
    var br = bracketOf(taxBase);
    var tax = taxBase > 0 ? Math.max(0, Math.floor(taxBase * br.rate - br.prog)) : 0;

    var payLimit = Math.floor(payrollCreditLimit(g));
    var payCredit = Math.floor(Math.min(payrollCreditRaw(tax), payLimit));

    var rentRate = rentCreditRate(g, s.homeless);
    var rentBase = Math.min(Math.max(0, Math.floor(s.rent)), 10000000);
    var rentCredit = Math.floor(rentBase * rentRate);

    var penBase = Math.min(Math.max(0, Math.floor(s.pension)), 9000000);
    var penRate = g <= 55000000 ? 0.15 : 0.12;
    var penCredit = Math.floor(penBase * penRate);

    var special = rentCredit + penCredit;
    /* 표준세액공제: 특별세액공제가 13만원보다 적으면 13만원까지 차액을 더 적용 */
    var std = special < 130000 ? 130000 - special : 0;
    var creditTotal = special + std;

    var decided = Math.max(0, tax - payCredit - creditTotal);
    var decidedLocal = Math.floor(decided * 0.10);
    var decidedTotal = decided + decidedLocal;

    var prepaid = s.prepaidAuto
      ? estimatePrepaid(g, s.deps)
      : Math.max(0, Math.floor(s.prepaid));
    var prepaidLocal = Math.floor(prepaid * 0.10);
    var prepaidTotal = prepaid + prepaidLocal;

    var diffIncome = prepaid - decided;
    var diffLocal = prepaidLocal - decidedLocal;

    return {
      gross: g, deps: s.deps, kids: s.kids, homeless: s.homeless,
      insAuto: s.insAuto, prepaidAuto: s.prepaidAuto,
      earnedDed: ed, earnedIncome: ei,
      basicDed: basicDed, ins: ins, cd: cd, housingDed: housingDed,
      dedTotal: dedTotal, taxBase: taxBase, bracket: br, tax: tax,
      payCredit: payCredit, payLimit: payLimit,
      rentRate: rentRate, rentBase: rentBase, rentCredit: rentCredit,
      penBase: penBase, penRate: penRate, penCredit: penCredit,
      special: special, std: std, creditTotal: creditTotal,
      decided: decided, decidedLocal: decidedLocal, decidedTotal: decidedTotal,
      prepaid: prepaid, prepaidLocal: prepaidLocal, prepaidTotal: prepaidTotal,
      diff: diffIncome + diffLocal,
      diffIncome: diffIncome, diffLocal: diffLocal,
      marginal: br.rate,
      rent: Math.max(0, Math.floor(s.rent)),
      housing: Math.max(0, Math.floor(s.housing)),
      pension: Math.max(0, Math.floor(s.pension))
    };
  }

  /* ---------------- 렌더 ---------------- */

  function render() {
    var r = calc(state);

    /* 결과 카드 */
    var isRefund = r.diff > 0;
    var isDue = r.diff < 0;
    var valEl = $('refund-val');
    if (valEl) {
      valEl.textContent = numStr(Math.abs(r.diff), 0);
      valEl.className = 'money-val ' + (isRefund ? 'refund' : isDue ? 'due' : 'even');
    }

    setText('refund-label', isDue ? '예상 추가 납부액' : '예상 환급액');

    var badge = $('refund-badge');
    if (badge) {
      badge.textContent = isRefund ? '환급' : isDue ? '추가 납부' : '본전';
      badge.className = 'v-badge ' + (isRefund ? 'lv-safe' : isDue ? 'lv-danger' : 'lv-caution');
    }

    setText('refund-exact', isRefund
      ? '소득세 ' + won(r.diffIncome) + ' + 지방소득세 ' + won(r.diffLocal)
      : isDue
        ? '소득세 ' + won(-r.diffIncome) + ' + 지방소득세 ' + won(-r.diffLocal) + ' 더 내요'
        : '결정세액과 기납부세액이 같아서 환급도 추가 납부도 없어요');

    /* 결정세액 vs 기납부세액 바 */
    var maxV = Math.max(r.decidedTotal, r.prepaidTotal, 1);
    var barNow = $('bar-now');
    var barPaid = $('bar-paid');
    if (barNow) barNow.style.width = (r.decidedTotal / maxV * 100).toFixed(1) + '%';
    if (barPaid) barPaid.style.width = (r.prepaidTotal / maxV * 100).toFixed(1) + '%';
    setText('v-now', won(r.decidedTotal));
    setText('v-paid', won(r.prepaidTotal));

    /* 한 줄 판정 */
    var v = $('verdict');
    if (v) {
      if (isRefund) {
        v.innerHTML = '1년 동안 미리 낸 세금보다 결정세액이 <b>' + won(r.diff) + '</b> 적어요.'
          + '<span class="vd-sub">보통 2월 급여에 환급액이 함께 들어와요.</span>';
      } else if (isDue) {
        v.innerHTML = '미리 낸 세금이 결정세액보다 적어서 <b>' + won(-r.diff) + '</b> 더 내야 해요.'
          + '<span class="vd-sub">2월 급여에서 빠져나가요. 한 번에 내기 어려우면 회사에 분납을 문의해 보세요.</span>';
      } else {
        v.innerHTML = '낼 세금과 미리 낸 세금이 딱 맞아요.'
          + '<span class="vd-sub">환급도 추가 납부도 없어요.</span>';
      }
    }

    /* 모바일 하단 바 */
    setText('sb-label', isDue ? '추가 납부' : '예상 환급액');
    setText('sb-val', numStr(Math.abs(r.diff), 0));
    setText('sb-level', isRefund ? '환급' : isDue ? '추납' : '본전');

    renderBreakdown(r);
    renderBoost(r);
  }

  function renderBreakdown(r) {
    var rows = [];
    var cd = r.cd;

    rows.push({ name: '총급여', desc: '비과세 제외', val: won(r.gross) });
    rows.push({ name: '− 근로소득공제', desc: earnedDedDesc(r.gross), val: won(r.earnedDed), cls: 'minus' });
    rows.push({ name: '= 근로소득금액', val: won(r.earnedIncome) });
    rows.push({ name: '− 기본공제', desc: '본인 포함 ' + (1 + r.deps) + '명 × 150만원', val: won(r.basicDed), cls: 'minus' });
    rows.push({ name: '− 4대보험료', desc: r.insAuto ? '총급여로 간이 추정' : '직접 입력', val: won(r.ins), cls: 'minus' });
    rows.push({
      name: '− 신용카드 등 소득공제',
      desc: '문턱 ' + won(cd.threshold) + ' 초과분 · 한도 ' + won(cd.baseLimit),
      val: won(cd.amount), cls: 'minus'
    });
    if (r.housingDed > 0) {
      rows.push({ name: '− 주택청약 소득공제', desc: '납입액 ' + won(Math.min(r.housing, 3000000)) + ' × 40%', val: won(r.housingDed), cls: 'minus' });
    }
    rows.push({ name: '= 과세표준', val: won(r.taxBase) });
    rows.push({ name: '× 기본세율', desc: pct(r.bracket.rate) + ' 구간 · 누진공제 ' + won(r.bracket.prog), val: won(r.tax) });
    rows.push({ name: '− 근로소득세액공제', desc: '총급여 기준 한도 ' + won(r.payLimit), val: won(r.payCredit), cls: 'minus' });
    if (r.rentCredit > 0) {
      rows.push({ name: '− 월세 세액공제', desc: '월세 ' + won(r.rentBase) + ' × ' + pct(r.rentRate), val: won(r.rentCredit), cls: 'minus' });
    }
    if (r.penCredit > 0) {
      rows.push({ name: '− 연금계좌 세액공제', desc: won(r.penBase) + ' × ' + pct(r.penRate), val: won(r.penCredit), cls: 'minus' });
    }
    if (r.std > 0) {
      rows.push({ name: '− 표준세액공제', desc: r.special > 0 ? '특별세액공제 ' + won(r.special) + ' 대신 13만원 적용' : '특별세액공제 대신 13만원 적용', val: won(r.std), cls: 'minus' });
    }
    rows.push({ name: '= 결정세액', desc: '지방소득세 별도', val: won(r.decided), total: true });
    rows.push({ name: '기납부세액', desc: r.prepaidAuto ? '간이 추정' : '직접 입력', val: won(r.prepaid) });
    rows.push({ name: '지방소득세', desc: '결정세액의 10%', val: won(r.decidedLocal) });
    rows.push({
      name: r.diff >= 0 ? '= 환급액 (지방세 포함)' : '= 추가 납부액 (지방세 포함)',
      val: won(Math.abs(r.diff)),
      cls: r.diff >= 0 ? 'minus' : 'plus',
      total: true
    });

    var html = rows.map(function (row) {
      var cls = [];
      if (row.total) cls.push('total');
      return '<li' + (cls.length ? ' class="' + cls.join(' ') + '"' : '') + '>'
        + '<span class="kv-name">' + esc(row.name)
        + (row.desc ? ' <span class="kv-desc">' + esc(row.desc) + '</span>' : '')
        + '</span>'
        + '<span class="kv-val' + (row.cls === 'minus' ? ' minus' : row.cls === 'plus' ? ' plus' : '') + '">' + esc(row.val) + '</span>'
        + '</li>';
    }).join('');
    setHTML('breakdown', html);

    var note = '산출세액은 과세표준 ' + won(r.taxBase) + '에 ' + pct(r.bracket.rate)
      + '를 곱하고 누진공제 ' + won(r.bracket.prog) + '을 빼서 계산했어요.';
    if (r.std > 0) note += ' 특별세액공제가 13만원보다 적어 표준세액공제로 13만원까지 채웠어요.';
    if (r.insAuto) note += ' 4대보험료는 총급여로 간이 추정한 값이에요.';
    if (r.prepaidAuto) note += ' 기납부세액은 공제를 거의 반영하지 않은 간이 추정치예요.';
    setText('breakdown-note', note);
  }

  function renderBoost(r) {
    if (r.gross <= 0) {
      setHTML('boost-list', '<li class="warn"><b>총급여를 먼저 넣어 주세요</b>'
        + '총급여를 넣으면 근로소득공제·카드·월세·연금 공제까지 반영해 예상 환급액을 계산해 드려요.</li>');
      return;
    }

    var items = [];
    var zero = r.decided === 0;
    var cd = r.cd;

    if (zero) {
      items.push({
        cls: 'warn',
        title: '결정세액이 0원이에요',
        body: '낼 세금이 이미 없어서, 연금저축을 더 넣거나 공제를 더 챙겨도 환급은 늘지 않아요. 지금 보이는 금액이 미리 낸 세금을 그대로 돌려받는 금액이에요.'
      });
    }

    /* 카드 소득공제 */
    if (zero) {
      items.push({
        cls: '',
        title: '카드 소득공제 ' + won(cd.amount) + ' 반영됐어요',
        body: (cd.totalUse <= cd.threshold
          ? '카드·현금영수증 합계가 총급여의 25%(' + won(cd.threshold) + ')를 넘어야 소득공제가 시작돼요. '
          : cd.amount > cd.baseLimit
            ? '기본한도 ' + won(cd.baseLimit) + '에 대중교통·전통시장 추가공제를 더해 ' + won(cd.amount) + '을 받았어요. '
            : '카드 기본한도 ' + won(cd.baseLimit) + ' 중 ' + won(cd.amount) + '을 받았어요. ')
          + '결정세액이 0원이라 지금은 더 써도 환급이 늘지 않지만, 내년엔 체크카드 비중을 높여 한도를 채워두면 좋아요.'
      });
    } else if (cd.totalUse <= cd.threshold) {
      var gapT = cd.threshold - cd.totalUse;
      items.push({
        cls: 'warn',
        title: '카드 사용액이 문턱보다 ' + won(gapT) + ' 적어요',
        body: '카드·현금영수증 합계가 총급여의 25%(' + won(cd.threshold) + ')를 넘어야 소득공제가 시작돼요. 체크카드로 ' + won(gapT) + '만 더 쓰면 문턱을 넘어 공제가 붙기 시작해요.'
      });
    } else if (cd.amount < cd.baseLimit) {
      var remain = cd.baseLimit - cd.amount;
      var needDebit = Math.ceil(remain / 0.30);
      var save = Math.min(Math.round(remain * r.marginal), r.decided);
      items.push({
        cls: 'good',
        title: '카드 공제 한도가 ' + won(remain) + ' 남았어요',
        body: '신용카드로 쓸 돈을 체크카드·현금영수증으로 바꾸면 같은 지출로도 공제가 15%p 늘어나요. 새로 쓰는 돈까지 합쳐 체크카드로 <em>'
          + won(needDebit) + '</em> 정도를 쓰면 한도를 다 채우고, 소득세가 약 <em>' + won(save) + '</em> 줄어요.'
      });
    } else {
      items.push({
        cls: '',
        title: '카드 소득공제 한도를 채웠어요',
        body: '한도 ' + won(cd.baseLimit) + '까지 다 받았어요. 12월에 더 써도 소득공제는 늘지 않으니, 남은 돈은 연금저축이나 내년 계획에 쓰는 게 나아요.'
      });
    }

    /* 월세 */
    if (!r.homeless) {
      items.push({
        cls: '',
        title: '무주택이 아니면 월세 공제는 없어요',
        body: '월세 세액공제·주택청약 소득공제는 12월 31일 기준 무주택 세대주(요건 세대원)만 받을 수 있어요. 주택을 보유하고 있다면 이 항목이 0원인 게 맞아요.'
      });
    } else if (r.gross > 80000000) {
      items.push({
        cls: 'warn',
        title: '총급여 8,000만원 초과라 월세 공제 대상이 아니에요',
        body: '월세 세액공제는 총급여 8,000만원(종합소득금액 7,000만원) 이하일 때만 받을 수 있어요. 내년에 총급여가 내려가면 그때 챙기면 됩니다.'
      });
    } else if (r.rentBase >= 10000000) {
      items.push({
        cls: '',
        title: '월세 공제 한도(1,000만원)를 채웠어요',
        body: '월세가 연 1,000만원을 넘어도 공제는 1,000만원까지만 인정돼요. 지금 반영된 월세 세액공제는 ' + won(r.rentCredit) + '이에요.'
      });
    } else if (r.rent > 0) {
      items.push({
        cls: 'good',
        title: '월세 세액공제 ' + won(r.rentCredit) + ' 반영됐어요',
        body: '총급여 ' + (r.gross <= 55000000 ? '5,500만원 이하라 17%' : '5,500만~8,000만원 구간이라 15%')
          + '를 적용했어요. 임대차계약서·전입신고된 주민등록등본·계좌이체 내역을 회사에 내야 실제로 받을 수 있어요. 관리비는 월세에서 빼고 넣으세요.'
      });
    } else {
      items.push({
        cls: '',
        title: '월세를 낸다면 공제를 빠뜨리지 마세요',
        body: '무주택 세대주라면 월세의 15~17%를 세금에서 빼 줘요. 월 55만원이면 1년에 110만원 안팎이에요.'
      });
    }

    /* 연금계좌 */
    if (!zero) {
      var penLeft = 9000000 - r.penBase;
      if (penLeft > 0) {
        var creditPlus = Math.floor(penLeft * r.penRate);
        var eff = Math.min(creditPlus, r.decided);
        items.push({
          cls: 'good',
          title: '연금저축·IRP에 ' + won(penLeft) + ' 여유가 있어요',
          body: '12월 31일까지 더 넣으면 세액공제가 <em>' + won(creditPlus) + '</em> 늘어요.'
            + (eff < creditPlus
              ? ' 다만 지금 결정세액이 ' + won(r.decided) + '이라 실제로 줄어드는 세금은 지방소득세까지 약 ' + won(Math.round(eff * 1.1)) + '이에요.'
              : (r.diff >= 0
                ? ' 환급은 지방소득세까지 약 <em>' + won(Math.round(eff * 1.1)) + '</em> 늘어요.'
                : ' 추가 납부액이 지방소득세까지 약 <em>' + won(Math.round(eff * 1.1)) + '</em> 줄어요.'))
        });
      } else {
        items.push({
          cls: '',
          title: '연금계좌 공제 한도를 채웠어요',
          body: '연금저축·IRP 합산 900만원까지 세액공제돼요. 여기에 더 넣어도 세액공제는 늘지 않아요.'
        });
      }
    }

    items.push({
      cls: '',
      title: '작년·재작년 공제를 놓쳤다면',
      body: '월세·카드 공제를 빠뜨린 해가 있다면 5년 이내에 경정청구로 돌려받을 수 있어요. 홈택스 → 종합소득세 신고 → 경정청구에서 신청하면 됩니다.'
    });

    var html = items.map(function (it) {
      return '<li' + (it.cls ? ' class="' + it.cls + '"' : '') + '>'
        + '<b>' + esc(it.title) + '</b>' + it.body + '</li>';
    }).join('');
    setHTML('boost-list', html);
  }

  /* ---------------- 복사 ---------------- */

  function copyText() {
    var r = calc(state);
    var L = [];
    L.push('[연말정산 환급금 계산기 · 2026년 귀속]');
    L.push('총급여 ' + won(r.gross) + ' · 부양가족 ' + r.deps + '명'
      + (r.homeless && r.rent > 0 ? ' · 월세 ' + won(r.rent) : ''));
    if (r.diff >= 0) {
      L.push('예상 환급액 ' + won(r.diff) + ' (소득세 ' + won(r.diffIncome) + ' + 지방소득세 ' + won(r.diffLocal) + ')');
    } else {
      L.push('예상 추가 납부 ' + won(-r.diff) + ' (소득세 ' + won(-r.diffIncome) + ' + 지방소득세 ' + won(-r.diffLocal) + ')');
    }
    L.push('');
    L.push('· 과세표준 ' + won(r.taxBase) + ' · 산출세액 ' + won(r.tax));
    L.push('· 세액공제 합계 ' + won(r.payCredit + r.creditTotal)
      + ' (근로소득 ' + won(r.payCredit)
      + (r.rentCredit ? ' · 월세 ' + won(r.rentCredit) : '')
      + (r.penCredit ? ' · 연금 ' + won(r.penCredit) : '')
      + (r.std ? ' · 표준 보충 ' + won(r.std) : '') + ')');
    L.push('· 결정세액 ' + won(r.decided) + ' (지방세 포함 ' + won(r.decidedTotal) + ')');
    L.push('· 기납부세액 ' + won(r.prepaid) + ' (지방세 포함 ' + won(r.prepaidTotal) + ')');
    L.push('');
    L.push('starha2015-svg.github.io/year-end-tax.html');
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
    var text = copyText();
    writeClipboard(text).then(function () {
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

      ['gross', 'card', 'debit', 'bus', 'market', 'rent', 'housing', 'pension', 'insurance', 'prepaid'].forEach(function (k) {
        if (d[k] !== undefined) state[k] = clamp(parseNum(d[k]), 0, CAP);
      });
      if (d.deps !== undefined) state.deps = clamp(Math.round(parseNum(d.deps)), 0, 4);
      if (d.kids !== undefined) state.kids = clamp(Math.round(parseNum(d.kids)), 0, 2);
      if (typeof d.insAuto === 'boolean') state.insAuto = d.insAuto;
      if (typeof d.prepaidAuto === 'boolean') state.prepaidAuto = d.prepaidAuto;
      if (typeof d.homeless === 'boolean') state.homeless = d.homeless;
    } catch (e) { /* 무시 */ }
  }

  /* ---------------- 입력 동기화 ---------------- */

  var MONEY = [
    ['g-gross', 'gross'],
    ['g-card', 'card'],
    ['g-debit', 'debit'],
    ['g-bus', 'bus'],
    ['g-market', 'market'],
    ['g-rent', 'rent'],
    ['g-housing', 'housing'],
    ['g-pension', 'pension'],
    ['g-ins', 'insurance'],
    ['g-prepaid', 'prepaid']
  ];

  function setMoney(id, v) {
    var el = $(id);
    if (el && document.activeElement !== el) el.value = numStr(v, 0);
  }

  function syncInputs() {
    setMoney('g-gross', state.gross);
    setMoney('g-card', state.card);
    setMoney('g-debit', state.debit);
    setMoney('g-bus', state.bus);
    setMoney('g-market', state.market);
    setMoney('g-rent', state.rent);
    setMoney('g-housing', state.housing);
    setMoney('g-pension', state.pension);

    var insEl = $('g-ins');
    var prepEl = $('g-prepaid');
    if (insEl) {
      insEl.disabled = state.insAuto;
      if (document.activeElement !== insEl) {
        insEl.value = numStr(state.insAuto ? insuranceEstimate(state.gross) : state.insurance, 0);
      }
    }
    if (prepEl) {
      prepEl.disabled = state.prepaidAuto;
      if (document.activeElement !== prepEl) {
        prepEl.value = numStr(state.prepaidAuto ? estimatePrepaid(state.gross, state.deps) : state.prepaid, 0);
      }
    }

    var insSwitch = $('g-ins-auto');
    if (insSwitch) insSwitch.checked = !!state.insAuto;
    var autoSwitch = $('g-auto');
    if (autoSwitch) autoSwitch.checked = !!state.prepaidAuto;
    var homeSwitch = $('g-homeless');
    if (homeSwitch) homeSwitch.checked = !!state.homeless;

    all('[data-deps]').forEach(function (b) {
      b.classList.toggle('is-on', Number(b.getAttribute('data-deps')) === state.deps);
    });
    all('[data-kids]').forEach(function (b) {
      b.classList.toggle('is-on', Number(b.getAttribute('data-kids')) === state.kids);
    });
    all('[data-gross]').forEach(function (b) {
      b.classList.toggle('is-on', Number(b.getAttribute('data-gross')) === state.gross);
    });
    all('[data-rent-month]').forEach(function (b) {
      b.classList.toggle('is-on', Number(b.getAttribute('data-rent-month')) * 12 === state.rent);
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
    MONEY.forEach(function (pair) {
      var el = $(pair[0]);
      var key = pair[1];
      if (!el) return;
      on(el, 'input', function () {
        state[key] = clamp(parseNum(el.value), 0, CAP);
        clearPreset();
        commit();
      });
      on(el, 'blur', function () {
        el.value = numStr(state[key], 0);
        commit();
      });
      on(el, 'focus', function () { el.select(); });
    });

    on($('g-ins-auto'), 'change', function () {
      if (!this.checked) {
        /* 자동 추정을 끌 때 지금 보이는 추정치를 그대로 들고 가서 값이 튀지 않게 */
        state.insurance = insuranceEstimate(state.gross);
      }
      state.insAuto = this.checked;
      clearPreset();
      syncInputs();
      commit();
    });

    on($('g-auto'), 'change', function () {
      if (!this.checked) {
        state.prepaid = estimatePrepaid(state.gross, state.deps);
      }
      state.prepaidAuto = this.checked;
      clearPreset();
      syncInputs();
      commit();
    });

    on($('g-homeless'), 'change', function () {
      state.homeless = this.checked;
      clearPreset();
      syncInputs();
      commit();
    });

    all('[data-gross]').forEach(function (b) {
      on(b, 'click', function () {
        state.gross = Number(b.getAttribute('data-gross')) || 0;
        clearPreset();
        syncInputs();
        commit();
      });
    });

    all('[data-deps]').forEach(function (b) {
      on(b, 'click', function () {
        state.deps = Number(b.getAttribute('data-deps')) || 0;
        clearPreset();
        syncInputs();
        commit();
      });
    });

    all('[data-kids]').forEach(function (b) {
      on(b, 'click', function () {
        state.kids = Number(b.getAttribute('data-kids')) || 0;
        clearPreset();
        syncInputs();
        commit();
      });
    });

    all('[data-rent-month]').forEach(function (b) {
      on(b, 'click', function () {
        state.rent = (Number(b.getAttribute('data-rent-month')) || 0) * 12;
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
        Object.keys(PRESETS.junior).forEach(function (k) { state[k] = PRESETS.junior[k]; });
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
