'use strict';
/* LeadRescue 006: layout and real-data dashboard based on the supplied Auralis reference. */
const v6PreviousNav = nav;
nav = function () {
  v6PreviousNav();
  document.querySelectorAll('.v6-top-nav [data-view]').forEach(item => {
    const selected = item.dataset.view === view;
    item.classList.toggle('active', selected);
    if (selected) item.setAttribute('aria-current', 'page');
    else item.removeAttribute('aria-current');
  });
  const more = document.querySelector('.v6-more');
  more?.classList.toggle('active', !['dashboard','inbox','leads','pipeline','followups'].includes(view));
};

function v6ActivityChart(d) {
  const values = Object.entries(d.by_stage || {}).filter(([stage]) => stage !== 'archived');
  if (!values.length) return empty('No opportunities yet', 'Add a lead to see your pipeline.');
  const max = Math.max(1, ...values.map(([, n]) => n));
  const labels = {new:'New',contacted:'Contacted',qualified:'Qualified',proposal:'Proposal',negotiation:'Negotiation',won:'Won',lost:'Lost'};
  return `<div class="v6-chart-area"><div class="v6-bars" role="img" aria-label="Lead counts by pipeline stage: ${esc(values.map(([stage, n]) => `${caps(stage)} ${n}`).join(', '))}">
  ${values.map(([stage, count]) => `<div class="v6-bar-group"><div class="v6-bar-track"><div class="v6-bar-soft" style="height:${count ? Math.max(18, count/max*86) : 0}%"></div><div class="v6-bar-solid" style="height:${count ? Math.max(10, count/max*72) : 0}%"></div>${count ? `<span class="v6-bar-count">${fmtNum(count)}</span>` : ''}</div><div class="v6-bar-name">${esc(labels[stage] || caps(stage))}</div></div>`).join('')}
  </div></div>`;
}

function v6SourceRing(d) {
  const items = Object.entries(d.by_source || {}).filter(([, count]) => count > 0).sort((a,b) => b[1]-a[1]);
  if (!items.length) return empty('No channels yet', 'Sources will appear after the first inquiry.');
  const total = items.reduce((sum, [,n]) => sum+n, 0);
  const primary = items[0];
  const primaryPercent = Math.round(100*primary[1]/total);
  const ticks = 37;
  const arcs = Array.from({length: ticks}, (_, i) => {
    const angle = (-227 + i * 275/(ticks-1)) * Math.PI/180;
    const x = 120 + Math.cos(angle)*77, y = 115 + Math.sin(angle)*77;
    const x2 = 120 + Math.cos(angle)*97, y2 = 115 + Math.sin(angle)*97;
    const foreground = (i + 0.5) / ticks * 100 <= primaryPercent;
    return `<line x1="${x.toFixed(2)}" y1="${y.toFixed(2)}" x2="${x2.toFixed(2)}" y2="${y2.toFixed(2)}" stroke="${foreground ? '#49e674' : '#dfe3e9'}" stroke-width="9" stroke-linecap="round"/>`;
  }).join('');
  const colors = ['#39dc65', '#9aedac', '#d1f5d8', '#b8c8bc'];
  return `<div class="v6-ring-wrap"><div class="v6-ring" role="img" aria-label="${esc(primary[0])} represents ${primaryPercent}% of ${total} leads">
    <svg viewBox="0 0 240 230" aria-hidden="true">${arcs}</svg>
    <div class="v6-ring-center"><strong>${primaryPercent}%</strong><span>${esc(caps(primary[0]))}<br>of new leads</span></div></div>
    <div class="v6-source-list">${items.slice(0,4).map(([label, count], i) => `<div class="v6-source"><span class="v6-source-dot" style="background:${colors[i]}"></span><span class="v6-source-name">${esc(caps(label))}</span><span class="v6-source-val">${Math.round(100*count/total)}%</span></div>`).join('')}</div>
  </div>`;
}

