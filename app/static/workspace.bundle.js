'use strict';

/* LeadRescue source layer: app.js */
'use strict';
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
let me=null,view='dashboard',data={},activeConv=null,inboxFilter='all',searchQuery='',leadFilter='',demoBanner=true;
const sections=[['dashboard','Overview','grid'],['inbox','Unified Inbox','inbox'],['leads','Leads','users'],['pipeline','Sales Pipeline','columns'],['followups','Follow-Ups','clock'],['team','Team','team'],['automations','Automations','zap'],['replies','Saved Replies','list'],['analytics','Analytics','chart'],['activity','Activity History','list']];
const bottom=[['integrations','Integrations','plug'],['settings','Settings','settings']];
const paths={grid:'<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',inbox:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 14h5l2 3h4l2-3h5"/>',users:'<circle cx="12" cy="8" r="4"/><path d="M4 21v-2a8 8 0 0 1 16 0v2"/>',columns:'<rect x="3" y="4" width="7" height="16" rx="1"/><rect x="14" y="4" width="7" height="11" rx="1"/>',clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l4 2"/>',team:'<circle cx="8" cy="8" r="3"/><path d="M2 20v-2a6 6 0 0 1 12 0v2M17 5a3 3 0 0 1 0 6m1 3a5 5 0 0 1 4 5"/>',zap:'<path d="M13 2L4 14h7l-1 8 10-12h-7z"/>',chart:'<path d="M4 20V11M10 20V5M16 20v-9M22 20V3"/>',list:'<path d="M8 6h13M8 12h13M8 18h13"/><path d="M3 6h.1M3 12h.1M3 18h.1"/>',plug:'<path d="M8 3v6m8-6v6M7 9h10v3a5 5 0 0 1-10 0V9zM12 17v4"/>',settings:'<circle cx="12" cy="12" r="3"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3M4.9 4.9 7 7m10 10 2.1 2.1m0-14.2L17 7M7 17l-2.1 2.1"/>',bell:'<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/>',moon:'<path d="M20 15A8 8 0 0 1 9 4 8 8 0 1 0 20 15Z"/>',sun:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M4.9 4.9l1.5 1.5m11.2 11.2 1.5 1.5m0-14.2-1.5 1.5M6.4 17.6l-1.5 1.5"/>'};
const icon=name=>`<svg viewBox="0 0 24 24" aria-hidden="true">${paths[name]||paths.grid}</svg>`;
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const caps=x=>String(x||'').replace(/_/g,' ').replace(/\b\w/g,l=>l.toUpperCase());
const fmtNum=n=>new Intl.NumberFormat('en-US').format(Number(n)||0);
const money=n=>new Intl.NumberFormat('en-US',{maximumFractionDigits:0,style:'currency',currency:'USD'}).format(Number(n)||0);
const fmtDate=v=>v?new Date(v).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'}):'—';
const fmtTime=v=>v?new Date(v).toLocaleString('en-US',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}):'—';
function initials(n){return String(n||'?').split(/\s+/).slice(0,2).map(x=>x[0]||'').join('').toUpperCase()}
function pill(x){return `<span class="pill ${esc(x)}">${esc(caps(x))}</span>`}
function person(n,small=''){return `<div class="person-cell"><span class="person-icon">${esc(initials(n))}</span><div class="primary-cell">${esc(n)}${small?`<small>${esc(small)}</small>`:''}</div></div>`}
function toast(message,error=false){$('#toast-root').innerHTML=`<div class="toast ${error?'error':''}">${esc(message)}</div>`;setTimeout(()=>$('#toast-root').innerHTML='',3500)}
async function api(path,opts={}){let r=await fetch('/api'+path,{...opts,credentials:'same-origin',headers:{'Content-Type':'application/json',...(opts.method&&opts.method!=='GET'?{'X-CSRF-Token':me?.csrf||''}:{}),...opts.headers}});let d;try{d=await r.json()}catch{d=null}if(!r.ok){if(r.status===401){location.href='/';throw Error('Session expired')}throw Error(typeof d?.detail==='string'?d.detail:`Request failed (${r.status})`)}return d}
async function mutate(path,method='POST',body={}){return api(path,{method,body:JSON.stringify(body)})}
const header=(title,description,button='',overline='WORKSPACE')=>`<div class="page-header"><div><div class="overline">${overline}</div><h1>${title}</h1><p>${description}</p></div><div class="page-actions">${button}</div></div>`;
const empty=(title='Nothing here yet',sub='New records will appear here.')=>`<div class="empty-state"><div class="empty-icon">⌑</div><h3>${title}</h3>${sub}</div>`;
const demoNote=()=>me.organization.demo&&demoBanner?`<div class="demo-banner"><span><strong>Private demo workspace</strong> · Fictional contacts and simulated replies. Your changes are saved only within this demo.</span><button data-action="hide-demo">Dismiss ×</button></div>`:'';
function nav(){function make(s){return s.map(([key,label,name])=>`<button class="nav-item ${view===key?'active':''}" data-view="${key}">${icon(name)}<span>${label}</span>${key==='inbox'&&data.dashboard?.unanswered?`<span class="nav-count">${data.dashboard.unanswered}</span>`:''}</button>`).join('')};$('#side-nav').innerHTML=make(sections);$('#bottom-nav').innerHTML=make(bottom);$('#crumb-page').textContent=sections.concat(bottom).find(s=>s[0]===view)?.[1]||'Workspace';$('#org-name').textContent=me.organization.name;$('#org-plan').textContent=me.organization.demo?'Private demo':'Business workspace';$('#user-name').textContent=me.user.name;$('#user-role').textContent=me.role;$('#user-avatar').textContent=initials(me.user.name);$('#avatar-top').textContent=initials(me.user.name);$('#theme-btn').innerHTML=icon(document.body.classList.contains('dark')?'sun':'moon');$('#bell-slot').innerHTML=icon('bell')}
function showModal(title,fields,onSubmit){$('#modal-root').innerHTML=`<div class="modal-backdrop" id="modal-backdrop"><div class="modal-box" role="dialog" aria-modal="true" aria-labelledby="modal-title"><div class="modal-head"><h2 id="modal-title">${esc(title)}</h2><button class="icon-button" data-action="close-modal" aria-label="Close">×</button></div><form id="modal-form" class="modal-form">${fields}<div class="modal-actions"><button class="btn btn-ghost" type="button" data-action="close-modal">Cancel</button><button class="btn btn-primary" type="submit">Save changes ↗</button></div></form></div></div>`;$('#modal-backdrop').addEventListener('click',e=>{if(e.target.id==='modal-backdrop')closeModal()});$('#modal-form').addEventListener('submit',async e=>{e.preventDefault();let b=e.target.querySelector('[type=submit]');b.disabled=true;let d=Object.fromEntries(new FormData(e.target));try{let result=await onSubmit(d);if(result===false)return;closeModal();toast(result?.message||'Changes saved');await refresh()}catch(err){toast(err.message,true)}finally{b.disabled=false}});setTimeout(()=>$('#modal-form input, #modal-form textarea')?.focus(),0)}
function closeModal(){$('#modal-root').innerHTML=''}
function fInput(n,label,type='text',value='',extra='',full=false){return `<label class="${full?'full':''}">${esc(label)}<input name="${esc(n)}" type="${type}" value="${esc(value)}" ${extra}></label>`}
function fSelect(n,label,opts,value='',full=false){return `<label class="${full?'full':''}">${esc(label)}<select name="${esc(n)}">${opts.map(([k,v])=>`<option value="${esc(k)}" ${k===value?'selected':''}>${esc(v)}</option>`).join('')}</select></label>`}
function fText(n,label,value='',full=false){return `<label class="${full?'full':''}">${esc(label)}<textarea name="${esc(n)}" rows="3">${esc(value)}</textarea></label>`}
function teamOpts(includeUnassigned=true){return (includeUnassigned?[['','Unassigned']]:[]).concat((data.team||[]).map(u=>[u.id,u.name]))}
const stageOpts=()=>['new','contacted','qualified','proposal','negotiation','won','lost','archived'].map(s=>[s,caps(s)]);
function newLeadModal(){showModal('Add a new lead',fInput('name','Full name','text','','required maxlength="160"')+fInput('email','Email','email')+fInput('phone','Phone')+fInput('company','Company')+fInput('interest','Service interest','text','','',true)+fSelect('priority','Priority',[['normal','Normal'],['high','High'],['low','Low']])+fInput('value','Opportunity value ($)','number','0','min="0" step="0.01"')+fText('description','Notes','',true),async d=>mutate('/leads','POST',{...d,value:Number(d.value)}))}
function editLeadModal(id){let l=data.leads.find(x=>x.id===id);if(!l)return;showModal('Edit lead · '+l.name,fInput('name','Full name','text',l.name,'required')+fInput('email','Email','email',l.email||'')+fInput('company','Company','text',l.company||'')+fInput('interest','Service interest','text',l.interest||'')+fSelect('status','Stage',stageOpts(),l.status)+fSelect('priority','Priority',[['normal','Normal'],['high','High'],['low','Low']],l.priority)+fSelect('assigned_user_id','Assignee',teamOpts(),l.assigned_user_id||'')+fInput('value','Value ($)','number',l.value,'min="0"')+fText('description','Description',l.description||'',true),async d=>mutate('/leads/'+id,'PATCH',{...d,email:d.email||null,assigned_user_id:d.assigned_user_id||null,value:Number(d.value)}))}
function newFollowModal(prefill=''){if(!data.leads?.length){toast('Add a lead first',true);return}let opts=data.leads.map(l=>[l.id,l.name]);showModal('Schedule a follow-up',fSelect('lead_id','Related lead',opts,prefill||opts[0][0],true)+fInput('due_at','Due date and time','datetime-local',localInput(new Date(Date.now()+864e5)),'required')+fSelect('priority','Priority',[['normal','Normal'],['high','High'],['low','Low']])+fSelect('assigned_user_id','Assignee',teamOpts(false),me.user.id)+fText('note','What needs to happen?','',true),async d=>mutate('/followups','POST',{...d,due_at:new Date(d.due_at).toISOString()}))}
function editFollowModal(id){const f=(data.followups||[]).find(x=>x.id===id);if(!f)return;showModal('Reschedule follow-up',fInput('due_at','Due date and time','datetime-local',localInput(new Date(f.due_at)),'required',true)+fSelect('priority','Priority',[['normal','Normal'],['high','High'],['low','Low']],f.priority)+fSelect('assigned_user_id','Assignee',teamOpts(),f.assigned_user_id||'')+fText('note','Instructions',f.note,true),async d=>mutate('/followups/'+id,'PATCH',{...d,due_at:new Date(d.due_at).toISOString(),assigned_user_id:d.assigned_user_id||null}))}
function localInput(date){let n=new Date(date.getTime()-date.getTimezoneOffset()*60000);return n.toISOString().slice(0,16)}
function metric(title,value,description,emoji='↗',warning=false){return `<div class="metric-card"><div class="metric-top"><span>${title}</span><span class="metric-icon">${emoji}</span></div><b>${esc(value)}</b><small class="${warning?'warn':''}">${description}</small></div>`}
function stageBar(d){const values=Object.entries(d.by_stage||{}).filter(([s])=>s!=='archived');let max=Math.max(...values.map(v=>v[1]),1);return `<div class="stage-bars">${values.map(([stage,v])=>`<div class="stage-item"><div class="bar" style="height:${Math.max(3,v/max*165)}px"><span class="bar-tip">${v||''}</span></div><small title="${esc(stage)}">${caps(stage)}</small></div>`).join('')}</div>`}
function sources(d){let entries=Object.entries(d.by_source||{}),max=Math.max(...entries.map(x=>x[1]),1);return `<div class="dashboard-sources">${entries.length?entries.map(([s,v],i)=>`<div class="source-row"><span>${esc(s)}</span><div class="bar-track"><div class="bar-fill ${i===1?'alt':i===2?'ter':''}" style="width:${v/max*100}%"></div></div><strong>${v}</strong></div>`).join(''):empty('No sources yet','Captured lead channels will appear here.')}</div>`}
function leadTable(list){if(!list.length)return empty('No leads found','Add a lead or change your filters.');return `<div class="table-wrap"><table class="data-table"><thead><tr><th>Lead</th><th>Source</th><th>Status</th><th>Priority</th><th>Value</th><th>Created</th><th></th></tr></thead><tbody>${list.map(l=>`<tr><td>${person(l.name,l.email||l.interest||'—')}</td><td>${esc(caps(l.source))}</td><td>${pill(l.status)}</td><td>${pill(l.priority)}</td><td class="primary-cell">${money(l.value)}</td><td>${fmtDate(l.created_at)}</td><td><button class="btn btn-ghost btn-sm" data-edit-lead="${l.id}">Edit</button></td></tr>`).join('')}</tbody></table></div>`}
function dashboardView(){let d=data.dashboard;return header('Good to see you, '+esc(me.user.name.split(' ')[0])+'.','Here’s what’s happening across your leads and conversations.',`<button class="btn btn-ghost btn-sm" data-action="refresh">↻ Refresh</button><button class="btn btn-primary btn-sm" data-action="new-lead">+ New lead</button>`,'YOUR DAILY OVERVIEW')+demoNote()+`<div class="metrics-grid">${metric('Total leads',fmtNum(d.leads),'Across all sources','◇')}${metric('Waiting for response',fmtNum(d.unanswered),`${d.overdue} past response target`,'◷',d.overdue>0)}${metric('Conversion rate',d.conversion_rate+'%','Won deals / all leads','↗')}${metric('Active pipeline',money(d.pipeline_value),'Open opportunity value','↗')}</div><div class="dashboard-grid"><div class="panel"><div class="panel-head"><div><h3>Pipeline at a glance</h3><small>Current distribution of leads</small></div><button data-view="pipeline" class="link">View pipeline →</button></div>${stageBar(d)}</div><div class="panel"><div class="panel-head"><div><h3>Lead sources</h3><small>Where your inquiries come from</small></div></div>${sources(d)}</div></div><div class="panel"><div class="panel-head"><div><h3>Recent leads</h3><small>Latest additions to your workspace</small></div><button data-view="leads" class="link">View all →</button></div>${leadTable(d.recent)}</div>`}
function leadsView(){let arr=(data.leads||[]).filter(l=>(!leadFilter||l.status===leadFilter)&&(!searchQuery||[l.name,l.email,l.company,l.interest].some(s=>String(s||'').toLowerCase().includes(searchQuery.toLowerCase()))));return header('All your leads.','Organize contacts, assign owners, and move every opportunity forward.',`<a href="/api/export/leads" class="btn btn-ghost btn-sm">↓ Export CSV</a><button class="btn btn-ghost btn-sm" data-action="import-csv">↑ Import CSV</button><button class="btn btn-primary btn-sm" data-action="new-lead">+ Add lead</button>`,'LEAD MANAGEMENT')+demoNote()+`<div class="panel"><div class="filter-row"><div class="searchbox"><span>⌕</span><input id="lead-search" placeholder="Search leads, emails, companies…" value="${esc(searchQuery)}"></div><div class="inline-filters"><select id="lead-filter"><option value="">All stages</option>${stageOpts().map(([a,b])=>`<option value="${a}" ${leadFilter===a?'selected':''}>${b}</option>`).join('')}</select><button class="btn btn-ghost btn-sm" data-action="clear-lead-filter">Clear</button></div></div><div id="lead-results">${leadTable(arr)}</div></div>`}
function pipelineView(){let leads=data.leads||[];let stages=stageOpts().filter(x=>x[0]!=='archived');return header('Sales pipeline.','Drag cards or use each card’s stage selector. Changes are saved to the database.',`<button class="btn btn-primary btn-sm" data-action="new-lead">+ Add opportunity</button>`,'CONVERSION WORKFLOW')+demoNote()+`<div class="kanban">${stages.map(([key,label])=>{let cards=leads.filter(l=>l.status===key);return `<div class="kanban-col" data-stage="${key}"><div class="kanban-head">${esc(label)}<span>${cards.length}</span></div>${cards.map(l=>`<article class="kanban-card" draggable="true" data-drag-id="${l.id}"><strong>${esc(l.name)}</strong><small>${esc(l.interest||l.company||caps(l.source))}</small><footer><strong>${money(l.value)}</strong>${pill(l.priority)}</footer><label class="kanban-move">Move to<select data-pipeline-move="${esc(l.id)}" aria-label="Move ${esc(l.name)} to another stage">${stageOpts().filter(([st])=>st!=='archived').map(([st,label])=>`<option value="${esc(st)}" ${st===key?'selected':''}>${esc(label)}</option>`).join('')}</select></label><button data-edit-lead="${l.id}" class="btn btn-ghost btn-sm" style="margin-top:11px;width:100%">Details</button></article>`).join('')}</div>`}).join('')}</div>`}
function followView(){let list=(data.followups||[]).slice().sort((a,b)=>new Date(a.due_at)-new Date(b.due_at)),now=Date.now();return header('Keep the conversation going.','Schedule the next step, never forget a commitment.',`<button class="btn btn-primary btn-sm" data-action="new-followup">+ New follow-up</button>`,'FOLLOW-UP MANAGEMENT')+demoNote()+`<div class="metrics-grid">${metric('Total scheduled',list.length,'Across your team','◷')}${metric('Due now',list.filter(x=>x.status==='pending'&&new Date(x.due_at).getTime()<=now).length,'Pending and due','!')}${metric('Upcoming',list.filter(x=>x.status==='pending'&&new Date(x.due_at).getTime()>now).length,'Future reminders','↗')}${metric('Completed',list.filter(x=>x.status==='completed').length,'Closed commitments','✓')}</div><div class="follow-grid">${list.map(f=>`<article class="follow-card"><div>${pill(f.status)}${pill(f.priority)}</div><h3>${esc(f.lead_name)}</h3><p>${esc(f.note)}</p><footer><span>${fmtTime(f.due_at)}</span>${f.status==='pending'?`<div class="follow-actions"><button class="btn btn-ghost btn-sm" data-edit-followup="${f.id}">Reschedule</button><button class="btn btn-ghost btn-sm" data-cancel-followup="${f.id}">Cancel</button><button class="btn btn-primary btn-sm" data-complete-followup="${f.id}">Done ✓</button></div>`:`<span>${esc(caps(f.status))}</span>`}</footer></article>`).join('')||empty('No follow-ups','Schedule the next conversation from any lead.')}</div>`}
function inboxView(){let convs=(data.inbox||[]).filter(c=>inboxFilter==='all'||(inboxFilter==='overdue'?c.overdue:c.state===inboxFilter));if(!activeConv||!convs.some(c=>c.id===activeConv))activeConv=convs[0]?.id||null;let cc=convs.find(c=>c.id===activeConv);return header('Conversations, under control.','Every inquiry in one place, with clear ownership and response targets.',`<span class="pill normal">${data.inbox?.length||0} conversations</span>`,'UNIFIED INBOX')+demoNote()+`<div class="panel inbox-shell"><aside class="inbox-list"><div class="inbox-search"><div class="searchbox"><span>⌕</span><input id="inbox-search" placeholder="Filter conversations…"></div></div><div class="inbox-filters">${[['all','All'],['waiting_employee','Need reply'],['waiting_customer','Replied'],['overdue','Overdue'],['resolved','Resolved']].map(([a,b])=>`<button class="filter-chip ${inboxFilter===a?'active':''}" data-inbox-filter="${a}">${b}</button>`).join('')}</div><div id="inbox-items">${renderInboxItems(convs)}</div></aside><div id="chat-slot" class="chat-window">${cc?'<div class="loading-skeleton">Loading conversation…</div>':empty('No conversations','Captured messages will appear here.')}</div><aside id="profile-slot" class="profile-panel"></aside></div>`}
function renderInboxItems(convs){return convs.map(c=>`<button class="inbox-item ${c.id===activeConv?'active':''}" data-conv="${c.id}"><span class="person-icon">${esc(initials(c.name))}</span><div><div class="inbox-item-head"><strong>${esc(c.name)}</strong><small>${fmtDate(c.last_at)}</small></div><p>${esc(c.preview||'No messages')}</p>${pill(c.overdue?'overdue':c.state)}</div></button>`).join('')||empty('No conversations','Change your filter or wait for new inquiries.')}
async function loadChat(){if(view!=='inbox'||!activeConv)return;let d=await api('/inbox/'+activeConv),c=d.conversation;$('#chat-slot').innerHTML=`<div class="chat-head"><div><strong>${esc(c.name)}</strong><small>${esc(c.channel)} · ${esc(c.state.replace('_',' '))}</small></div><div class="page-actions">${c.state==='resolved'?`<button class="btn btn-ghost btn-sm" data-reopen="${c.id}">Reopen</button>`:`<button class="btn btn-ghost btn-sm" data-resolve="${c.id}">Resolve ✓</button>`}</div></div><div class="chat-messages" id="chat-messages">${d.messages.map(m=>`<div class="bubble ${esc(m.direction)}">${esc(m.body)}<small>${fmtTime(m.at)} ${m.simulated?'· Simulated':''}</small></div>`).join('')}</div><form class="chat-compose" id="chat-form"><textarea name="body" placeholder="${me.organization.demo?'Write a simulated reply…':'Reply through an authorized channel…'}" required maxlength="8000"></textarea><div class="compose-bar"><label class="quick-reply"><span>Insert template</span><select id="quick-reply-select" aria-label="Insert a saved reply"><option value="">Saved replies…</option>${(data.savedReplies||[]).map(r=>`<option value="${esc(r.id)}">${esc(r.category)} · ${esc(r.title)}</option>`).join('')}</select></label><select name="direction"><option value="outgoing">${me.organization.demo?'Simulated reply':'Send message'}</option><option value="note">Internal note</option>${me.organization.demo?'<option value="incoming">Simulate inbound</option>':''}</select><button class="btn btn-primary btn-sm" type="submit">Send ↗</button></div></form>`;
$('#profile-slot').innerHTML=`<div class="profile-hero"><span class="person-icon">${esc(initials(c.name))}</span><h3>${esc(c.name)}</h3><small>${esc(d.lead.email||'No email provided')}</small></div><div class="profile-section"><h4>Lead details</h4><div class="profile-field"><span>Source</span><strong>${esc(caps(d.lead.source))}</strong></div><div class="profile-field"><span>Priority</span>${pill(d.lead.priority)}</div><div class="profile-field"><span>Stage</span>${pill(d.lead.status)}</div></div><div class="profile-section"><h4>Responsibility</h4><label>Assigned employee<select id="conv-assignee">${teamOpts().map(([k,v])=>`<option value="${esc(k)}" ${c.assigned_user_id===k?'selected':''}>${esc(v)}</option>`).join('')}</select></label></div><div class="profile-section"><h4>Response monitoring</h4><div class="profile-field"><span>Waiting</span><strong>${c.waiting_minutes} min</strong></div><div class="profile-field"><span>First response</span><strong>${c.first_response_seconds===null?'Pending':(c.first_response_seconds/60).toFixed(1)+'m'}</strong></div>${c.overdue?pill('overdue'):''}</div><div style="margin-top:20px"><button class="btn btn-ghost btn-sm" data-action="follow-active">+ Schedule follow-up</button></div>`;
$('#quick-reply-select').addEventListener('change',e=>{let reply=(data.savedReplies||[]).find(r=>r.id===e.target.value);if(!reply)return;let composer=$('#chat-form textarea[name="body"]');composer.value=expandSavedReply(reply.body,d.lead);composer.focus();toast('Template inserted — review before sending');e.target.value=''});
$('#chat-form').addEventListener('submit',async e=>{e.preventDefault();const b=e.target.querySelector('button');b.disabled=true;try{let o=Object.fromEntries(new FormData(e.target));await mutate('/inbox/'+activeConv+'/messages','POST',o);await Promise.all([loadDataset('inbox'),loadDataset('dashboard')]);let id=activeConv;await loadChat();toast(me.organization.demo?'Simulated message saved':'Message action saved')}catch(err){toast(err.message,true)}finally{b.disabled=false}});
$('#conv-assignee').addEventListener('change',async e=>{try{await mutate('/inbox/'+activeConv,'PATCH',{assigned_user_id:e.target.value||null});toast('Assignee updated')}catch(err){toast(err.message,true)}});
$('#chat-messages').scrollTop=$('#chat-messages').scrollHeight;}
function teamView(){let team=data.team||[];return header('People make the difference.','Organize your team and assign responsibility with confidence.',`${['owner','admin'].includes(me.role)?'<button class="btn btn-primary btn-sm" data-action="invite">+ Invite teammate</button>':''}`,'TEAM MANAGEMENT')+demoNote()+`<div class="panel"><div class="panel-head"><div><h3>Team members</h3><small>${team.length} members in this workspace</small></div></div><div class="list-stack">${team.map(u=>`<div class="list-row"><div>${person(u.name,u.email)}</div>${me.role==='owner'&&u.role!=='owner'?`<label class="role-select">Role <select data-role-user="${esc(u.id)}" aria-label="Role for ${esc(u.name)}">${[['viewer','Viewer'],['agent','Agent'],['manager','Manager'],['admin','Admin']].map(([k,v])=>`<option value="${k}" ${u.role===k?'selected':''}>${v}</option>`).join('')}</select></label>`:`<span class="pill normal">${esc(caps(u.role))}</span>`}</div>`).join('')}</div></div>`}
function savedRepliesView(){const items=data.savedReplies||[];let canEdit=['manager','admin','owner'].includes(me.role);return header('Reusable replies.','Approved responses help your team answer consistently. Inserting a reply never sends it automatically.',canEdit?`<button class="btn btn-primary btn-sm" data-action="new-reply">+ New template</button>`:'','RESPONSE LIBRARY')+demoNote()+`<div class="panel"><div class="panel-head"><div><h3>Shared templates</h3><small>Available to all members of this organization · ${items.length} templates</small></div></div><div class="reply-grid">${items.map(r=>`<article class="reply-card"><div class="reply-eyebrow">${esc(r.category)}</div><h3>${esc(r.title)}</h3><p>${esc(r.body)}</p><div class="reply-actions">${canEdit?`<button class="btn btn-ghost btn-sm" data-edit-reply="${esc(r.id)}">Edit</button><button class="btn btn-ghost btn-sm" data-delete-reply="${esc(r.id)}">Delete</button>`:'<small>Read-only</small>'}</div></article>`).join('')||empty('No templates yet','A manager can create reusable messages for the whole team.')}</div></div>`}
function replyModal(id){let reply=(data.savedReplies||[]).find(r=>r.id===id);let title=reply?'Edit saved reply':'Create saved reply';showModal(title,fInput('title','Template title','text',reply?.title||'','required maxlength="100"',true)+fInput('category','Category','text',reply?.category||'General','required maxlength="60"',true)+fText('body','Message · available variables: {{name}}, {{company}}, {{interest}}, {{agent}}',reply?.body||'',true),async d=>reply?mutate('/saved-replies/'+reply.id,'PATCH',d):mutate('/saved-replies','POST',d))}
function expandSavedReply(template, lead){const vars={name:lead?.name||'',company:lead?.company||'',interest:lead?.interest||'',agent:me.user.name};return template.replace(/\{\{(name|company|interest|agent)\}\}/g,(_,k)=>vars[k])}

