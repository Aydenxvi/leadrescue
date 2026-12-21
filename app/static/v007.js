'use strict';
/* LeadRescue 007 — real team workload and notification operations. */
let lr7NotificationUnreadOnly = false;
loaders.teamWorkload = '/team/workload';
loaders.notificationsUnread = '/notifications?unread_only=true';
const lr7PreviousRefresh = refresh;
refresh = async function() {
  // Keep the bell accurate on every screen; fetch workload only when used.
  try {
    const pending = ['notificationsUnread'];
    if (view === 'team') pending.push('teamWorkload');
    await Promise.all(pending.map(loadDataset));
  } catch (err) {
    // Existing views must still open if a supplemental request is unavailable.
    console.warn('Supplemental data unavailable', err);
  }
  await lr7PreviousRefresh();
};
const lr7PreviousNav = nav;
nav = function() {
  lr7PreviousNav();
  const dot = document.getElementById('notify-dot');
  if (dot && Array.isArray(data.notificationsUnread)) {
    dot.style.display = data.notificationsUnread.length ? 'block' : 'none';
    const bell = document.querySelector('.notif-button');
    if (bell) bell.title = `${data.notificationsUnread.length} unread notifications`;
  }
};

function teamView() {
  const team = data.team || [];
  const summary = data.teamWorkload || {};
  const rows = summary.team || team.map(u => ({...u,open_leads:0,awaiting_reply:0,overdue_replies:0,pending_followups:0,overdue_followups:0,avg_first_response_minutes:null}));
  const maxWork = Math.max(1,...rows.map(x => x.open_leads || 0));
  const total = rows.reduce((n,x) => n+(x.open_leads||0),0);
  const unassigned = summary.unassigned_open_leads ?? 0;
  const overdue = rows.reduce((n,x) => n+(x.overdue_replies||0),0);
  const canManage = ['manager','admin','owner'].includes(me.role);
  return header('Team workspace','Understand workloads, control availability and keep every inquiry owned.',
    ['owner','admin'].includes(me.role)?'<button class="btn btn-primary btn-sm" data-action="invite">+ Invite teammate</button>':'', 'TEAM MANAGEMENT')+demoNote()+`
    <section class="lr7-metrics" aria-label="Team workload overview">
      <div class="lr7-stat"><span>Team members</span><strong>${fmtNum(team.length)}</strong><small>Members of this organization</small></div>
      <div class="lr7-stat"><span>Assigned open leads</span><strong>${fmtNum(total)}</strong><small>Across current team</small></div>
      <div class="lr7-stat"><span>Needs an owner</span><strong>${fmtNum(unassigned)}</strong><small>Unassigned open opportunities</small></div>
      <div class="lr7-stat"><span>Overdue replies</span><strong>${fmtNum(overdue)}</strong><small>With a known responsible owner</small></div>
    </section>
    <section class="panel lr7-team-panel"><div class="v6-panel-heading"><div><h2>Team capacity</h2><p>Live counts from open leads, conversation status and pending tasks</p></div><span class="lr7-caption">Target: ${fmtNum(summary.response_target_minutes ?? me.organization.response_target_minutes ?? 15)} min</span></div>
      <div class="lr7-team-list">${rows.length?rows.map(u=>{
        const mine = u.id === me.user.id;
        const mayToggle = u.role !== 'viewer' && (canManage || mine);
        const roleEditor = me.role === 'owner' && !mine && u.role !== 'owner'
          ? `<label class="lr7-role-label">Role <select data-role-user="${esc(u.id)}" aria-label="Role for ${esc(u.name)}">${[['viewer','Viewer'],['agent','Agent'],['manager','Manager'],['admin','Admin']].map(([r,label])=>`<option value="${r}" ${u.role===r?'selected':''}>${label}</option>`).join('')}</select></label>`
          : `<span class="lr7-role-pill">${esc(caps(u.role))}</span>`;
        return `<article class="lr7-team-member"><div class="lr7-member-heading"><span class="lr7-initials">${esc(initials(u.name))}</span><div class="lr7-member-title"><strong>${esc(u.name)}${mine?' · You':''}</strong><small>${esc(caps(u.role))}</small></div>${roleEditor}<label class="lr7-avail-switch" title="Available for new lead assignment"><input type="checkbox" data-lr7-availability="${esc(u.id)}" ${u.assignment_enabled?'checked':''} ${mayToggle?'':'disabled'}><span>Auto-assign enabled</span></label></div>
        <div class="lr7-loadline"><span>Open leads</span><div class="lr7-loadtrack"><i style="width:${Math.round(100*(u.open_leads||0)/maxWork)}%"></i></div><strong>${fmtNum(u.open_leads||0)}</strong></div>
        <div class="lr7-member-numbers"><div><b>${fmtNum(u.awaiting_reply||0)}</b><span>Awaiting reply</span></div><div class="${u.overdue_replies?'lr7-alert':''}"><b>${fmtNum(u.overdue_replies||0)}</b><span>Overdue replies</span></div><div><b>${fmtNum(u.pending_followups||0)}</b><span>Pending tasks</span></div><div><b>${fmtNum(u.overdue_followups||0)}</b><span>Overdue tasks</span></div><div><b>${u.avg_first_response_minutes===null||u.avg_first_response_minutes===undefined?'—':esc(u.avg_first_response_minutes+' min')}</b><span>Avg. first response*</span></div></div>
      </article>`;}).join(''):empty('No teammates','Invite someone to start distributing work.')}</div>
      <p class="lr7-footnote">*Historical first-response timing grouped by the conversation's current assignee; it is not a per-agent performance guarantee. Pausing assignments does not remove previously owned work.</p>
    </section>`;
}

