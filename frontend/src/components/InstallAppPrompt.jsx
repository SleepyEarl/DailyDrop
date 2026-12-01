import { useEffect, useState } from 'react';

function isIOSDevice() {
  return (
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

function isStandalone() {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    navigator.standalone === true
  );
}

export default function InstallAppPrompt() {
  const [installPrompt, setInstallPrompt] = useState(null);
  const [isIOS] = useState(isIOSDevice);
  const [isInstalled, setIsInstalled] = useState(isStandalone);
  const [isDismissed, setIsDismissed] = useState(false);
  const [showInstructions, setShowInstructions] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  useEffect(() => {
    function handleBeforeInstallPrompt(event) {
      event.preventDefault();
      setInstallPrompt(event);
    }

    function handleAppInstalled() {
      setIsInstalled(true);
      setInstallPrompt(null);
    }

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  async function handleInstall() {
    if (!installPrompt) {
      setShowInstructions((shown) => !shown);
      return;
    }

    setErrorMessage('');
    try {
      await installPrompt.prompt();
      const choice = await installPrompt.userChoice;
      if (choice.outcome === 'accepted') setIsDismissed(true);
      setInstallPrompt(null);
    } catch {
      setErrorMessage('Could not open the install prompt. Try your browser menu instead.');
    }
  }

  if (isInstalled || isDismissed || (!installPrompt && !isIOS)) return null;

  return (
    <aside className="dd-install-card" aria-label="Install DailyDrop" aria-live="polite">
      <div className="dd-install-copy">
        <strong>Get DailyDrop on your device</strong>
        <p>
          {showInstructions && isIOS
            ? 'In Safari, tap Share, then choose Add to Home Screen.'
            : showInstructions
              ? 'Open your browser menu and choose Install DailyDrop or Add to Home Screen.'
              : 'Install the app for quick access from your home screen or desktop.'}
        </p>
        {errorMessage && <p className="dd-install-error" role="alert">{errorMessage}</p>}
      </div>
      <div className="dd-install-actions">
        <button type="button" onClick={handleInstall}>
          {installPrompt ? 'Install app' : showInstructions ? 'Hide steps' : 'How to install'}
        </button>
        <button
          type="button"
          className="ghost"
          onClick={() => setIsDismissed(true)}
          aria-label="Dismiss install prompt"
        >
          Not now
        </button>
      </div>
    </aside>
  );
}