function analyticsView(){let d=data.dashboard;return header('Clarity in every number.','Performance metrics calculated from real conversations and leads.','','ANALYTICS')+demoNote()+`<div class="metrics-grid">${metric('First response · avg',d.avg_response_minutes===null?'—':d.avg_response_minutes+'m','Actual recorded replies','◷')}${metric('Within response target',d.within_target_percent===null?'—':d.within_target_percent+'%','Responded conversations','✓')}${metric('Deals won',d.won,'Confirmed won status','↗')}${metric('Unanswered leads',d.unanswered,'Awaiting employee response','!')}</div><div class="dashboard-grid"><div class="panel"><div class="panel-head"><h3>Leads by pipeline stage</h3></div>${stageBar(d)}</div><div class="panel"><div class="panel-head"><h3>Acquisition channels</h3></div>${sources(d)}</div></div><p style="font-size:11px;color:var(--muted)">Definitions: Conversion rate = won leads / all leads. Response time includes actual sent replies (demo messages are simulated). Pipeline value excludes won, lost and archived opportunities. Currency assumes USD for illustrative deal values.</p>`}
function activityView(){let arr=data.activity||[];return header('A complete activity trail.','Keep your team accountable with dated, real changes.','','ACTIVITY HISTORY')+demoNote()+`<div class="panel"><div class="list-stack">${arr.map(a=>`<div class="list-row"><div><strong>${esc(caps(a.event))}</strong><small>${esc(a.detail||'Record updated')}</small></div><small>${fmtTime(a.at)}</small></div>`).join('')||empty()}</div></div>`}
function notificationsView(){let arr=data.notifications||[];return header('Your notifications.','Attention-worthy events and reminders in one place.','','NOTIFICATION CENTER')+demoNote()+`<div class="panel list-stack">${arr.map(n=>`<div class="list-row"><div><strong>${esc(n.title)}</strong><small>${esc(n.body)} · ${fmtTime(n.at)}</small></div>${n.read?pill('completed'):`<button class="btn btn-ghost btn-sm" data-read-notif="${n.id}">Mark read</button>`}</div>`).join('')||empty('All caught up','You have no notifications.')}</div>`}
function rulesView(){let rules=data.automations||[];return header('Put the follow-up on autopilot.','Configure safe internal workflows. Automated outbound messages are not enabled.',`<button class="btn btn-primary btn-sm" data-action="new-rule">+ Create rule</button>`,'AUTOMATION RULES')+demoNote()+`<div class="panel"><div class="panel-head"><div><h3>Active workflows</h3><small>Rules run when an event occurs or when overdue reminders are checked.</small></div></div><div class="list-stack">${rules.map(r=>`<div class="list-row"><div><strong>${esc(r.name)}</strong><small>When ${esc(caps(r.trigger))} → ${esc(caps(r.action))}</small></div><button class="btn btn-ghost btn-sm" data-toggle-rule="${r.id}" data-enabled="${r.enabled}">${r.enabled?'Enabled ✓':'Disabled'}</button></div>`).join('')||empty('No rules','Create an automation to notify your team.')}</div></div>`}
function integrationsView(){let publicUrl=location.origin+'/f/'+me.organization.form_key;return header('Connect your channels.','Capture new inquiries through channels you control.','','INTEGRATIONS')+demoNote()+`<div class="settings-grid"><div class="panel settings-card"><h3>Website contact form</h3><p>Share this working form URL or embed it in your site. Leads are automatically saved to this workspace.</p><div class="code-box" id="public-link">${esc(publicUrl)}</div><div style="margin-top:15px;display:flex;gap:8px"><button class="btn btn-primary btn-sm" data-copy="${esc(publicUrl)}">Copy link</button><a target="_blank" rel="noopener" class="btn btn-ghost btn-sm" href="${esc(publicUrl)}">Open ↗</a></div></div><div class="panel settings-card"><h3>Telegram Bot API</h3><p>Connect a bot that your organization controls. Requires a public HTTPS URL and activation via the official Telegram API.</p>${me.organization.demo?'<span class="pill normal">Disabled in demo</span>':`<button class="btn btn-primary btn-sm" data-action="telegram-connect">Configure bot</button><button class="btn btn-ghost btn-sm" data-action="telegram-activate">Activate webhook</button>`}</div><div class="panel settings-card"><h3>Email · WhatsApp Business</h3><p>These providers are planned integration adapters. No mailboxes or messaging accounts are connected.</p><span class="pill low">Not available in this build</span></div></div>`}
function settingsView(){let o=me.organization;return header('Your workspace settings.','Fine-tune response expectations and organization details.','','BUSINESS SETTINGS')+demoNote()+`<div class="settings-grid"><div class="panel settings-card"><h3>Business profile</h3><p>Business identity and local display preferences.</p><form id="settings-form"><label>Organization name<input name="name" value="${esc(o.name)}" required></label><label>Timezone<input name="timezone" value="${esc(o.timezone)}" required></label><label>Response target (minutes)<input name="response_target_minutes" type="number" min="1" max="1440" value="${o.response_target_minutes}"></label><button class="btn btn-primary" type="submit">Save settings ↗</button></form></div><div class="panel settings-card"><h3>Workspace information</h3><p>Authenticated organization access with role-based authorization.</p><div class="profile-field"><span>Your role</span>${pill(me.role)}</div><div class="profile-field"><span>Workspace type</span><strong>${o.demo?'Private demo':'Standard'}</strong></div><div class="profile-field"><span>Response target</span><strong>${o.response_target_minutes} min</strong></div>${o.demo?`<button class="btn btn-ghost btn-sm" data-action="reset-demo">Reset demo data</button>`:''}</div></div>`}
const loaders={dashboard:'/dashboard',leads:'/leads',inbox:'/inbox',followups:'/followups',team:'/team',automations:'/automations',activity:'/activity',notifications:'/notifications',savedReplies:'/saved-replies'};
async function loadDataset(key){data[key]=await api(loaders[key])}
async function refresh(){const needs={dashboard:['dashboard'],leads:['leads'],pipeline:['leads'],inbox:['inbox','savedReplies'],followups:['followups','leads'],team:['team'],automations:['automations'],replies:['savedReplies'],analytics:['dashboard'],activity:['activity'],notifications:['notifications'],integrations:[],settings:[]};try{await Promise.all((needs[view]||[]).concat(['dashboard','team']).filter((x,i,a)=>a.indexOf(x)===i).map(loadDataset));render()}catch(err){$('#content').innerHTML=`<div class="panel empty-state"><h3>Unable to load workspace</h3>${esc(err.message)}<br><button class="btn btn-primary" data-action="refresh">Retry</button></div>`}}
function render(){nav();const views={dashboard:dashboardView,leads:leadsView,pipeline:pipelineView,inbox:inboxView,followups:followView,team:teamView,automations:rulesView,replies:savedRepliesView,analytics:analyticsView,activity:activityView,notifications:notificationsView,integrations:integrationsView,settings:settingsView};$('#content').innerHTML=(views[view]||dashboardView)();if(view==='inbox')loadChat().catch(err=>toast(err.message,true));if(view==='pipeline')wireDnD();if(view==='settings')$('#settings-form')?.addEventListener('submit',saveSettings);const filters=$('#lead-filter');if(filters)filters.addEventListener('change',e=>{leadFilter=e.target.value;render()});const leadSearch=$('#lead-search');if(leadSearch)leadSearch.addEventListener('input',e=>{searchQuery=e.target.value;let arr=(data.leads||[]).filter(l=>(!leadFilter||l.status===leadFilter)&&[l.name,l.email,l.company,l.interest].some(s=>String(s||'').toLowerCase().includes(searchQuery.toLowerCase())));$('#lead-results').innerHTML=leadTable(arr)});$$('[data-role-user]').forEach(el=>el.addEventListener('change',async e=>{const old=(data.team||[]).find(u=>u.id===el.dataset.roleUser)?.role;if(!confirm('Change this teammate’s role?')){e.target.value=old;return}try{await mutate('/team/'+el.dataset.roleUser+'/role','PATCH',{role:e.target.value});toast('Team role updated');await refresh()}catch(err){e.target.value=old;toast(err.message,true)}}));$$('[data-pipeline-move]').forEach(el=>el.addEventListener('change',async e=>{try{await mutate('/leads/'+el.dataset.pipelineMove,'PATCH',{status:e.target.value});toast('Lead moved');await refresh()}catch(err){toast(err.message,true)}}));const inboxSearch=$('#inbox-search');if(inboxSearch)inboxSearch.addEventListener('input',e=>{$$('#inbox-items .inbox-item').forEach(el=>el.hidden=!el.textContent.toLowerCase().includes(e.target.value.toLowerCase()))});}
async function go(page){if(!page)return;view=page;activeConv=page==='inbox'?activeConv:null;searchQuery='';history.replaceState(null,'','#'+view);$('.sidebar').classList.remove('open');$('#scrim').classList.remove('open');$('#content').scrollTop=0;await refresh()}
function wireDnD(){let dragging=null;$$('[data-drag-id]').forEach(el=>{el.addEventListener('dragstart',e=>{dragging=el.dataset.dragId;el.classList.add('dragging');e.dataTransfer.effectAllowed='move'});el.addEventListener('dragend',()=>el.classList.remove('dragging'))});$$('[data-stage]').forEach(el=>{el.addEventListener('dragover',e=>{e.preventDefault();el.classList.add('drag-over')});el.addEventListener('dragleave',()=>el.classList.remove('drag-over'));el.addEventListener('drop',async e=>{e.preventDefault();el.classList.remove('drag-over');if(dragging){try{await mutate('/leads/'+dragging,'PATCH',{status:el.dataset.stage});toast('Pipeline stage updated');await refresh()}catch(err){toast(err.message,true)}}})})}
async function saveSettings(e){e.preventDefault();let d=Object.fromEntries(new FormData(e.target));try{await mutate('/settings','PATCH',{...d,response_target_minutes:Number(d.response_target_minutes)});me=await api('/me');toast('Settings updated');await refresh()}catch(err){toast(err.message,true)}}
async function invoke(action,el){switch(action){case'toggle-sidebar':$('.sidebar').classList.toggle('open');$('#scrim').classList.toggle('open');break;case'org-switch':{if(me.organizations.length<2){toast('You currently have one workspace');break}showModal('Switch organization',fSelect('organization_id','Select workspace',me.organizations.map(o=>[o.id,o.name+' ('+o.role+')']),me.organization.id,true),async d=>{await mutate('/organizations/'+d.organization_id+'/activate');me=await api('/me');return {message:'Workspace switched'}});break;}case'logout':await mutate('/auth/logout');location.href='/';break;case'theme':document.body.classList.toggle('dark');localStorage.setItem('lr-theme',document.body.classList.contains('dark')?'dark':'light');nav();break;case'new-lead':newLeadModal();break;case'import-csv':showModal('Import leads from CSV',`<div class="full"><p style="color:var(--muted);font-size:12px;line-height:1.7">CSV must have a <b>name</b> header. Optional: email, phone, company, interest, source, priority, value. Review the preview before importing (max. 500 rows).</p></div><label class="full">Choose a CSV file<input name="csvfile" type="file" accept=".csv,text/csv" required></label>`,async d=>{let file=d.csvfile;if(!file||!file.name)throw Error('Choose a CSV file');let contents=await file.text();async function upload(dry){let res=await fetch('/api/leads/import?dry_run='+dry,{method:'POST',headers:{'Content-Type':'text/csv','X-CSRF-Token':me.csrf},body:contents});let json=await res.json();if(!res.ok)throw Error(json.detail||'Invalid CSV');return json}let result=await upload(true);if(!confirm(`Import ${result.valid} leads? ${result.duplicates} duplicate rows will be skipped.`))return false;let done=await upload(false);return {message:`Imported ${done.imported} leads`}});break;case'new-followup':newFollowModal();break;case'follow-active':{let c=data.inbox.find(x=>x.id===activeConv);newFollowModal(c.lead_id);break}case'close-modal':closeModal();break;case'hide-demo':demoBanner=false;render();break;case'clear-lead-filter':leadFilter='';searchQuery='';render();break;case'refresh':await refresh();toast('Workspace refreshed');break;case'reset-demo':if(confirm('Reset fictional demo records? Your demo changes will be lost.')){await mutate('/demo/reset');toast('Demo reset');await refresh()}break;case'invite':showModal('Invite a teammate',fSelect('role','Access level',[['viewer','Viewer'],['agent','Sales agent'],['manager','Manager'],['admin','Administrator']],'agent',true),async d=>{let r=await mutate('/invitations','POST',d);await navigator.clipboard.writeText(location.origin+r.invite_url);toast('Invitation link copied to clipboard')});break;case'new-reply':replyModal();break;case'new-rule':showModal('Create automation',fInput('name','Rule name','text','','required',true)+fSelect('trigger','Trigger',[['lead_created','Lead created'],['followup_overdue','Follow-up overdue']])+fSelect('action','Action',[['notify_owner','Notify owner'],['assign_owner','Assign owner']]),async d=>mutate('/automations','POST',d));break;case'telegram-connect':showModal('Connect Telegram Bot',fInput('token','Official Telegram bot token','password','','required',true),async d=>mutate('/integrations/telegram','POST',d));break;case'telegram-activate':await mutate('/integrations/telegram/activate');toast('Telegram webhook activated');break;}}
document.addEventListener('click',async e=>{let el=e.target.closest('[data-view],[data-action],[data-edit-lead],[data-conv],[data-inbox-filter],[data-complete-followup],[data-resolve],[data-reopen],[data-toggle-rule],[data-read-notif],[data-copy],[data-edit-reply],[data-delete-reply],[data-edit-followup],[data-cancel-followup]');if(!el)return;try{if(el.dataset.view){await go(el.dataset.view);return}if(el.dataset.action){await invoke(el.dataset.action,el);return}if(el.dataset.editLead){editLeadModal(el.dataset.editLead);return}if(el.dataset.conv){activeConv=el.dataset.conv;$$('.inbox-item').forEach(x=>x.classList.toggle('active',x.dataset.conv===activeConv));await loadChat();return}if(el.dataset.inboxFilter){inboxFilter=el.dataset.inboxFilter;render();return}if(el.dataset.editReply){replyModal(el.dataset.editReply);return}if(el.dataset.deleteReply){if(!confirm('Delete this response template?'))return;await mutate('/saved-replies/'+el.dataset.deleteReply,'DELETE');toast('Template deleted');await refresh();return}if(el.dataset.editFollowup){editFollowModal(el.dataset.editFollowup);return}if(el.dataset.cancelFollowup){if(!confirm('Cancel this follow-up?'))return;await mutate('/followups/'+el.dataset.cancelFollowup,'PATCH',{status:'cancelled'});toast('Follow-up cancelled');await refresh();return}if(el.dataset.completeFollowup){await mutate('/followups/'+el.dataset.completeFollowup,'PATCH',{status:'completed'});toast('Follow-up completed');await refresh();return}if(el.dataset.resolve||el.dataset.reopen){let c=el.dataset.resolve||el.dataset.reopen;await mutate('/inbox/'+c,'PATCH',{state:el.dataset.resolve?'resolved':'waiting_employee'});await loadDataset('inbox');render();return}if(el.dataset.toggleRule){await mutate('/automations/'+el.dataset.toggleRule,'PATCH',{enabled:el.dataset.enabled!=='true'});await refresh();return}if(el.dataset.readNotif){await mutate('/notifications/'+el.dataset.readNotif+'/read');await refresh();return}if(el.dataset.copy){await navigator.clipboard.writeText(el.dataset.copy);toast('Link copied')}}catch(err){toast(err.message,true)}});
$('#scrim').addEventListener('click',()=>{$('.sidebar').classList.remove('open');$('#scrim').classList.remove('open')});
(async()=>{try{me=await api('/me');if(sessionStorage.getItem('leadrescue_invite')){let token=sessionStorage.getItem('leadrescue_invite');sessionStorage.removeItem('leadrescue_invite');try{let accepted=await mutate('/invitations/accept','POST',{token});await mutate('/organizations/'+accepted.organization_id+'/activate');me=await api('/me');toast('Invitation accepted')}catch(err){toast('Invitation: '+err.message,true)}}if(localStorage.getItem('lr-theme')==='dark')document.body.classList.add('dark');view=sections.concat(bottom).map(x=>x[0]).concat('notifications').includes(location.hash.slice(1))?location.hash.slice(1):'dashboard';await refresh();await mutate('/jobs/tick')}catch(err){if(!location.href.endsWith('/')){location.href='/'}}})();


