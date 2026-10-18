import { createFileRoute } from '@tanstack/react-router';
import { Workspace } from '@/components/collabspace/workspace';
import { AlgorithmsPage } from '@/components/collabspace/utility-pages';
import { pageHead } from '@/lib/page-head';
export const Route = createFileRoute('/algorithms')({
  head: () => pageHead('Behind the algorithms', 'Explore the deterministic merge and explainable ranking algorithms.'),
  component: Page,
});
function Page() { return <Workspace><AlgorithmsPage/></Workspace> }
