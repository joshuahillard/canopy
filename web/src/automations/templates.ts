import type { AutomationTrigger } from './model';

export const AUTOMATION_TEMPLATE_CATEGORIES = [
  { id: 'popular', label: 'Popular' },
  { id: 'quality', label: 'Code quality' },
  { id: 'security', label: 'Security' },
  { id: 'review', label: 'Pull requests' },
  { id: 'intake', label: 'Issue intake' },
  { id: 'notes', label: 'Briefs & docs' },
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
    id: 'hunt-regressions', category: 'quality', popular: true, icon: 'Search',
    name: 'Hunt recent regressions',
    description: 'Read the last day of commits and look for changes that likely broke something.',
    prompt: 'Read the commits merged or pushed to the default branch in the last 24 hours. For each one, check whether it changes behavior that existing tests or callers rely on. Run the test suite and note any failures. Do not edit code. Report back the commits you judge risky, the file and line that worries you, and any failing tests.',
    trigger: weekdays('08:30'), triggerLabel: 'Every weekday at 08:30',
  },
  {
    id: 'fill-test-gaps', category: 'quality', icon: 'CircleCheck',
    name: 'Fill test gaps',
    description: 'Find code with no tests and write a few focused ones.',
    prompt: 'Find the three modules with the weakest test coverage that also change often. Write small, focused tests for their main behavior and their edge cases. Run the full suite and make sure it passes. Report back which modules you chose, the tests you added, and anything you could not test.',
    trigger: weekly(6, '10:00'), triggerLabel: 'Every Saturday at 10:00',
  },
  {
    id: 'prune-dead-code', category: 'quality', icon: 'Terminal',
    name: 'Prune dead code',
    description: 'Look for unused files, exports and flags and list what is safe to remove.',
    prompt: 'Search the repo for unused files, exports, functions, config flags and dependencies. Confirm each candidate has no callers, including dynamic imports and scripts. Do not delete anything. Report back a list of safe removals with the evidence for each, and a separate list of items you were unsure about.',
    trigger: weekly(0, '18:00'), triggerLabel: 'Every Sunday at 18:00',
  },
  {
    id: 'hunt-credentials', category: 'security', icon: 'Lock',
    name: 'Hunt hardcoded credentials',
    description: 'Look for keys, tokens and passwords committed to the repo or its history.',
    prompt: 'Search the working tree and the last 200 commits for API keys, tokens, passwords, private keys and connection strings. Check env example files and CI config as well. Do not print full secret values. Report back each finding with its file, commit and a masked sample, and say whether the secret needs to be rotated.',
    trigger: weekly(1, '07:00'), triggerLabel: 'Every Monday at 07:00',
  },
  {
    id: 'check-unsafe-input', category: 'security', icon: 'TriangleAlert',
    name: 'Check unsafe input handling',
    description: 'Trace user input to shell calls, queries, file paths and HTML output.',
    prompt: 'Trace every place user or network input reaches a shell command, SQL query, file path, deserializer or HTML output. Check that each one is validated or escaped. Do not change code. Report back each unsafe path with the file, line, how input reaches it and a suggested fix, ordered by severity.',
    trigger: weekly(3, '09:00'), triggerLabel: 'Every Wednesday at 09:00',
  },
  {
    id: 'second-look-prs', category: 'review', popular: true, icon: 'GitPullRequest',
    name: 'Second look at new PRs',
    description: 'Read each new pull request and leave notes before you do.',
    prompt: 'Read the diff of the pull request that was just opened. Check it for logic errors, missing tests, unclear names and changes outside the stated goal. Run the tests on the branch if you can. Report back a short list of problems ordered by importance, then a one-line verdict on whether it is ready to merge.',
    trigger: { kind: 'github', event: 'pull_request_opened' }, triggerLabel: 'When a pull request is opened',
  },
  {
    id: 'early-draft-notes', category: 'review', icon: 'GitPullRequest',
    name: 'Early notes on drafts',
    description: 'Give quick direction on a draft before it grows too large.',
    prompt: 'Read the draft pull request that was just opened. Judge whether the approach fits the codebase and whether the scope is too large for one PR. Skip style nitpicks. Report back the two or three decisions that matter most now, and any split you would suggest.',
    trigger: { kind: 'github', event: 'draft_opened' }, triggerLabel: 'When a draft pull request is opened',
  },
  {
    id: 'plan-new-issues', category: 'intake', popular: true, icon: 'Inbox',
    name: 'Turn issues into task plans',
    description: 'Read each new GitHub issue and outline how you would fix it.',
    prompt: 'Read the issue that was just opened. Find the code it points at and try to reproduce the problem if it is a bug. Outline the smallest change that would fix it, list the files involved and rate the effort as small, medium or large. Do not edit code. Report back the outline, any questions the issue leaves open, and whether it is a duplicate of an earlier issue.',
    trigger: { kind: 'github', event: 'issue_opened' }, triggerLabel: 'When an issue is opened',
  },
  {
    id: 'plan-linear-tickets', category: 'intake', icon: 'Inbox',
    name: 'Plan new Linear tickets',
    description: 'Draft an approach for every ticket created in Linear.',
    prompt: 'Read the Linear ticket that was just created. Find the parts of the repo it touches and write a short implementation plan with the steps in order. Flag anything that is vague or blocked by other work. Do not edit code. Report back the plan, the open questions and a size estimate.',
    trigger: { kind: 'linear', event: 'issue_created' }, triggerLabel: 'When a Linear issue is created',
  },
  {
    id: 'morning-brief', category: 'notes', popular: true, icon: 'NotebookPen',
    name: 'Morning repo brief',
    description: 'Start the day with what changed, what is open and what is red.',
    prompt: 'Summarize the repo for the start of the day. Cover commits since yesterday, open pull requests and their check status, open issues added overnight and the state of the latest CI run. Do not change anything. Report back a brief of under 200 words that ends with the one thing I should look at first.',
    trigger: weekdays('08:00'), triggerLabel: 'Every weekday at 08:00',
  },
  {
    id: 'friday-ship-notes', category: 'notes', icon: 'FileText',
    name: 'Friday ship notes',
    description: 'Write up what shipped this week in plain language.',
    prompt: 'Read the commits and merged pull requests from the last seven days. Group them by area and write short notes in plain language that a user would understand. Leave out internal refactors unless they change behavior. Report back the notes as a bulleted list, ready to paste into release notes.',
    trigger: weekly(5, '16:00'), triggerLabel: 'Every Friday at 16:00',
  },
  {
    id: 'refresh-readme', category: 'notes', icon: 'FileText',
    name: 'Refresh the README',
    description: 'Check that setup steps and commands in the docs still work.',
    prompt: 'Read the README and any setup docs. Run each documented install, build and test command in a clean checkout and compare the result to what the docs say. Fix wrong commands, stale paths and missing steps in the docs only. Report back what you changed and any step that failed for a reason you could not fix.',
    trigger: weekly(0, '11:00'), triggerLabel: 'Every Sunday at 11:00',
  },
  {
    id: 'slow-test-report', category: 'notes', icon: 'Gauge',
    name: 'Slow test report',
    description: 'Time the test suite and name the slowest tests.',
    prompt: 'Run the full test suite with timing turned on. Find the ten slowest tests and the total run time. Look for the cause of each slow test, such as real network calls, sleeps or heavy setup. Do not edit code. Report back the timings, the likely cause for each, and the quickest win.',
    trigger: weekly(2, '12:00'), triggerLabel: 'Every Tuesday at 12:00',
  },
];

export function templatesForCategory(id: TemplateCategoryId): AutomationTemplate[] {
  return id === 'popular' ? AUTOMATION_TEMPLATES.filter((t) => t.popular) : AUTOMATION_TEMPLATES.filter((t) => t.category === id);
}
