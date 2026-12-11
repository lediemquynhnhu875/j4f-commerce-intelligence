import type { Action } from "@/types/api";

export const priorityTones: Record<string, string> = {
  now: "red", next: "amber", later: "blue", reference: "green",
};

/** The readable headline, unless the seller renamed the task. */
export function actionTitle(
  action: Pick<Action, "title" | "guidance"> & { original_suggestion_json?: Record<string, unknown> },
) {
  const original = action.original_suggestion_json?.action;
  const renamed = typeof original === "string" && original !== action.title;
  return action.guidance && !renamed ? action.guidance.headline : action.title;
}
