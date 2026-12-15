// Inbox multi-select delete (Winny, 2026-12-15): tap Select, tap items,
// one tap on Delete removes them all. Loads after inbox-images.js and
// wraps inboxRow/renderInbox the same way the other inbox patches do.
(function () {
  'use strict';
  var selecting = false;
  var selected = {}; // id -> true

  var CSS = [
    '#inbox-select-btn{margin-left:8px;}',
    '#inbox-list.ib-selecting .inbox-row{cursor:pointer;}',
    '.ib-check{display:none;flex:0 0 auto;width:26px;height:26px;border-radius:50%;',
    'border:2px solid var(--muted,#6b7280);margin-right:10px;align-items:center;',
    'justify-content:center;font-size:15px;font-weight:800;color:#fff;background:transparent;}',
    '#inbox-list.ib-selecting .ib-check{display:inline-flex;}',
    '.inbox-row.ib-selected{outline:2px solid #6c5ce7;outline-offset:-2px;}',
    '.inbox-row.ib-selected .ib-check{background:#6c5ce7;border-color:#6c5ce7;}',
    '#ib-bulk-bar{position:fixed;left:12px;right:12px;z-index:60;display:none;',
    'bottom:calc(84px + env(safe-area-inset-bottom, 0px));',
    'background:var(--card,#fff);border:1px solid var(--line,#e5e7eb);border-radius:16px;',
    'box-shadow:0 8px 28px rgba(0,0,0,.18);padding:10px 12px;gap:8px;align-items:center;}',
    '#ib-bulk-bar.show{display:flex;}',
    '#ib-bulk-count{font-weight:800;color:var(--ink,#1f2937);margin-right:auto;}',
    '#ib-bulk-bar button{border:1px solid var(--line,#e5e7eb);background:var(--lane,#f3f4f6);',
    'color:var(--ink,#1f2937);border-radius:10px;padding:9px 12px;font-family:inherit;',
    'font-size:14px;cursor:pointer;}',
    '#ib-bulk-delete{background:#d92d20 !important;border-color:#d92d20 !important;',
    'color:#fff !important;font-weight:800;}',
    '#ib-bulk-delete:disabled{opacity:.45;}',
    '#inbox-filter-seg{display:inline-flex;margin-left:8px;border:1px solid var(--line,#e5e7eb);border-radius:10px;overflow:hidden;}',
    '#inbox-filter-seg button{border:0;background:transparent;color:var(--muted,#6b7280);padding:7px 12px;font-family:inherit;font-size:14px;cursor:pointer;}',
    '#inbox-filter-seg button.on{background:#6c5ce7;color:#fff;font-weight:700;}'
  ].join('\n');

  function injectStyles() {
    if (document.getElementById('ib-select-style')) return;
    var st = document.createElement('style');
    st.id = 'ib-select-style';
    st.textContent = CSS;
    document.head.appendChild(st);
  }

  function rows() {
    var list = document.getElementById('inbox-list');
    if (!list) return [];
    return Array.prototype.slice.call(list.querySelectorAll('.inbox-row[data-inbox-id]'));
  }
  function visibleRows() {
    return rows().filter(function (r) { return r.style.display !== 'none'; });
  }
  function count() { return Object.keys(selected).length; }

  function decorate() {
    rows().forEach(function (row) {
      if (!row.querySelector('.ib-check')) {
        var c = document.createElement('span');
        c.className = 'ib-check';
        c.textContent = '✓';
        var head = row.querySelector('.ib-head') || row;
        head.insertBefore(c, head.firstChild);
      }
      row.classList.toggle('ib-selected', !!selected[row.dataset.inboxId]);
    });
    paintBar();
  }

  function paintBar() {
    var bar = document.getElementById('ib-bulk-bar');
    if (!bar) return;
    bar.classList.toggle('show', selecting);
    var n = count();
    document.getElementById('ib-bulk-count').textContent =
      n ? n + ' selected' : 'Tap items to select';
    document.getElementById('ib-bulk-delete').disabled = !n;
    document.getElementById('ib-bulk-delete').textContent =
      n ? 'Delete ' + n : 'Delete';
  }

  function setSelecting(on) {
    selecting = on;
    if (!on) selected = {};
    var list = document.getElementById('inbox-list');
    if (list) list.classList.toggle('ib-selecting', on);
    var btn = document.getElementById('inbox-select-btn');
    if (btn) btn.textContent = on ? 'Cancel' : 'Select';
    // Rows rendered before this patch wrapped inboxRow carry no id;
    // one reload re-renders them tagged.
    if (on && !rows().length && document.querySelector('.inbox-row') &&
        typeof loadInbox === 'function') {
      loadInbox().then(decorate).catch(decorate);
    }
    decorate();
  }

  async function deleteSelected() {
    var ids = Object.keys(selected);
    if (!ids.length) return;
    var done = 0;
    for (var i = 0; i < ids.length; i++) {
      try {
        await api('DELETE', '/api/app?r=daybook&view=inbox&id=' +
          encodeURIComponent(ids[i]));
        done++;
      } catch (e) { /* keep going; report the count that landed */ }
    }
    setSelecting(false);
    try { await loadInbox(); } catch (e) {}
    try { await updateBadges(); } catch (e) {}
    if (typeof toast === 'function') {
      toast(done === ids.length
        ? 'Deleted ' + done + (done === 1 ? ' item' : ' items')
        : 'Deleted ' + done + ' of ' + ids.length + ' — please retry the rest');
    }
  }

  // Unread-only by default, All on tap (Winny, 2026-12-15). The flag
  // is read by paginateInbox in inbox-images.js.
  function applyFilter(unreadOnly) {
    window.__ibUnreadOnly = !!unreadOnly;
    try { localStorage.setItem('daybook-inbox-filter', unreadOnly ? 'unread' : 'all'); } catch (e) {}
    var seg = document.getElementById('inbox-filter-seg');
    if (seg) {
      seg.children[0].classList.toggle('on', !!unreadOnly);
      seg.children[1].classList.toggle('on', !unreadOnly);
    }
    if (typeof window.inboxPage === 'number') window.inboxPage = 1;
    if (typeof paginateInbox === 'function') paginateInbox();
  }
  function savedFilter() {
    try { return localStorage.getItem('daybook-inbox-filter') !== 'all'; }
    catch (e) { return true; }
  }

  function ensureUi() {
    var view = document.getElementById('view-inbox');
    var list = document.getElementById('inbox-list');
    if (!view || !list) return;
    if (!document.getElementById('inbox-select-btn')) {
      var btn = document.createElement('button');
      btn.id = 'inbox-select-btn';
      btn.type = 'button';
      btn.textContent = 'Select';
      btn.addEventListener('click', function () { setSelecting(!selecting); });
      var head = view.querySelector('.view-head') || view;
      head.appendChild(btn);
    }
    if (!document.getElementById('inbox-filter-seg')) {
      var seg = document.createElement('span');
      seg.id = 'inbox-filter-seg';
      seg.innerHTML = '<button type="button">Unread</button><button type="button">All</button>';
      seg.children[0].addEventListener('click', function () { applyFilter(true); });
      seg.children[1].addEventListener('click', function () { applyFilter(false); });
      var head2 = view.querySelector('.view-head') || view;
      head2.appendChild(seg);
      applyFilter(savedFilter());
    }
    if (!document.getElementById('ib-bulk-bar')) {
      var bar = document.createElement('div');
      bar.id = 'ib-bulk-bar';
      bar.innerHTML =
        '<span id="ib-bulk-count">Tap items to select</span>' +
        '<button type="button" id="ib-bulk-page">Select page</button>' +
        '<button type="button" id="ib-bulk-delete" disabled>Delete</button>';
      document.body.appendChild(bar);
      document.getElementById('ib-bulk-page').addEventListener('click', function () {
        visibleRows().forEach(function (r) { selected[r.dataset.inboxId] = true; });
        decorate();
      });
      document.getElementById('ib-bulk-delete')
        .addEventListener('click', deleteSelected);
    }
    if (!list._ibSelectWired) {
      list._ibSelectWired = true;
      // Capture phase: in select mode a tap toggles the row and never
      // opens the detail or fires row buttons.
      list.addEventListener('click', function (ev) {
        if (!selecting) return;
        var row = ev.target.closest('.inbox-row[data-inbox-id]');
        if (!row) return;
        ev.preventDefault();
        ev.stopPropagation();
        var id = row.dataset.inboxId;
        if (selected[id]) delete selected[id];
        else selected[id] = true;
        decorate();
      }, true);
    }
  }

  function wrapRow() {
    if (typeof window.inboxRow !== 'function' || window.inboxRow._ibSelectPatched) return;
    var orig = window.inboxRow;
    window.inboxRow = function (it) {
      var el = orig.apply(this, arguments);
      if (el && it && it.id) el.dataset.inboxId = it.id;
      return el;
    };
    window.inboxRow._ibSelectPatched = true;
  }

  function wrapRender() {
    if (typeof window.renderInbox !== 'function' || window.renderInbox._ibSelectPatched) return;
    var orig = window.renderInbox;
    window.renderInbox = function () {
      var r = orig.apply(this, arguments);
      ensureUi();
      decorate();
      return r;
    };
    window.renderInbox._ibSelectPatched = true;
  }

  function init() {
    window.__ibUnreadOnly = savedFilter();
    injectStyles();
    wrapRow();
    wrapRender();
    ensureUi();
    decorate();
  }
  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', init);
    } else init();
  }
})();
