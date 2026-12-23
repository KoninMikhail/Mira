/** Static shell: no project names, credentials or metric values are embedded. */
export const analyticsDashboard = `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Mira · Pilot trends</title>
<style>body{font:16px system-ui;color:#192838;max-width:94rem;margin:3rem auto;padding:0 1rem}
form{display:flex;flex-wrap:wrap;gap:1rem;align-items:end}label{display:grid;gap:.3rem}
button,input,select{font:inherit;padding:.45rem}table{border-collapse:collapse;font-size:.88rem}
th,td{border-bottom:1px solid #ccd5de;text-align:left;padding:.6rem}th{background:#edf4fa}
section{overflow-x:auto}#status{min-height:1.5em}</style>
<h1>Mira · Pilot trends</h1><p>Compare projects over complete calendar periods (UTC).
Leave dates empty for the last 12 complete weeks or 6 complete months.</p>
<form id="filters"><label>Analytics key<input type="password" id="key" autocomplete="off" required></label>
<label>Group by<select name="grain"><option value="week">Week</option><option value="month">Month</option></select></label>
<label>Table<select id="dataset"><option value="trends">Project trends</option><option value="summary">Adoption summary</option><option value="findings">Findings sample</option><option value="participants">MR updates (restricted)</option></select></label>
<label>Include current period<input type="checkbox" name="current" value="1"></label>
<label>From<input type="date" name="from"></label><label>Until (exclusive)<input type="date" name="to"></label>
<label>Project (optional)<input name="project" placeholder="group/project"></label>
<button value="json">Show table</button><button value="xlsx">Download Excel workbook</button><button value="csv">Download table as CSV</button></form>
<p id="status" role="status"></p><section><table id="report"></table></section>
<p>— = unavailable or no denominator. Partial periods are flagged. The value rate uses manually confirmed findings only.</p>
<script>
const form=document.querySelector('form'), table=document.querySelector('table'), statusText=document.querySelector('#status');
form.addEventListener('submit',async e=>{
 e.preventDefault(); const format=e.submitter?.value||'json', params=new URLSearchParams();
 for(const [k,v] of new FormData(form)) if(v) params.set(k,v);
 params.set('format',format);const dataset=document.querySelector('#dataset').value;if(format!=='xlsx')params.set('dataset',dataset);
 table.replaceChildren(); statusText.textContent='Loading…';
 try{const r=await fetch('/api/v1/analytics/export?'+params,{headers:{Authorization:'Bearer '+document.querySelector('#key').value},cache:'no-store'});
 if(!r.ok)throw Error(r.status===401?'Invalid analytics key':r.status===503?'Report unavailable':await r.text());
 if(format!=='json'){const a=document.createElement('a'),u=URL.createObjectURL(await r.blob());a.href=u;a.download='mira-'+(format==='xlsx'?'pilot':dataset)+'.'+format;a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);statusText.textContent='Downloaded';return;}
 const data=await r.json(); const cols=dataset==='trends'?{period_start:'From',project:'Project',period_status:'Period',reviewed_mrs:'Reviewed MRs',avg_review_seconds:'Mean review (s)',timed_reviews:'Timed reviews',became_stuck_reviews:'Became overdue',stuck_reviews:'Overdue at period end',avg_queue_depth:'Mean intake queue (jobs)',avg_queue_wait_seconds:'Mean intake wait (s)',active_people:'Active people',returning_pct:'Returning %',returning_pct_delta_pp:'Δ pp',top_caller_pct:'Top caller %',top_caller_pct_delta_pp:'Δ pp',mira_first_pct:'Mira first %',mira_first_pct_delta_pp:'Δ pp',assessed:'Assessed',authors_updated_own_mr:'Authors who updated their MR'}:Object.fromEntries(Object.keys(data.rows[0]??{}).map(k=>[k,k.replaceAll('_',' ')]));
 const header=table.createTHead().insertRow(); for(const title of Object.values(cols)){const cell=document.createElement('th');cell.textContent=title;header.append(cell);}
 const body=table.createTBody(); for(const row of data.rows){const tr=body.insertRow();for(const k of Object.keys(cols))tr.insertCell().textContent=row[k]??'—';}
 statusText.textContent='As of '+data.as_of+' · '+data.rows.length+' project periods';
 }catch(err){statusText.textContent=err.message;}
});
</script></html>`;
