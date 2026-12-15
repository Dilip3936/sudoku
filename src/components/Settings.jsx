import { useEffect, useState } from 'react';
import { useColorScheme } from '../hooks/useColorScheme';
import Icon from './Icon';

const SCHEMES = ['system', 'light', 'dark'];

function Switch({ checked, onChange, children, disabled }) {
  return (
    <label className="switch">
      <span>{children}</span>
      <input type="checkbox" role="switch" checked={checked} disabled={disabled}
        onChange={e => onChange(e.target.checked)} />
    </label>
  );
}

// "Install app" appears where the browser offers installation.
function useInstallPrompt() {
  const [prompt, setPrompt] = useState(null);
  useEffect(() => {
    const onPrompt = e => { e.preventDefault(); setPrompt(e); };
    const onInstalled = () => setPrompt(null);
    addEventListener('beforeinstallprompt', onPrompt);
    addEventListener('appinstalled', onInstalled);
    return () => { removeEventListener('beforeinstallprompt', onPrompt); removeEventListener('appinstalled', onInstalled); };
  }, []);
  return prompt && (async () => { await prompt.prompt(); setPrompt(null); });
}

export default function Settings({ settings, setSetting, solving, offline }) {
  const { scheme, systemScheme, choose } = useColorScheme();
  const { supported, ready } = offline;
  const install = useInstallPrompt();

  return (
    <>
      <button type="button" className="header-button" popoverTarget="settings" aria-label="Settings">
        <Icon name="settings" /> <span className="header-label">Settings</span>
      </button>
      <div id="settings" popover="auto" className="sheet" aria-label="Settings">
        <fieldset className="field">
          <legend>Theme</legend>
          <div className="segmented">
            {SCHEMES.map(s => (
              <label key={s}>
                <input type="radio" name="scheme" value={s} checked={scheme === s} onChange={() => choose(s)} />
                {s === 'system' ? `System (${systemScheme})` : s[0].toUpperCase() + s.slice(1)}
              </label>
            ))}
          </div>
        </fieldset>

        <Switch checked={settings.showConflicts} onChange={v => setSetting('showConflicts', v)}>
          Mark clashing digits
        </Switch>
        <Switch checked={settings.animate} onChange={v => setSetting('animate', v)} disabled={solving}>
          Show the solver working
        </Switch>
        {settings.animate && (
          <label className="slider">
            <span>Solver speed</span>
            <input type="range" min="0" max="300" step="10" value={300 - settings.delay}
              onChange={e => setSetting('delay', 300 - Number(e.target.value))}
              aria-valuetext={`${settings.delay} milliseconds per step`} />
          </label>
        )}

        {supported && (
          <p className="sheet-note">
            {ready ? <><Icon name="check" size={16} /> Works offline, scanning included.</> : 'Saving for offline use…'}
          </p>
        )}
        {install && <button type="button" className="button" onClick={install}>Install as an app</button>}
      </div>
    </>
  );
}
