import { CircleAlert, LogIn } from 'lucide-react';
import { Button } from '../ui';
import { SignInPanel, type useSignIn } from '../connectors/useSignIn';
import { openAutomation } from '../automationsRoute';

type SignIn = ReturnType<typeof useSignIn>;

/** Primary Sign in button; once a sign-in is running or failed, the existing SignInPanel shows the wait and error. */
function AutomationSignIn({ si, title }: { si: SignIn; title: string }) {
  return si.phase === 'idle'
    ? <Button variant="primary" icon={LogIn} title={title} onClick={() => void si.start()}>Sign in</Button>
    : <SignInPanel label="Sign in" phase={si.phase} error={si.error} prompt={si.prompt} onClick={() => void si.start()} title={title} />;
}

/** Callout under the account row that automations log in with. Open failed runs closes Settings, then opens the failed runs list. */
export function AutomationCallout({ label, si }: { label: string; si: SignIn }) {
  const openFailed = () => {
    window.dispatchEvent(new Event('canopy:close-settings'));
    void openAutomation({ runs: 'failed' });
  };
  return (
    <div className="pv-expand cn-health-callout" role="alert">
      <CircleAlert size={16} className="cn-health-icon" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="cn-health-title">{label} is signed out</p>
        <p className="cn-health-meta">Cloud automation runs fail until this account signs in again.</p>
        <div className="cn-health-actions">
          <AutomationSignIn si={si} title={`Sign in to ${label}`} />
          <Button variant="ghost" onClick={openFailed}>Open failed runs</Button>
        </div>
      </div>
    </div>
  );
}
