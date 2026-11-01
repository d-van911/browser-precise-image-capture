import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { FileText, ChevronRight, ChevronDown, Check, Undo2, Redo2, Bold, Italic, Underline, Strikethrough, List, ListOrdered, Quote, Code, Table2, Link2, MessageSquare, History, Users, Star, MoreHorizontal, Plus, Trash2, Copy, Download, Upload, Sparkles, ArrowUpRight, ListTree, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useStore, scheduleEditSnapshot } from '@/lib/store';
import { stripHtml } from '@/lib/collaboration/operations';
import { sanitizeHtml } from '@/lib/sanitize';
import { documentWords } from '@/lib/text';
import { exportDocument, parseImport } from '@/lib/doc-io';
import type { Block, BlockType } from '@/lib/types';
import { Avatar } from './workspace';
import { ReviewPanel, type Panel } from './review-panel';

/** HTML before/after the caret, for paragraph splitting. */
function splitAtCaret(el: HTMLElement) {
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount) return null;
  const range = sel.getRangeAt(0);
  if (!el.contains(range.startContainer) || !el.contains(range.endContainer)) return null;
  const htmlOf = (r: Range) => { const d = document.createElement('div'); d.appendChild(r.cloneContents()); return d.innerHTML; };
  const before = range.cloneRange(); before.selectNodeContents(el); before.setEnd(range.startContainer, range.startOffset);
  const after = range.cloneRange(); after.selectNodeContents(el); after.setStart(range.endContainer, range.endOffset);
  return { before: htmlOf(before), after: htmlOf(after) };
}

function placeCaretAtStart(el: HTMLElement) {
  const range = document.createRange();
  range.setStart(el, 0);
  range.collapse(true);
  const sel = window.getSelection();
  sel?.removeAllRanges();
  sel?.addRange(range);
}

function TextBlock({block,docId,onFocus,suggesting}:{block:Block;docId:string;onFocus:()=>void;suggesting:boolean}) {
 const ref=useRef<HTMLElement>(null);const s=useStore();
 useEffect(()=>{if(ref.current&&ref.current.innerHTML!==block.text&&document.activeElement!==ref.current)ref.current.innerHTML=block.text},[block.text,block.type]);
 const tag=block.type==='h1'?'h1':block.type==='h2'?'h2':block.type==='h3'?'h3':block.type==='quote'?'blockquote':block.type==='code'?'pre':'div';
 const Tag=tag;
 const onKeyDown=(e:React.KeyboardEvent)=>{
  if(e.key==='Enter'&&!e.shiftKey&&block.type!=='code'){
   e.preventDefault();
   const el=e.currentTarget as HTMLElement;
   const parts=splitAtCaret(el);
   const newType:BlockType=['bullet','numbered','check'].includes(block.type)?block.type:'p';
   if(parts){
    // Split the paragraph at the caret: text before stays, text after moves down.
    s.updateBlock(docId,block.id,{text:parts.before},false);
    const id=s.insertBlock(docId,block.id,newType,parts.after);
    setTimeout(()=>{const nb=document.getElementById(id)?.querySelector<HTMLElement>('[contenteditable]');if(nb){nb.focus();placeCaretAtStart(nb)}},0);
   }else{
    const id=s.insertBlock(docId,block.id,newType);
    setTimeout(()=>document.getElementById(id)?.querySelector<HTMLElement>('[contenteditable]')?.focus(),0);
   }
  }
 };
 return <Tag ref={ref as never} contentEditable suppressContentEditableWarning role="textbox" aria-label={`${block.type} block`} onFocus={onFocus}
  onBlur={e=>{if(suggesting&&e.currentTarget.innerHTML!==block.text){s.addSuggestion({docId,blockId:block.id,kind:'replace',original:block.text,proposed:e.currentTarget.innerHTML,author:'You'});e.currentTarget.innerHTML=block.text}}}
  onInput={e=>{if(!suggesting){s.updateBlock(docId,block.id,{text:e.currentTarget.innerHTML});scheduleEditSnapshot(docId)}}}
  onKeyDown={onKeyDown}
  onPaste={e=>{e.preventDefault();const text=e.clipboardData.getData('text/plain');document.execCommand('insertText',false,text);}}/>;
}

