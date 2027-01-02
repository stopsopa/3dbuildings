/*
 * Addresses of the example app, and leaving a page without losing a change. Pure, the page and its tests use the same.
 */
export const TOOLS = ["editor", "tuner", "viewer"] as const;
export type ToolName = (typeof TOOLS)[number];

export function toolUrl(tool: ToolName, project: string | null): string {
  return project ? `/${tool}?project=${encodeURIComponent(project)}` : `/${tool}`;
}

/** tools for a directory anywhere on this machine, see directories.ts */
export const directoryUrl = (tool: ToolName, path: string): string =>
  `/directory/${tool}?path=${encodeURIComponent(path)}`;

/** the same for components, which put the key in */
export const projectUrl = (tool: ToolName): string => `/${tool}?project={key}`;

/** waits for the pending save. When it fails the browser itself asks whether to leave */
export async function leave(
  tool: { flush?: () => Promise<boolean> },
  url: string,
  go: (url: string) => void,
): Promise<void> {
  await tool.flush?.();
  go(url);
}
