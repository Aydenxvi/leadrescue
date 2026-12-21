'use strict';
/* LeadRescue 005 — polished CRM workflow views, backend-backed interactions. */

var lrLeadPriority = '';
var lrLeadSort = 'newest';
var lrPipelinePriority = '';
var lrPipelineSearch = '';

function leadMatches(lead, q) {
  const needle = String(q || '').trim().toLowerCase();
  return !needle || [lead.name, lead.email, lead.phone, lead.company, lead.interest, lead.source]
    .some(value => String(value || '').toLowerCase().includes(needle));
}

function sortedLeads(items) {
  const sorted = [...items];
  switch (lrLeadSort) {
    case 'oldest': sorted.sort((a, b) => new Date(a.created_at) - new Date(b.created_at)); break;
    case 'value_desc': sorted.sort((a, b) => Number(b.value || 0) - Number(a.value || 0)); break;
    case 'name': sorted.sort((a, b) => a.name.localeCompare(b.name)); break;
    default: sorted.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  }
  return sorted;
}

function filteredLeads() {
  return sortedLeads((data.leads || []).filter(lead =>
    (!leadFilter || lead.status === leadFilter) &&
    (!lrLeadPriority || lead.priority === lrLeadPriority) && leadMatches(lead, searchQuery)
  ));
}

function leadTable(items) {
  const arr = sortedLeads((items || []).filter(l => !lrLeadPriority || l.priority === lrLeadPriority));
  if (!arr.length) return empty('No matching leads', 'Try changing your filters, or create a new lead.');
  const canAssign = me && me.role !== 'viewer';
  return `<div class="table-wrap refined-table"><table class="data-table">
    <thead><tr><th>Client / contact</th><th>Stage</th><th>Priority</th><th>Assigned to</th><th>Opportunity</th><th>Created</th><th></th></tr></thead>
    <tbody>${arr.map(l => `<tr>
      <td><div class="person-cell"><span class="person-icon">${esc(initials(l.name))}</span><div class="primary-cell"><strong>${esc(l.name)}</strong><small>${esc(l.company || l.email || l.interest || '—')}</small></div></div></td>
      <td>${pill(l.status)}</td><td>${pill(l.priority)}</td>
      <td>${canAssign ? `<select class="table-assignee" data-lead-assign="${esc(l.id)}" aria-label="Assign ${esc(l.name)}">${teamOpts().map(([id, name]) => `<option value="${esc(id)}" ${id === (l.assigned_user_id || '') ? 'selected' : ''}>${esc(name)}</option>`).join('')}</select>` : `<span class="subtle-cell">${esc((data.team || []).find(u => u.id === l.assigned_user_id)?.name || 'Unassigned')}</span>`}</td>
      <td class="primary-cell value-col">${money(l.value)}</td><td class="subtle-cell">${fmtDate(l.created_at)}</td>
      <td><button class="row-details" data-edit-lead="${esc(l.id)}">View details <span aria-hidden="true">↗</span></button></td>
    </tr>`).join('')}</tbody></table></div>`;
}