export function Editor({docId}:{docId?:string}) {
 const s=useStore();const navigate=useNavigate(); const doc=s.docs.find(d=>d.id===docId&&!d.trashed)??s.docs.find(d=>!d.trashed&&d.workspace===s.workspace);const [panel,setPanel]=useState<Panel|null>(null);const [selected,setSelected]=useState<string|null>(null);const [suggesting,setSuggesting]=useState(false);const [more,setMore]=useState(false);const [documents,setDocuments]=useState(false);const [outline,setOutline]=useState(false);
 const fileInput=useRef<HTMLInputElement>(null);
 useEffect(()=>{if(doc)s.openDoc(doc.id)},[doc?.id]);
 // Automatic collaborator edits are opt-in (off by default) and stop on route change/unmount.
 useEffect(()=>{if(!doc||panel!=='presence'||!s.simAuto||s.simPaused)return;const timer=setInterval(()=>useStore.getState().simulateEdit(doc.id),14000);return ()=>clearInterval(timer)},[doc?.id,panel,s.simAuto,s.simPaused]);
 const show=(p:Panel)=>setPanel(panel===p?null:p);
 const make=()=>{const id=s.createDoc();navigate({to:'/',search:{doc:id}});setDocuments(false)};
 if(!doc)return <div className="p-12"><h1 className="text-2xl font-bold">A fresh page awaits.</h1><Button className="mt-5" onClick={make}><Plus/>New document</Button></div>;
 const blocks=doc.blocks.filter(b=>!b.deleted);const active=blocks.find(b=>b.id===selected);const headings=blocks.filter(b=>b.type==='h1'||b.type==='h2'||b.type==='h3');
 const add=(type:BlockType)=>{const id=s.insertBlock(doc.id,selected??blocks.at(-1)?.id??null,type);setSelected(id);setTimeout(()=>document.getElementById(id)?.querySelector<HTMLElement>('[contenteditable]')?.focus(),0)};
 const format=(cmd:string)=>{document.execCommand(cmd,false);const el=selected?document.getElementById(selected)?.querySelector<HTMLElement>('[contenteditable]'):null;if(el)s.updateBlock(doc.id,selected??'',{text:el.innerHTML})};
 const gotoBlock=(id:string)=>{setSelected(id);setOutline(false);document.getElementById(id)?.scrollIntoView({behavior:'smooth',block:'center'})};
 const words=documentWords(blocks);
 const exportJson=()=>{const blob=new Blob([exportDocument(doc)],{type:'application/json'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=`${doc.title.replace(/[^\w.-]+/g,'_')}.collabspace.json`;a.click();URL.revokeObjectURL(url);setMore(false)};
 const importJson=(file:File)=>{const reader=new FileReader();reader.onload=()=>{const result=parseImport(String(reader.result),s.workspace);if(!result.ok){alert(`Import failed: ${result.error}`);return}if(confirm(`Import "${result.title}" as a new document in this workspace?`)){const id=s.importDoc(result.doc);navigate({to:'/',search:{doc:id}})}setMore(false)};reader.readAsText(file)};
 const saveLabel=s.saveStatus==='saved'?'Saved to this browser':s.saveStatus==='saving'?'Saving…':s.saveStatus==='error'?'Save failed':'Unsaved changes';
 return <>
 <header className="relative flex h-[76px] flex-wrap items-center justify-between gap-2 border-b border-border px-5 lg:px-8"><div className="flex min-w-0 items-center gap-2 text-xs"><Button variant="ghost" className="px-0 text-muted-foreground" onClick={()=>setDocuments(!documents)}><FileText size={15}/>Documents<ChevronDown size={12}/></Button><ChevronRight size={12} className="text-muted-foreground"/><span className="max-w-44 truncate font-semibold lg:max-w-72">{doc.title}</span></div><div className="flex items-center gap-3"><span className={`hidden items-center gap-1.5 text-[10px] lg:flex ${s.saveStatus==='error'?'text-destructive':'text-muted-foreground'}`}>{s.saveStatus==='error'?<><RotateCcw size={13}/>Save failed</>:<Check size={13} className={s.saveStatus==='saved'?'text-primary':''}/>}{saveLabel}{s.saveStatus==='error'&&<Button size="sm" variant="outline" className="ml-1 h-6 text-[10px]" onClick={s.retrySave}>Retry save</Button>}</span><div className="hidden -space-x-2 sm:flex">{s.collaborators.filter(c=>c.joined).map((c,i)=><Avatar key={c.id} name={c.name} index={i+1}/>)}<Avatar name="You"/></div><Button size="sm" onClick={()=>{s.joinNext(doc.id);setPanel('presence')}}><Plus size={13}/>Invite</Button><Button aria-label="Document options" title="Document options" size="icon" variant="ghost" onClick={()=>setMore(!more)}><MoreHorizontal/></Button></div>
 {more&&<div className="absolute right-5 top-16 z-20 w-52 rounded-md border border-border bg-popover p-1 shadow-lg"><Button variant="ghost" className="w-full justify-start text-xs" onClick={()=>{const id=s.duplicateDoc(doc.id);if(id)navigate({to:'/',search:{doc:id}});setMore(false)}}><Copy/>Duplicate</Button><Button variant="ghost" className="w-full justify-start text-xs" onClick={exportJson}><Download/>Export JSON</Button><Button variant="ghost" className="w-full justify-start text-xs" onClick={()=>fileInput.current?.click()}><Upload/>Import JSON</Button><Button variant="ghost" className="w-full justify-start text-xs" onClick={()=>{const blob=new Blob([blocks.map(b=>stripHtml(b.text)+(b.rows?'\n'+b.rows.map(r=>r.join('\t')).join('\n'):'')).join('\n\n')],{type:'text/plain'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=doc.title+'.txt';a.click();URL.revokeObjectURL(url);setMore(false)}}><FileText/>Export text</Button><Button variant="ghost" className="w-full justify-start text-xs text-destructive" onClick={()=>{s.trashDoc(doc.id);navigate({to:'/',search:{}});setMore(false)}}><Trash2/>Move to trash</Button></div>}
 {documents&&<div className="absolute left-5 top-16 z-20 w-72 rounded-md border border-border bg-popover p-2 shadow-lg">{s.docs.filter(d=>!d.trashed).map(d=><div className="flex items-center" key={d.id}><Link to="/" search={{doc:d.id}} onClick={()=>setDocuments(false)} className="flex-1 truncate rounded px-3 py-2 text-xs hover:bg-accent">{d.title}</Link><Button title="Favorite document" aria-label="Favorite document" size="icon" variant="ghost" onClick={()=>s.toggleFavorite(d.id)}><Star className={d.favorite?'fill-primary text-primary':''}/></Button></div>)}<Button size="sm" className="mt-2 w-full" onClick={make}><Plus/>New document</Button></div>}
 <input ref={fileInput} type="file" accept="application/json,.json" className="hidden" aria-label="Import a CollabSpace JSON file" onChange={e=>{const f=e.target.files?.[0];if(f)importJson(f);e.target.value=''}}/>
 </header>
 <div className="flex min-h-[58px] flex-wrap items-center gap-1 border-b border-border px-4 lg:px-7"><Button title="Undo" aria-label="Undo" variant="ghost" size="icon" disabled={!s.undo[doc.id]?.length} onClick={()=>s.undoDoc(doc.id)}><Undo2/></Button><Button title="Redo" aria-label="Redo" variant="ghost" size="icon" disabled={!s.redo[doc.id]?.length} onClick={()=>s.redoDoc(doc.id)}><Redo2/></Button><div className="mx-2 h-5 border-l border-border"/><select aria-label="Block format" className="w-24 bg-transparent text-xs outline-none" value={active?.type??'p'} onChange={e=>{if(selected)s.updateBlock(doc.id,selected,{type:e.target.value as BlockType},false);else add(e.target.value as BlockType)}}><option value="p">Normal text</option><option value="h1">Heading 1</option><option value="h2">Heading 2</option><option value="h3">Heading 3</option><option value="bullet">Bullet list</option><option value="numbered">Numbered list</option><option value="check">Checklist</option><option value="quote">Quote</option><option value="code">Code</option></select><div className="mx-2 h-5 border-l border-border"/>{[{icon:Bold,cmd:'bold',label:'Bold'},{icon:Italic,cmd:'italic',label:'Italic'},{icon:Underline,cmd:'underline',label:'Underline'},{icon:Strikethrough,cmd:'strikeThrough',label:'Strikethrough'}].map(f=><Button key={f.cmd} title={f.label} aria-label={f.label} size="icon" variant="ghost" className="size-8" onMouseDown={e=>e.preventDefault()} onClick={()=>format(f.cmd)}><f.icon/></Button>)}<Button title="Insert link" aria-label="Insert link" size="icon" variant="ghost" onMouseDown={e=>e.preventDefault()} onClick={()=>{const url=prompt('Link URL');if(url&&/^https?:\/\//i.test(url)){document.execCommand('createLink',false,url);format('')}}}><Link2/></Button><div className="mx-2 hidden h-5 border-l border-border lg:block"/>{[{icon:List,type:'bullet',label:'Bullet list'},{icon:ListOrdered,type:'numbered',label:'Numbered list'},{icon:Table2,type:'table',label:'Insert table'}].map(f=><Button key={f.type} title={f.label} aria-label={f.label} size="icon" variant="ghost" className="hidden size-8 lg:inline-flex" onClick={()=>add(f.type as BlockType)}><f.icon/></Button>)}<Button title="Document outline" aria-label="Document outline" size="icon" variant="ghost" className={outline?'text-primary bg-accent':''} onClick={()=>setOutline(!outline)}><ListTree/></Button><div className="ml-auto flex items-center gap-1"><Button size="sm" variant="ghost" className={`text-[11px] ${suggesting?'text-primary bg-accent':''}`} onClick={()=>setSuggesting(!suggesting)}><span className={`size-1.5 rounded-full ${suggesting?'bg-primary':'bg-muted-foreground'}`}/>{suggesting?'Suggesting':'Editing'}<ChevronDown size={12}/></Button><Button title="Comments" aria-label="Open comments" size="icon" variant="ghost" onClick={()=>show('comments')}><MessageSquare/></Button><Button title="Version history" aria-label="Open history" size="icon" variant="ghost" onClick={()=>show('history')}><History/></Button></div></div>
 <div className="flex"><div className="min-w-0 flex-1"><div className="mx-auto max-w-[820px] px-8 pb-24 pt-9 lg:px-14 lg:pt-11"><div className="mb-6 flex items-center justify-between text-[10px] text-muted-foreground"><span className="flex items-center gap-2"><span className="rounded bg-accent px-2 py-1 font-semibold text-primary">WORKSPACE NOTES</span><span>Updated today</span></span><Button title="Favorite document" aria-label="Favorite document" size="icon" variant="ghost" onClick={()=>s.toggleFavorite(doc.id)}><Star size={17} className={doc.favorite?'fill-primary text-primary':''}/></Button></div>
 <div className="document-content text-[13px]">{blocks.map((b,index)=><div id={b.id} key={b.id} className={`doc-block group ${selected===b.id?'selected-block':''}`}><div className="block-handle absolute -left-8 top-1 flex flex-col"><Button title="Insert block below" aria-label="Insert block below" size="icon" variant="ghost" className="size-6" onClick={()=>{const id=s.insertBlock(doc.id,b.id,'p');setSelected(id)}}><Plus size={13}/></Button><Button title="Delete block" aria-label="Delete block" size="icon" variant="ghost" className="size-6" onClick={()=>s.deleteBlock(doc.id,b.id)}><Trash2 size={12}/></Button></div>
 {b.type==='divider'?<hr className="my-5"/>:b.type==='table'?<div className="my-5 overflow-x-auto">{selected===b.id&&<div className="mb-2 flex flex-wrap items-center gap-1 rounded-md border border-border bg-muted px-2 py-1.5"><span className="mr-1 text-[10px] font-bold text-muted-foreground"><Table2 size={12} className="inline"/>Table tools</span><Button size="sm" variant="ghost" className="h-7 text-[10px]" onClick={()=>s.tableOp(doc.id,b.id,'row-above',0,0)}>Row above</Button><Button size="sm" variant="ghost" className="h-7 text-[10px]" onClick={()=>{const idx=b.rows&&active?tableRowOf(b):0;s.tableOp(doc.id,b.id,'row-below',idx,0)}}>Row below</Button><Button size="sm" variant="ghost" className="h-7 text-[10px]" onClick={()=>{if(b.rows&&b.rows.length>1&&(confirm('Delete this table row?')))s.tableOp(doc.id,b.id,'row-delete',tableRowOf(b),0)}} disabled={!b.rows||b.rows.length<=1}>Delete row</Button><span className="mx-1 h-4 border-l border-border"/><Button size="sm" variant="ghost" className="h-7 text-[10px]" onClick={()=>s.tableOp(doc.id,b.id,'col-left',0,0)}>Column left</Button><Button size="sm" variant="ghost" className="h-7 text-[10px]" onClick={()=>s.tableOp(doc.id,b.id,'col-right',0,tableColOf(b))}>Column right</Button><Button size="sm" variant="ghost" className="h-7 text-[10px]" onClick={()=>{if(b.rows&&Math.max(...b.rows.map(r=>r.length))>1&&confirm('Delete this table column?'))s.tableOp(doc.id,b.id,'col-delete',0,tableColOf(b))}} disabled={!b.rows||Math.max(...(b.rows??[[]]).map(r=>r.length))<=1}>Delete column</Button></div>}<table className="w-full border-collapse text-left text-xs"><tbody>{b.rows?.map((row,r)=><tr key={r}>{row.map((cell,c)=><td key={c} className={`border border-border p-2 ${r===0?'bg-muted font-bold':''}`}><input aria-label={`Table row ${r+1} column ${c+1}`} data-cell={`${b.id}:${r}:${c}`} className="min-w-20 w-full bg-transparent outline-none" value={cell} onFocus={()=>setSelected(b.id)} onChange={e=>s.updateBlock(doc.id,b.id,{rows:b.rows?.map((rr,ri)=>rr.map((cc,ci)=>ri===r&&ci===c?e.target.value:cc))},false)} onKeyDown={e=>{const move=(dr:number,dc:number)=>{const t=document.querySelector<HTMLInputElement>(`input[data-cell="${b.id}:${r+dr}:${c+dc}"]`);if(t){e.preventDefault();t.focus();t.select()}};if(e.key==='ArrowUp')move(-1,0);else if(e.key==='ArrowDown'||e.key==='Enter')move(1,0);else if(e.key==='ArrowLeft'&&!e.currentTarget.selectionStart)move(0,-1);else if(e.key==='ArrowRight'&&e.currentTarget.selectionEnd===cell.length)move(0,1)}}/></td>)}</tr>)}</tbody></table><Button size="sm" variant="ghost" className="mt-1 text-muted-foreground" onClick={()=>s.tableOp(doc.id,b.id,'row-below',(b.rows?.length??1)-1,0)}><Plus/>Add row</Button></div>:<div className="flex items-start gap-3">{b.type==='check'&&<input aria-label={stripHtml(b.text)} type="checkbox" className="mt-2 accent-primary" checked={b.checked??false} onChange={e=>s.updateBlock(doc.id,b.id,{checked:e.target.checked},false)}/>} {b.type==='bullet'&&<span className="ml-1 text-primary">•</span>}{b.type==='numbered'&&<span className="min-w-4 text-muted-foreground">{blocks.slice(0,index+1).filter(x=>x.type==='numbered').length}.</span>}<div className={`min-w-0 flex-1 ${b.checked?'text-muted-foreground line-through':''}`}><TextBlock block={b} docId={doc.id} onFocus={()=>setSelected(b.id)} suggesting={suggesting}/></div></div>}
 </div>)}</div><Button variant="ghost" className="mt-6 text-xs text-muted-foreground" onClick={()=>add('p')}><Plus/>Add a block</Button>
 <div className="mt-9 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-5 text-[10px] text-muted-foreground"><span>{words} {words===1?'word':'words'} · {blocks.length} blocks</span><Link to="/merge" className="flex items-center gap-1 text-primary">Explore the merge visualizer<ArrowUpRight size={12}/></Link></div></div></div>{outline&&<div className="fixed inset-0 z-10" onClick={()=>setOutline(false)}/>}{outline&&<nav aria-label="Document outline" className="absolute right-16 top-[134px] z-20 w-64 rounded-md border border-border bg-popover p-3 shadow-lg max-lg:left-4 max-lg:right-4 max-lg:w-auto"><div className="mb-3 flex items-center justify-between"><h2 className="text-xs font-bold">Outline</h2><Button aria-label="Close outline" size="icon" variant="ghost" className="size-6" onClick={()=>setOutline(false)}><Trash2 size={12} className="hidden"/></Button></div>{headings.length?headings.map(h=><button key={h.id} onClick={()=>gotoBlock(h.id)} className="block w-full truncate rounded px-2 py-1.5 text-left text-xs hover:bg-accent" style={{paddingLeft:`${8+(h.type==='h1'?0:h.type==='h2'?10:20)}px`}}><span className="font-semibold">{h.type.toUpperCase()}</span> {stripHtml(h.text)||'(empty heading)'}</button>):<p className="py-4 text-center text-xs text-muted-foreground">No headings yet. Add Heading 1–3 blocks to build the outline.</p>}</nav>}{panel&&<ReviewPanel docId={doc.id} tab={panel} setTab={setPanel} blockId={selected} close={()=>setPanel(null)} onGoto={gotoBlock}/>}</div>
 <div className="fixed bottom-4 right-5 flex items-center gap-2 rounded-md border border-border bg-background px-3 py-2 shadow-sm"><span className={`size-1.5 rounded-full ${s.simAuto&&!s.simPaused?'bg-destructive':'bg-primary'}`}/><span className="text-[10px] text-muted-foreground">{s.collaborators.filter(c=>c.joined).length+1} in this session{s.simAuto&&!s.simPaused?' · auto simulation running':''}</span><Button aria-label="Open presence" title="Presence" size="icon" variant="ghost" className="size-6" onClick={()=>show('presence')}><Users size={14}/></Button></div>
 </>;
}

/** Row/column of the currently focused table cell, used by the table tools. */
function tableRowOf(b: Block) {
  const el = document.activeElement as HTMLInputElement | null;
  if (el?.dataset.cell?.startsWith(`${b.id}:`)) return Number(el.dataset.cell.split(':')[1]) || 0;
  return 0;
}
function tableColOf(b: Block) {
  const el = document.activeElement as HTMLInputElement | null;
  if (el?.dataset.cell?.startsWith(`${b.id}:`)) return Number(el.dataset.cell.split(':')[2]) || 0;
  return Math.max(...(b.rows?.[0]?.length ? [b.rows[0].length - 1] : [0]));
}
