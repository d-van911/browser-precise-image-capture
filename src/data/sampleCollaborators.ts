import type { Collaborator } from "@/lib/types";

export const CURRENT_USER = { id: "me", name: "You", initials: "YO", role: "Owner", color: "var(--collab-me)" };

export const sampleCollaborators = (): Collaborator[] => [
  { id: "ava", name: "Ava Patel", initials: "AP", role: "Editor", color: "var(--collab-1)", status: "online", activity: "viewing", activeBlockId: null, lastActive: 0, joined: true },
  { id: "ben", name: "Ben Okoro", initials: "BO", role: "Reviewer", color: "var(--collab-2)", status: "online", activity: "reviewing", activeBlockId: null, lastActive: 0, joined: true },
  { id: "chloe", name: "Chloé Martin", initials: "CM", role: "Editor", color: "var(--collab-3)", status: "idle", activity: "away", activeBlockId: null, lastActive: 0, joined: false },
  { id: "dev", name: "Dev Kapoor", initials: "DK", role: "Commenter", color: "var(--collab-4)", status: "offline", activity: "away", activeBlockId: null, lastActive: 0, joined: false },
  { id: "elena", name: "Elena Rossi", initials: "ER", role: "Viewer", color: "var(--collab-5)", status: "offline", activity: "away", activeBlockId: null, lastActive: 0, joined: false },
];