function leadsView() {
  const all = data.leads || [];
  const active = all.filter(l => !['won', 'lost', 'archived'].includes(l.status));
  const high = all.filter(l => l.priority === 'high');
  const won = all.filter(l => l.status === 'won');
  return header('Clients & leads', 'A clear view of every prospect, relationship and opportunity.',
    `<button class="btn btn-ghost btn-sm" data-action="import-csv">↑ Import CSV</button><a class="btn btn-ghost btn-sm" href="/api/export/leads">↓ Export CSV</a><button class="btn btn-primary btn-sm" data-action="new-lead">+ Add lead</button>`, 'CRM / CONTACTS') + demoNote() + `
    <section class="v5-stat-strip" aria-label="Lead summary">
      ${v5MiniStat('Total leads', all.length, 'All sources', '◌')}
      ${v5MiniStat('Open opportunities', active.length, 'In active stages', '↗')}
      ${v5MiniStat('High priority', high.length, 'Require attention', '!')}
      ${v5MiniStat('Deals won', won.length, 'Completed opportunities', '✓')}
    </section>
    <section class="panel crm-table-panel">
      <div class="panel-head refined-head"><div><h3>Lead directory</h3><small>Manage your pipeline with real-time saved changes</small></div><span class="count-chip" id="lead-count">${filteredLeads().length} results</span></div>
      <div class="crm-filterbar">
        <label class="filter-search"><span>⌕</span><input id="lead-search" autocomplete="off" placeholder="Search by name, company, email…" value="${esc(searchQuery)}" aria-label="Search leads"></label>
        <select id="lead-filter" aria-label="Filter by stage"><option value="">All stages</option>${stageOpts().map(([key, label]) => `<option value="${key}" ${leadFilter === key ? 'selected' : ''}>${label}</option>`).join('')}</select>
        <select id="lead-priority" aria-label="Filter by priority"><option value="">All priorities</option>${['high','normal','low'].map(p => `<option value="${p}" ${lrLeadPriority === p ? 'selected' : ''}>${caps(p)} priority</option>`).join('')}</select>
        <select id="lead-sort" aria-label="Sort leads"><option value="newest" ${lrLeadSort === 'newest' ? 'selected' : ''}>Newest first</option><option value="oldest" ${lrLeadSort === 'oldest' ? 'selected' : ''}>Oldest first</option><option value="value_desc" ${lrLeadSort === 'value_desc' ? 'selected' : ''}>Highest value</option><option value="name" ${lrLeadSort === 'name' ? 'selected' : ''}>Name A—Z</option></select>
        <button type="button" class="btn btn-ghost btn-sm" data-action="clear-lead-filter">Reset</button>
      </div>
      <div id="lead-results">${leadTable(filteredLeads())}</div>
      <div class="directory-foot"><span>Only authorized members can change assignments.</span><span>Showing up to 300 leads per API page</span></div>
    </section>`;
}

function v5MiniStat(label, value, detail, iconText) {
  return `<div class="v5-mini-stat"><span class="v5-mini-icon">${iconText}</span><div><small>${esc(label)}</small><strong>${esc(fmtNum(value))}</strong><span>${esc(detail)}</span></div></div>`;
}

function inboxView() {
  const all = data.inbox || [];
  const waiting = all.filter(c => c.state === 'waiting_employee');
  const overdue = all.filter(c => c.overdue);
  const unassigned = all.filter(c => !c.assigned_user_id && c.state !== 'resolved');
  const done = all.filter(c => c.state === 'resolved');
  const convs = all.filter(c => inboxFilter === 'all' ||
    (inboxFilter === 'overdue' ? c.overdue : inboxFilter === 'unassigned' ? !c.assigned_user_id && c.state !== 'resolved' : c.state === inboxFilter))
    .sort((a, b) => Number(b.overdue) - Number(a.overdue) || new Date(b.last_at) - new Date(a.last_at));
  if (!activeConv || !convs.some(c => c.id === activeConv)) activeConv = convs[0]?.id || null;
  return header('Unified Inbox', 'Every client conversation in one shared, accountable workspace.',
    `<button class="btn btn-ghost btn-sm" data-view="replies">Saved replies ↗</button><button class="btn btn-primary btn-sm" data-view="followups">Manage follow-ups</button>`, 'COMMUNICATION CENTER') + demoNote() + `
    <section class="v5-stat-strip inbox-strip" aria-label="Inbox summary">
      ${v5MiniStat('Conversations', all.length, 'Across all channels', '✉')}
      ${v5MiniStat('Needs reply', waiting.length, 'Awaiting your team', '◷')}
      ${v5MiniStat('Overdue', overdue.length, 'Past response target', '!')}
      ${v5MiniStat('Unassigned', unassigned.length, 'No owner yet', '◇')}
    </section>
    <section class="panel inbox-shell refined-inbox">
      <aside class="inbox-list"><div class="inbox-list-title"><div><h3>Conversations</h3><span>${convs.length} shown · ${done.length} resolved</span></div><button class="icon-button inbox-refresh" data-action="refresh" title="Refresh inbox" aria-label="Refresh inbox">↻</button></div>
        <div class="inbox-search"><div class="searchbox"><span>⌕</span><input id="inbox-search" placeholder="Find conversations…" aria-label="Search conversations"></div></div>
        <div class="inbox-filters">${[['all','All'],['waiting_employee','Needs reply'],['overdue','Overdue'],['unassigned','Unassigned'],['waiting_customer','Replied'],['resolved','Resolved']].map(([key, title]) => `<button type="button" class="filter-chip ${inboxFilter === key ? 'active' : ''}" data-inbox-filter="${key}">${title}</button>`).join('')}</div>
        <div id="inbox-items" class="v5-inbox-items">${renderInboxItems(convs)}</div>
      </aside>
      <div id="chat-slot" class="chat-window refined-chat">${activeConv ? '<div class="loading-skeleton">Loading conversation…</div>' : empty('Inbox is clear', 'Choose a different filter or wait for new inquiries.')}</div>
      <aside id="profile-slot" class="profile-panel refined-profile"></aside>
    </section>`;
}