/* LeadRescue 004 dashboard refresh */
function nav(){function make(s){return s.map(([key,label,name])=>`<button class="nav-item ${view===key?'active':''}" data-view="${key}">${icon(name)}<span>${label}</span>${key==='inbox'&&data.dashboard?.unanswered?`<span class="nav-count">${data.dashboard.unanswered}</span>`:''}</button>`).join('')};$('#side-nav').innerHTML=make(sections);$('#bottom-nav').innerHTML=make(bottom);$('#crumb-parent').textContent=me.organization.name;$('#crumb-page').textContent=sections.concat(bottom).find(s=>s[0]===view)?.[1]||'Workspace';$('#org-name').textContent=me.organization.name;$('#org-plan').textContent=me.organization.demo?'Private demo':'Business workspace';$('#user-name').textContent=me.user.name;$('#user-role').textContent=me.role;$('#user-avatar').textContent=initials(me.user.name);$('#avatar-top').textContent=initials(me.user.name);$('#profile-name-top').textContent=me.user.name;$('#profile-role-top').textContent=caps(me.role);$('#theme-btn').innerHTML=icon(document.body.classList.contains('dark')?'sun':'moon');$('#bell-slot').innerHTML=icon('bell');$('#notify-dot').style.display=(data.notifications||[]).some(n=>!n.read)?'block':'none';}
function engagementChart(d){let entries=Object.entries(d.by_stage||{}).filter(([k])=>k!=='archived');if(!entries.length) return empty('No pipeline data yet','Lead stages will appear here as opportunities move through the workspace.'); let max=Math.max(...entries.map(([,v])=>v),1); let labels=entries.slice(0,7).map(([stage,count])=>{let soft=Math.max(28,Math.round(40 + (count/max)*130)); let main=Math.max(20,Math.round((count/max)*155)); return `<div class="chart-col"><div class="bar-stack"><div class="bar-fill-soft" style="height:${soft}px"></div><div class="bar-fill-main" style="height:${main}px"></div>${count===max?`<div class="bar-badge">${fmtNum(count)}</div>`:''}</div><div class="bar-label">${esc(caps(stage))}</div></div>`}).join(''); return `<div class="overview-chart"><div class="chart-board"><div class="chart-title-row"><span>Pipeline momentum by stage</span><span>${fmtNum(d.leads)} leads tracked</span></div><div class="chart-bars">${labels}</div></div><div class="chart-summary"><div class="mini-stat"><b>${fmtNum(d.leads)}</b><span>Total clients / leads in workspace</span></div><div class="mini-stat"><b>${fmtNum(d.unanswered)}</b><span>Awaiting response right now</span></div><div class="mini-stat"><b>${money(d.pipeline_value)}</b><span>Open opportunity value</span></div></div></div>`}
function distributionGauge(d){let entries=Object.entries(d.by_source||{}); if(!entries.length) return empty('No source data yet','Lead source distribution will appear here.'); let total=entries.reduce((a,[,v])=>a+v,0)||1; let palette=['#4ee56f','#86ef9b','#bdf5c7','#d7dce5']; let stops=[]; let start=0; entries.slice(0,4).forEach(([name,val],i)=>{let share=val/total; let end=start+share*100; stops.push(`${palette[i]} ${start}% ${end}%`); start=end;}); if(start<100) stops.push(`#e5e8ee ${start}% 100%`); let primaryPct=Math.round(entries[0][1]/total*100); return `<div class="dist-wrap"><div class="donut" style="--donutBg:conic-gradient(${stops.join(',')})"><div class="donut-center"><b>${primaryPct}%</b><span>${esc(entries[0][0])} share</span></div></div><div class="dist-legend">${entries.slice(0,4).map(([name,val],i)=>{let pct=Math.round(val/total*100); return `<div class="legend-row" style="color:${palette[i]}"><span class="legend-dot" style="background:${palette[i]}"></span><span>${esc(caps(name))}</span><div class="legend-track"><i style="width:${pct}%"></i></div><strong>${pct}%</strong></div>`}).join('')}</div></div>`}
function dashboardClientTiles(items){if(!items.length) return empty('No recent clients','Create or import a few leads to populate this panel.'); return `<div class="client-cards">${items.slice(0,6).map((l,i)=>`<article class="client-mini-card"><div class="mini-head"><span class="mini-avatar">${esc(initials(l.name))}</span><div><strong>${esc(l.name)}</strong><small>${esc(l.company||l.interest||'Prospect')}</small></div></div><div class="client-mini-meta"><span>Engagement</span><b>${76 + (i*4)%18}</b><span>Status</span><b>${esc(caps(l.status))}</b><span>Last touch</span><b>${esc(fmtDate(l.created_at))}</b></div></article>`).join('')}</div>`}
function dashboardShortcuts(){return `<div class="panel shortcut-panel"><div class="panel-head"><div><h3>Quick actions</h3><small>Quick actions for faster follow-up and cleaner teamwork</small></div></div><div class="shortcut-grid"><button class="shortcut-action" data-view="leads"><span>Quick action</span><strong>Review highest-priority leads</strong></button><button class="shortcut-action" data-view="inbox"><span>Quick action</span><strong>Identify conversations at risk</strong></button><button class="shortcut-action" data-view="analytics"><span>Quick action</span><strong>Surface growth opportunities</strong></button><button class="shortcut-action" data-view="followups"><span>Quick action</span><strong>Check overdue follow-ups</strong></button></div><div class="shortcut-info"><input type="text" value="Open a section above" aria-label="Workspace shortcuts" readonly><span class="shortcut-link">↗</span></div></div>`}
function dashboardView(){let d=data.dashboard; return header('Dashboard Overview','Welcome back — here’s what’s happening with your leads, clients and conversations today.',`<button class="btn btn-ghost btn-sm" data-action="refresh">↻ Refresh</button><button class="btn btn-primary btn-sm" data-action="new-lead">+ New lead</button>`,'AURALIS-STYLE OVERVIEW')+demoNote()+`<div class="dashboard-auralis"><section class="overview-layout"><div class="panel overview-chart-card"><div class="panel-head luxury"><div><h3>Client engagement overview</h3><small>Real pipeline traction across your organization</small></div><div class="updated-pill">Workspace live</div></div>${engagementChart(d)}</div><div class="panel distribution-card"><div class="panel-head"><div><h3>Client distribution</h3><small>Top acquisition channels</small></div></div>${distributionGauge(d)}</div></section><section class="metrics-grid">${metric('Total clients',fmtNum(d.leads),'All captured opportunities','◌')}${metric('Active projects',fmtNum(Object.entries(d.by_stage||{}).filter(([k])=>!['won','lost','archived'].includes(k)).reduce((a,[,v])=>a+v,0)),'Open deals across the pipeline','⌁')}${metric('Retention rate',d.conversion_rate+'%','Won deals / all leads','↗')}${metric('Need response',fmtNum(d.unanswered),`${d.overdue} past target right now`,'◷',d.overdue>0)}</section><section class="dashboard-bottom"><div class="panel"><div class="panel-head"><div><h3>Clients</h3><small>Recent organizations and contacts in your workspace</small></div><button data-view="leads" class="link">View all →</button></div>${dashboardClientTiles(d.recent||[])}</div>${dashboardShortcuts()}</section></div>`}

