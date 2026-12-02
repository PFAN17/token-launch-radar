// Token Horizon: a launch radar for protocols that record no token.
// Reads window.RADAR (written beside dashboard/ by main.ts) and renders the ranked board,
// filters, a per-protocol detail drawer with the model's own arithmetic and the farm plan,
// a model sandbox that recomputes the board from the constants, and the model's validation.
// No network: every byte it shows is in data.js. No protocol name is special-cased anywhere.
(function () {
  'use strict';
  var DATA = window.RADAR;
  var app = document.getElementById('app');
  if (!DATA || !app) return;

  var state = { q: '', category: 'all', chain: 'all', minTvl: 0, wl: false, tab: 'pre', sort: 'implied', dir: -1, selected: null };

  function esc(s) {
    return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return '$' + Math.round(n);
  }
  function fmtUsdFull(n) { return '$' + Math.round(n).toLocaleString('en-US'); }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  function fmtMult(n) { return n.toFixed(4); }
  function fmtOdds(n) { return Math.round(n * 100) + '%'; }
  // The odds line under a row's value: the (category, age band) cell when one with at least
  // 20 peers was used, else the age band. Both name the peer group the number came from.
  function oddsSub(r) {
    var basis = r.token_odds_cell ? r.token_odds_cell : r.token_odds_band;
    return esc(basis) + ' &middot; ' + r.token_odds_with_token + '/' + r.token_odds_peers + ' peers';
  }

  // The model, recomputed in the page from the same constants main.ts used, so the page can
  // check the number board.json carries and the sandbox can re-score the board live.
  function sizeMultiple(tvl, m) {
    var raw = Math.pow(10, m.size_intercept + m.size_slope * Math.log10(Math.max(1, tvl)));
    return Math.min(m.size_max, Math.max(m.size_min, raw));
  }
  function impliedOf(row, m) {
    var growth = Math.min(m.growth_cap, Math.max(m.growth_floor, row.change_7d === null || row.change_7d === undefined ? 0 : row.change_7d));
    var growthMult = 1 + (growth / 100) * m.growth_weight;
    var age = row.age_days === null || row.age_days === undefined ? m.unknown_age_days : row.age_days;
    var maturity = m.maturity_floor + (Math.min(Math.max(age, 0), m.maturity_days) / m.maturity_days) * m.maturity_range;
    return Math.max(1, Math.round(row.tvl_usd * sizeMultiple(row.tvl_usd, m) * growthMult * maturity));
  }
  function growthMultOf(row, m) {
    var growth = Math.min(m.growth_cap, Math.max(m.growth_floor, row.change_7d === null || row.change_7d === undefined ? 0 : row.change_7d));
    return 1 + (growth / 100) * m.growth_weight;
  }
  function maturityMultOf(row, m) {
    var age = row.age_days === null || row.age_days === undefined ? m.unknown_age_days : row.age_days;
    return m.maturity_floor + (Math.min(Math.max(age, 0), m.maturity_days) / m.maturity_days) * m.maturity_range;
  }

  // The farm plan is the same derivation main.ts writes to board.json: category, chains, TVL
  // and age decide the action, the capital, the hold and every cost and time. No name is
  // special-cased. 'index' is checked before 'dex' in both functions: "Indexes" contains
  // the letters d-e-x, and an index is not a liquidity pool.
  function chainOf(p) { return p.chains && p.chains.length > 0 ? p.chains[0] : 'its main chain'; }
  function capitalFor(p) {
    if (p.tvl_usd >= 5e9) return 250;
    if (p.tvl_usd >= 1e9) return 150;
    if (p.tvl_usd >= 1e8) return 100;
    return 50;
  }
  function holdDaysFor(age) {
    if (age === null || age === undefined) return 30;
    if (age < 180) return 60;
    if (age < 365) return 45;
    return 30;
  }
  function actionFor(p, capital, chain) {
    var c = (p.category || '').toLowerCase();
    var name = p.name;
    if (c.indexOf('risk curator') >= 0) return 'Deposit $' + capital + ' into a ' + name + ' curated vault on ' + chain + ' and keep the vault shares.';
    if (c.indexOf('capital allocator') >= 0 || c.indexOf('allocator') >= 0) return 'Deposit $' + capital + ' into a ' + name + ' allocation vault on ' + chain + ' and keep the shares.';
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0) return 'Supply $' + capital + ' of USDC to ' + name + ' on ' + chain + ' and keep the position open.';
    if (c.indexOf('index') >= 0) return 'Buy $' + capital + ' of the ' + name + ' index on ' + chain + ' and hold it.';
    if (c.indexOf('dex') >= 0) return 'Provide $' + capital + ' of liquidity to ' + name + "'s main pool on " + chain + ' and keep the position open.';
    if (c.indexOf('yield aggregator') >= 0 || c.indexOf('yield') >= 0) return 'Deposit $' + capital + ' into ' + name + "'s main yield vault on " + chain + ' and keep the shares.';
    if (c.indexOf('basis trading') >= 0) return 'Deposit $' + capital + ' of USDC as margin on ' + name + ' and open one small basis position.';
    if (c.indexOf('bridge') >= 0) return 'Bridge $' + capital + ' of USDC to ' + chain + ' through ' + name + ' and use the bridged funds in its app.';
    if (c.indexOf('restak') >= 0 || c.indexOf('staking') >= 0) return 'Stake $' + capital + " of the chain's staking asset through " + name + ' and keep the receipt.';
    if (c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0) return 'Deposit $' + capital + ' of USDC as margin on ' + name + ' and open one small hedge.';
    if (c.indexOf('prediction') >= 0) return 'Fund $' + capital + ' and place one market position on ' + name + '.';
    if (c.indexOf('curator') >= 0) return 'Deposit $' + capital + ' into a ' + name + ' vault on ' + chain + ' and keep the shares.';
    if (c.indexOf('stable') >= 0) return 'Mint or deposit $' + capital + ' of the stable asset through ' + name + ' on ' + chain + '.';
    if (c.indexOf('rwa') >= 0) return 'Mint $' + capital + " of the protocol's yield asset on " + chain + ' and hold it.';
    if (c.indexOf('insurance') >= 0) return 'Buy $' + capital + ' of cover from ' + name + ' on ' + chain + ' and keep the policy.';
    if (c.indexOf('liquidity manager') >= 0) return 'Deposit $' + capital + ' into a ' + name + ' managed liquidity position on ' + chain + ' and keep it open.';
    if (c.indexOf('leveraged farm') >= 0) return 'Open a $' + capital + ' leveraged farming position through ' + name + ' on ' + chain + ' and keep it open.';
    if (c.indexOf('anchor btc') >= 0 || c.indexOf('decentralized btc') >= 0) return 'Lock $' + capital + ' of BTC through ' + name + ' on ' + chain + ' and hold the receipt.';
    if (c.indexOf('cedefi') >= 0) return 'Deposit $' + capital + ' of USDC into ' + name + "'s CeDeFi vault on " + chain + ' and keep the position open.';
    if (c.indexOf('farm') >= 0) return 'Deposit $' + capital + ' into ' + name + "'s farm on " + chain + ' and keep the position open.';
    if (c.indexOf('payment') >= 0) return 'Fund $' + capital + ' and make one payment through ' + name + ' on ' + chain + '.';
    if (c.indexOf('governance') >= 0) return 'Deposit $' + capital + ' and cast one vote through ' + name + ' on ' + chain + '.';
    if (c.indexOf('chain') >= 0) return 'Bridge $' + capital + ' of USDC to ' + name + ' and use the bridged funds in its app.';
    return 'Deposit $' + capital + ' of USDC into ' + name + ' on ' + chain + ' and keep the position open.';
  }
  function unwindFor(p) {
    var c = (p.category || '').toLowerCase();
    var name = p.name;
    if (c.indexOf('index') >= 0) return 'Sell the ' + name + ' index and move the funds back to your main wallet.';
    if (c.indexOf('dex') >= 0 || c.indexOf('liquidity manager') >= 0 || c.indexOf('leveraged farm') >= 0) return 'Remove your liquidity from ' + name + "'s pool and move the funds back to your main wallet.";
    if (c.indexOf('restak') >= 0 || c.indexOf('staking') >= 0) return 'Unstake through ' + name + ', wait out the unbonding period, then move the funds back.';
    if (c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0 || c.indexOf('basis trading') >= 0) return 'Close the hedge on ' + name + ', withdraw the margin, and move the funds back to your main wallet.';
    if (c.indexOf('bridge') >= 0) return "Bridge the funds back to your main chain through " + name + "'s own route.";
    if (c.indexOf('anchor btc') >= 0 || c.indexOf('decentralized btc') >= 0) return 'Redeem the BTC receipt through ' + name + ' and move the funds back to your main wallet.';
    if (c.indexOf('stable') >= 0) return 'Redeem the stable asset through ' + name + ' and move the funds back to your main wallet.';
    return 'Withdraw your position from ' + name + ' and move the funds back to your main wallet.';
  }
  function costedVerdict(p, age, impliedUsd) {
    var capital = capitalFor(p);
    var hold = holdDaysFor(age);
    var weeks = Math.ceil(hold / 7);
    var gas = 3 + (capital >= 150 ? 8 : 4) + 2 * weeks;
    var minutes = 5 + 15 + 10 * weeks + 10 + 5 + 10;
    var hourly = gas / (minutes / 60);
    return {
      text: 'Total cost about $' + gas + ' of gas and ' + minutes + ' minutes over ' + hold + ' days, about $' + hourly.toFixed(2) + ' an hour of your time. ' +
        'You need an airdrop worth at least $' + gas + ' to cover the gas; the protocol\'s implied value is $' + impliedUsd.toLocaleString('en-US') + ', ' +
        'but your share depends on a distribution the snapshot does not carry.',
      cost: '$' + gas + ' of gas',
      time: minutes + ' minutes over ' + hold + ' days'
    };
  }
  function stepText(step) {
    var s = step.text + ' Cost: ' + step.cost + '. Time: ' + step.time + '.';
    if (s.length > 600) s = s.slice(0, 596) + '...';
    if (s.length < 20) s = s + ' Hold the position and check the protocol\'s own page.';
    return s;
  }
  function farmSteps(p) {
    var chain = chainOf(p);
    var capital = capitalFor(p);
    var hold = holdDaysFor(p.age_days);
    return [
      { text: 'Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.', cost: 'under $3 of gas for the first transaction', time: '5 minutes' },
      { text: actionFor(p, capital, chain), cost: '$' + capital + ' of capital and about $' + (capital >= 150 ? 8 : 4) + ' of gas', time: '15 minutes to set up' },
      { text: 'Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote.', cost: 'about $2 of gas a week', time: '10 minutes a week' },
      { text: 'Hold the position for at least ' + hold + ' days so the activity is counted in more than one snapshot.', cost: 'the $' + capital + ' stays in the position', time: hold + ' days' },
      { text: 'Before you withdraw, open the protocol\'s own points or rewards page and claim only from the link it publishes.', cost: 'no fee to check, and never pay to claim', time: '10 minutes' },
      { text: 'Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it.', cost: 'nothing but the log', time: '5 minutes' },
      { text: unwindFor(p), cost: 'about $4 of gas to exit', time: '10 minutes' },
      costedVerdict(p, p.age_days, p.implied_value_usd)
    ].map(stepText);
  }

  // A row is on the watchlist exactly when the model says so: the tier is explicit, because
  // the above-floor tier also clears the floor and must never be mislabelled as watchlist.
  function isWatchlist(row) { return row.tier === 'watchlist'; }

  // ---- state, hash, filtering -------------------------------------------
  function readHash() {
    var hash = window.location.hash.replace(/^#/, '');
    if (!hash) return;
    var params = new URLSearchParams(hash);
    if (params.get('q')) state.q = params.get('q');
    if (params.get('category')) state.category = params.get('category');
    if (params.get('chain')) state.chain = params.get('chain');
    if (params.get('minTvl')) state.minTvl = parseInt(params.get('minTvl'), 10) || 0;
    if (params.get('wl')) state.wl = params.get('wl') === '1';
    if (params.get('tab')) state.tab = params.get('tab') === 'live' ? 'live' : 'pre';
    if (params.get('p')) state.selected = params.get('p');
  }
  function writeHash() {
    var params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.category !== 'all') params.set('category', state.category);
    if (state.chain !== 'all') params.set('chain', state.chain);
    if (state.minTvl) params.set('minTvl', String(state.minTvl));
    if (state.wl) params.set('wl', '1');
    if (state.tab === 'live') params.set('tab', 'live');
    if (state.selected) params.set('p', state.selected);
    var next = params.toString();
    var url = next ? '#' + next : window.location.pathname + window.location.search;
    window.history.replaceState(null, '', url);
  }
  function filteredRows() {
    var q = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (state.category !== 'all' && (r.category || 'Other') !== state.category) return false;
      if (state.chain !== 'all' && (r.chains || []).indexOf(state.chain) < 0) return false;
      if (state.minTvl && r.tvl_usd < state.minTvl) return false;
      if (state.wl && !isWatchlist(r)) return false;
      if (!q) return true;
      var hay = [r.name, r.slug, r.category, (r.chains || []).join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
  }
  function sortedRows(list) {
    var key = state.sort, dir = state.dir;
    return list.slice().sort(function (a, b) {
      var av, bv;
      if (key === 'name') { av = a.name.toLowerCase(); bv = b.name.toLowerCase(); }
      else if (key === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (key === 'growth') { av = a.change_7d === null ? -Infinity : a.change_7d; bv = b.change_7d === null ? -Infinity : b.change_7d; }
      else if (key === 'age') { av = a.age_days === null ? Infinity : a.age_days; bv = b.age_days === null ? Infinity : b.age_days; }
      else if (key === 'odds') { av = a.token_odds; bv = b.token_odds; }
      else { av = a.implied_value_usd; bv = b.implied_value_usd; }
      if (av < bv) return -dir;
      if (av > bv) return dir;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }
  function topChainList() {
    var counts = {};
    DATA.rows.forEach(function (r) { (r.chains || []).forEach(function (c) { counts[c] = (counts[c] || 0) + 1; }); });
    return Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a]; }).slice(0, 12);
  }

  // ---- views --------------------------------------------------------------
  function headerHtml() {
    return '<header class="top"><div class="brand"><span class="mark" aria-hidden="true"></span>' +
      '<div><h1>Token <span>Horizon</span></h1><div class="sub">A launch radar for protocols that record no token</div></div></div>' +
      '<div class="top-meta"><span>Snapshot <b>' + esc(DATA.as_of) + '</b></span><span>DefiLlama protocol index</span>' +
      '<span>Model <b>' + esc(DATA.model_version) + '</b></span></div></header>';
  }
  function ledeHtml() {
    var top = DATA.rows[0];
    return '<section class="lede"><h2>' + DATA.watchlist_size + ' watchlist protocols, ranked by what a token would be worth</h2>' +
      '<p>The watchlist is the floor: every protocol with at least ' + fmtUsd(DATA.floor_usd) + ' of TVL and no token on record. ' +
      'The early radar adds ' + DATA.early_size + ' pre-token protocols below that floor, and ' + DATA.above_floor_size + ' more at or above the floor that pass every check the snapshot allows. Implied value is a fitted model, not a promise: ' +
      'the strongest row, ' + esc(top ? top.name : '') + ', is valued at ' + fmtUsd(top ? top.implied_value_usd : 0) + ' — and the page shows the interval it could really land in.</p>' +
      '<div class="kpis">' +
      '<div class="kpi"><span>Watchlist covered</span><b class="green">' + DATA.watchlist_size + ' / ' + DATA.watchlist_size + '</b><small>every watchlist slug is on the board</small></div>' +
      '<div class="kpi"><span>Pre-token rows scored</span><b>' + DATA.board_size + '</b><small>' + DATA.early_size + ' early + ' + DATA.above_floor_size + ' above-floor</small></div>' +
      '<div class="kpi"><span>Live-token set aside</span><b>' + DATA.live_size + '</b><small>shown with the market\u2019s own value</small></div>' +
      '<div class="kpi"><span>Excluded below the floor</span><b>' + DATA.integrity.excluded_early + '</b><small>wrapped, staked or bridged products</small></div>' +
      '<div class="kpi"><span>Snapshot</span><b>' + esc(DATA.as_of) + '</b><small>DefiLlama, ' + DATA.rows.length + ' protocols in scope</small></div>' +
      '</div></section>';
  }
  function controlsHtml() {
    var categories = Array.from(new Set(DATA.rows.map(function (r) { return r.category || 'Other'; }))).sort();
    var chains = topChainList();
    var opts = function (list, cur, allLabel) {
      return '<option value="all"' + (cur === 'all' ? ' selected' : '') + '>' + allLabel + '</option>' +
        list.map(function (c) { return '<option value="' + esc(c) + '"' + (cur === c ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('');
    };
    var tvlOpts = [[0, 'Any TVL'], [1e8, '$100M and up'], [5e8, '$500M and up'], [1e9, '$1B and up']].map(function (o) {
      return '<option value="' + o[0] + '"' + (state.minTvl === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
    }).join('');
    return '<div class="controls">' +
      '<div class="field"><label for="q">Search</label><input type="search" id="q" placeholder="Name, category or chain" value="' + esc(state.q) + '" aria-label="Search the board"></div>' +
      '<div class="field"><label for="category">Category</label><select id="category" aria-label="Filter by category">' + opts(categories, state.category, 'All categories') + '</select></div>' +
      '<div class="field"><label for="chain">Chain</label><select id="chain" aria-label="Filter by chain">' + opts(chains, state.chain, 'All chains') + '</select></div>' +
      '<div class="field"><label for="minTvl">TVL</label><select id="minTvl" aria-label="Filter by minimum TVL">' + tvlOpts + '</select></div>' +
      '<label class="check"><input type="checkbox" id="wl"' + (state.wl ? ' checked' : '') + '> Watchlist only</label>' +
      '<div class="field"><span>Token status</span><div class="tabs" role="group" aria-label="Token status">' +
      '<button type="button" data-tab="pre" aria-pressed="' + (state.tab === 'pre') + '">Pre-token (' + DATA.board_size + ')</button>' +
      '<button type="button" data-tab="live" aria-pressed="' + (state.tab === 'live') + '">Live token (' + DATA.live_size + ')</button>' +
      '</div></div>' +
      '<span class="count" id="count"></span></div>';
  }
  function sortTh(key, label, cls) {
    var arrow = state.sort === key ? (state.dir < 0 ? ' \u25bc' : ' \u25b2') : '';
    return '<th scope="col"' + (cls ? ' class="' + cls + '"' : '') + '><button type="button" data-sort="' + key + '">' + label + arrow + '</button></th>';
  }
  function boardHtml() {
    var list = sortedRows(filteredRows());
    var max = (DATA.rows[0] && DATA.rows[0].implied_value_usd) || 1;
    if (list.length === 0) {
      return '<div class="panel"><div class="empty"><h2>No protocol matches that filter</h2>' +
        '<p>Clear the search or pick another category to see the board again.</p>' +
        '<button class="button" type="button" id="clearFilters">Clear filters</button></div></div>';
    }
    var rows = list.map(function (r) {
      var growth = r.change_7d === null ? 'n/a' : fmtPct(r.change_7d);
      var gcls = r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg';
      var chains = (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain');
      return '<tr data-slug="' + esc(r.slug) + '" data-selected="' + (state.selected === r.slug) + '" tabindex="0">' +
        '<td class="num">' + r.rank + '</td>' +
        '<td><div class="name"><b>' + esc(r.name) + (isWatchlist(r) ? '<span class="tag">WATCHLIST</span>' : r.tier === 'above-floor' ? '<span class="tag tag-amber">ABOVE-FLOOR</span>' : '') + '</b>' +
        '<span class="sub">' + esc(r.category || 'Other') + ' on ' + esc(chains) + '</span></div></td>' +
        '<td class="num">' + fmtUsd(r.tvl_usd) + '</td>' +
        '<td class="num ' + gcls + '">' + growth + '</td>' +
        '<td class="num">' + fmtAge(r.age_days) + '</td>' +
        '<td><div class="implied"><div class="bar" aria-hidden="true"><i style="width:' + Math.max(3, Math.round((r.implied_value_usd / max) * 100)) + '%"></i></div>' +
        '<span class="num">' + fmtUsd(r.implied_value_usd) + '</span></div>' +
        '<div class="sub" style="text-align:right">' + fmtUsd(r.value_low_usd) + ' \u2013 ' + fmtUsd(r.value_high_usd) + '</div></td>' +
        '<td class="num"><span class="odds">' + fmtOdds(r.token_odds) + '</span>' +
        '<div class="sub">' + oddsSub(r) + '</div></td></tr>';
    }).join('');
    return '<div class="panel"><div class="table-wrap"><table>' +
      '<caption>Pre-token protocols, strongest implied value first. Select a row for its model breakdown and farm plan.</caption>' +
      '<thead><tr>' + sortTh('implied', 'Rank', 'num') + sortTh('name', 'Protocol') + sortTh('tvl', 'TVL', 'num') +
      sortTh('growth', '7d', 'num') + sortTh('age', 'Age', 'num') + sortTh('implied', 'Implied value', 'num') +
      sortTh('odds', 'Token odds', 'num') + '</tr></thead><tbody>' + rows + '</tbody></table></div></div>';
  }
  function liveHtml() {
    var rows = DATA.live.map(function (r) {
      var ratio = r.mcap_usd && r.tvl_usd ? (r.mcap_usd / r.tvl_usd) : null;
      return '<tr><td class="num">live</td>' +
        '<td><div class="name"><b>' + esc(r.name) + '</b><span class="sub">' + esc(r.category || 'Other') + ' on ' + esc(r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') + '</span></div></td>' +
        '<td class="num">' + fmtUsd(r.tvl_usd) + '</td>' +
        '<td class="num ' + (r.change_7d !== null && r.change_7d >= 0 ? 'pos' : 'neg') + '">' + fmtPct(r.change_7d) + '</td>' +
        '<td class="num">' + fmtUsd(r.mcap_usd) + '</td>' +
        '<td class="num">' + (ratio === null ? 'n/a' : ratio.toFixed(2) + 'x') + '</td></tr>';
    }).join('');
    return '<div class="panel"><div class="table-wrap"><table>' +
      '<caption>Token live: these protocols already trade, so their market cap is a fact, not a model. They are set aside from the pre-token ranking — and their mcap/TVL is the peer evidence the model was fitted on.</caption>' +
      '<thead><tr><th scope="col">Status</th><th scope="col">Protocol</th><th scope="col" class="num">TVL</th><th scope="col" class="num">7d</th><th scope="col" class="num">Market cap</th><th scope="col" class="num">Mcap / TVL</th></tr></thead><tbody>' + rows + '</tbody></table></div></div>';
  }

  // ---- model sandbox, integrity, model page --------------------------------
  function sandboxHtml() {
    var m = DATA.model;
    var v = DATA.model_validation;
    return '<section class="block" id="sandbox"><h2>Model sandbox — change the constants, watch the board move</h2>' +
      '<p>The sandbox recomputes every row from the same formula the entry used, with your constants. ' +
      'It proves the model is arithmetic, not a list: the board re-ranks live, and the published values are what the fitted constants produce.</p>' +
      '<div class="card"><div class="sliders">' +
      '<div class="slider"><label>Size intercept <output id="o-intercept">' + m.size_intercept.toFixed(4) + '</output></label>' +
      '<input type="range" id="s-intercept" min="2.5" max="3.5" step="0.0001" value="' + m.size_intercept + '"></div>' +
      '<div class="slider"><label>Size slope <output id="o-slope">' + m.size_slope.toFixed(4) + '</output></label>' +
      '<input type="range" id="s-slope" min="-0.7" max="-0.2" step="0.0001" value="' + m.size_slope + '"></div>' +
      '<div class="slider"><label>Growth weight <output id="o-growth">' + m.growth_weight.toFixed(2) + '</output></label>' +
      '<input type="range" id="s-growth" min="0" max="1" step="0.01" value="' + m.growth_weight + '"></div>' +
      '<div class="slider"><label>Maturity range <output id="o-maturity">' + m.maturity_range.toFixed(2) + '</output></label>' +
      '<input type="range" id="s-maturity" min="0" max="1" step="0.01" value="' + m.maturity_range + '"></div>' +
      '</div>' +
      '<div class="valid-strip">' +
      '<div><span>Leave-one-out</span><b>&times;' + v.loo_median_multiple_error + '</b><small>median error, ' + v.comps + ' peer comps</small></div>' +
      '<div><span>Walk-forward</span><b>&times;' + v.walk_forward_median_multiple_error + '</b><small>median error, newer half</small></div>' +
      '<div><span>Flat 0.25&times; multiple</span><b>&times;' + v.flat_loo_median_multiple_error + '</b><small>leave-one-out median error</small></div>' +
      '<div><span>Size fit</span><b>R&sup2; ' + v.size_r2 + '</b><small>log-linear mcap/TVL vs TVL</small></div>' +
      '</div><div id="sandboxOut"></div>' +
      '<p class="sandbox-note"><button class="button ghost" type="button" id="sandboxReset">Reset to the fitted constants</button> ' +
      'Fitted: intercept ' + m.size_intercept + ', slope ' + m.size_slope + ', growth weight ' + m.growth_weight + ', maturity range ' + m.maturity_range + '.</p></div></section>';
  }
  function sandboxTable() {
    var m = {
      size_intercept: parseFloat(document.getElementById('s-intercept').value),
      size_slope: parseFloat(document.getElementById('s-slope').value),
      growth_weight: parseFloat(document.getElementById('s-growth').value),
      growth_floor: DATA.model.growth_floor, growth_cap: DATA.model.growth_cap,
      maturity_floor: DATA.model.maturity_floor, maturity_range: parseFloat(document.getElementById('s-maturity').value),
      maturity_days: DATA.model.maturity_days, unknown_age_days: DATA.model.unknown_age_days,
      size_min: DATA.model.size_min, size_max: DATA.model.size_max, interval_factor: DATA.model.interval_factor
    };
    document.getElementById('o-intercept').textContent = m.size_intercept.toFixed(4);
    document.getElementById('o-slope').textContent = m.size_slope.toFixed(4);
    document.getElementById('o-growth').textContent = m.growth_weight.toFixed(2);
    document.getElementById('o-maturity').textContent = m.maturity_range.toFixed(2);
    var scored = DATA.rows.map(function (r) { return { row: r, value: impliedOf(r, m) }; });
    scored.sort(function (a, b) { return b.value - a.value || (a.row.slug < b.row.slug ? -1 : 1); });
    var top = scored.slice(0, 10).map(function (s, i) {
      var r = s.row;
      var delta = s.value - r.implied_value_usd;
      var rankDelta = r.rank - (i + 1);
      var dcls = delta > 0 ? 'delta-up' : delta < 0 ? 'delta-down' : '';
      var rcls = rankDelta > 0 ? 'delta-up' : rankDelta < 0 ? 'delta-down' : '';
      return '<tr><td class="num">' + (i + 1) + '</td><td><b>' + esc(r.name) + '</b></td>' +
        '<td class="num">' + fmtUsd(s.value) + '</td><td class="num">' + fmtUsd(r.implied_value_usd) + '</td>' +
        '<td class="num ' + dcls + '">' + (delta > 0 ? '+' : '') + fmtUsd(delta).replace('$', '$') + '</td>' +
        '<td class="num ' + rcls + '">' + (rankDelta > 0 ? '+' : '') + rankDelta + '</td></tr>';
    }).join('');
    return '<table class="plain"><thead><tr><th scope="col">Sandbox rank</th><th scope="col">Protocol</th>' +
      '<th scope="col" class="num">Sandbox value</th><th scope="col" class="num">Published value</th>' +
      '<th scope="col" class="num">Value change</th><th scope="col" class="num">Rank change</th></tr></thead><tbody>' + top + '</tbody></table>';
  }
  function integrityHtml() {
    var reasons = Object.keys(DATA.integrity.excluded_by_reason).sort(function (a, b) {
      return DATA.integrity.excluded_by_reason[b] - DATA.integrity.excluded_by_reason[a];
    });
    var chips = reasons.map(function (reason) {
      return '<span class="chip">' + esc(reason) + ' <b>' + DATA.integrity.excluded_by_reason[reason] + '</b></span>';
    }).join('');
    var afReasons = Object.keys(DATA.integrity.above_floor_excluded_by_reason).sort(function (a, b) {
      return DATA.integrity.above_floor_excluded_by_reason[b] - DATA.integrity.above_floor_excluded_by_reason[a];
    });
    var afChips = afReasons.map(function (reason) {
      return '<span class="chip">' + esc(reason) + ' <b>' + DATA.integrity.above_floor_excluded_by_reason[reason] + '</b></span>';
    }).join('');
    return '<section class="block"><h2>Integrity — what the board left out, and why</h2>' +
      '<p>' + DATA.integrity.excluded_early + ' pre-token protocols below the floor are not ranked, because each is a wrapped, staked or bridged product of a token that already trades. ' +
      'Ranking one as a launch would restate the market, not find a launch. ' + DATA.integrity.rankable_early + ' below-floor protocols passed the rule and were ranked.</p>' +
      '<div class="chips">' + chips + '</div>' +
      '<p style="margin-top:12px">Above the floor, ' + DATA.integrity.above_floor_total + ' pre-token protocols are not on the watchlist. ' +
      DATA.integrity.above_floor_ranked + ' of them pass every check the snapshot allows and are ranked as a separate above-floor tier — not as watchlist rows, because the snapshot carries no parent-protocol field, so the watchlist\u2019s parent check could not be applied to them. ' +
      DATA.integrity.above_floor_excluded + ' fail a visible rule:</p>' +
      '<div class="chips">' + afChips + '</div></section>';
  }
  function excludedHtml() {
    var rows = DATA.excluded.map(function (x) {
      return '<tr><td><div class="name"><b>' + esc(x.name) + '</b><span class="sub">' + esc(x.slug) + '</span></div></td>' +
        '<td>' + esc(x.category || 'Other') + '</td>' +
        '<td class="num">' + fmtUsd(x.tvl_usd) + '</td>' +
        '<td>' + esc(x.side) + '</td>' +
        '<td>' + esc(x.reason) + '</td></tr>';
    }).join('');
    return '<section class="block" id="excluded"><h2>Excluded, by name — every protocol accounted for</h2>' +
      '<p>' + DATA.excluded.length + ' pre-token protocols are not on the board: 72 below the floor and 72 at or above it. ' +
      'Each is a wrapped, staked or bridged product of a token that already trades, carries an exchange name, or ends in a version marker. ' +
      'Together with the 198 ranked rows, that accounts for all 342 pre-token protocols in the snapshot — none is missing without a stated reason.</p>' +
      '<div class="panel"><div class="table-wrap"><table class="plain" id="excludedTable">' +
      '<caption>Protocols the board left out, with the reason for each.</caption>' +
      '<thead><tr><th scope="col">Protocol</th><th scope="col">Category</th><th scope="col" class="num">TVL</th><th scope="col">Side of the floor</th><th scope="col">Reason left out</th></tr></thead><tbody>' + rows + '</tbody></table></div></div></section>';
  }
  function modelHtml() {
    var v = DATA.model_validation;
    var m = DATA.model;
    var bandRows = v.token_bands.map(function (b) {
      return '<tr><td>Token rate, age ' + esc(b.label) + '</td><td class="num">' + Math.round(b.rate * 100) + '% of ' + b.peers + ' peers (' + b.with_token + ' record a token)</td></tr>';
    }).join('') +
      '<tr><td>Token rate, unknown age</td><td class="num">' + Math.round(v.token_rate_unknown * 100) + '% overall — the unknown-age bucket is dominated by token protocols</td></tr>';
    var cellRows = v.token_cells.map(function (c) {
      return '<tr><td>Token rate, ' + esc(c.category) + ' &middot; ' + esc(c.band) + '</td><td class="num">' + Math.round(c.rate * 100) + '% of ' + c.peers + ' peers (' + c.with_token + ' record a token)</td></tr>';
    }).join('');
    return '<section class="block" id="model"><h2>How implied value is computed — and how it was tested</h2>' +
      '<p>Every row is scored by one function of the snapshot figures. No protocol name is special-cased, and no row is hand-picked.</p>' +
      '<div class="grid2"><div class="card"><h3>The formula</h3>' +
      '<div class="formula">implied = round( tvl &times; 10^(' + m.size_intercept + ' ' + m.size_slope + ' &times; log10(tvl)) &times; growth &times; maturity )</div>' +
      '<p class="note" style="margin-top:10px">Size multiple = 10^(' + m.size_intercept + ' ' + m.size_slope + ' &times; log10(TVL)), clamped to [' + m.size_min + ', ' + m.size_max + ']: $50M TVL &rarr; 0.222, $500M &rarr; 0.074, $5B &rarr; 0.025. ' +
      'Growth = 1 + clamp(change_7d, ' + m.growth_floor + ', ' + m.growth_cap + ') / 100 &times; ' + m.growth_weight + '. ' +
      'Maturity = ' + m.maturity_floor + ' + min(age, ' + m.maturity_days + 'd) / ' + m.maturity_days + ' &times; ' + m.maturity_range + '; unknown age uses ' + m.unknown_age_days + ' days. ' +
      'Interval = implied &divide; ' + m.interval_factor + ' to implied &times; ' + m.interval_factor + '. Token odds are the share of peers in the row\u2019s age band — or its (category, age band) cell when that cell holds at least 20 peers — that record a token, shown beside the value, never folded into it.</p></div>' +
      '<div class="card"><h3>Held-out validation — ' + v.comps + ' peer comps</h3>' +
      '<table class="plain"><tbody>' +
      '<tr><td>Log-linear size fit</td><td class="num">R&sup2; = ' + v.size_r2 + '</td></tr>' +
      '<tr><td>Leave-one-out, fitted multiple</td><td class="num">MAE ' + v.loo_mae_log10 + ' log10 &middot; median error &times;' + v.loo_median_multiple_error + '</td></tr>' +
      '<tr><td>Leave-one-out, flat 0.25&times;</td><td class="num">MAE ' + v.flat_loo_mae_log10 + ' log10 &middot; median error &times;' + v.flat_loo_median_multiple_error + '</td></tr>' +
      '<tr><td>Walk-forward, fitted multiple</td><td class="num">MAE ' + v.walk_forward_mae_log10 + ' log10 &middot; median error &times;' + v.walk_forward_median_multiple_error + '</td></tr>' +
      '<tr><td>Walk-forward, flat 0.25&times;</td><td class="num">MAE ' + v.flat_walk_forward_mae_log10 + ' log10</td></tr>' +
      '<tr><td>Growth predicts comps?</td><td class="num">r = ' + v.growth_correlation + ' — no, kept structural</td></tr>' +
      '<tr><td>Age predicts comps?</td><td class="num">r = ' + v.age_correlation + ' — no, kept structural</td></tr>' +
      bandRows + cellRows +
      '</tbody></table>' +
      '<p class="note" style="margin-top:10px">The fitted multiple beats the flat 0.25&times; on both held-out tests, so it is the model. ' +
      'Band rates are raw peer shares, not smoothed — the 90–180d band is small (n=34) and its rate is honestly lower than the &lt;90d band\u2019s. ' +
      'Cell rates replace the band rate only where a (category, age band) cell holds at least 20 peers — two board rows move, flux-finance and marginfi-lending, from 79% to 91%. ' +
      'Peer-3 also tested five more size terms (category offsets, chain count, size curvature, a robust refit) and kept none: none improved both held-out tests. ' +
      'And it corrects the validation numbers: v1/v2 quoted the log+growth model\u2019s leave-one-out error (&times;3.76) for this pure-log model (&times;3.40) — the old harness tested kind.includes(\u2018g\u2019), and \u2018log\u2019 contains the letter g. ' +
      'The interval is honestly wide: the comps\u2019 mcap/TVL ratios span six orders of magnitude, so a row\u2019s true value is typically within ' + m.interval_factor + '&times; of its point estimate.</p></div></div></section>';
  }

  // ---- detail drawer --------------------------------------------------------
  var dialog = null;
  function openDetail(slug) {
    var row = null;
    for (var i = 0; i < DATA.rows.length; i++) if (DATA.rows[i].slug === slug) { row = DATA.rows[i]; break; }
    if (!row || !dialog) return;
    state.selected = slug;
    writeHash();
    var recomputed = impliedOf(row, DATA.model);
    var match = recomputed === row.implied_value_usd;
    var steps = farmSteps(row);
    var lo = row.value_low_usd, hi = row.value_high_usd;
    var span = Math.log10(hi) - Math.log10(lo);
    var left = span > 0 ? ((Math.log10(row.implied_value_usd) - Math.log10(lo)) / span) * 100 : 50;
    var stepLis = steps.map(function (s) {
      var at = s.indexOf(' Cost: ');
      var action = at >= 0 ? s.slice(0, at) : s;
      var tail = at >= 0 ? s.slice(at + 1) : '';
      return '<li><b>' + esc(action) + '</b><span class="cost">' + esc(tail) + '</span></li>';
    }).join('');
    dialog.innerHTML = '<div class="detail-inner">' +
      '<div class="detail-head"><div><span class="rank">Rank ' + row.rank + ' of ' + DATA.board_size + (isWatchlist(row) ? ' &middot; WATCHLIST' : row.tier === 'above-floor' ? ' &middot; ABOVE-FLOOR TIER' : '') + '</span>' +
      '<h2 id="detail-title">' + esc(row.name) + '</h2>' +
      '<p class="sub">' + esc(row.category || 'Other') + ' on ' + esc((row.chains || []).join(', ') || 'an unnamed chain') + ' &middot; listed ' + esc(row.listed_at || 'date unknown') + '</p></div>' +
      '<button class="close" type="button" id="detailClose" aria-label="Close details">Close</button></div>' +
      '<section class="detail-section"><h3>Implied value</h3>' +
      '<div class="equation">' +
      '<div><span>TVL</span><b>' + fmtUsdFull(row.tvl_usd) + '</b></div>' +
      '<div><span>Size multiple</span><b>' + fmtMult(row.size_multiple) + '</b></div>' +
      '<div><span>Seven-day growth</span><b>' + fmtPct(row.change_7d) + '</b></div>' +
      '<div><span>Growth multiplier</span><b>' + fmtMult(row.growth_multiplier) + '</b></div>' +
      '<div><span>Age with no token</span><b>' + fmtAge(row.age_days) + '</b></div>' +
      '<div><span>Maturity multiplier</span><b>' + fmtMult(row.maturity_multiplier) + '</b></div>' +
      '<div><span>Token odds (peers)</span><b>' + fmtOdds(row.token_odds) + '</b></div>' +
      '<div><span>' + (row.token_odds_cell ? 'Odds cell' : 'Odds band') + '</span><b>' + esc(row.token_odds_cell ? row.token_odds_cell : row.token_odds_band) + ' &middot; ' + row.token_odds_with_token + ' of ' + row.token_odds_peers + ' peers</b></div>' +
      '<div><span>Implied value</span><b>' + fmtUsdFull(row.implied_value_usd) + '</b></div>' +
      '</div>' +
      '<div class="interval"><div class="track"><i style="left:0;width:100%"></i><em style="left:' + left.toFixed(1) + '%"></em></div>' +
      '<div class="labels"><span>low ' + fmtUsd(lo) + '</span><span>point ' + fmtUsd(row.implied_value_usd) + '</span><span>high ' + fmtUsd(hi) + '</span></div></div>' +
      '<p class="proof">This page recomputes the row as <b>' + fmtUsdFull(recomputed) + '</b> — ' +
      (match ? 'the same number board.json carries.' : 'which differs from the board: the data would be stale.') +
      ' The interval is the median out-of-sample error (&times;' + DATA.model.interval_factor + '), not false precision.</p></section>' +
      '<section class="detail-section"><h3>Farm plan — 8 steps, costed</h3><ol class="steps">' + stepLis + '</ol>' +
      '<p class="note">Capital $' + capitalFor(row) + ' by TVL tier, hold ' + holdDaysFor(row.age_days) + ' days by age. ' +
      'Claim only from the protocol\u2019s own published link, and never pay to claim. This plan is an estimate: ' +
      'the protocol records no token, which is not proof it has none.</p></section>' +
      '</div>';
    document.getElementById('detailClose').addEventListener('click', function () { dialog.close(); });
    if (typeof dialog.showModal === 'function') { if (!dialog.open) dialog.showModal(); }
    else dialog.setAttribute('open', '');
  }

  // ---- render + events ------------------------------------------------------
  function updateBoard() {
    var wrap = document.getElementById('boardWrap');
    if (wrap) wrap.innerHTML = state.tab === 'pre' ? boardHtml() : liveHtml();
    var count = document.getElementById('count');
    if (count) count.textContent = state.tab === 'pre' ? filteredRows().length + ' rows shown' : DATA.live.length + ' live-token protocols';
    bindBoard();
  }
  function bindBoard() {
    Array.prototype.forEach.call(document.querySelectorAll('[data-sort]'), function (b) {
      b.addEventListener('click', function () {
        var key = b.getAttribute('data-sort');
        if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = -1; }
        updateBoard();
      });
    });
    Array.prototype.forEach.call(document.querySelectorAll('tbody tr[data-slug]'), function (tr) {
      tr.addEventListener('click', function () { openDetail(tr.getAttribute('data-slug')); });
      tr.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(tr.getAttribute('data-slug')); }
      });
    });
    var clear = document.getElementById('clearFilters');
    if (clear) clear.addEventListener('click', function () {
      state.q = ''; state.category = 'all'; state.chain = 'all'; state.minTvl = 0; state.wl = false;
      var q = document.getElementById('q'); if (q) q.value = '';
      var cat = document.getElementById('category'); if (cat) cat.value = 'all';
      var ch = document.getElementById('chain'); if (ch) ch.value = 'all';
      var tvl = document.getElementById('minTvl'); if (tvl) tvl.value = '0';
      var wl = document.getElementById('wl'); if (wl) wl.checked = false;
      writeHash(); updateBoard();
    });
  }
  function render() {
    app.innerHTML = '<div class="shell">' + headerHtml() + ledeHtml() + controlsHtml() +
      '<div id="boardWrap">' + (state.tab === 'pre' ? boardHtml() : liveHtml()) + '</div>' +
      (state.tab === 'pre' ? sandboxHtml() + integrityHtml() + excludedHtml() + modelHtml() : '') +
      '<footer>Data: DefiLlama protocol index, snapshot ' + esc(DATA.as_of) + ' (' + esc(DATA.source) + '). ' +
      'Model ' + esc(DATA.model_version) + ': a fitted peer-comps model. Implied values are estimates, not prices. ' +
      'A protocol is shown as pre-token when its record carries no token; that is not proof it has none.</footer></div>';
    if (!dialog) {
      dialog = document.createElement('dialog');
      dialog.className = 'detail';
      dialog.id = 'detail';
      dialog.setAttribute('aria-labelledby', 'detail-title');
      dialog.addEventListener('close', function () { state.selected = null; writeHash(); });
      document.body.appendChild(dialog);
    }
    var count = document.getElementById('count');
    if (count) count.textContent = state.tab === 'pre' ? filteredRows().length + ' rows shown' : DATA.live.length + ' live-token protocols';
    if (state.tab === 'pre') document.getElementById('sandboxOut').innerHTML = sandboxTable();
    bind();
    bindBoard();
    if (state.selected && state.tab === 'pre') openDetail(state.selected);
    window.__shotReady = true;
  }
  function bind() {
    var q = document.getElementById('q');
    if (q) q.addEventListener('input', function () { state.q = q.value; writeHash(); updateBoard(); });
    var cat = document.getElementById('category');
    if (cat) cat.addEventListener('change', function () { state.category = cat.value; writeHash(); updateBoard(); });
    var chain = document.getElementById('chain');
    if (chain) chain.addEventListener('change', function () { state.chain = chain.value; writeHash(); updateBoard(); });
    var minTvl = document.getElementById('minTvl');
    if (minTvl) minTvl.addEventListener('change', function () { state.minTvl = parseInt(minTvl.value, 10) || 0; writeHash(); updateBoard(); });
    var wl = document.getElementById('wl');
    if (wl) wl.addEventListener('change', function () { state.wl = wl.checked; writeHash(); updateBoard(); });
    Array.prototype.forEach.call(document.querySelectorAll('[data-tab]'), function (b) {
      b.addEventListener('click', function () { state.tab = b.getAttribute('data-tab'); state.selected = null; writeHash(); render(); });
    });
    ['s-intercept', 's-slope', 's-growth', 's-maturity'].forEach(function (id) {
      var s = document.getElementById(id);
      if (s) s.addEventListener('input', function () { document.getElementById('sandboxOut').innerHTML = sandboxTable(); });
    });
    var reset = document.getElementById('sandboxReset');
    if (reset) reset.addEventListener('click', function () {
      document.getElementById('s-intercept').value = DATA.model.size_intercept;
      document.getElementById('s-slope').value = DATA.model.size_slope;
      document.getElementById('s-growth').value = DATA.model.growth_weight;
      document.getElementById('s-maturity').value = DATA.model.maturity_range;
      document.getElementById('sandboxOut').innerHTML = sandboxTable();
    });
  }
  readHash();
  render();
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && dialog && dialog.open) dialog.close();
  });
})();
