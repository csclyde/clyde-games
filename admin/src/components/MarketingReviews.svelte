<script>
 import {portalRequest} from '../portal-auth.mjs';
 import {marketingBase} from '../marketing-projects.mjs';
 import {publicMarketingURL} from '../marketing-targets.mjs';
 export let project;
 export let beatID=null;
 export let targetID=null;
 let rows=[],cursor=null,loading=false,loaded=false,error='';
 const format=new Intl.NumberFormat();
 const metricLabel=name=>name.replaceAll('_',' ');
 async function load(after=null){
  if(loading)return;
  loading=true;error='';
  try{
   const params=new URLSearchParams(beatID?{beat_id:beatID}:{target_id:targetID});
   if(after)params.set('after_id',after);
   const page=await portalRequest(marketingBase(project)+'/reviews?'+params,'GET');
   rows=after?[...rows,...page.reviews]:page.reviews;
   cursor=page.next_after_id;loaded=true;
  }catch(e){error=e.message;}
  finally{loading=false;}
 }
</script>

<details on:toggle={event=>{if(event.currentTarget.open&&!loaded&&!error)load();}}>
 <summary>{beatID?'Beat review history':'Target review history for this game'}</summary>
 {#if error}<p role="alert">{error} <button type="button" on:click={()=>load(cursor)}>Retry</button></p>
 {:else if loaded&&!rows.length}<p>No review notes saved yet.</p>{/if}
 {#if loading}<p role="status">Loading reviews…</p>{/if}
 {#if rows.length}
  <ul>
   {#each [...rows].reverse() as row (row.id)}
    <li>
     <strong>{row.kind==='placement'?'Placement #'+row.placement_id:row.kind==='target'&&beatID?'Target #'+row.target_id:'Beat #'+row.beat_id}</strong>
     · <time datetime={row.observed_on}>{row.observed_on}</time>
     {#if row.note}<p>{row.note}</p>{/if}
     {#if row.metrics?.length}
      <dl>
       {#each row.metrics as metric}
        {@const href=publicMarketingURL(metric.source_url)}
        <div><dt>{metricLabel(metric.name)}</dt><dd>{metric.value==null?'Unavailable':format.format(metric.value)} {#if href}<a href={href} rel="noreferrer" target="_blank">Source</a>{/if}</dd></div>
       {/each}
      </dl>
     {/if}
    </li>
   {/each}
  </ul>
 {/if}
 {#if cursor}<button type="button" disabled={loading} on:click={()=>load(cursor)}>Load more reviews</button>{/if}
</details>

<style>
 details{border-top:1px solid var(--line);margin-top:.7rem;padding-top:.6rem;overflow-wrap:anywhere;font-size:.85rem}
 summary,a,button{color:var(--forest)}
 summary{cursor:pointer;font-weight:650}
 p,ul{margin:.35rem 0}
 p{color:var(--text-muted);white-space:pre-wrap;text-align:left}
 ul{padding-left:1.25rem}
 li+li{margin-top:.5rem}
 dl{display:flex;gap:.45rem 1rem;flex-wrap:wrap;margin:.4rem 0}
 dd{margin:0}
 button{border:1px solid var(--line-strong);background:var(--surface);border-radius:4px;padding:.3rem .55rem;font:inherit;cursor:pointer}
</style>