function renderInboxItems(convs) {
  return convs.map(c => `<button type="button" class="inbox-item ${c.id === activeConv ? 'active' : ''}" data-conv="${esc(c.id)}" aria-label="Open conversation with ${esc(c.name)}">
    <span class="person-icon inbox-avatar">${esc(initials(c.name))}</span>
    <span class="inbox-card-body"><span class="inbox-item-head"><strong>${esc(c.name)}</strong><small>${fmtDate(c.last_at)}</small></span>
      <span class="channel-line"><span class="channel-dot"></span>${esc(caps(c.channel))} · ${esc(c.priority)} priority</span>
      <span class="preview-text">${esc(c.preview || 'No messages yet')}</span>
      <span class="inbox-status-line">${pill(c.overdue ? 'overdue' : c.state)}${c.state === 'waiting_employee' ? `<span class="wait-time">${c.waiting_minutes}m waiting</span>` : ''}</span>
    </span>
  </button>`).join('') || empty('No conversations in this view', 'Choose another filter above.');
}

function pipelineView() {
  const all = data.leads || [];
  const stages = stageOpts().filter(([key]) => key !== 'archived');
  const filtered = all.filter(l => (!lrPipelinePriority || l.priority === lrPipelinePriority) && leadMatches(l, lrPipelineSearch));
  const openLeads = all.filter(l => !['won','lost','archived'].includes(l.status));
  return header('Sales pipeline', 'Move opportunities across stages, with every change saved to your workspace.',
    `<button class="btn btn-ghost btn-sm" data-view="leads">Open directory</button><button class="btn btn-primary btn-sm" data-action="new-lead">+ New opportunity</button>`, 'OPPORTUNITY MANAGEMENT') + demoNote() + `
    <section class="pipeline-summary">
      <div class="pipeline-summary-primary"><span class="pipeline-kicker">Active pipeline</span><strong>${money(openLeads.reduce((sum,l) => sum + Number(l.value || 0), 0))}</strong><small>${openLeads.length} open opportunities</small></div>
      <div class="pipeline-summary-secondary"><span>Closed won</span><strong>${all.filter(l => l.status === 'won').length}</strong><small>Completed deals</small></div>
      <div class="pipeline-summary-secondary"><span>Qualified</span><strong>${all.filter(l => l.status === 'qualified').length}</strong><small>Sales-ready prospects</small></div>
      <div class="pipeline-summary-secondary"><span>High priority</span><strong>${all.filter(l => l.priority === 'high' && !['won','lost','archived'].includes(l.status)).length}</strong><small>Open & urgent</small></div>
    </section>
    <div class="pipeline-toolbar"><div><h3>Opportunity board</h3><small>${filtered.length} matching leads · drag cards or use the stage selector</small></div><div class="pipeline-controls"><label class="filter-search"><span>⌕</span><input id="pipeline-search" value="${esc(lrPipelineSearch)}" placeholder="Find opportunities…" aria-label="Search pipeline"></label><select id="pipeline-priority" aria-label="Filter pipeline by priority"><option value="">All priorities</option>${['high','normal','low'].map(p => `<option value="${p}" ${lrPipelinePriority === p ? 'selected' : ''}>${caps(p)}</option>`).join('')}</select></div></div>
    <div class="kanban v5-kanban">${stages.map(([stage, title]) => {
      const cards = filtered.filter(l => l.status === stage);
      return `<section class="kanban-col" data-stage="${stage}">
        <div class="kanban-head"><span class="stage-heading"><i class="stage-dot stage-${stage}"></i>${esc(title)}</span><span>${cards.length}</span></div>
        <div class="kanban-cards">${cards.map(l => `<article class="kanban-card v5-kanban-card" draggable="true" data-drag-id="${esc(l.id)}">
          <div class="pipeline-card-top"><span>${pill(l.priority)}</span><button type="button" data-edit-lead="${esc(l.id)}" class="icon-button" aria-label="View ${esc(l.name)} details">↗</button></div>
          <strong>${esc(l.name)}</strong><small>${esc(l.company || l.interest || 'Independent client')}</small>
          <div class="pipeline-card-value">${money(l.value)}</div>
          <div class="pipeline-card-meta"><span>${esc(caps(l.source))}</span><span>${fmtDate(l.created_at)}</span></div>
          <label class="kanban-move">Stage<select data-pipeline-move="${esc(l.id)}" aria-label="Move ${esc(l.name)} to stage">${stages.map(([s, name]) => `<option value="${esc(s)}" ${s === stage ? 'selected' : ''}>${esc(name)}</option>`).join('')}</select></label>
        </article>`).join('') || '<div class="pipeline-empty">Drop an opportunity here</div>'}</div>
      </section>`;
    }).join('')}</div>`;
}


