import { useMemo, useState } from 'react';
import { FlaskConical, Check, AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { mergeOperations, fingerprint } from '@/lib/collaboration/mergeEngine';
import { stripHtml } from '@/lib/collaboration/operations';
import type { Operation } from '@/lib/collaboration/operations';
import type { Block } from '@/lib/types';
import { Avatar } from './workspace';

type OpKind = 'none' | 'insert_text' | 'delete_text' | 'replace_text' | 'update_cell';

interface ClientSpec {
  kind: OpKind;
  offset: number;
  length: number;
  text: string;
  row: number;
  col: number;
  value: string;
}

const emptySpec: ClientSpec = { kind: 'none', offset: 0, length: 0, text: '', row: 1, col: 1, value: '' };

const baseBlocks = (baseText: string): Block[] => [
  { id: 'ch', type: 'h2', text: 'Custom base' },
  { id: 'cp', type: 'p', text: baseText },
  { id: 'ct', type: 'table', text: '', rows: [['Task', 'Owner'], ['Merge', 'You']] },
];

function buildOp(clientId: string, spec: ClientSpec): Operation | null {
  if (spec.kind === 'none') return null;
  const common = { id: `${clientId}:11`, clientId, lamport: 11, baseVersion: 10, target: spec.kind === 'update_cell' ? 'ct' : 'cp' };
  if (spec.kind === 'insert_text') return { ...common, type: 'insert_text', payload: { offset: spec.offset, text: spec.text } };
  if (spec.kind === 'delete_text') return { ...common, type: 'delete_text', payload: { offset: spec.offset, length: spec.length } };
  if (spec.kind === 'replace_text') return { ...common, type: 'update_block', payload: { text: spec.text } };
  return { ...common, type: 'update_cell', payload: { row: spec.row, col: spec.col, value: spec.value } };
}

/** Client-side custom scenario builder for the merge lab (Issue 11). */
export function CustomLab() {
  const [baseText, setBaseText] = useState('The custom lab builds real operations and feeds them to the real engine.');
  const [a, setA] = useState<ClientSpec>({ ...emptySpec, kind: 'insert_text', offset: 0, text: 'A wrote this. ' });
  const [b, setB] = useState<ClientSpec>({ ...emptySpec, kind: 'insert_text', offset: 12, text: ' B wrote this.' });
  const [reversed, setReversed] = useState(false);
  const [duplicate, setDuplicate] = useState(false);
  const [invalid, setInvalid] = useState(false);

  const result = useMemo(() => {
    const ops: Operation[] = [];
    const oa = buildOp('A', a);
    const ob = buildOp('B', b);
    if (oa) ops.push(oa);
    if (ob) ops.push(ob);
    if (invalid) {
      // Malformed on purpose: a negative delete offset is rejected by operation validation.
      ops.push({ id: 'Z:99', clientId: 'Z', lamport: 11, baseVersion: 10, target: 'cp', type: 'delete_text', payload: { offset: -3, length: 5 } });
    }
    const arrival = reversed ? [...ops].reverse() : ops;
    const delivered = duplicate && oa ? [...arrival, oa] : arrival;
    return mergeOperations(baseBlocks(baseText), 10, delivered);
  }, [a, b, reversed, duplicate, invalid, baseText]);

  const forward = useMemo(() => {
    const ops: Operation[] = [];
    const oa = buildOp('A', a);
    const ob = buildOp('B', b);
    if (oa) ops.push(oa);
    if (ob) ops.push(ob);
    if (invalid) ops.push({ id: 'Z:99', clientId: 'Z', lamport: 11, baseVersion: 10, target: 'cp', type: 'delete_text', payload: { offset: -3, length: 5 } });
    return mergeOperations(baseBlocks(baseText), 10, ops);
  }, [a, b, invalid, baseText]);

  const converged = fingerprint(result.blocks) === fingerprint(forward.blocks);
  const specEditor = (clientId: string, spec: ClientSpec, set: (s: ClientSpec) => void) => (
    <div className="rounded-md border border-border p-3">
      <div className="flex items-center gap-2"><Avatar name={`Client ${clientId}`} index={clientId === 'A' ? 1 : 2} /><p className="text-xs font-bold">Client {clientId}</p></div>
      <div className="mt-3 grid gap-2">
        <label className="flex items-center justify-between gap-2 text-[11px]">Operation<select aria-label={`Client ${clientId} operation`} className="rounded border border-input bg-background p-1.5 text-xs" value={spec.kind} onChange={e => set({ ...emptySpec, kind: e.target.value as OpKind, text: spec.text, value: spec.value })}>{(['none', 'insert_text', 'delete_text', 'replace_text', 'update_cell'] as const).map(k => <option key={k} value={k}>{k === 'none' ? 'No edit' : k === 'insert_text' ? 'Insert text' : k === 'delete_text' ? 'Delete text' : k === 'replace_text' ? 'Replace paragraph' : 'Edit table cell'}</option>)}</select></label>
        {spec.kind === 'insert_text' && <><label className="text-[11px]">Text<input aria-label={`Client ${clientId} inserted text`} className="mt-1 w-full rounded border border-input bg-background p-1.5 text-xs" value={spec.text} onChange={e => set({ ...spec, text: e.target.value })} /></label><label className="flex justify-between gap-2 text-[11px]">Offset<input aria-label={`Client ${clientId} offset`} type="number" min={0} className="w-20 rounded border border-input bg-background p-1.5 text-xs" value={spec.offset} onChange={e => set({ ...spec, offset: Math.max(0, Number(e.target.value)) })} /></label></>}
        {spec.kind === 'delete_text' && <><label className="flex justify-between gap-2 text-[11px]">Offset<input aria-label={`Client ${clientId} delete offset`} type="number" min={0} className="w-20 rounded border border-input bg-background p-1.5 text-xs" value={spec.offset} onChange={e => set({ ...spec, offset: Math.max(0, Number(e.target.value)) })} /></label><label className="flex justify-between gap-2 text-[11px]">Length<input aria-label={`Client ${clientId} delete length`} type="number" min={0} className="w-20 rounded border border-input bg-background p-1.5 text-xs" value={spec.length} onChange={e => set({ ...spec, length: Math.max(0, Number(e.target.value)) })} /></label></>}
        {spec.kind === 'replace_text' && <label className="text-[11px]">New paragraph<input aria-label={`Client ${clientId} replacement`} className="mt-1 w-full rounded border border-input bg-background p-1.5 text-xs" value={spec.text} onChange={e => set({ ...spec, text: e.target.value })} /></label>}
        {spec.kind === 'update_cell' && <><label className="flex justify-between gap-2 text-[11px]">Row / column<input aria-label={`Client ${clientId} row`} type="number" min={0} max={1} className="w-16 rounded border border-input bg-background p-1.5 text-xs" value={spec.row} onChange={e => set({ ...spec, row: Math.max(0, Math.min(1, Number(e.target.value))) })} /><input aria-label={`Client ${clientId} column`} type="number" min={0} max={1} className="w-16 rounded border border-input bg-background p-1.5 text-xs" value={spec.col} onChange={e => set({ ...spec, col: Math.max(0, Math.min(1, Number(e.target.value))) })} /></label><label className="text-[11px]">Cell value<input aria-label={`Client ${clientId} cell value`} className="mt-1 w-full rounded border border-input bg-background p-1.5 text-xs" value={spec.value} onChange={e => set({ ...spec, value: e.target.value })} /></label></>}
      </div>
    </div>
  );

  return <section className="rounded-lg border border-border p-5">
    <div className="mb-4 flex items-center gap-2"><FlaskConical size={18} className="text-primary" /><h2 className="text-sm font-bold">Custom experiment</h2><p className="text-[10px] text-muted-foreground">Real operations, real engine output — nothing precomputed.</p></div>
    <div className="grid gap-4 lg:grid-cols-2">
      <div>
        <label className="text-[11px] font-bold">Shared base paragraph<input aria-label="Custom base text" className="mt-1 w-full rounded border border-input bg-background p-2 text-xs" value={baseText} onChange={e => setBaseText(e.target.value)} /></label>
        <p className="mb-3 mt-1 text-[10px] text-muted-foreground">Base version 10. A table block “ct” is also present for cell edits.</p>
        <div className="grid gap-3 sm:grid-cols-2">{specEditor('A', a, setA)}{specEditor('B', b, setB)}</div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button size="sm" variant={reversed ? 'default' : 'outline'} onClick={() => setReversed(!reversed)}>{reversed ? 'Reversed arrival' : 'Forward arrival'}</Button>
          <Button size="sm" variant={duplicate ? 'default' : 'outline'} onClick={() => setDuplicate(!duplicate)}>Deliver A twice</Button>
          <Button size="sm" variant={invalid ? 'default' : 'outline'} onClick={() => setInvalid(!invalid)}>Inject invalid op</Button>
        </div>
      </div>
      <div>
        <div className="mb-3 grid grid-cols-2 gap-2 text-center sm:grid-cols-4">
          <div className="rounded-md bg-muted p-2"><p className="text-lg font-extrabold">{result.applied.length}</p><p className="text-[9px] uppercase text-muted-foreground">Applied</p></div>
          <div className="rounded-md bg-muted p-2"><p className="text-lg font-extrabold">{result.duplicates.length}</p><p className="text-[9px] uppercase text-muted-foreground">Duplicates</p></div>
          <div className="rounded-md bg-muted p-2"><p className="text-lg font-extrabold">{result.conflicts.length}</p><p className="text-[9px] uppercase text-muted-foreground">Conflicts</p></div>
          <div className="rounded-md bg-muted p-2"><p className="text-lg font-extrabold">{result.blocks.filter(b => !b.deleted).length}</p><p className="text-[9px] uppercase text-muted-foreground">Blocks</p></div>
        </div>
        <div className={`mb-3 flex items-center gap-2 rounded-md p-3 text-xs ${converged ? 'bg-accent text-primary' : 'border border-destructive text-destructive'}`}>{converged ? <Check size={14} /> : <AlertTriangle size={14} />}{converged ? 'Forward and reversed arrival converge to the same document.' : 'Arrival order mismatch — inspect the engine log.'}</div>
        <div className="rounded-md border border-border p-3 text-xs leading-6"><p className="mb-2 font-bold">Resulting paragraph</p><p>{stripHtml(result.blocks.find(x => x.id === 'cp')?.text ?? '')}</p><p className="mb-2 mt-3 font-bold">Resulting table</p><table className="w-full text-[11px]"><tbody>{result.blocks.find(x => x.id === 'ct')?.rows?.map((row, i) => <tr key={i}>{row.map((c, j) => <td key={j} className="border border-border p-1.5">{c}</td>)}</tr>)}</tbody></table></div>
        <div className="mt-3 max-h-40 overflow-y-auto rounded-md bg-muted p-3 font-mono text-[10px] leading-5">{result.events.map(e => <div key={e.seq}><span className="mr-2 font-bold text-primary">{e.kind}</span>{e.message}</div>)}</div>
      </div>
    </div>
  </section>;
}
