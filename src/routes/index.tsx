import { createFileRoute } from '@tanstack/react-router';
import { Workspace } from '@/components/collabspace/workspace';
import { Editor } from '@/components/collabspace/editor';
import { pageHead } from '@/lib/page-head';
export const Route = createFileRoute('/')({
  validateSearch: (search: Record<string, unknown>): {doc?: string} => ({doc: typeof search['doc'] === 'string' ? search['doc'] : undefined}),
  head: () => pageHead('Documents', 'Your collaborative document workspace.'),
  component: Page,
});
function Page() { const {doc}=Route.useSearch(); return <Workspace><Editor docId={doc}/></Workspace> }