function dashboardClientTiles(items) {
  if (!items?.length) return empty('No recent contacts', 'New leads will appear here automatically.');
  return `<div class="client-cards">${items.slice(0,6).map(l => `<article class="client-mini-card"><div class="mini-head"><span class="mini-avatar">${esc(initials(l.name))}</span><div><strong>${esc(l.name)}</strong><small>${esc(l.company || l.interest || 'Prospect')}</small></div></div><div class="client-mini-meta"><span>Source</span><b>${esc(caps(l.source))}</b><span>Stage</span><b>${esc(caps(l.status))}</b><span>Created</span><b>${esc(fmtDate(l.created_at))}</b></div><button class="row-details" data-workflow="lead-contact" data-lead="${esc(l.id)}">Open contact ↗</button></article>`).join('')}</div>`;
}

function dashboardShortcuts() {
  return `<div class="panel shortcut-panel operations-panel"><div class="panel-head"><div><h3>Operations Center</h3><small>Shortcuts to the work that matters next</small></div><span class="operations-live">LIVE</span></div><div class="shortcut-grid">
    <button type="button" class="shortcut-action" data-workflow="priority"><span>01 / Leads</span><strong>Review high-priority clients ↗</strong></button>
    <button type="button" class="shortcut-action" data-workflow="overdue"><span>02 / Inbox</span><strong>Review overdue replies ↗</strong></button>
    <button type="button" class="shortcut-action" data-workflow="pipeline"><span>03 / Opportunities</span><strong>Inspect sales pipeline ↗</strong></button>
    <button type="button" class="shortcut-action" data-workflow="followups"><span>04 / Follow-ups</span><strong>Check scheduled work ↗</strong></button>
  </div><div class="ops-footer"><span class="ops-status-dot"></span><span>Using the current workspace.</span></div></div>`;
}

