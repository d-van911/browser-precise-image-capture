import { useEffect, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from '@tanstack/react-router';
import { Layers, FileText, GitMerge, Compass, Settings, Trash2, Plus, Search, ChevronDown, Star, Menu, ArrowUpRight, PanelLeftClose } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useStore, startPersistence } from '@/lib/store';

export function Avatar({name, index=0}: {name:string; index?:number}) { return <span className={`avatar-tone-${index%4} inline-flex size-8 shrink-0 items-center justify-center rounded-full text-[10px] font-extrabold ring-2 ring-background`}>{name.split(' ').map(x=>x[0]).slice(0,2).join('')}</span> }
export function Workspace({children}: {children:ReactNode}) {
 const s=useStore(); const location=useLocation(); const navigate=useNavigate(); const [menu,setMenu]=useState(false); const [search,setSearch]=useState('');
 useEffect(()=>{if(!useStore.getState().hydrated)s.hydrate(); return startPersistence()},[]);
 useEffect(()=>{document.documentElement.classList.toggle('dark',s.theme==='dark')},[s.theme]);
 const nav=[{to:'/' as const,label:'Documents',icon:FileText},{to:'/merge' as const,label:'Merge visualizer',icon:GitMerge},{to:'/recommendations' as const,label:'Recommendation studio',icon:Compass}];
 const makeDoc=()=>{const id=s.createDoc();navigate({to:'/',search:{doc:id}});setMenu(false)};
 return <div className="flex min-h-screen bg-background text-foreground">
 {menu&&<div className="fixed inset-0 z-30 bg-foreground/20 md:hidden" onClick={()=>setMenu(false)}/>}
 <aside className={`workspace-sidebar fixed inset-y-0 left-0 z-40 flex w-[248px] flex-col border-r border-border px-4 py-6 md:sticky md:top-0 md:h-screen md:shrink-0 ${menu?'flex':'hidden md:flex'}`}>
 <Link to="/" className="mb-8 flex items-center gap-2.5 px-2 text-xl font-extrabold"><span className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground"><Layers size={20}/></span>CollabSpace</Link>
 <div className="mb-5 flex items-center gap-3 rounded-md border border-border bg-background p-3"><span className="flex size-8 items-center justify-center rounded bg-accent text-primary text-xs font-bold">MP</span><select aria-label="Workspace" className="w-full bg-transparent text-xs font-semibold outline-none" value={s.workspace} onChange={e=>s.setWorkspace(e.target.value)}><option value="academic">Mini Project</option><option value="personal">Personal Notes</option></select></div>
 <label className="mb-5 flex items-center gap-2 rounded-md border border-border bg-background px-3 py-2.5"><Search size={15} className="text-muted-foreground"/><input aria-label="Search documents" placeholder="Search workspace…" className="min-w-0 w-full bg-transparent text-xs outline-none" value={search} onChange={e=>setSearch(e.target.value)}/></label>
 <nav className="space-y-1">{nav.map(n=><Link key={n.to} to={n.to} className={`flex items-center gap-3 rounded-md px-3 py-2.5 text-[12px] font-semibold ${location.pathname===n.to?'nav-active':'text-muted-foreground hover:bg-muted'}`}><n.icon size={17}/>{n.label}{n.to==='/recommendations'&&<span className="ml-auto rounded bg-background px-1.5 py-0.5 text-[8px] text-primary">LAB</span>}</Link>)}</nav>
 <div className="mt-7 flex items-center justify-between px-3 text-[10px] font-bold uppercase text-muted-foreground">Your documents<Button title="New document" aria-label="New document" variant="ghost" size="icon" className="size-6" onClick={makeDoc}><Plus size={14}/></Button></div>
 <div className="mt-2 space-y-1">{s.docs.filter(d=>!d.trashed&&d.workspace===s.workspace&&d.title.toLowerCase().includes(search.toLowerCase())).map(d=><Link key={d.id} to="/" search={{doc:d.id}} onClick={()=>setMenu(false)} className="flex items-center gap-2 rounded-md px-3 py-2 text-[11px] text-muted-foreground hover:bg-accent"><FileText size={14} className="shrink-0"/><span className="truncate">{d.title}</span>{d.favorite&&<Star className="ml-auto shrink-0 text-primary" size={11}/>}</Link>)}</div>
 <Button className="mt-4 justify-start text-xs" variant="ghost" onClick={makeDoc}><Plus/>New document</Button>
 <div className="mt-auto pt-12"><div className="mb-6 border-l-2 border-primary pl-3"><p className="text-xs font-bold">A little space. Big ideas.</p><p className="mt-1 text-[10px] text-muted-foreground">Your local collaboration sandbox.</p></div><Link to="/algorithms" className="flex items-center gap-2 px-3 py-2 text-xs text-muted-foreground">Behind the algorithms<ArrowUpRight size={13}/></Link><Link to="/trash" className="flex items-center gap-3 px-3 py-2 text-xs text-muted-foreground"><Trash2 size={16}/>Trash</Link><Link to="/settings" className="flex items-center gap-3 px-3 py-2 text-xs text-muted-foreground"><Settings size={16}/>Settings</Link><div className="mt-5 flex items-center gap-3 border-t border-border pt-5"><Avatar name="You"/><div><p className="text-xs font-semibold">Your workspace</p><p className="mt-1 text-[10px] text-muted-foreground">Local demo · Owner</p></div><ChevronDown size={13} className="ml-auto"/></div></div>
 </aside>
 <main className="min-w-0 flex-1"><div className="flex h-10 items-center gap-2 border-b border-border px-4 md:hidden"><Button aria-label="Open navigation" variant="ghost" size="icon" onClick={()=>setMenu(!menu)}><Menu/></Button><span className="text-xs font-bold">CollabSpace</span></div>{s.hydrated?children:<div className="p-12 text-sm text-muted-foreground">Opening workspace…</div>}</main>
 </div>
}