function v6Metric(label, value, note, iconText, fraction) {
  const fill = Math.max(0, Math.min(100, fraction));
  return `<div class="v6-metric"><div class="v6-metric-label"><span>${esc(label)}</span><span class="v6-metric-icon">${iconText}</span></div><div class="v6-metric-main">${esc(value)}</div><span class="v6-metric-note">${esc(note)}</span><div class="v6-progress" role="meter" aria-label="${esc(label)} relative to total leads" aria-valuenow="${fill}" aria-valuemin="0" aria-valuemax="100"><span style="width:${fill}%"></span></div></div>`;
}
function v6Clients(list) {
  if (!list?.length) return empty('No recent clients', 'New contacts appear here.');
  return `<div class="v6-clients-list">${list.slice(0,3).map(l => `<button class="v6-client" type="button" data-workflow="lead-contact" data-lead="${esc(l.id)}"><span class="v6-client-icon">${esc(initials(l.name))}</span><span class="v6-client-main"><strong>${esc(l.name)}</strong><small>${esc(l.company || l.interest || 'Lead')}</small></span><span class="v6-client-detail"><strong>${esc(caps(l.status))}</strong><small>${esc(caps(l.source))}</small></span><span class="v6-client-chevron">↗</span></button>`).join('')}</div>`;
}
function v6Operations(d) {
  return `<section class="v6-operations" aria-label="Operations center"><div class="v6-operations-title"><div><h3>Operations Center</h3><span>Team shortcuts · live workspace data</span></div><span class="v6-status-light" title="Actions are connected to your workspace">↗</span></div>
    <p class="v6-operation-sub">Quick Actions</p><div class="v6-action-grid"><button data-workflow="priority" class="v6-action"><span>♙</span><strong>Priority clients</strong><small>Review important leads</small></button><button data-workflow="overdue" class="v6-action"><span>△</span><strong>At-risk replies</strong><small>${fmtNum(d.overdue)} overdue inquiries</small></button><button data-workflow="pipeline" class="v6-action"><span>↗</span><strong>Growth opportunities</strong><small>Explore pipeline</small></button><button data-workflow="followups" class="v6-action"><span>◷</span><strong>Follow-up tasks</strong><small>Review upcoming work</small></button></div><div class="v6-operations-footer"><span class="v6-status-dot"></span>Workspace shortcuts</div></section>`;
}
function dashboardView() {
  const d = data.dashboard || {};
  const leads = Number(d.leads || 0);
  const open = Object.entries(d.by_stage || {}).filter(([stage]) => !['won','lost','archived'].includes(stage)).reduce((sum, [, count]) => sum + count, 0);
  const won = Number(d.won || 0);
  return `<div class="v6-page-top"><div><h1>Dashboard Overview</h1><p>Welcome back. Here’s what’s happening with your clients today.</p></div><div class="v6-title-actions"><span class="v6-live-label">● Live workspace</span><button class="btn btn-ghost btn-sm" data-action="refresh">↻ Refresh</button><button class="btn btn-primary btn-sm" data-action="new-lead">+ New lead</button></div></div>${demoNote()}
  <div class="v6-dashboard">
    <div class="v6-dashboard-first"><section class="panel v6-chart-panel"><div class="v6-panel-heading"><div><h2>Client pipeline activity</h2><p>Number of leads in each sales stage</p></div><button type="button" class="v6-text-link" data-view="pipeline">View pipeline ↗</button></div>${v6ActivityChart(d)}</section>
      <section class="panel v6-distribution"><div class="v6-panel-heading"><div><h2>Client distribution</h2><p>By acquisition channel</p></div></div>${v6SourceRing(d)}</section></div>
    <div class="v6-dashboard-second"><div class="v6-dash-left"><div class="v6-metric-grid">
      ${v6Metric('Total clients', fmtNum(leads), 'Captured leads', '♧', leads ? 100 : 0)}
      ${v6Metric('Open projects', fmtNum(open), 'Active opportunities', '↗', leads ? 100*open/leads : 0)}
      ${v6Metric('Conversion rate', (d.conversion_rate ?? 0)+'%', `${won} deals won`, '◷', d.conversion_rate || 0)}
    </div><section class="panel v6-recent"><div class="v6-panel-heading"><div><h2>Clients</h2><p>Recently added contacts</p></div><button type="button" class="v6-text-link" data-view="leads">All clients ↗</button></div>${v6Clients(d.recent || [])}</section></div>${v6Operations(d)}</div>
  </div>`;
}

/* A manager-triggered assignment operation; never pretend automatic background distribution. */
const v6PreviousLeadsView = leadsView;
leadsView = function () {
  const original = v6PreviousLeadsView();
  if (!me || !['manager', 'admin', 'owner'].includes(me.role)) return original;
  const unassigned = (data.leads || []).filter(l => !l.assigned_user_id && !['won','lost','archived'].includes(l.status)).length;
  return original.replace('<section class="panel crm-table-panel">', `<section class="v6-assignment-tools"><div><strong>Team distribution</strong><span>${unassigned} open leads without an owner</span></div><div class="v6-assignment-controls"><label for="v6-assignment-mode" class="v6-visually-hidden">Assignment strategy</label><select id="v6-assignment-mode"><option value="least_open">Least workload</option><option value="round_robin">Round robin</option></select><button class="btn btn-primary btn-sm" type="button" data-v6-assign="1" ${unassigned ? '' : 'disabled'}>Assign unassigned leads</button></div></section><section class="panel crm-table-panel">`);
};
document.addEventListener('click', async e => {
  const action = e.target.closest('[data-v6-assign]');
  if (!action || action.disabled) return;
  const mode = document.getElementById('v6-assignment-mode')?.value || 'least_open';
  action.disabled = true;
  try {
    // Preview is read-only; the server recomputes under an organization lock
    // when the manager confirms, so it cannot promise stale assignments.
    const preview = await api('/leads/assignment-preview?mode=' + encodeURIComponent(mode));
    if (!preview.pending) {
      toast('There are no unassigned open leads');
      return;
    }
    const names = new Map((data.team || []).map(member => [member.id, member.name]));
    const projected = preview.projected_workload.map(item =>
      `${names.get(item.user_id) || 'Team member'}: ${item.open_leads} open leads`
    ).join('\n');
    const question = `Assign up to ${preview.pending} open leads using ${mode === 'round_robin' ? 'round robin' : 'least workload'}?\n\n` +
      `Projected team workload after this batch:\n${projected}\n\n` +
      'The final assignments are recalculated at confirmation time.';
    if (!confirm(question)) return;
    const result = await mutate('/leads/auto-assign', 'POST', {mode});
    toast(`${result.assigned} leads distributed among ${result.team_size} teammates`);
    await refresh();
  } catch (err) { toast(err.message, true); }
  finally { if (action.isConnected) action.disabled = false; }
});