function dashboardView() {
  const d = data.dashboard || {};
  const open = Object.entries(d.by_stage || {}).filter(([stage]) => !['won','lost','archived'].includes(stage)).reduce((acc,[,count]) => acc + count, 0);
  return header('Dashboard Overview', 'Welcome back — here’s what’s happening with your clients and conversations.',
    `<button class="btn btn-ghost btn-sm" data-action="refresh">↻ Refresh</button><button class="btn btn-primary btn-sm" data-action="new-lead">+ New lead</button>`, 'WORKSPACE OVERVIEW') + demoNote() + `
    <div class="dashboard-auralis"><section class="overview-layout">
      <div class="panel overview-chart-card"><div class="panel-head luxury"><div><h3>Pipeline overview</h3><small>Opportunity distribution by current sales stage</small></div><span class="updated-pill">Current data</span></div>${engagementChart(d)}</div>
      <div class="panel distribution-card"><div class="panel-head"><div><h3>Lead distribution</h3><small>Actual inquiries by acquisition channel</small></div></div>${distributionGauge(d)}</div>
    </section><section class="metrics-grid">
      ${metric('Total leads', fmtNum(d.leads), 'All captured opportunities', '◌')}
      ${metric('Open opportunities', fmtNum(open), 'Still in your sales process', '⌁')}
      ${metric('Conversion rate', (d.conversion_rate || 0) + '%', 'Won deals / all leads', '↗')}
      ${metric('Need response', fmtNum(d.unanswered), `${d.overdue || 0} beyond response target`, '◷', d.overdue > 0)}
    </section><section class="dashboard-bottom"><div class="panel"><div class="panel-head"><div><h3>Recent clients</h3><small>Latest captured contacts and their actual statuses</small></div><button type="button" data-view="leads" class="link">View all →</button></div>${dashboardClientTiles(d.recent || [])}</div>${dashboardShortcuts()}</section></div>`;
}

const originalLoadChat005 = loadChat;
loadChat = async function () {
  await originalLoadChat005();
  if (view !== 'inbox' || !activeConv || !$('#chat-slot')) return;
  const heading = $('#chat-slot .chat-head');
  if (heading) {
    heading.classList.add('v5-chat-head');
    const profileButton = document.createElement('button');
    profileButton.type = 'button';
    profileButton.className = 'btn btn-ghost btn-sm open-profile';
    profileButton.dataset.openProfile = '1';
    profileButton.textContent = 'Client details';
    heading.querySelector('.page-actions')?.prepend(profileButton);
  }
  const profile = $('#profile-slot');
  if (profile) {
    profile.classList.add('v5-profile-details');
    profile.insertAdjacentHTML('afterbegin', '<button type="button" class="mobile-profile-close icon-button" data-close-profile="1" aria-label="Close client details">×</button>');
  }
  if (me.role === 'viewer') {
    const assignee = $('#conv-assignee');
    if (assignee) assignee.disabled = true;
    const send = $('#chat-form button[type="submit"]');
    if (send) send.disabled = true;
  }
};

/* Delegate new controls; original app.js still owns common actions/modals. */
document.addEventListener('change', async e => {
  const el = e.target;
  if (el.matches('#lead-priority')) { lrLeadPriority = el.value; render(); return; }
  if (el.matches('#lead-sort')) { lrLeadSort = el.value; render(); return; }
  if (el.matches('#pipeline-priority')) { lrPipelinePriority = el.value; render(); return; }
  if (!el.matches('[data-lead-assign]')) return;
  const original = (data.leads || []).find(l => l.id === el.dataset.leadAssign)?.assigned_user_id || '';
  el.disabled = true;
  try {
    await mutate('/leads/' + encodeURIComponent(el.dataset.leadAssign), 'PATCH', {assigned_user_id: el.value || null});
    await loadDataset('leads');
    toast('Lead assignment updated');
    render();
  } catch (err) {
    el.value = original;
    toast(err.message, true);
  } finally { el.disabled = false; }
});

