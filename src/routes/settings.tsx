import { createFileRoute } from '@tanstack/react-router';
import { Workspace } from '@/components/collabspace/workspace';
import { SettingsPage } from '@/components/collabspace/utility-pages';
import { pageHead } from '@/lib/page-head';
export const Route = createFileRoute('/settings')({
  head: () => pageHead('Settings', 'Manage your CollabSpace appearance and local demo data.'),
  component: Page,
});
function Page() { return <Workspace><SettingsPage/></Workspace> }
