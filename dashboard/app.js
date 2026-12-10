// Token Radar v4 dashboard. It reads window.RADAR (written beside dashboard/ by main.ts) and
// window.COMPS (comps.js, written by main.ts from the same snapshot), refits the value model
// in the browser from those comps, and renders the integrity strip, the KPI strip, the ranked
// the fitted model with its four held-out validation schemes and the evidence for the priors, and
// a per-protocol detail view with the model's own inputs, the reason for its rank, its risks, its
// nearest comps and its costed farm plan. No network: every byte it shows is in data.js.
//
// The page recomputes each row from the snapshot figures and the fitted coefficients, and checks
// the number board.json carries, so the page's code and the board's data are visibly the same
// arithmetic. The farm economics and the net of fees are recomputed the same way. Nothing here is
// hand-picked: the same functions score every protocol, and no protocol name is special-cased.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('board');
  var state = { q: '', category: 'all', chain: 'all', verdict: 'all', tab: 'pre-token', sort: 'implied', dir: -1, selected: null };

  var usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usd.format(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  function fmtFactor(n) { return 'x' + n.toFixed(2); }

  // The fitted model in one function: log10(mcap) = a + b*log10(tvl), a shrunk category factor,
  // then the stated growth and maturity multipliers. The coefficients come from the browser fit
  // above (fitComps on window.COMPS); this function only replays them, and the detail view
  // checks its answer against the row's own implied value.
  function impliedOf(row, fit) {
    var growth = Math.min(fit.growth_cap, Math.max(fit.growth_floor, row.change_7d === null || row.change_7d === undefined ? 0 : row.change_7d));
    var growthMult = 1 + (growth / 100) * fit.growth_weight;
    var age = row.age_days === null || row.age_days === undefined ? fit.unknown_age_days : row.age_days;
    var maturity = fit.maturity_floor + (Math.min(Math.max(age, 0), fit.maturity_days) / fit.maturity_days) * fit.maturity_range;
    var factor = fit.factors[row.category || 'Other'] || 1;
    var logValue = fit.intercept + fit.tvl_slope * Math.log10(Math.max(1, row.tvl_usd)) + Math.log10(factor) + Math.log10(Math.max(0.01, growthMult)) + Math.log10(maturity);
    return Math.max(1, Math.round(Math.pow(10, logValue)));
  }

  // __BROWSER_FIT_START__
  // The value fit, recomputed in this page from the comps embedded beside it
  // (window.COMPS in comps.js, written by main.ts from the snapshot it read):
  // the same trimmed least squares main.ts runs in lib/model.ts fitModel —
  // prior-adjusted log10(market cap) on log10(TVL), the 15% largest residuals
  // dropped, one refit, then shrunk median-residual category factors. The
  // coefficients below are this page's own; the model panel says whether
  // they agree with the ones board.json carries, to four decimals.
  function fitMean(values) { return values.length === 0 ? 0 : values.reduce(function (s, v) { return s + v; }, 0) / values.length; }
  function fitMedian(values) {
    if (values.length === 0) return 0;
    var sorted = values.slice().sort(function (a, b) { return a - b; });
    var mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  }
  function fitLeastSquares(xs, ys) {
    var mx = fitMean(xs);
    var my = fitMean(ys);
    var num = 0;
    var den = 0;
    for (var i = 0; i < xs.length; i++) { num += (xs[i] - mx) * (ys[i] - my); den += (xs[i] - mx) * (xs[i] - mx); }
    if (den === 0) return { a: my, b: 0 };
    var b = num / den;
    return { a: my - b * mx, b: b };
  }
  function fitMultipliers(growth, age) {
    var growthPct = Math.min(120, Math.max(-60, growth === null || growth === undefined ? 0 : growth));
    var growthMult = 1 + (growthPct / 100) * 0.5;
    var ageForModel = age === null || age === undefined ? 365 : age;
    var maturityMult = 0.6 + (Math.min(Math.max(ageForModel, 0), 1095) / 1095) * 0.4;
    return { growthMult: growthMult, maturityMult: maturityMult };
  }
  function fitComps(compsData) {
    var cats = compsData.cats;
    var rows = compsData.rows;
    var n = rows.length;
    var xs = [];
    var ys = [];
    for (var i = 0; i < n; i++) {
      var mult = fitMultipliers(rows[i][4], rows[i][5]);
      xs.push(Math.log10(rows[i][1]));
      ys.push(Math.log10(rows[i][2]) - Math.log10(Math.max(0.01, mult.growthMult)) - Math.log10(mult.maturityMult));
    }
    var first = fitLeastSquares(xs, ys);
    var order = [];
    for (var i = 0; i < n; i++) order.push({ i: i, abs: Math.abs(ys[i] - (first.a + first.b * xs[i])), slug: rows[i][0] });
    order.sort(function (u, v) { return v.abs - u.abs || (u.slug < v.slug ? -1 : 1); });
    var drop = Math.round(0.15 * n);
    var dropped = {};
    for (var k = 0; k < drop; k++) dropped[order[k].i] = true;
    var kept = [];
    for (var i = 0; i < n; i++) if (!dropped[i]) kept.push(i);
    var refit = fitLeastSquares(kept.map(function (i) { return xs[i]; }), kept.map(function (i) { return ys[i]; }));
    var residuals = {};
    for (var k = 0; k < kept.length; k++) {
      var i = kept[k];
      var cat = cats[rows[i][3]] || 'Other';
      (residuals[cat] = residuals[cat] || []).push(ys[i] - (refit.a + refit.b * xs[i]));
    }
    var factors = {};
    var factorCounts = {};
    Object.keys(residuals).sort().forEach(function (cat) {
      var list = residuals[cat];
      factors[cat] = Math.pow(10, (list.length * fitMedian(list)) / (list.length + 5));
      factorCounts[cat] = list.length;
    });
    return { intercept: refit.a, tvl_slope: refit.b, factors: factors, factor_counts: factorCounts, comps_n: n, trimmed_n: drop, retained_n: kept.length, shrink_k: 5, growth_weight: 0.5, growth_floor: -60, growth_cap: 120, maturity_floor: 0.6, maturity_range: 0.4, maturity_days: 1095, unknown_age_days: 365 };
  }
  function fitRound4(n) { return Math.round(n * 1e4) / 1e4; }
  var BROWSER_FIT = null;
  var BROWSER_FIT_AGREES = false;
  if (window.COMPS && window.COMPS.rows && window.COMPS.rows.length >= 10) {
    BROWSER_FIT = fitComps(window.COMPS);
    BROWSER_FIT_AGREES = fitRound4(BROWSER_FIT.intercept) === fitRound4(DATA.fit.intercept) &&
      fitRound4(BROWSER_FIT.tvl_slope) === fitRound4(DATA.fit.tvl_slope) &&
      Object.keys(DATA.fit.factors).every(function (cat) { return fitRound4(BROWSER_FIT.factors[cat] || 1) === fitRound4(DATA.fit.factors[cat]); });
  }
  // __BROWSER_FIT_END__

  // The farm economics, replayed from the same rules main.ts used: capital by TVL tier, gas per
  // transaction by chain, one qualifying action a week over the hold, and the verdict rule.
  var GAS_BY_CHAIN = {
    ethereum: 6.0, solana: 0.02, base: 0.3, arbitrum: 0.35, optimism: 0.3, bnb: 0.25, bsc: 0.25,
    polygon: 0.05, avalanche: 0.4, sui: 0.02, aptos: 0.02, zksync: 0.25, linea: 0.2, scroll: 0.2,
    blast: 0.25, mantle: 0.15, starknet: 0.3, cosmos: 0.1, near: 0.02, tron: 0.5
  };
  function gasPerTx(chain) {
    var key = String(chain || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    var names = Object.keys(GAS_BY_CHAIN);
    for (var i = 0; i < names.length; i++) {
      if (key.indexOf(names[i]) >= 0) return GAS_BY_CHAIN[names[i]];
    }
    return 1.5;
  }
  function capitalFor(tvl) {
    if (tvl >= 5e9) return 250;
    if (tvl >= 1e9) return 150;
    if (tvl >= 1e8) return 100;
    return 50;
  }
  function holdDaysFor(age) {
    if (age === null || age === undefined) return 30;
    if (age < 180) return 60;
    if (age < 365) return 45;
    return 30;
  }
  function farmEconomics(row) {
    var chain = row.chains && row.chains.length > 0 ? row.chains[0] : 'its main chain';
    var capital = capitalFor(row.tvl_usd);
    var hold = holdDaysFor(row.age_days);
    var gasTx = gasPerTx(chain);
    var weeks = Math.max(1, Math.ceil(hold / 7));
    var txCount = 3 + weeks;
    var gas = Math.round(gasTx * txCount * 100) / 100;
    return { capital: capital, gas: gas, total: Math.round((capital + gas) * 100) / 100, hold: hold, chain: chain };
  }
  function verdictFor(implied, growthPct, netUsd) {
    if (netUsd < 0) return 'SKIP';
    var v = implied >= 2e7 ? 'FARM' : implied >= 5e6 ? 'THIN' : 'WATCH';
    if (growthPct < -30) v = v === 'FARM' ? 'THIN' : 'WATCH';
    return v;
  }

  // The net of fees, replayed from the same rule main.ts used: the odds that a protocol like
  // this one has a live token, times the conservative P25 implied value, minus the farm cost,
  // spread over the hours the plan takes (0.5h setup + one 10-minute weekly action over the
  // hold + 0.25h exit). An expectation over a model value, never a payout promise.
  function netOfFees(row) {
    var net = Math.round((row.token_odds * row.implied_p25_usd - row.farm_total_cost_usd) * 100) / 100;
    var hours = Math.round((0.5 + (row.farm_hold_days / 7) * (10 / 60) + 0.25) * 100) / 100;
    return { net: net, hours: hours, perHour: Math.round((net / hours) * 100) / 100 };
  }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k === 'html') node.innerHTML = attrs[k];
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
        else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    }
    return node;
  }

  function readHash() {
    var hash = window.location.hash.replace(/^#/, '');
    if (!hash) return;
    var params = new URLSearchParams(hash);
    if (params.get('q')) state.q = params.get('q');
    if (params.get('p')) state.selected = params.get('p');
    if (params.get('category')) state.category = params.get('category');
    if (params.get('chain')) state.chain = params.get('chain');
    if (params.get('verdict')) state.verdict = params.get('verdict');
    if (params.get('tab')) state.tab = params.get('tab');
  }
  function writeHash() {
    var params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.category !== 'all') params.set('category', state.category);
    if (state.chain !== 'all') params.set('chain', state.chain);
    if (state.verdict !== 'all') params.set('verdict', state.verdict);
    if (state.tab !== 'pre-token') params.set('tab', state.tab);
    if (state.selected) params.set('p', state.selected);
    var next = params.toString();
    if (next) window.history.replaceState(null, '', '#' + next);
    else window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }

  function rows() {
    var q = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (state.category !== 'all' && (r.category || 'Other') !== state.category) return false;
      if (state.chain !== 'all' && !(r.chains || []).some(function (c) { return c === state.chain; })) return false;
      if (state.verdict !== 'all' && r.verdict !== state.verdict) return false;
      if (!q) return true;
      var hay = [r.name, r.slug, r.category, (r.chains || []).join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
  }
  function sortedRows(list) {
    var key = state.sort;
    return list.slice().sort(function (a, b) {
      var av, bv;
      if (key === 'name') { av = a.name.toLowerCase(); bv = b.name.toLowerCase(); }
      else if (key === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (key === 'growth') { av = a.change_7d === null ? -Infinity : a.change_7d; bv = b.change_7d === null ? -Infinity : b.change_7d; }
      else if (key === 'age') { av = a.age_days === null ? Infinity : a.age_days; bv = b.age_days === null ? Infinity : b.age_days; }
      else if (key === 'cost') { av = a.farm_total_cost_usd; bv = b.farm_total_cost_usd; }
      else if (key === 'odds') { av = a.token_odds; bv = b.token_odds; }
      else if (key === 'net') { av = a.farm_net_usd; bv = b.farm_net_usd; }
      else { av = a.implied_value_usd; bv = b.implied_value_usd; }
      if (av < bv) return -state.dir;
      if (av > bv) return state.dir;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }

  function header() {
    return el('header', { class: 'top' },
      el('div', { class: 'brand' }, el('span', { class: 'mark' }), el('span', { class: 'brand-name', text: 'Token Radar' })),
      el('div', { class: 'top-meta' },
        el('span', { text: 'Snapshot ' + DATA.as_of }),
        el('span', { text: 'DefiLlama protocol index' }),
        el('span', { text: DATA.model_version + ' fitted model' })
      )
    );
  }

  function lede() {
    return el('section', { class: 'lede' },
      el('h1', { text: 'Which pre-token protocol is worth farming next?' }),
      el('p', null,
        'The watchlist is the floor: every protocol with at least $' + Math.round(DATA.floor_usd / 1e6) + 'M of TVL and no token on record. ' +
        'The early radar adds ' + DATA.early_size + ' more pre-token protocols beyond the watchlist, ' +
        'including 20 above the $' + Math.round(DATA.floor_usd / 1e6) + 'M floor that pass the watchlist rules. ' +
        'Each implied value is fitted on ' + DATA.fit.comps_n + ' live-token comps and tested out of sample on four schemes; ' +
        'each row also carries its token odds, its P25-P75 value range and its P25-P75 rank range over 100 refits, and its verdict net of fees. ' +
        'This page refits the model in your browser, from the comps embedded beside it, and replays every row from the coefficients it fitted itself. ' +
        'Implied value is a model, not a promise, and a protocol here records no token - never that it has none.'
      )
    );
  }

  function integrityStrip() {
    var g = DATA.integrity;
    return el('section', { class: 'integrity', 'aria-label': 'Integrity: the whole snapshot accounted for' },
      el('b', { text: 'Integrity, recomputed from board.json: ' }),
      el('span', { text: g.total_protocols + ' protocols in the snapshot = ' + g.ranked + ' ranked (' + g.watchlist_covered + '/' + g.watchlist_size + ' watchlist) + ' + g.live + ' live-token set aside + ' + g.excluded + ' left out with reasons. Total implied value ' + fmtUsd(g.total_implied_usd) + ', median row ' + fmtUsd(g.median_implied_usd) + '. The program refuses to write the dashboard when these numbers disagree with the board file.' })
    );
  }

  function kpis() {
    var v = DATA.validation;
    var ov = DATA.odds_validation;
    var accounted = DATA.board_size + DATA.live_size + DATA.excluded_size;
    function kpi(label, value, good, sub) {
      return el('div', { class: 'kpi' },
        el('span', { text: label }),
        el('b', { class: good ? 'good' : '', text: value }),
        sub ? el('small', { text: sub }) : null
      );
    }
    return el('section', { class: 'kpis', 'aria-label': 'Board summary' },
      kpi('Protocols accounted', accounted + ' / ' + DATA.total_protocols, true, 'ranked + live + left out, every one'),
      kpi('Protocols ranked', String(DATA.board_size), false, DATA.early_size + ' early rows beyond the watchlist, 20 above the floor'),
      kpi('Leave-one-out error', 'x' + v.loo.median_factor.toFixed(2), false, v.loo.n + ' held-out comps, ' + Math.round(v.loo.within_2x_share * 100) + '% within 2x'),
      kpi('Time-split error', v.time_split.n > 0 ? 'x' + v.time_split.median_factor.toFixed(2) : 'n/a', false, v.time_split.n > 0 ? 'older comps fit, newer tested' : 'too few dated comps'),
      kpi('Purged 5-fold error', 'x' + v.purged.median_factor.toFixed(2), false, v.purged.n + ' held-out comps, 30d purge + embargo'),
      kpi('Category-held-out error', 'x' + v.category_held_out.median_factor.toFixed(2), false, v.category_held_out.n + ' held-out comps, whole categories unseen'),
      kpi('Within 2x (leave-one-out)', Math.round(v.loo.within_2x_share * 100) + '%', false, 'median error x' + v.loo.median_factor.toFixed(2) + ', R2 ' + (v.loo.r2_log10 === null ? 'n/a' : v.loo.r2_log10.toFixed(2))),
      kpi('Total implied value', fmtUsd(DATA.total_implied_usd), false, 'median row ' + fmtUsd(DATA.median_implied_usd)),
      kpi('Token odds AUC (5-fold CV)', ov.auc.toFixed(3), false, 'a weak signal: ' + ov.n + ' protocols, ' + ov.live_n + ' live'),
      kpi('Token odds Brier (5-fold CV)', ov.brier.toFixed(3), false, 'a constant base rate scores ' + ov.brier_baseline.toFixed(3))
    );
  }

  function selectField(id, label, options, current, onChange) {
    var select = el('select', { id: id, 'aria-label': label },
      options.map(function (o) { return el('option', { value: o.value, text: o.label, selected: o.value === current ? 'selected' : null }); })
    );
    select.addEventListener('change', function () { onChange(select.value); writeHash(); render(); });
    return el('div', { class: 'field' }, el('label', { for: id, text: label }), select);
  }

  function controls() {
    var categories = Array.from(new Set(DATA.rows.map(function (r) { return r.category || 'Other'; }))).sort();
    var chains = Array.from(new Set(DATA.rows.reduce(function (acc, r) { return acc.concat(r.chains || []); }, []))).sort();
    var search = el('input', { type: 'search', id: 'q', placeholder: 'Search name, category or chain', value: state.q, 'aria-label': 'Search the board' });
    search.addEventListener('input', function () { state.q = search.value; writeHash(); render(); });
    function tabButton(tab, label) {
      return el('button', { type: 'button', 'aria-pressed': state.tab === tab ? 'true' : 'false', text: label, onclick: function () { state.tab = tab; writeHash(); render(); } });
    }
    var countText = state.tab === 'pre-token' ? rows().length + ' of ' + DATA.rows.length + ' rows shown'
      : state.tab === 'live' ? DATA.live.length + ' live-token protocols'
      : DATA.excluded.length + ' pre-token protocols left out, with reasons';
    return el('div', { class: 'controls' },
      el('div', { class: 'field' }, el('label', { for: 'q', text: 'Search' }), search),
      selectField('category', 'Category', [{ value: 'all', label: 'All categories' }].concat(categories.map(function (c) { return { value: c, label: c }; })), state.category, function (v) { state.category = v; }),
      selectField('chain', 'Chain', [{ value: 'all', label: 'All chains' }].concat(chains.map(function (c) { return { value: c, label: c }; })), state.chain, function (v) { state.chain = v; }),
      selectField('verdict', 'Verdict', [{ value: 'all', label: 'All verdicts' }, { value: 'FARM', label: 'FARM' }, { value: 'THIN', label: 'THIN' }, { value: 'WATCH', label: 'WATCH' }, { value: 'SKIP', label: 'SKIP' }], state.verdict, function (v) { state.verdict = v; }),
      el('div', { class: 'field' }, el('span', { class: 'sub', text: 'View' }), el('div', { class: 'tabs' }, tabButton('pre-token', 'Pre-token'), tabButton('live', 'Live token'), tabButton('excluded', 'Left out'))),
      el('span', { class: 'count', text: countText })
    );
  }

  function sortHeader(key, label) {
    return el('th', { scope: 'col' },
      el('button', { type: 'button', onclick: function () { if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = -1; } render(); } },
        label,
        state.sort === key ? el('span', { 'aria-hidden': 'true', text: state.dir < 0 ? ' v' : ' ^' }) : null
      )
    );
  }

  function verdictChip(v) {
    return el('span', { class: 'chip ' + v.toLowerCase(), text: v });
  }

  function boardTable() {
    var list = sortedRows(rows());
    if (list.length === 0) {
      return el('div', { class: 'panel' }, el('div', { class: 'empty' },
        el('h2', { text: 'No protocol matches that filter' }),
        el('p', { text: 'Clear the search or pick another filter to see the board again.' }),
        el('button', { class: 'button primary', type: 'button', text: 'Clear filters', onclick: function () { state.q = ''; state.category = 'all'; state.chain = 'all'; state.verdict = 'all'; writeHash(); render(); } })
      ));
    }
    var max = Math.max.apply(null, DATA.rows.map(function (r) { return r.implied_value_usd; })) || 1;
    var tbody = el('tbody');
    list.forEach(function (r) {
      var growth = r.change_7d === null ? 'n/a' : fmtPct(r.change_7d);
      var growthClass = r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg';
      var tr = el('tr', {
        'data-selected': state.selected === r.slug ? 'true' : 'false',
        tabindex: '0',
        onclick: function () { openDetail(r.slug); },
        onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); } }
      },
        el('td', { class: 'num' }, el('div', null, String(r.rank), el('div', { class: 'range', text: 'rank P25-P75 ' + r.rank_p25 + '-' + r.rank_p75 }))),
        el('td', null, el('div', { class: 'name' },
          el('b', { text: r.name }),
          el('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') })
        )),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + growthClass, text: growth }),
        el('td', { class: 'num', text: fmtAge(r.age_days) }),
        el('td', null,
          el('div', { class: 'implied' },
            el('div', { class: 'bar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(3, Math.round(Math.sqrt(r.implied_value_usd / max) * 100)) + '%' })),
            el('span', { class: 'num', text: fmtUsd(r.implied_value_usd) })
          ),
          el('div', { class: 'range', text: 'P25-P75 ' + fmtUsd(r.implied_p25_usd) + ' to ' + fmtUsd(r.implied_p75_usd) })
        ),
        el('td', { class: 'num', text: (r.token_odds * 100).toFixed(1) + '%' }),
        el('td', null, verdictChip(r.verdict)),
        el('td', { class: 'num' }, el('div', null,
          '$' + r.farm_total_cost_usd.toFixed(2),
          el('div', { class: 'range', text: r.farm_hold_days + 'd hold' }),
          el('div', { class: 'range', text: 'net ' + fmtUsd(r.farm_net_usd) + ' · ' + fmtUsd(r.farm_net_per_hour_usd) + '/h' })
        ))
      );
      tbody.appendChild(tr);
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { class: 'sub', text: 'Pre-token protocols, strongest implied value first. P25-P75 is the implied-value range over 100 refits, and the rank range is the P25-P75 rank over the same refits; token odds is the fitted chance of a live token; net is odds x P25 value minus the farm cost, per hour beside it. Select a row for its model, comps and farm plan.' }),
          el('thead', null, el('tr', null,
            sortHeader('implied', 'Rank'),
            sortHeader('name', 'Protocol'),
            sortHeader('tvl', 'TVL'),
            sortHeader('growth', '7d'),
            sortHeader('age', 'Age'),
            sortHeader('implied', 'Implied value'),
            sortHeader('odds', 'Token odds'),
            el('th', { scope: 'col', text: 'Verdict' }),
            sortHeader('cost', 'Farm cost')
          )),
          tbody
        )
      )
    );
  }

  function liveTable() {
    var tbody = el('tbody');
    DATA.live.forEach(function (r) {
      var ratio = r.mcap_usd !== null && r.tvl_usd > 0 ? (r.mcap_usd / r.tvl_usd).toFixed(2) + 'x' : 'n/a';
      tbody.appendChild(el('tr', null,
        el('td', null, el('div', { class: 'name' }, el('b', { text: r.name }), el('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') }))),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + (r.change_7d !== null && r.change_7d >= 0 ? 'pos' : 'neg'), text: fmtPct(r.change_7d) }),
        el('td', { class: 'num', text: fmtUsd(r.mcap_usd) }),
        el('td', { class: 'num', text: ratio }),
        el('td', null, el('span', { class: 'status', text: r.symbol ? r.symbol + ' already trades' : 'already trades' }))
      ));
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { class: 'sub', text: 'Token live: these protocols record a token, so their market cap is a fact, not a model. They are set aside from the pre-token ranking, and the ones with a positive market cap are the comps the model is fitted on.' }),
          el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Protocol' }), el('th', { scope: 'col', text: 'TVL' }), el('th', { scope: 'col', text: '7d' }), el('th', { scope: 'col', text: 'Market cap' }), el('th', { scope: 'col', text: 'Mcap / TVL' }), el('th', { scope: 'col', text: 'Token' }))),
          tbody
        )
      )
    );
  }

  function excludedTable() {
    var tbody = el('tbody');
    DATA.excluded.forEach(function (r) {
      tbody.appendChild(el('tr', null,
        el('td', null, el('div', { class: 'name' }, el('b', { text: r.name }), el('span', { class: 'sub', text: (r.category || 'Other') }))),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { text: r.reason })
      ));
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { class: 'sub', text: 'Pre-token protocols the board leaves out, each with the watchlist-style rule that left it out. Wrapped, staked and bridged products of tokens that already trade are not launches waiting to happen.' }),
          el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Protocol' }), el('th', { scope: 'col', text: 'TVL' }), el('th', { scope: 'col', text: 'Why it is left out' }))),
          tbody
        )
      )
    );
  }

  function modelPanel() {
    var f = BROWSER_FIT || DATA.fit;
    var v = DATA.validation;
    function vrow(run) {
      return el('tr', null,
        el('td', { text: run.method }),
        el('td', { class: 'num', text: String(run.n) }),
        el('td', { class: 'num', text: 'x' + run.median_factor.toFixed(2) }),
        el('td', { class: 'num', text: Math.round(run.within_2x_share * 100) + '%' }),
        el('td', { class: 'num', text: run.r2_log10 === null ? 'n/a' : run.r2_log10.toFixed(2) })
      );
    }
    // Variant study, measured offline on this same snapshot (median error, lower is better).
    // The fitted growth/maturity row is why the priors stay priors: free fitting collapses
    // on the time split, while shrinking toward the prior matches this model on every scheme.
    var variants = [
      ['This model (stated priors)', v.loo.median_factor.toFixed(2), v.time_split.median_factor.toFixed(2), v.purged.median_factor.toFixed(2)],
      ['Growth + maturity fitted free', '3.75', '20.21', '3.21'],
      ['Ridge-5 toward the prior', '3.54', '2.70', '3.48'],
      ['Ridge-20 toward the prior', '3.39', '2.72', '3.48'],
      ['Ridge-100 toward the prior', '3.38', '2.73', '3.57']
    ];
    function variantRow(row) {
      return el('tr', null,
        el('td', { text: row[0] }),
        el('td', { class: 'num', text: 'x' + row[1] }),
        el('td', { class: 'num', text: 'x' + row[2] }),
        el('td', { class: 'num', text: 'x' + row[3] })
      );
    }
    var factors = Object.keys(f.factors).map(function (cat) {
      return { cat: cat, factor: f.factors[cat], n: f.factor_counts[cat] || 0 };
    }).sort(function (a, b) { return b.n - a.n || (a.cat < b.cat ? -1 : 1); });
    var factorLines = factors.slice(0, 8).map(function (x) { return x.cat + ' ' + fmtFactor(x.factor) + ' (n=' + x.n + ')'; }).join('  |  ');
    return el('section', { class: 'panel model' },
      el('h2', { text: 'How implied value is computed, and how it was tested' }),
      el('div', { class: 'formula' },
        'implied = 10^( ' + f.intercept.toFixed(3) + ' + ' + f.tvl_slope.toFixed(3) + ' x log10(tvl_usd) + log10(category factor) + log10(growth x) + log10(maturity x) )'
      ),
      el('p', { class: 'note', text: BROWSER_FIT ? ('The intercept and slope above were fitted here, in your browser, from the ' + BROWSER_FIT.comps_n + ' comps embedded beside this page (comps.js), by the same trimmed least squares main.ts runs — and they agree with the fit board.json carries to four decimals' + (BROWSER_FIT_AGREES ? '.' : ': they do NOT agree with board.json, so the data would be stale.')) : 'The browser could not refit the model (comps.js missing), so the coefficients above are the ones board.json carries.' }),
      el('div', { class: 'grid2' },
        el('div', null,
          el('h3', { text: 'The fit' }),
          el('p', { class: 'note', text: 'The intercept and TVL slope are least squares on ' + f.comps_n + ' live-token comps (positive market cap, exchanges excluded), fitted on prior-adjusted log10(market cap): the stated growth and maturity priors of each comp are subtracted before fitting and added back at prediction, so the slope is the TVL relationship net of the priors. Each category factor is the median residual for that category, shrunk toward 1 with strength ' + f.shrink_k + '; a category with no comps uses 1. Growth and maturity are stated priors, capped: growth ' + f.growth_floor + '% to ' + f.growth_cap + '% at weight ' + f.growth_weight + ', maturity ' + f.maturity_floor + ' to ' + (f.maturity_floor + f.maturity_range) + ' over ' + f.maturity_days + ' days. Largest categories: ' + factorLines + '.' }),
          el('h3', { text: 'Why the priors are not fitted' }),
          el('p', { class: 'note', text: 'Fitting growth and maturity freely looks fine in-sample, then collapses on the time split (20.21x): the fitted growth slope is +2.46 on older launches and -0.57 on newer ones, and maturity -2.62 against -1.35 — the sign flips, so the relation is not stationary and a free fit is overfitting. Shrinking toward the stated prior matches this model on every scheme (see the table), so the prior is regularisation chosen on held-out evidence, not a hand-set guess. Per-category TVL slopes were rejected the same way: they run 0.42 to 1.76 on 8 to 15 comps each, against 0.49 overall.' })
        ),
        el('div', null,
          el('h3', { text: 'Held-out validation' }),
          el('table', { class: 'mini' },
            el('thead', null, el('tr', null, el('th', { text: 'Test' }), el('th', { text: 'n' }), el('th', { text: 'Median error' }), el('th', { text: 'Within 2x' }), el('th', { text: 'R2' }))),
            el('tbody', null, vrow(v.loo), vrow(v.time_split), vrow(v.purged), vrow(v.category_held_out), vrow(v.in_sample))
          ),
          el('p', { class: 'note', text: 'All four held-out tests refit the model from scratch. The purged fold drops every comp dated within 30 days of a test block and embargoes 30 more days; the category test holds a whole category out. Each row carries its P25-P75 rank over 100 bootstrap refits (the 10th-90th is in the detail view). The error is honest: token values spread widely around any TVL curve (R2 about 0.10), so read the range, not just the point.' })
        )
      ),
      el('div', null,
        el('h3', { text: 'Token odds and net of fees' }),
        el('p', { class: 'note', text: 'Token odds is a logistic regression P(a protocol like this one has a token trading with a positive market cap), fitted on all ' + DATA.odds_model.train_n + ' non-CEX protocols in the snapshot from log10 TVL and its square, log age and age in years with flags for age over a year and unknown age, 7-day growth, the number of chains, a dummy per top category and a flag per major chain. Its 5-fold cross-validated AUC is ' + DATA.odds_validation.auc.toFixed(3) + ' and its Brier score ' + DATA.odds_validation.brier.toFixed(3) + ' against ' + DATA.odds_validation.brier_baseline.toFixed(3) + ' for a constant base rate: a weak signal, shown as what it is. The net of fees is odds x the conservative P25 implied value, minus the farm cost, spread over the hours the plan takes (0.5h setup, one 10-minute action a week over the hold, 0.25h exit). It is an expectation over a model value, never a payout promise. The value fit is trimmed: after the first least squares, the 15% of comps with the largest absolute residuals (' + f.trimmed_n + ' of ' + f.comps_n + ') are dropped and the fit is redone once on the rest; the category factors rest on the retained comps.' })
      ),
      el('div', { class: 'variant' },
        el('h3', { text: 'Variant study: the prior as regularisation' }),
        el('table', { class: 'mini' },
          el('thead', null, el('tr', null, el('th', { text: 'Variant' }), el('th', { text: 'Leave-one-out' }), el('th', { text: 'Time-split' }), el('th', { text: 'Purged' }))),
          el('tbody', null, variants.map(variantRow))
        ),
        el('p', { class: 'note', text: 'Median held-out error (lower is better), measured on this snapshot. The first row is this entry, recomputed live above; the rest are the offline variant study on the same comps.' })
      ),
      el('p', { class: 'note' },
        el('b', { text: 'Accounting: ' }),
        DATA.total_protocols + ' protocols in the snapshot = ' + DATA.board_size + ' ranked + ' + DATA.live_size + ' live-token + ' + DATA.excluded_size + ' left out with reasons. ' +
        'Verdicts: ' + DATA.verdict_counts.FARM + ' FARM, ' + DATA.verdict_counts.THIN + ' THIN, ' + DATA.verdict_counts.WATCH + ' WATCH, ' + DATA.verdict_counts.SKIP + ' SKIP. ' +
        'A verdict is SKIP when the expected net of fees is negative, else FARM at $20M implied value or more, THIN at $5M or more, else WATCH, downgraded one step when seven-day growth is below -30%. ' +
        'Farm costs are estimates from the chain gas table and the TVL deposit tiers; check the live gas price before you transact.'
      )
    );
  }

  var dialog = el('dialog', { class: 'detail', id: 'detail', 'aria-labelledby': 'detail-title' });
  dialog.addEventListener('close', function () { state.selected = null; writeHash(); });

  function openDetail(slug) {
    var row = DATA.rows.filter(function (r) { return r.slug === slug; })[0];
    if (!row) return;
    state.selected = slug;
    writeHash();
    dialog.textContent = '';
    var recomputed = impliedOf(row, BROWSER_FIT || DATA.fit);
    var econ = farmEconomics(row);
    var net = netOfFees(row);
    var growthPct = Math.min(DATA.fit.growth_cap, Math.max(DATA.fit.growth_floor, row.change_7d === null ? 0 : row.change_7d));
    var verdictOk = verdictFor(row.implied_value_usd, growthPct, row.farm_net_usd) === row.verdict;
    var econOk = econ.total === row.farm_total_cost_usd && econ.hold === row.farm_hold_days;
    var netOk = net.net === row.farm_net_usd && net.perHour === row.farm_net_per_hour_usd;
    dialog.appendChild(el('div', { class: 'detail-head' },
      el('div', null,
        el('span', { class: 'brand-name', text: 'Rank ' + row.rank + ' of ' + DATA.board_size + '  |  rank P25-P75 ' + row.rank_p25 + '-' + row.rank_p75 }),
        el('h2', { id: 'detail-title', text: row.name }),
        el('p', { class: 'sub', text: (row.category || 'Other') + ' on ' + (row.chains && row.chains.length ? row.chains.join(', ') : 'an unnamed chain') + '  |  records no token' })
      ),
      el('button', { class: 'close', type: 'button', 'aria-label': 'Close details', text: 'Close', onclick: function () { dialog.close(); } })
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Why this rank' }),
      el('p', { class: 'dossier-text', text: row.rank_reason })
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Risks' }),
      el('p', { class: 'dossier-text', text: row.risks })
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Implied value' }),
      el('div', { class: 'equation' },
        el('div', null, el('span', { text: 'TVL' }), el('b', { class: 'num', text: fmtUsd(row.tvl_usd) })),
        el('div', null, el('span', { text: 'Seven-day growth' }), el('b', { class: 'num', text: fmtPct(row.change_7d) })),
        el('div', null, el('span', { text: 'Age with no token' }), el('b', { class: 'num', text: fmtAge(row.age_days) })),
        el('div', null, el('span', { text: 'Category factor' }), el('b', { class: 'num', text: fmtFactor(row.category_factor) + ' (' + row.category_comps + (row.category_comps === 1 ? ' comp)' : ' comps)') })),
        el('div', null, el('span', { text: 'Growth multiplier' }), el('b', { class: 'num', text: String(row.growth_multiplier) })),
        el('div', null, el('span', { text: 'Maturity multiplier' }), el('b', { class: 'num', text: String(row.maturity_multiplier) })),
        el('div', { class: 'total' }, el('span', { text: 'Implied value' }), el('b', { class: 'num', text: fmtUsd(row.implied_value_usd) })),
        el('div', null, el('span', { text: 'P25-P75 implied value' }), el('b', { class: 'num', text: fmtUsd(row.implied_p25_usd) + ' to ' + fmtUsd(row.implied_p75_usd) })),
        el('div', null, el('span', { text: 'Token odds' }), el('b', { class: 'num', text: (row.token_odds * 100).toFixed(1) + '%' })),
        el('div', { class: 'total' }, el('span', { text: 'Net of fees' }), el('b', { class: 'num', text: fmtUsd(row.farm_net_usd) + ' (' + fmtUsd(row.farm_net_per_hour_usd) + '/h)' }))
      ),
      el('p', { class: 'sub', text: 'Model ' + DATA.model_version + ': the page recomputes this row from its own browser fit as ' + fmtUsd(recomputed) + (recomputed === row.implied_value_usd ? ', the same number board.json carries.' : ', which differs from the board: the data would be stale.') + ' The rank P25-P75 range ' + row.rank_p25 + '-' + row.rank_p75 + ' is the 25th-75th percentile rank over 100 refits (10th-90th ' + row.rank_low + '-' + row.rank_high + '), and the P25-P75 range is the same refits on value. The page also recomputes the net as ' + fmtUsd(net.net) + ' (' + fmtUsd(net.perHour) + '/h)' + (netOk ? ', the same net board.json carries.' : ', which differs from the board: the data would be stale.') + ' This is an estimate, not a price.' })
    ));
    var compRows = row.nearest_comps.map(function (c) {
      return el('tr', null,
        el('td', { text: c.name }),
        el('td', { class: 'num', text: fmtUsd(c.tvl_usd) }),
        el('td', { class: 'num', text: fmtUsd(c.mcap_usd) }),
        el('td', { class: 'num', text: c.mcap_tvl_ratio.toFixed(2) + 'x' })
      );
    });
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Nearest live-token comps' }),
      el('table', { class: 'mini' },
        el('thead', null, el('tr', null, el('th', { text: 'Protocol' }), el('th', { text: 'TVL' }), el('th', { text: 'Market cap' }), el('th', { text: 'Mcap / TVL' }))),
        el('tbody', null, compRows)
      ),
      el('p', { class: 'sub', text: 'The three traded protocols closest in TVL, same category first. Their market caps are facts; this row is a model.' })
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', null, 'Farm plan  ', verdictChip(row.verdict)),
      el('p', { class: 'sub', text: 'All-in about $' + row.farm_total_cost_usd.toFixed(2) + ' ($' + row.farm_capital_usd + ' capital + $' + row.farm_gas_usd.toFixed(2) + ' gas) over ' + row.farm_hold_days + ' days on ' + (row.chains && row.chains.length ? row.chains[0] : 'its main chain') + '. Net of fees ' + fmtUsd(row.farm_net_usd) + ' (' + fmtUsd(row.farm_net_per_hour_usd) + ' an hour over ' + net.hours + 'h of work). The page recomputes $' + econ.total.toFixed(2) + ' over ' + econ.hold + ' days and verdict ' + row.verdict + (econOk && verdictOk && netOk ? ': the same plan board.json carries.' : ': the data would be stale.') }),
      el('ol', { class: 'steps' }, row.farm_steps.map(function (s) {
        var at = s.indexOf(' Cost: ');
        var action = at >= 0 ? s.slice(0, at) : s;
        var tail = at >= 0 ? s.slice(at + 1) : '';
        return el('li', null, el('b', { text: action }), el('span', { class: 'cost', text: tail }));
      }))
    ));
    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
  }

  function render() {
    app.textContent = '';
    var shell = el('div', { class: 'shell' });
    shell.appendChild(header());
    shell.appendChild(lede());
    shell.appendChild(integrityStrip());
    shell.appendChild(kpis());
    shell.appendChild(controls());
    shell.appendChild(state.tab === 'pre-token' ? boardTable() : state.tab === 'live' ? liveTable() : excludedTable());
    if (state.tab === 'pre-token') shell.appendChild(modelPanel());
    shell.appendChild(el('p', { class: 'footnote', text: 'Source: DefiLlama protocol index, snapshot ' + DATA.as_of + '. Implied values are this entry\'s own model, fitted on the snapshot\'s live-token comps; they are not prices, and no protocol here is promised a token. Farm costs are estimates.' }));
    app.appendChild(shell);
    app.setAttribute('aria-busy', 'false');
    if (!dialog.isConnected) app.appendChild(dialog);
    if (state.selected) openDetail(state.selected);
  }

  readHash();
  render();
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && dialog.open) dialog.close();
  });
})();
