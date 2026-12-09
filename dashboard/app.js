// Token Radar's dashboard. It reads window.RADAR (written beside dashboard/ by main.ts from the
// same board board.json carries) and renders the ranked board, its filters, a detail drawer for
// every protocol with the model's own arithmetic and the farm plan, and the live-token protocols
// set aside. No network: every byte it shows is in data.js, and the farm plan it prints is the
// plan board.json carries, not a second copy of the generator.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('board');
  var state = { q: '', category: 'all', chain: 'all', tier: 'all', min: 0, sort: 'implied', dir: -1, selected: null };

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
    return (n > 0 ? '+' : '') + n.toFixed(1) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  function fmtMult(n) { return 'x' + Number(n).toFixed(3); }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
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

  // A farm step is one string: the action, then "Cost: ... . Time: ... .". Split it for display;
  // the words are board.json's own, nothing is regenerated here.
  function splitStep(s) {
    var at = s.indexOf(' Cost: ');
    if (at < 0) return { action: s, cost: null, time: null };
    var tail = s.slice(at + 7);
    var tAt = tail.indexOf('. Time: ');
    if (tAt < 0) return { action: s.slice(0, at), cost: tail.replace(/\.$/, ''), time: null };
    return { action: s.slice(0, at), cost: tail.slice(0, tAt), time: tail.slice(tAt + 8).replace(/\.$/, '') };
  }

  function readHash() {
    var hash = window.location.hash.replace(/^#/, '');
    if (!hash) return;
    var params = new URLSearchParams(hash);
    if (params.get('q')) state.q = params.get('q');
    if (params.get('category')) state.category = params.get('category');
    if (params.get('chain')) state.chain = params.get('chain');
    if (params.get('tier')) state.tier = params.get('tier');
    if (params.get('min')) state.min = Number(params.get('min')) || 0;
    if (params.get('p')) state.selected = params.get('p');
  }
  function writeHash() {
    var params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.category !== 'all') params.set('category', state.category);
    if (state.chain !== 'all') params.set('chain', state.chain);
    if (state.tier !== 'all') params.set('tier', state.tier);
    if (state.min) params.set('min', String(state.min));
    if (state.selected) params.set('p', state.selected);
    var next = params.toString();
    if (next) window.history.replaceState(null, '', '#' + next);
    else window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }

  function rows() {
    var q = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (state.category !== 'all' && (r.category || 'Uncategorised') !== state.category) return false;
      if (state.chain !== 'all' && (r.chains || []).indexOf(state.chain) < 0) return false;
      if (state.tier !== 'all' && r.tier !== state.tier) return false;
      if (state.min && r.tvl_usd < state.min) return false;
      if (!q) return true;
      var hay = [r.name, r.slug, r.category || '', (r.chains || []).join(' ')].join(' ').toLowerCase();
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
      else if (key === 'multiple') { av = a.peer_multiple; bv = b.peer_multiple; }
      else { av = a.implied_value_usd; bv = b.implied_value_usd; }
      if (av < bv) return -state.dir;
      if (av > bv) return state.dir;
      return a.rank - b.rank;
    });
  }

  function header() {
    return el('header', { class: 'top' },
      el('div', { class: 'brand' },
        el('span', { class: 'mark' }),
        el('div', null,
          el('div', { class: 'brand-name', text: 'Token Radar' }),
          el('div', { class: 'brand-sub', text: 'Pre-token protocols, ranked by implied launch value' })
        )
      ),
      el('div', { class: 'top-meta' },
        el('span', null, 'Snapshot ', el('b', { text: DATA.as_of })),
        el('span', null, 'Source ', el('b', { text: 'DefiLlama protocol index' })),
        el('span', null, 'Model ', el('b', { text: DATA.model_version }))
      )
    );
  }

  function lede() {
    var top = DATA.rows[0];
    return el('section', { class: 'lede' },
      el('div', null,
        el('h1', null, DATA.board_size + ' protocols with no token on record, ranked by ', el('span', { class: 'hl', text: 'implied value' })),
        el('p', { text: 'Every protocol in the snapshot was tested the same way: it records no token, and it is not a wrapped, staked, bridged or exchange product of a token that trades. The ' + DATA.watchlist_size + ' watchlist protocols above the $' + Math.round(DATA.floor_usd / 1e6) + 'M floor are the board\u2019s floor; ' + DATA.early_size + ' early protocols below it are ranked beside them. The strongest claim on the board is ' + top.name + ' at ' + fmtUsd(top.implied_value_usd) + '.' })
      ),
      el('div', { class: 'facts' },
        el('div', { class: 'fact' }, el('span', { text: 'Protocols scanned' }), el('b', { text: String(DATA.scanned_size) })),
        el('div', { class: 'fact' }, el('span', { text: 'Ranked on the board' }), el('b', { text: String(DATA.board_size) })),
        el('div', { class: 'fact' }, el('span', { text: 'Watchlist covered' }), el('b', { text: DATA.watchlist_size + ' / ' + DATA.watchlist_size })),
        el('div', { class: 'fact' }, el('span', { text: 'Live peers calibrating' }), el('b', { text: String(DATA.live_peers) }))
      )
    );
  }

  function modelPanel() {
    var m = DATA.model;
    var onBoard = {};
    DATA.rows.forEach(function (r) { onBoard[r.category || 'Uncategorised'] = true; });
    var chips = DATA.categories.filter(function (c) { return onBoard[c.category || 'Uncategorised']; }).slice(0, 10).map(function (c) {
      return el('span', { class: 'chip' }, (c.category || 'Uncategorised') + ' ', el('b', { text: fmtMult(c.multiple) }), ' from ' + c.peers + ' live peers');
    });
    return el('section', { class: 'model' },
      el('h2', { text: 'How implied value is derived' }),
      el('p', { class: 'sub', text: 'The multiple is not asserted: it is read off the snapshot\u2019s own token-bearing protocols. For each live protocol the market cap per dollar of TVL is computed, and a category\u2019s multiple is its live peers\u2019 median, shrunk toward the global median (' + fmtMult(DATA.global_multiple) + ') by the peer count, so two wild peers cannot carry a category. Growth and age then move the number, exactly as the formula states. No protocol name is special-cased.' }),
      el('div', { class: 'formula', text: 'implied = round( tvl x category_multiple x (1 + clamp(7d change, ' + m.growth_floor + ', ' + m.growth_cap + ') / 100 x ' + m.growth_weight + ') x (' + m.maturity_floor + ' + min(age days, ' + m.maturity_days + ') / ' + m.maturity_days + ' x ' + m.maturity_range + ') )' }),
      el('div', { class: 'chips' }, chips)
    );
  }

  function controls() {
    var categories = Array.from(new Set(DATA.rows.map(function (r) { return r.category || 'Uncategorised'; }))).sort();
    var chainCount = {};
    DATA.rows.forEach(function (r) { (r.chains || []).forEach(function (c) { chainCount[c] = (chainCount[c] || 0) + 1; }); });
    var chains = Object.keys(chainCount).sort(function (a, b) { return chainCount[b] - chainCount[a]; });
    var search = el('input', { type: 'search', id: 'q', placeholder: 'Search name, category or chain', value: state.q, 'aria-label': 'Search the board' });
    search.addEventListener('input', function () { state.q = search.value; writeHash(); render(); });
    function select(id, label, values, current, onchange) {
      var sel = el('select', { id: id, 'aria-label': label },
        values.map(function (v) { return el('option', { value: v[0], text: v[1], selected: v[0] === current ? 'selected' : null }); })
      );
      sel.addEventListener('change', function () { onchange(sel.value); writeHash(); render(); });
      return el('div', { class: 'field' }, el('label', { for: id, text: label }), sel);
    }
    return el('div', { class: 'controls' },
      el('div', { class: 'field' }, el('label', { for: 'q', text: 'Search' }), search),
      select('category', 'Category', [['all', 'All categories']].concat(categories.map(function (c) { return [c, c]; })), state.category, function (v) { state.category = v; }),
      select('chain', 'Chain', [['all', 'All chains']].concat(chains.map(function (c) { return [c, c]; })), state.chain, function (v) { state.chain = v; }),
      select('tier', 'Tier', [['all', 'Watchlist and early'], ['watchlist', 'Watchlist only'], ['early', 'Early only']], state.tier, function (v) { state.tier = v; }),
      select('min', 'Min TVL', [['0', 'Any size'], ['50000000', '$50M and up'], ['100000000', '$100M and up'], ['250000000', '$250M and up'], ['1000000000', '$1B and up']], String(state.min), function (v) { state.min = Number(v) || 0; }),
      el('span', { class: 'count', text: rows().length + ' of ' + DATA.board_size + ' rows shown' })
    );
  }

  function sortHeader(key, label) {
    return el('th', { scope: 'col' },
      el('button', { type: 'button', onclick: function () { if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = key === 'name' ? 1 : -1; } render(); } },
        label,
        state.sort === key ? el('span', { 'aria-hidden': 'true', text: state.dir < 0 ? ' \u25bc' : ' \u25b2' }) : null
      )
    );
  }

  function boardTable() {
    var list = sortedRows(rows());
    if (list.length === 0) {
      return el('div', { class: 'panel' }, el('div', { class: 'empty' },
        el('h2', { text: 'No protocol matches that filter' }),
        el('p', { class: 'sub', text: 'Clear the search or widen the filters to see the board again.' }),
        el('button', { class: 'button primary', type: 'button', text: 'Clear filters', onclick: function () { state.q = ''; state.category = 'all'; state.chain = 'all'; state.tier = 'all'; state.min = 0; writeHash(); render(); } })
      ));
    }
    var max = 0;
    list.forEach(function (r) { if (r.implied_value_usd > max) max = r.implied_value_usd; });
    var tbody = el('tbody');
    list.forEach(function (r) {
      var growthClass = r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg';
      var tr = el('tr', {
        'data-selected': state.selected === r.slug ? 'true' : 'false',
        tabindex: '0',
        onclick: function () { openDetail(r.slug); },
        onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); } }
      },
        el('td', { class: 'num', text: String(r.rank) }),
        el('td', null, el('div', { class: 'name' },
          el('b', { text: r.name }),
          el('span', { class: 'sub', text: (r.category || 'Uncategorised') + ' \u00b7 ' + (r.chains && r.chains.length ? r.chains.slice(0, 3).join(', ') : 'chain unrecorded') })
        )),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + growthClass, text: fmtPct(r.change_7d) }),
        el('td', { class: 'num', text: fmtAge(r.age_days) }),
        el('td', { class: 'num', text: fmtMult(r.peer_multiple) }),
        el('td', null, el('div', { class: 'implied' },
          el('div', { class: 'bar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(3, Math.round((r.implied_value_usd / (max || 1)) * 100)) + '%' })),
          el('span', { class: 'num', text: fmtUsd(r.implied_value_usd) })
        )),
        el('td', null, el('span', { class: 'badge' + (r.tier === 'early' ? ' early' : ''), text: r.tier === 'watchlist' ? 'WATCHLIST' : 'EARLY' }))
      );
      tbody.appendChild(tr);
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { class: 'sub', text: 'Pre-token protocols by implied value. Rank is the model\u2019s claim; select a row for its arithmetic and farm plan.' }),
          el('thead', null, el('tr', null,
            sortHeader('implied', 'Rank'),
            sortHeader('name', 'Protocol'),
            sortHeader('tvl', 'TVL'),
            sortHeader('growth', '7d'),
            sortHeader('age', 'Age'),
            sortHeader('multiple', 'Peer x'),
            sortHeader('implied', 'Implied value'),
            el('th', { scope: 'col', text: 'Tier' })
          )),
          tbody
        )
      )
    );
  }

  function liveStrip() {
    return el('section', { class: 'live' },
      el('h2', { text: 'Already trading: set aside, never ranked' }),
      el('p', { class: 'sub', text: DATA.live_size + ' protocols in the snapshot already record a token. Their market cap is a market fact, not a model output, so the radar does not rank them; the largest are shown here so the separation is visible. Another ' + DATA.product_size + ' pre-token records were set aside as wrapped, staked, bridged or exchange products of tokens that already trade.' }),
      el('div', { class: 'live-grid' }, DATA.live.slice(0, 12).map(function (r) {
        return el('div', { class: 'live-cell' },
          el('div', null, el('b', { text: r.name }), ' ', el('span', { class: 'sym', text: r.symbol || '' })),
          el('div', { class: 'row' }, el('span', { text: 'Market cap' }), el('b', { text: fmtUsd(r.mcap_usd) })),
          el('div', { class: 'row' }, el('span', { text: 'TVL' }), el('b', { text: fmtUsd(r.tvl_usd) }))
        );
      }))
    );
  }

  function foot() {
    return el('footer', { class: 'foot' },
      el('div', null,
        el('h2', { text: 'How to read this board' }),
        el('p', { text: 'Implied value answers one question: if this protocol issued a token today and the market priced it the way it prices live protocols of the same kind, what would that token be worth? It is this board\u2019s model, stated in full above, and it is recomputed from the snapshot alone: run the program on a fresher snapshot and the board rebuilds itself.' }),
        el('p', { text: 'Rank is the model\u2019s claim, not a recommendation. The farm plan on each protocol is the work a reader would do to be counted if a launch comes.' })
      ),
      el('div', null,
        el('h2', { text: 'What the record cannot prove' }),
        el('p', { text: 'The board says a protocol records no token, never that it has none: DefiLlama\u2019s record is the evidence, and a protocol may carry a token the record misses. The snapshot is one day\u2019s figures (' + DATA.as_of + '); TVL moves, and a protocol\u2019s seven-day change is a week, not a trend.' }),
        el('p', { text: 'Nothing here predicts whether or when a token is issued.' })
      )
    );
  }

  var drawer = null;
  function closeDetail() {
    state.selected = null;
    writeHash();
    if (drawer) { drawer.remove(); drawer = null; }
    render();
  }
  function openDetail(slug) {
    var row = DATA.rows.filter(function (r) { return r.slug === slug; })[0];
    if (!row) return;
    state.selected = slug;
    writeHash();
    if (drawer) drawer.remove();
    var steps = row.farm_steps.map(function (s) {
      var parts = splitStep(s);
      return el('li', null,
        el('div', { text: parts.action }),
        el('div', { class: 'meta' },
          parts.cost ? el('span', { text: 'Cost: ' + parts.cost }) : null,
          parts.time ? el('span', { text: 'Time: ' + parts.time }) : null
        )
      );
    });
    drawer = el('div', null,
      el('div', { class: 'scrim', onclick: function () { closeDetail(); } }),
      el('aside', { class: 'detail', 'aria-label': 'Details for ' + row.name },
        el('div', { class: 'detail-head' },
          el('div', null,
            el('span', { class: 'badge' + (row.tier === 'early' ? ' early' : ''), text: row.tier === 'watchlist' ? 'WATCHLIST' : 'EARLY' }),
            el('h2', { text: row.name }),
            el('p', { class: 'sub', text: 'Rank ' + row.rank + ' of ' + DATA.board_size + ' \u00b7 ' + (row.category || 'Uncategorised') + ' \u00b7 ' + (row.chains && row.chains.length ? row.chains.join(', ') : 'chain unrecorded') })
          ),
          el('button', { class: 'close', type: 'button', 'aria-label': 'Close details', text: 'Close', onclick: function () { closeDetail(); } })
        ),
        el('p', { class: 'note', text: 'DefiLlama records no token for ' + row.name + ' as of ' + DATA.as_of + ', and it is not a wrapped, staked, bridged or exchange product of one that trades. That is the record the radar reads, not proof that no token exists.' }),
        el('section', { class: 'detail-section' },
          el('h3', { text: 'The model, on this protocol' }),
          el('div', { class: 'equation' },
            el('div', { class: 'erow' }, el('span', { text: 'TVL' }), el('b', { text: fmtUsd(row.tvl_usd) })),
            el('div', { class: 'erow' }, el('span', { text: 'Peer multiple (' + (row.category || 'uncategorised') + ', ' + row.peer_count + ' live peers)' }), el('b', { text: fmtMult(row.peer_multiple) })),
            el('div', { class: 'erow' }, el('span', { text: 'Growth multiplier (7d ' + fmtPct(row.change_7d) + ')' }), el('b', { text: fmtMult(row.growth_multiplier) })),
            el('div', { class: 'erow' }, el('span', { text: 'Maturity multiplier (age ' + fmtAge(row.age_days) + ')' }), el('b', { text: fmtMult(row.maturity_multiplier) })),
            el('div', { class: 'erow total' }, el('span', { text: 'Implied value' }), el('b', { text: fmtUsd(row.implied_value_usd) }))
          ),
          el('p', { class: 'note', text: 'One function scores every protocol on the board; this row is that function on ' + row.name + '\u2019s own figures. An estimate of a launch that may never come, not a price.' })
        ),
        el('section', { class: 'detail-section' },
          el('h3', { text: 'Farm plan' }),
          el('ol', { class: 'steps' }, steps)
        )
      )
    );
    document.body.appendChild(drawer);
    render();
  }

  function render() {
    app.textContent = '';
    var shell = el('div', { class: 'shell' });
    shell.appendChild(header());
    shell.appendChild(lede());
    shell.appendChild(modelPanel());
    shell.appendChild(controls());
    shell.appendChild(boardTable());
    shell.appendChild(liveStrip());
    shell.appendChild(foot());
    app.appendChild(shell);
    app.setAttribute('aria-busy', 'false');
  }

  readHash();
  render();
  if (state.selected) openDetail(state.selected);
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && drawer) closeDetail();
  });
})();