document.addEventListener('input', e => {
  if (e.target.matches('#pipeline-search')) {
    lrPipelineSearch = e.target.value;
    const focusStart = e.target.selectionStart;
    render();
    const current = $('#pipeline-search');
    if (current) { current.focus(); current.setSelectionRange(focusStart, focusStart); }
  }
  if (e.target.matches('#lead-search')) {
    // Original input handler updates the table. Keep the result counter in sync.
    queueMicrotask(() => { const c = $('#lead-count'); if (c) c.textContent = filteredLeads().length + ' results'; });
  }
});

document.addEventListener('click', async e => {
  const open = e.target.closest('[data-open-profile]');
  const close = e.target.closest('[data-close-profile]');
  if (open) { $('#profile-slot')?.classList.add('show-mobile'); return; }
  if (close) { $('#profile-slot')?.classList.remove('show-mobile'); return; }
  const action = e.target.closest('[data-workflow]');
  if (!action) return;
  try {
    if (action.dataset.workflow === 'lead-contact') {
      await go('leads');
      editLeadModal(action.dataset.lead);
    } else if (action.dataset.workflow === 'priority') {
      lrLeadPriority = 'high';
      await go('leads');
    } else if (action.dataset.workflow === 'overdue') {
      inboxFilter = 'overdue';
      await go('inbox');
    } else if (action.dataset.workflow === 'pipeline') {
      await go('pipeline');
    } else if (action.dataset.workflow === 'followups') {
      await go('followups');
    }
  } catch (err) { toast(err.message, true); }
});

document.addEventListener('keydown', async e => {
  const globalInput = $('#global-search');
  const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName);
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault(); globalInput?.focus(); return;
  }
  if (e.key === '/' && !typing) {
    e.preventDefault(); globalInput?.focus(); return;
  }
  if (e.key === 'Enter' && globalInput && document.activeElement === globalInput) {
    e.preventDefault();
    const query = globalInput.value.trim();
    try { await go('leads'); searchQuery = query; render(); $('#lead-search')?.focus(); }
    catch (err) { toast(err.message, true); }
  }
});

function engagementChart(d) {
  const keys = Object.entries(d.by_stage || {}).filter(([stage]) => stage !== 'archived');
  if (!keys.length) return empty('No pipeline data yet', 'Track your first lead to see the distribution.');
  const max = Math.max(...keys.map(([,count]) => count), 1);
  const labels = {new: 'New', contacted: 'Contacted', qualified: 'Qualified', proposal: 'Proposal', negotiation: 'Negotiation', won: 'Won', lost: 'Lost'};
  return `<div class="overview-chart"><div class="chart-board"><div class="chart-title-row"><span>Current leads by sales stage</span><span>${fmtNum(d.leads)} total leads</span></div>
    <div class="chart-bars">${keys.map(([stage, count]) => {
      const height = count ? Math.max(22, count / max * 155) : 0;
      return `<div class="chart-col"><div class="bar-stack"><div class="bar-fill-soft" style="height:${Math.max(0, height * 1.18)}px"></div><div class="bar-fill-main" style="height:${height}px"></div>${count ? `<div class="bar-badge">${fmtNum(count)}</div>` : ''}</div><span class="bar-label">${esc(labels[stage] || caps(stage))}</span></div>`;
    }).join('')}</div></div><div class="chart-summary">
      <div class="mini-stat"><b>${fmtNum(d.leads)}</b><span>Total leads in workspace</span></div>
      <div class="mini-stat"><b>${fmtNum(d.unanswered)}</b><span>Awaiting team response</span></div>
      <div class="mini-stat"><b>${money(d.pipeline_value)}</b><span>Open opportunity value</span></div>
    </div></div>`;
}

document.addEventListener('click', e => {
  if (e.target.closest('[data-action="clear-lead-filter"]')) {
    lrLeadPriority = '';
    lrLeadSort = 'newest';
  }
}, true);
