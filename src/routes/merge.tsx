import { createFileRoute } from '@tanstack/react-router';
import { Workspace } from '@/components/collabspace/workspace';
import { MergeStudio } from '@/components/collabspace/merge-studio';
import { pageHead } from '@/lib/page-head';
export const Route = createFileRoute('/merge')({
  head: () => pageHead('Merge visualizer', 'Replay concurrent operations and inspect deterministic conflict resolution.'),
  component: Page,
});
function Page() { return <Workspace><MergeStudio/></Workspace> }
