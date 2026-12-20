import type { RecurringTemplate } from './api';

/** Apply or roll back a single bill without replacing other optimistic changes. */
export function setTemplatePaused(
  templates: RecurringTemplate[],
  id: string,
  paused: boolean,
): RecurringTemplate[] {
  return templates.map((template) => (template.id === id ? { ...template, paused } : template));
}
