// Most Important Items view (Winny, 2026-12-15): personal/family items
// that matter most, each with specific instructions. Winny adds items
// here himself, or explicitly asks Muse to add one. Every item tracks
// when the ask was made (and by whom), and completion is recorded with
// a date and a comment.
//
// Storage: cards tagged 'mostimportant' (excluded from My Board via
// board2 HIDDEN_TAGS), lane 'next' while open, 'done' when completed.
// Card details hold JSON:
//   { v:1, instructions, asked_by, asked_at, status:'open'|'done',
//     completed_at, completion_comment }
// asked_at is a date ('YYYY-MM-DD') or ISO timestamp; completed_at is
// an ISO timestamp. Muse adds items through the same cards API with
// this shape — the screen and the API stay in sync by construction.
(function () {
  'use strict';
  if (typeof VIEWS !== 'undefined' && VIEWS.indexOf('mostimportant') === -1) VIEWS.push('mostimportant');
  if (typeof VIEW_IDS !== 'undefined') VIEW_IDS['mostimportant'] = 'view-mostimportant';
  if (typeof VIEW_TITLES !== 'undefined') VIEW_TITLES['mostimportant'] = 'Most Important';

  var MI_TAG = 'mostimportant';
  var state = { items: [], editingId: null, completingId: null, showDone: true };

  // ---- pure helpers (node-tested) --------------------------------------
  function parseMi(card) {
    var d = {};
    try { d = JSON.parse(card && card.details ? card.details : '{}') || {}; } catch (e) { d = {}; }
    return {
      id: card ? card.id : null,
      title: card ? (card.title || '') : '',
      instructions: d.instructions || '',
      asked_by: d.asked_by || '',
      asked_at: d.asked_at || (card ? card.created_at : '') || '',
      due_date: d.due_date || '',
      status: d.status === 'done' ? 'done' : 'open',
      completed_at: d.completed_at || '',
      completion_comment: d.completion_comment || ''
    };
  }
  function serializeMi(item) {
    return JSON.stringify({
      v: 1,
      instructions: item.instructions || '',
      asked_by: item.asked_by || '',
      asked_at: item.asked_at || '',
      due_date: item.due_date || '',
      status: item.status === 'done' ? 'done' : 'open',
      completed_at: item.completed_at || '',
      completion_comment: item.completion_comment || ''
    });
  }
  function dayKey(v) {
    if (!v) return '';
    var s = String(v);
    var m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? m[1] + '-' + m[2] + '-' + m[3] : s;
  }
  function sortOpen(items) {
    // Earliest due date first (no due date last), then oldest ask.
    return items.filter(function (i) { return i.status !== 'done'; })
      .sort(function (a, b) {
        var da = dayKey(a.due_date) || '9999-12-31';
        var db = dayKey(b.due_date) || '9999-12-31';
        if (da !== db) return da < db ? -1 : 1;
        return dayKey(a.asked_at) < dayKey(b.asked_at) ? -1 : 1;
      });
  }
  function sortDone(items) {
    return items.filter(function (i) { return i.status === 'done'; })
      .sort(function (a, b) { return String(b.completed_at) < String(a.completed_at) ? -1 : 1; });
  }
  function openCount(items) {
    return items.filter(function (i) { return i.status !== 'done'; }).length;
  }
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function fmtDay(v) {
    var k = dayKey(v);
    var m = k.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return k;
    return MONTHS[parseInt(m[2], 10) - 1] + ' ' + parseInt(m[3], 10) + ', ' + m[1];
  }
  function todayKey() {
    var d = new Date();
    var mm = String(d.getMonth() + 1); if (mm.length < 2) mm = '0' + mm;
    var dd = String(d.getDate()); if (dd.length < 2) dd = '0' + dd;
    return d.getFullYear() + '-' + mm + '-' + dd;
  }
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  // ---- styles -----------------------------------------------------------
  var CSS = [
    ':root{--mi-accent:#6c5ce7;--mi-accent-soft:#efedfd;--mi-done:#16a34a;}',
    ':root[data-theme="dark"]{--mi-accent:#a79bff;--mi-accent-soft:rgba(108,92,231,.18);--mi-done:#3ecf6f;}',
    '.mi-head{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:0 12px;margin:0.6rem 0;}',
    '.mi-head .mi-sub{color:var(--muted);font-size:13.5px;}',
    '.mi-list{display:flex;flex-direction:column;gap:12px;padding:0 12px;}',
    '.mi-empty{color:var(--muted);padding:0 12px;font-size:14.5px;line-height:1.5;}',
    '.mi-row{background:var(--card);border:1px solid var(--line);border-left:5px solid var(--mi-accent);border-radius:16px;padding:12px 14px;}',
    '.mi-row.mi-done{border-left-color:var(--mi-done);opacity:.85;}',
    '.mi-title{font-size:16.5px;font-weight:800;color:var(--ink);}',
    '.mi-row.mi-done .mi-title{text-decoration:line-through;}',
    '.mi-instr{white-space:pre-wrap;font-size:14.5px;color:var(--ink);margin-top:6px;line-height:1.45;}',
    '.mi-meta{font-size:12.5px;color:var(--muted);margin-top:8px;}',
    '.mi-meta .mi-asked{font-weight:700;color:var(--mi-accent);}',
    '.mi-due{font-weight:800;color:var(--ink);background:var(--mi-accent-soft);border-radius:999px;padding:2px 8px;margin-left:8px;white-space:nowrap;}',
    '.mi-due.overdue{color:#fff;background:#d92d20;}',
    '.mi-donebox{background:var(--mi-accent-soft);border-radius:10px;padding:8px 10px;margin-top:8px;font-size:14px;color:var(--ink);}',
    '.mi-donebox .mi-donewhen{font-weight:700;color:var(--mi-done);}',
    '.mi-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px;}',
    '.mi-actions button{background:var(--lane);color:var(--ink);border:1px solid var(--line);border-radius:10px;padding:8px 12px;font-family:inherit;font-size:14px;cursor:pointer;}',
    '.mi-actions button.mi-complete{background:var(--mi-accent);border-color:var(--mi-accent);color:#fff;font-weight:700;}',
    '.mi-section{padding:0 12px;margin:18px 0 8px;font-size:13px;font-weight:800;letter-spacing:.04em;text-transform:uppercase;color:var(--muted);display:flex;align-items:center;justify-content:space-between;}',
    '.mi-section button{background:none;border:none;color:var(--mi-accent);font-family:inherit;font-size:13px;font-weight:700;cursor:pointer;padding:4px;}',
    '#mi-modal label,#mi-complete-modal label{display:block;font-size:14px;color:var(--ink);margin-top:10px;}',
    '#mi-modal input,#mi-modal textarea,#mi-complete-modal textarea{width:100%;box-sizing:border-box;font-size:16px;margin-top:4px;}'
  ].join('\n');

  function injectStyles() {
    if (document.getElementById('mi-style')) return;
    var st = document.createElement('style');
    st.id = 'mi-style';
    st.textContent = CSS;
    document.head.appendChild(st);
  }

  // ---- data -------------------------------------------------------------
  async function loadItems() {
    try {
      var all = await api('GET', '/api/app?r=cards');
      state.items = (all || [])
        .filter(function (c) { return (c.tags || []).indexOf(MI_TAG) !== -1 && !c.deleted_at; })
        .map(parseMi);
    } catch (e) {
      if (typeof toast === 'function') toast('Could not load Most Important items.');
    }
    render();
    paintBadge();
  }

  function paintBadge() {
    var n = openCount(state.items);
    var b = document.getElementById('badge-mostimportant');
    if (b) b.textContent = n ? String(n) : '';
    var tile = document.getElementById('home-mostimportant');
    if (tile) tile.textContent = String(n);
  }

  // Home "At a glance": Most Important replaces the Links box
  // (Winny, 2026-12-15). index.html carries the tile in markup; this
  // fallback builds it (and removes Links) on older cached shells.
  function ensureHomeTile() {
    var stats = document.querySelector('.home-stats');
    if (!stats) return;
    if (stats.querySelector('[data-go="mostimportant"]')) return;
    var links = stats.querySelector('[data-go="links"]');
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'home-stat';
    b.dataset.go = 'mostimportant';
    b.setAttribute('aria-label', 'Most Important');
    b.innerHTML = '<span class="home-stat-num" id="home-mostimportant">0</span>' +
      '<span class="home-stat-label">Most Important</span>';
    b.addEventListener('click', function () { window.switchView('mostimportant'); });
    if (links) {
      links.insertAdjacentElement('beforebegin', b);
      links.remove();
    } else {
      stats.appendChild(b);
    }
    paintBadge();
  }

  async function refreshBadge() {
    try {
      var all = await api('GET', '/api/app?r=cards');
      state.items = (all || [])
        .filter(function (c) { return (c.tags || []).indexOf(MI_TAG) !== -1 && !c.deleted_at; })
        .map(parseMi);
      paintBadge();
    } catch (e) {}
  }

  // ---- render -----------------------------------------------------------
  function rowHtml(item) {
    var asked = 'Asked' + (item.asked_by ? ' by ' + esc(item.asked_by) : '') +
      (item.asked_at ? ' · ' + esc(fmtDay(item.asked_at)) : '');
    var html = '<div class="mi-row' + (item.status === 'done' ? ' mi-done' : '') + '" data-id="' + esc(item.id) + '">' +
      '<div class="mi-title">⭐ ' + esc(item.title) + '</div>';
    if (item.instructions) html += '<div class="mi-instr">' + esc(item.instructions) + '</div>';
    var due = '';
    if (item.due_date && item.status !== 'done') {
      var overdue = dayKey(item.due_date) < todayKey();
      due = '<span class="mi-due' + (overdue ? ' overdue' : '') + '">Due ' +
        esc(fmtDay(item.due_date)) + (overdue ? ' · overdue' : '') + '</span>';
    }
    html += '<div class="mi-meta"><span class="mi-asked">' + asked + '</span>' + due + '</div>';
    if (item.status === 'done') {
      html += '<div class="mi-donebox"><span class="mi-donewhen">✓ Completed ' +
        esc(fmtDay(item.completed_at)) + '</span>' +
        (item.completion_comment ? '<div>' + esc(item.completion_comment) + '</div>' : '') + '</div>';
      html += '<div class="mi-actions">' +
        '<button type="button" data-mi="reopen">Reopen</button>' +
        '<button type="button" data-mi="edit">Edit</button></div>';
    } else {
      html += '<div class="mi-actions">' +
        '<button type="button" class="mi-complete" data-mi="complete">✓ Complete</button>' +
        '<button type="button" data-mi="edit">Edit</button></div>';
    }
    return html + '</div>';
  }

  function render() {
    var openEl = document.getElementById('mi-open');
    var doneWrap = document.getElementById('mi-done-wrap');
    var doneEl = document.getElementById('mi-done');
    if (!openEl || !doneEl) return;
    var open = sortOpen(state.items);
    var done = sortDone(state.items);
    openEl.innerHTML = open.length
      ? open.map(rowHtml).join('')
      : '<p class="mi-empty">Nothing here yet. Add the personal and family items that matter most — with the specific instructions, who asked, and when. Mark each one complete with a comment when it is done.</p>';
    doneWrap.style.display = done.length ? '' : 'none';
    document.getElementById('mi-done-count').textContent = 'Completed (' + done.length + ')';
    document.getElementById('mi-done-toggle').textContent = state.showDone ? 'Hide' : 'Show';
    doneEl.style.display = state.showDone ? '' : 'none';
    doneEl.innerHTML = done.map(rowHtml).join('');
  }

  // ---- shell ------------------------------------------------------------
  function ensureShell() {
    if (document.getElementById('view-mostimportant')) return;
    var sec = document.createElement('main');
    sec.id = 'view-mostimportant';
    sec.className = 'view hidden';
    sec.innerHTML =
      '<div class="mi-head">' +
        '<div class="mi-sub">Personal &amp; family — the items that matter most.</div>' +
        '<button type="button" class="primary" id="mi-add-btn">+ Add</button>' +
      '</div>' +
      '<div class="mi-list" id="mi-open"></div>' +
      '<div id="mi-done-wrap" style="display:none">' +
        '<div class="mi-section"><span id="mi-done-count">Completed</span>' +
        '<button type="button" id="mi-done-toggle">Hide</button></div>' +
        '<div class="mi-list" id="mi-done"></div>' +
      '</div>';
    document.body.appendChild(sec);

    document.getElementById('mi-add-btn').addEventListener('click', function () { openModal(null); });
    document.getElementById('mi-done-toggle').addEventListener('click', function () {
      state.showDone = !state.showDone;
      render();
    });
    sec.addEventListener('click', function (ev) {
      var btn = ev.target.closest('button[data-mi]');
      if (!btn) return;
      var row = btn.closest('.mi-row');
      var id = row && row.getAttribute('data-id');
      if (!id) return;
      var act = btn.getAttribute('data-mi');
      if (act === 'edit') openModal(id);
      else if (act === 'complete') openComplete(id);
      else if (act === 'reopen') reopenItem(id);
    });

    var menu = document.getElementById('menu');
    if (menu && !menu.querySelector('[data-view="mostimportant"]')) {
      var b = document.createElement('button');
      b.className = 'view-link';
      b.dataset.view = 'mostimportant';
      b.innerHTML = 'Most Important <span class="badge" id="badge-mostimportant"></span>';
      b.addEventListener('click', function () { window.switchView('mostimportant'); });
      var ltBtn = menu.querySelector('[data-view="longterm"]');
      if (ltBtn) ltBtn.insertAdjacentElement('afterend', b);
      else menu.appendChild(b);
    }
  }

  // ---- add / edit modal ---------------------------------------------------
  function ensureModal() {
    if (document.getElementById('mi-modal')) return;
    var div = document.createElement('div');
    div.id = 'mi-modal';
    div.className = 'modal-backdrop hidden';
    div.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.4);' +
      'display:flex;align-items:center;justify-content:center;padding:1rem;z-index:50;';
    div.innerHTML =
      '<div class="modal">' +
        '<h3 id="mi-modal-title">Most important item</h3>' +
        '<label>Item<input id="mi-f-title" type="text" maxlength="160" placeholder="What is being asked?"></label>' +
        '<label>Specific instructions<textarea id="mi-f-instr" rows="4" maxlength="3500" placeholder="Exactly what needs to happen, and how"></textarea></label>' +
        '<label>Asked by<input id="mi-f-by" type="text" maxlength="80" placeholder="Who asked? (e.g. Santhi, Appa, myself)"></label>' +
        '<label>Ask made on<input id="mi-f-when" type="date"></label>' +
        '<label>Due date (optional)<input id="mi-f-due" type="date"></label>' +
        '<div class="modal-actions">' +
          '<button id="mi-f-delete" class="danger-btn">Delete</button>' +
          '<button id="mi-f-cancel">Cancel</button>' +
          '<button id="mi-f-save" class="primary">Save</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(div);
    document.getElementById('mi-f-save').addEventListener('click', saveItem);
    document.getElementById('mi-f-cancel').addEventListener('click', closeModal);
    document.getElementById('mi-f-delete').addEventListener('click', deleteItem);
    div.addEventListener('click', function (e) { if (e.target === div) closeModal(); });
  }

  function openModal(id) {
    ensureModal();
    state.editingId = id || null;
    var item = id ? state.items.find(function (i) { return String(i.id) === String(id); }) : null;
    document.getElementById('mi-modal-title').textContent = item ? 'Edit item' : 'Most important item';
    document.getElementById('mi-f-title').value = item ? item.title : '';
    document.getElementById('mi-f-instr').value = item ? item.instructions : '';
    document.getElementById('mi-f-by').value = item ? item.asked_by : '';
    document.getElementById('mi-f-when').value = item ? dayKey(item.asked_at) : todayKey();
    document.getElementById('mi-f-due').value = item ? dayKey(item.due_date) : '';
    document.getElementById('mi-f-delete').style.display = item ? '' : 'none';
    document.getElementById('mi-modal').classList.remove('hidden');
    setTimeout(function () { document.getElementById('mi-f-title').focus(); }, 50);
  }
  function closeModal() {
    document.getElementById('mi-modal').classList.add('hidden');
    state.editingId = null;
  }

  async function saveItem() {
    var title = document.getElementById('mi-f-title').value.trim();
    if (!title) { document.getElementById('mi-f-title').focus(); return; }
    var existing = state.editingId
      ? state.items.find(function (i) { return String(i.id) === String(state.editingId); })
      : null;
    var item = {
      title: title,
      instructions: document.getElementById('mi-f-instr').value.trim(),
      asked_by: document.getElementById('mi-f-by').value.trim(),
      asked_at: document.getElementById('mi-f-when').value || todayKey(),
      due_date: document.getElementById('mi-f-due').value || '',
      status: existing ? existing.status : 'open',
      completed_at: existing ? existing.completed_at : '',
      completion_comment: existing ? existing.completion_comment : ''
    };
    try {
      if (state.editingId) {
        await api('PATCH', '/api/app?r=cards&id=' + encodeURIComponent(state.editingId), {
          title: item.title, details: serializeMi(item)
        });
      } else {
        await api('POST', '/api/app?r=cards', {
          title: item.title, details: serializeMi(item), lane: 'next', tags: [MI_TAG]
        });
      }
      closeModal();
      await loadItems();
      if (typeof toast === 'function') toast('Saved');
    } catch (e) {
      if (typeof toast === 'function') toast('Could not save. Please try again.');
    }
  }

  async function deleteItem() {
    if (!state.editingId) return;
    if (!confirm('Delete this most important item?')) return;
    try {
      await api('DELETE', '/api/app?r=cards&id=' + encodeURIComponent(state.editingId));
      closeModal();
      await loadItems();
    } catch (e) {
      if (typeof toast === 'function') toast('Could not delete. Please try again.');
    }
  }

  // ---- complete modal -----------------------------------------------------
  function ensureCompleteModal() {
    if (document.getElementById('mi-complete-modal')) return;
    var div = document.createElement('div');
    div.id = 'mi-complete-modal';
    div.className = 'modal-backdrop hidden';
    div.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.4);' +
      'display:flex;align-items:center;justify-content:center;padding:1rem;z-index:50;';
    div.innerHTML =
      '<div class="modal">' +
        '<h3>Mark complete</h3>' +
        '<div id="mi-c-title" style="font-weight:700"></div>' +
        '<label>Completion comment<textarea id="mi-c-comment" rows="3" maxlength="1000" placeholder="How was it completed? Anything to remember?"></textarea></label>' +
        '<div class="modal-actions">' +
          '<button id="mi-c-cancel">Cancel</button>' +
          '<button id="mi-c-save" class="primary">✓ Complete</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(div);
    document.getElementById('mi-c-save').addEventListener('click', completeItem);
    document.getElementById('mi-c-cancel').addEventListener('click', closeComplete);
    div.addEventListener('click', function (e) { if (e.target === div) closeComplete(); });
  }
  function openComplete(id) {
    ensureCompleteModal();
    state.completingId = id;
    var item = state.items.find(function (i) { return String(i.id) === String(id); });
    document.getElementById('mi-c-title').textContent = item ? item.title : '';
    document.getElementById('mi-c-comment').value = '';
    document.getElementById('mi-complete-modal').classList.remove('hidden');
    setTimeout(function () { document.getElementById('mi-c-comment').focus(); }, 50);
  }
  function closeComplete() {
    document.getElementById('mi-complete-modal').classList.add('hidden');
    state.completingId = null;
  }
  async function completeItem() {
    var id = state.completingId;
    var item = state.items.find(function (i) { return String(i.id) === String(id); });
    if (!item) { closeComplete(); return; }
    item.status = 'done';
    item.completed_at = new Date().toISOString();
    item.completion_comment = document.getElementById('mi-c-comment').value.trim();
    try {
      await api('PATCH', '/api/app?r=cards&id=' + encodeURIComponent(id), {
        details: serializeMi(item), lane: 'done'
      });
      closeComplete();
      await loadItems();
      if (typeof toast === 'function') toast('Completed ✓');
    } catch (e) {
      if (typeof toast === 'function') toast('Could not complete. Please try again.');
    }
  }
  async function reopenItem(id) {
    var item = state.items.find(function (i) { return String(i.id) === String(id); });
    if (!item) return;
    item.status = 'open';
    item.completed_at = '';
    item.completion_comment = '';
    try {
      await api('PATCH', '/api/app?r=cards&id=' + encodeURIComponent(id), {
        details: serializeMi(item), lane: 'next'
      });
      await loadItems();
    } catch (e) {
      if (typeof toast === 'function') toast('Could not reopen. Please try again.');
    }
  }

  // ---- wiring -------------------------------------------------------------
  function wrapSwitch() {
    if (typeof window.switchView !== 'function' || window.switchView.__miWrapped) {
      return typeof window.switchView === 'function';
    }
    var orig = window.switchView;
    var wrapped = async function (name, push) {
      await orig(name, push);
      if (name === 'mostimportant') loadItems();
    };
    wrapped.__miWrapped = true;
    window.switchView = wrapped;
    return true;
  }
  function wrapBadges() {
    if (typeof window.updateBadges !== 'function' || window.updateBadges.__miWrapped) {
      return typeof window.updateBadges === 'function';
    }
    var orig = window.updateBadges;
    var wrapped = async function () {
      await orig();
      paintBadge();
    };
    wrapped.__miWrapped = true;
    window.updateBadges = wrapped;
    return true;
  }

  if (typeof window !== 'undefined') {
    window.miOpenAdd = function () { ensureShell(); openModal(null); };
    window.renderMostImportant = loadItems;
  }

  function init() {
    injectStyles();
    ensureShell();
    ensureHomeTile();
    wrapSwitch();
    wrapBadges();
    refreshBadge();
  }
  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      parseMi: parseMi, serializeMi: serializeMi, sortOpen: sortOpen,
      sortDone: sortDone, openCount: openCount, fmtDay: fmtDay, dayKey: dayKey
    };
  }
})();
