'use strict';
/* LeadRescue 008 — business-hour SLA settings, attribution and audit trail. */
const lr8Days = [['Mon','Monday'],['Tue','Tuesday'],['Wed','Wednesday'],['Thu','Thursday'],['Fri','Friday'],['Sat','Saturday'],['Sun','Sunday']];
let lr8HistoryFilter = 'all';
let lr8HistorySearch = '';

function settingsView() {
  const o = me.organization;
  const manage = ['admin','owner'].includes(me.role);
  const selectedDays = (o.working_days || '0,1,2,3,4').split(',');
  return header('Workspace settings', 'Control response deadlines without penalizing the team outside office hours.', '', 'BUSINESS SETTINGS') + demoNote() + `
  <section class="lr8-settings-grid">
    <div class="panel lr8-main-setting">
      <div class="lr8-panel-head"><div><h3>Response-time policy</h3><p>Affects the Inbox, dashboard and scheduled overdue notifications.</p></div><span class="lr8-label">${o.working_hours_enabled ? 'Business hours' : '24/7'}</span></div>
      <form id="lr8-settings-form" class="lr8-settings-form">
        <label>Organization name<input name="name" value="${esc(o.name)}" required maxlength="180" ${manage?'':'disabled'}></label>
        <label>Organization timezone <span class="lr8-helper">IANA name, e.g. Europe/Istanbul</span><input name="timezone" value="${esc(o.timezone)}" required ${manage?'':'disabled'}></label>
        <label>Response target (minutes)<input type="number" min="1" max="1440" step="1" name="response_target_minutes" value="${o.response_target_minutes}" required ${manage?'':'disabled'}></label>
        <label class="lr8-check"><input type="checkbox" name="working_hours_enabled" ${o.working_hours_enabled?'checked':''} ${manage?'':'disabled'}><span><strong>Count only business hours</strong><small>Messages outside office hours begin their SLA at the next opening.</small></span></label>
        <fieldset class="lr8-schedule" id="lr8-schedule">
          <legend>Business schedule</legend>
          <div class="lr8-day-grid">${lr8Days.map(([day,label],index)=>`<label class="lr8-day"><input type="checkbox" name="working_days" value="${index}" ${selectedDays.includes(String(index))?'checked':''} ${manage?'':'disabled'}><span>${day}</span></label>`).join('')}</div>
          <div class="lr8-time-row"><label>Opening<input type="time" name="workday_start" value="${esc(o.workday_start||'09:00')}" ${manage?'':'disabled'}></label><label>Closing<input type="time" name="workday_end" value="${esc(o.workday_end||'18:00')}" ${manage?'':'disabled'}></label></div>
          <p>Hours are interpreted in the selected timezone, including daylight-saving transitions. Overnight shifts and holiday calendars are not yet supported.</p>
        </fieldset>
        ${manage?'<button type="submit" class="btn btn-primary lr8-save">Save response policy ↗</button>':'<p class="lr8-helper">Only an administrator or owner can change these settings.</p>'}
      </form>
    </div>
    <aside class="panel lr8-policy-guide"><h3>How deadlines work</h3>
      <div class="lr8-policy-step"><b>01</b><span><strong>New message arrives</strong><small>The system records its actual UTC arrival time.</small></span></div>
      <div class="lr8-policy-step"><b>02</b><span><strong>Only scheduled minutes count</strong><small>Evenings and unselected days do not consume the response target when business hours are enabled.</small></span></div>
      <div class="lr8-policy-step"><b>03</b><span><strong>Overdue alert</strong><small>The background worker checks the same deadline used by Inbox. Historic SLA percentages are calculated using current policy.</small></span></div>
      <p class="lr8-policy-warning">Existing notifications are not retrospectively recalled when settings change. Always verify the business timezone before enabling this mode.</p>
    </aside>
  </section>`;
}

