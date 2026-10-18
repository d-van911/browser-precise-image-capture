import { createFileRoute } from '@tanstack/react-router';
import { Workspace } from '@/components/collabspace/workspace';
import { RecommendationStudio } from '@/components/collabspace/recommendation-studio';
import { pageHead } from '@/lib/page-head';
export const Route = createFileRoute('/recommendations')({
  head: () => pageHead('Recommendation studio', 'Discover posts with transparent weighted recommendation scores.'),
  component: Page,
});
function Page() { return <Workspace><RecommendationStudio/></Workspace> }