function notificationsView() {
  const all = data.notifications || [];
  const unread = all.filter(n=>!n.read).length;
  const rows = lr7NotificationUnreadOnly?all.filter(n=>!n.read):all;
  return header('Notifications','Stay informed without losing track of overdue conversations.',
    `<button class="btn btn-ghost btn-sm" data-lr7-readall="1" ${unread?'':'disabled'}>Mark all as read</button>`, 'NOTIFICATION CENTER')+demoNote()+`
    <section class="panel lr7-notifications"><div class="lr7-notification-head"><div><h3>Inbox alerts</h3><p>${unread} unread · ${all.length} recent notifications</p></div><div class="lr7-switch-tabs"><button type="button" data-lr7-notification-filter="all" class="${!lr7NotificationUnreadOnly?'active':''}" aria-pressed="${!lr7NotificationUnreadOnly}">All</button><button type="button" data-lr7-notification-filter="unread" class="${lr7NotificationUnreadOnly?'active':''}" aria-pressed="${lr7NotificationUnreadOnly}">Unread ${unread}</button></div></div>
    <div class="lr7-notification-list">${rows.map(n=>`<article class="lr7-notification-item ${n.read?'':'is-unread'}"><span class="lr7-notify-icon">${n.read?'✓':'!'}</span><div><strong>${esc(n.title)}</strong><p>${esc(n.body)}</p><small>${fmtTime(n.at)}</small></div>${n.read?'<span class="lr7-read-state">Read</span>':`<button class="btn btn-ghost btn-sm" data-read-notif="${esc(n.id)}">Mark read</button>`}</article>`).join('')||empty('All caught up','There are no notifications matching this filter.')}</div></section>`;
}

// Prevent rapid duplicate mutation requests, preserve UI state on failure.
document.addEventListener('change', async event => {
  const checkbox = event.target.closest('[data-lr7-availability]');
  if (!checkbox) return;
  const userId = checkbox.dataset.lr7Availability;
  const enabled = checkbox.checked;
  checkbox.disabled = true;
  try {
    await mutate('/team/'+encodeURIComponent(userId)+'/availability', 'PATCH', {assignment_enabled:enabled});
    toast(enabled?'Teammate available for new assignments':'New assignments paused');
    await refresh();
  } catch (err) {
    checkbox.checked = !enabled;
    checkbox.disabled = false;
    toast(err.message, true);
  }
});
document.addEventListener('click', async event => {
  const filter = event.target.closest('[data-lr7-notification-filter]');
  if (filter) { lr7NotificationUnreadOnly = filter.dataset.lr7NotificationFilter === 'unread'; render(); return; }
  const all = event.target.closest('[data-lr7-readall]');
  if (!all || all.disabled) return;
  all.disabled = true;
  try { const result = await mutate('/notifications/read-all'); toast(`${result.updated} notifications marked as read`); await refresh(); }
  catch(err) { all.disabled = false; toast(err.message, true); }
});
document.addEventListener('keydown', event=> {
  if (event.key === 'Escape' && document.querySelector('.sidebar.open')) {
    document.querySelector('.sidebar')?.classList.remove('open');
    document.getElementById('scrim')?.classList.remove('open');
  }
  if ((event.key==='Enter' || event.key===' ') && event.target.id==='org-switch') {
    event.preventDefault();event.target.click();
  }
});
