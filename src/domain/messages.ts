export const EDIT_WINDOW_MS = 15 * 60 * 1000;

export function canEdit(createdAt: string, now: Date = new Date()): boolean {
  const created = new Date(createdAt.replace(" ", "T") + (createdAt.endsWith("Z") ? "" : "Z")).getTime();
  return now.getTime() - created <= EDIT_WINDOW_MS;
}

export function countUnread(totalAfter: number): number {
  return Math.max(0, totalAfter);
}