;

/* LeadRescue source layer: v005.js */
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

;

/* LeadRescue source layer: v006.js */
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

;

/* LeadRescue source layer: v007.js */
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

;

/* LeadRescue source layer: v008.js */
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

;

/* LeadRescue source layer: v009.js */
'use strict';
/* LeadRescue 009: data-driven multicolor chart and source distribution.
   This module only replaces dashboard presentation. Existing API workflows stay intact. */
const lr9SourceColors = ['#edae4e', '#73c6e5', '#887fd1', '#e98e87', '#6b96c6'];
const lr9StagePalette = {
  new: ['#6faede','#afd9f0'],
  contacted:['#edb153','#f4d69c'],
  qualified:['#857ed0','#c3bbec'],
  proposal:['#65bad5','#b2dce9'],
  negotiation:['#e39b75','#f5cdb0'],
  won:['#719fae','#b7dbe3'],
  lost:['#9aa8b8','#d6e0ed']
};

v6ActivityChart = function (dashboard) {
  const rows = Object.entries(dashboard.by_stage || {}).filter(([key]) => key !== 'archived');
  if (!rows.length) return empty('No opportunities yet', 'Add a lead to see your pipeline.');
  const maximum = Math.max(1, ...rows.map(([, n]) => n));
  const names = {new:'New', contacted:'Contacted', qualified:'Qualified', proposal:'Proposal', negotiation:'Negotiation', won:'Won', lost:'Lost'};
  const description = rows.map(([key,n]) => `${names[key] || caps(key)}: ${n}`).join('; ');
  return `<div class="v6-chart-area"><div class="v6-bars" role="img" aria-label="Lead counts by stage. ${esc(description)}">
    ${rows.map(([key,count]) => {
      const [solid,soft] = lr9StagePalette[key] || ['#688bb6','#b1c4d9'];
      const height = count ? Math.max(9, count / maximum * 72) : 0;
      const background = count ? Math.max(15, count / maximum * 85) : 0;
      return `<div class="v6-bar-group" style="--lr9-stage:${solid};--lr9-stageSoft:${soft}" title="${esc(names[key] || caps(key))}: ${fmtNum(count)}">
      <div class="v6-bar-track"><div class="v6-bar-soft" style="height:${background}%"></div><div class="v6-bar-solid" style="height:${height}%"></div>${count ? `<span class="v6-bar-count">${fmtNum(count)}</span>` : ''}</div>
      <span class="v6-bar-name">${esc(names[key] || caps(key))}</span></div>`;
    }).join('')}
  </div></div>`;
};