function activityView() {
  const events = Array.isArray(data.activity) ? data.activity : [];
  const categories = [['all','All activity'],['leads','Leads'],['assignments','Assignments'],['messages','Messages'],['team','Team'],['followups','Follow-ups'],['settings','Settings']];
  const category = (event) => {
    if (event.startsWith('lead_auto_assigned') || event.startsWith('assignment_')) return 'assignments';
    if (event.startsWith('lead_')) return 'leads';
    if (event.startsWith('message_')) return 'messages';
    if (event.startsWith('team_')) return 'team';
    if (event.startsWith('followup_')) return 'followups';
    if (event.startsWith('settings_')) return 'settings';
    return 'other';
  };
  const term = lr8HistorySearch.trim().toLowerCase();
  const matches = events.filter(a=>(lr8HistoryFilter==='all' || category(a.event)===lr8HistoryFilter) &&
    (!term || [a.event,a.detail,a.actor_name,a.lead_name].some(value=>String(value||'').toLowerCase().includes(term))));
  return header('Activity history', 'A chronological record of who changed what, and when.', '', 'AUDIT TRAIL') + demoNote() + `
  <section class="panel lr8-audit"><div class="lr8-panel-head"><div><h3>Workspace activity</h3><p><span id="lr8-audit-count">${matches.length}</span> matching events from the latest ${events.length} records</p></div><span class="lr8-label">Stored records</span></div>
    <div class="lr8-audit-tools"><label class="lr8-audit-search">⌕ <input id="lr8-activity-search" placeholder="Search names, notes, actions…" value="${esc(lr8HistorySearch)}" aria-label="Search activity"></label>
    <select id="lr8-activity-category" aria-label="Activity category">${categories.map(([key,title])=>`<option value="${key}" ${lr8HistoryFilter===key?'selected':''}>${title}</option>`).join('')}</select></div>
    <div class="lr8-audit-list" id="lr8-audit-list">${matches.map(a=>`<article class="lr8-audit-row"><div class="lr8-event-icon" aria-hidden="true">${category(a.event)==='assignments'?'↗':category(a.event)==='messages'?'✉':category(a.event)==='settings'?'⚙':'◈'}</div><div class="lr8-event-body"><div class="lr8-event-title"><strong>${esc(caps(a.event))}</strong><span>${esc(fmtTime(a.at))}</span></div><p>${esc(a.detail||'Change recorded')}</p><div class="lr8-event-meta"><span>By ${esc(a.actor_name||'System')}</span>${a.lead_name?`<span>· ${esc(a.lead_name)}</span>`:''}</div></div></article>`).join('')||empty('No matching activity','Try a different search or filter.')}</div><p id="lr8-audit-empty" hidden>No matching activity. Try a different search or filter.</p>
    <p class="lr8-audit-note">Showing the most recent 100 events. Additional records can be queried through the authenticated <code>/api/activity</code> endpoint with pagination.</p>
  </section>`;
}

// The legacy renderer uses a 'settings-form' listener. Our new form has a separate
// ID, avoiding double submissions and preserving the existing navigation state.
document.addEventListener('submit', async e => {
  const form = e.target.closest('#lr8-settings-form');
  if (!form) return;
  e.preventDefault();
  if (!['admin','owner'].includes(me.role)) return;
  const values = new FormData(form);
  const checkedDays = [...form.querySelectorAll('[name="working_days"]:checked')].map(x=>x.value);
  if (!checkedDays.length) { toast('Select at least one working day',true); return; }
  const submit = form.querySelector('[type="submit"]');
  submit.disabled = true;
  const payload = {
    name: String(values.get('name')||'').trim(), timezone: String(values.get('timezone')||'').trim(),
    response_target_minutes: Number(values.get('response_target_minutes')),
    working_hours_enabled: form.querySelector('[name="working_hours_enabled"]').checked,
    working_days: checkedDays.join(','),
    workday_start: String(values.get('workday_start')),workday_end: String(values.get('workday_end')),
  };
  try {
    await mutate('/settings','PATCH',payload);
    me = await api('/me');
    toast('SLA settings saved. Deadlines recalculated.');
    await refresh();
  } catch (error) { toast(error.message,true); submit.disabled=false; }
});
document.addEventListener('input',e=>{
  if (e.target.id==='lr8-activity-search') {
    lr8HistorySearch=e.target.value;
    // Preserve focus and cursor position across a list refresh.
    const parent = document.getElementById('lr8-audit-list');
    if (parent) {
      const term=lr8HistorySearch.trim().toLowerCase();
      let visible = 0;
      parent.querySelectorAll('.lr8-audit-row').forEach(row=>{
        row.hidden=!!term && !row.textContent.toLowerCase().includes(term);
        if (!row.hidden) visible++;
      });
      const counter=document.getElementById('lr8-audit-count');if(counter)counter.textContent=String(visible);
      const nothing=document.getElementById('lr8-audit-empty');if(nothing)nothing.hidden=visible>0;
    }
  }
});
document.addEventListener('change',e=>{
  if (e.target.id==='lr8-activity-category') { lr8HistoryFilter=e.target.value;render(); }
});


// Add an actual SLA deadline, sourced from server records, to inbox items.
const lr8PreviousInboxRows = renderInboxItems;
renderInboxItems = function(conversations) {
  const html = lr8PreviousInboxRows(conversations);
  // Avoid changing v005 item markup or its delegated click handling.
  // The 'overdue' badge remains based on the same server-side deadline.
  const host = document.createElement('div');
  host.innerHTML = html;
  host.querySelectorAll('[data-conv]').forEach(row => {
    const record = conversations.find(c => c.id === row.dataset.conv);
    if (record?.deadline_at && record.state === 'waiting_employee') {
      const meta = document.createElement('span');
      meta.className = 'lr8-sla-label';
      meta.textContent = (record.overdue ? 'Missed: ' : 'SLA due: ') + fmtTime(record.deadline_at);
      meta.title = 'Time is shown in your device’s timezone';
      row.querySelector('.inbox-card-body')?.append(meta);
    }
  });
  return host.innerHTML;
};
