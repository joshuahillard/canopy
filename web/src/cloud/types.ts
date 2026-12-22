export type CloudStatus = 'wait' | 'busy' | 'ok' | 'soon' | 'stale';
export type CloudCrew = { id: string; name: string; color: string; agents: string[] };
export type CloudAgent = {
  id: string; name: string; crew: string; cadence: string; status: CloudStatus;
  lastAt: number | null; nextAt: number | null; needs: number; summary: string;
  report: string | null; // vault-relative path of the latest report
  runs7: number; expected7: number; days: number[]; // 7 numbers, oldest first, ending today
  retries: number; failures: number;
};
export type CloudNeed = { id: string; title: string; kind: string; crew: string; agent: string; context: string; due: string | null; report: string | null; severity: 'high' | 'med' | 'low' };
export type CloudRun = { agent: string; at: number; subject: string; retry: boolean; files: string[] }; // last 14 days, newest first
export type CloudProblem = { agent: string; at: number; kind: 'harness' | 'gap' | 'flagged'; line: string };
export type CloudOutput = { path: string; agent: string; at: number }; // files written today outside 20 Outputs/Cloud
/** A source problem Canopy tried to clear itself: `line` reads "Retried 2 times, fixed". */
export type CloudHandled = { key: string; label: string; state: 'trying' | 'fixed' | 'needs-josh'; at: number; line: string };
export type CloudFleet = {
  generatedAt: number; vault: string | null; ok: boolean; note?: string;
  crews: CloudCrew[]; agents: CloudAgent[]; needs: CloudNeed[]; runs: CloudRun[]; problems: CloudProblem[]; outputs: CloudOutput[];
  handled?: CloudHandled[];
};
