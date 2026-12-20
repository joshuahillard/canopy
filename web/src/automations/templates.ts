import type { AutomationTrigger } from './model';

export const AUTOMATION_TEMPLATE_CATEGORIES = [
  { id: 'popular', label: 'Popular' },
  { id: 'briefs', label: 'Briefs' },
  { id: 'watches', label: 'Event watches' },
  { id: 'checks', label: 'Checks' },
] as const;

export type TemplateCategoryId = (typeof AUTOMATION_TEMPLATE_CATEGORIES)[number]['id'];
export type TemplateIcon = 'Search' | 'TriangleAlert' | 'FileText' | 'CircleCheck' | 'Lock' | 'GitPullRequest' | 'Inbox' | 'Gauge' | 'Terminal' | 'NotebookPen';

export interface AutomationTemplate {
  id: string;
  category: Exclude<TemplateCategoryId, 'popular'>;
  popular?: boolean;
  icon: TemplateIcon;
  name: string;
  description: string;
  prompt: string;
  trigger: Pick<AutomationTrigger, 'kind' | 'event'> & Partial<Pick<AutomationTrigger, 'scheduleKind' | 'time' | 'dayOfWeek' | 'minute'>>;
  triggerLabel: string;
}

const weekdays = (time: string): AutomationTemplate['trigger'] => ({ kind: 'time', event: 'schedule', scheduleKind: 'weekdays', time });
const weekly = (dayOfWeek: number, time: string): AutomationTemplate['trigger'] => ({ kind: 'time', event: 'schedule', scheduleKind: 'weekly', dayOfWeek, time });

export const AUTOMATION_TEMPLATES: AutomationTemplate[] = [
  {
    id: 'morning-brief', category: 'briefs', popular: true, icon: 'NotebookPen',
    name: 'Morning brief',
    description: 'Start the day with what changed, what is open and what needs a look.',
    prompt: 'Summarize what changed since yesterday in the work this Canopy looks after: new messages, open requests, updated tickets and anything due today. Do not change anything. Report back a brief of under 200 words that ends with the one thing to look at first.',
    trigger: weekdays('08:00'), triggerLabel: 'Every weekday at 08:00',
  },
  {
    id: 'week-brief', category: 'briefs', icon: 'FileText',
    name: 'Friday week brief',
    description: 'Write up what got done this week in plain language.',
    prompt: 'Read the work finished over the last seven days. Group it by area and write short notes in plain language that a reader outside the team would understand. Leave out small internal changes. Report back the notes as a short list, ready to paste into an update.',
    trigger: weekly(5, '16:00'), triggerLabel: 'Every Friday at 16:00',
  },
  {
    id: 'event-watch', category: 'watches', popular: true, icon: 'Inbox',
    name: 'Watch for new issues',
    description: 'Read each new issue and say what to do first.',
    prompt: 'Read the issue that was just opened. Say what it asks for, find the work it touches, and outline the smallest next step. Do not change anything. Report back the outline, any open questions, and whether it repeats an earlier issue.',
    trigger: { kind: 'github', event: 'issue_opened' }, triggerLabel: 'When an issue is opened',
  },
  {
    id: 'board-check', category: 'checks', popular: true, icon: 'CircleCheck',
    name: 'Board check',
    description: 'Look over the task board for stale, unowned or overdue cards.',
    prompt: 'Read the task board. List cards with no owner, no update in the last week, or a due date that has passed. Do not change any card. Report back the cards grouped by problem, each with the owner and the last update, and name the three that most need a nudge.',
    trigger: weekdays('09:00'), triggerLabel: 'Every weekday at 09:00',
  },
  {
    id: 'owed-reply-check', category: 'checks', popular: true, icon: 'Search',
    name: 'Owed-reply check',
    description: 'Find messages that are waiting on your answer.',
    prompt: 'Look through recent messages and threads for questions asked of me that have no reply yet. Skip anything already answered. Do not send anything. Report back each open question with who asked, how long it has waited and a one-line suggested answer.',
    trigger: weekdays('16:00'), triggerLabel: 'Every weekday at 16:00',
  },
];

export function templatesForCategory(id: TemplateCategoryId): AutomationTemplate[] {
  return id === 'popular' ? AUTOMATION_TEMPLATES.filter((t) => t.popular) : AUTOMATION_TEMPLATES.filter((t) => t.category === id);
}
