// PWA install state helper: captures beforeinstallprompt (Android/Desktop Chrome) and detects iOS Safari & standalone mode.
import { useEffect, useState } from "react";

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

declare global {
  interface Window {
    __lagileInstallPrompt?: BeforeInstallPromptEvent | null;
  }
}

export function usePwaInstall() {
  const [promptEvent, setPromptEvent] = useState<BeforeInstallPromptEvent | null>(() => window.__lagileInstallPrompt ?? null);
  const [installed, setInstalled] = useState(
    () => window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true,
  );
  const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent);

  useEffect(() => {
    const onReady = () => setPromptEvent(window.__lagileInstallPrompt ?? null);
    const onInstalled = () => {
      window.__lagileInstallPrompt = null;
      setPromptEvent(null);
      setInstalled(true);
    };
    window.addEventListener("lagile:installable", onReady);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("lagile:installable", onReady);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const promptInstall = async (): Promise<boolean> => {
    const ev = promptEvent ?? window.__lagileInstallPrompt;
    if (!ev) return false;
    await ev.prompt();
    const choice = await ev.userChoice;
    if (choice.outcome === "accepted") {
      window.__lagileInstallPrompt = null;
      setPromptEvent(null);
      setInstalled(true);
      return true;
    }
    return false;
  };

  return { installed, canPrompt: !!promptEvent, isIos, promptInstall };
}
