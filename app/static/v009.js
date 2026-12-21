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
