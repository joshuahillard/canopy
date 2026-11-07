/** The Settings rail, grouped like MonoCode's: App, Agents, Workspace. */
export type SettingsSectionId =
  | 'appearance' | 'notifications' | 'shortcuts' | 'phone' | 'data' | 'health' | 'onboarding'
  | 'providers' | 'mcp' | 'plugins'
  | 'inbox' | 'archive' | 'vault' | 'board';

export const SETTINGS_GROUPS: { id: string; label: string; sections: SettingsSectionId[] }[] = [
  { id: 'app', label: 'App', sections: ['appearance', 'notifications', 'shortcuts', 'phone', 'data', 'health', 'onboarding'] },
  { id: 'agents', label: 'Agents', sections: ['providers', 'mcp', 'plugins'] },
  { id: 'workspace', label: 'Workspace', sections: ['inbox', 'archive', 'vault', 'board'] },
];

export const SETTINGS_ORDER: SettingsSectionId[] = SETTINGS_GROUPS.flatMap((g) => g.sections);