v6SourceRing = function (dashboard) {
  const rows = Object.entries(dashboard.by_source || {}).filter(([,n]) => n > 0).sort((a,b) => b[1] - a[1]);
  if (!rows.length) return empty('No acquisition channels yet', 'Lead sources will appear here once a contact is added.');
  const sources = rows.length <= 5 ? rows : [...rows.slice(0,4), ['Other', rows.slice(4).reduce((sum,[,n])=>sum+n,0)]];
  const total = sources.reduce((sum,[,n])=>sum+n,0);
  const primary = sources[0];
  const primaryPercent = Math.round(primary[1] / total * 100);
  const segments = 41;
  const thresholds = [];
  let running = 0;
  for (const [, count] of sources) { running += count / total; thresholds.push(running); }
  const arcs = Array.from({length:segments}, (_,index)=> {
    const pct = (index + 0.5)/segments;
    const sourceIndex = Math.max(0, thresholds.findIndex(limit => pct <= limit));
    const color = lr9SourceColors[sourceIndex];
    const a = (-225 + index*272/(segments-1)) * Math.PI/180;
    const x1=(120+Math.cos(a)*79).toFixed(2),y1=(114+Math.sin(a)*79).toFixed(2);
    const x2=(120+Math.cos(a)*99).toFixed(2),y2=(114+Math.sin(a)*99).toFixed(2);
    return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${color}" stroke-width="8.5" stroke-linecap="round"/>`;
  }).join('');
  const description = sources.map(([name,count])=>`${caps(name)}: ${count} (${Math.round(count/total*100)}%)`).join('; ');
  return `<div class="v6-ring-wrap"><div class="v6-ring" role="img" aria-label="Lead sources. ${esc(description)}">
      <svg viewBox="0 0 240 230" aria-hidden="true">${arcs}</svg>
      <div class="v6-ring-center"><strong>${primaryPercent}%</strong><span>${esc(caps(primary[0]))}<br>of leads</span></div></div>
      <div class="v6-source-list">${sources.map(([name,count],index)=>`<div class="v6-source" title="${esc(name)}: ${count}"><span class="v6-source-dot" style="background:${lr9SourceColors[index]}"></span><span class="v6-source-name">${esc(caps(name))}</span><span class="v6-source-val">${Math.round(count/total*100)}%</span></div>`).join('')}</div>
    </div>`;
};

v6Operations = function (d) {
  return `<section class="v6-operations" aria-label="Operations center"><div class="v6-operations-title"><div><h3>Operations Center</h3><span>Team shortcuts · current saved records</span></div><span class="v6-status-light" aria-hidden="true">✦</span></div>
    <p class="v6-operation-sub">Next best actions</p><div class="v6-action-grid">
      <button data-workflow="priority" class="v6-action"><span>◆</span><strong>Priority clients</strong><small>Review important leads</small></button>
      <button data-workflow="overdue" class="v6-action"><span>◷</span><strong>At-risk replies</strong><small>${fmtNum(d.overdue || 0)} overdue inquiries</small></button>
      <button data-workflow="pipeline" class="v6-action"><span>↗</span><strong>Growth opportunities</strong><small>Explore the pipeline</small></button>
      <button data-workflow="followups" class="v6-action"><span>▤</span><strong>Follow-up tasks</strong><small>Review upcoming work</small></button>
    </div><div class="v6-operations-footer"><span class="v6-status-dot"></span>Connected to your workspace</div></section>`;
};

const lr9DashboardOriginal = dashboardView;
dashboardView = function () {
  return lr9DashboardOriginal().replace('● Live workspace', '◈ Stored workspace data');
};

;
