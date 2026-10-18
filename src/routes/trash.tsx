import { createFileRoute } from '@tanstack/react-router';
import { Workspace } from '@/components/collabspace/workspace';
import { TrashPage } from '@/components/collabspace/utility-pages';
import { pageHead } from '@/lib/page-head';
export const Route = createFileRoute('/trash')({
  head: () => pageHead('Trash', 'Restore or permanently delete your discarded documents.'),
  component: Page,
});
function Page() { return <Workspace><TrashPage/></Workspace> }
