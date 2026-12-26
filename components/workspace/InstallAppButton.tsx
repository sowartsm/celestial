"use client";
import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import styles from "./workspace.module.css";

// This event is browser-specific. Other browsers can use their installation menu.
type InstallEvent = Event & { prompt: () => Promise<unknown>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };

export default function InstallAppButton() {
  const [installEvent, setInstallEvent] = useState<InstallEvent|null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!window.isSecureContext || window.matchMedia("(display-mode: standalone)").matches) return;
    function available(event: Event) {
      if (typeof (event as InstallEvent).prompt !== "function") return;
      event.preventDefault();
      setInstallEvent(event as InstallEvent);
    }
    function installed() { setInstallEvent(null); }
    window.addEventListener("beforeinstallprompt", available);
    window.addEventListener("appinstalled", installed);
    return () => {
      window.removeEventListener("beforeinstallprompt", available);
      window.removeEventListener("appinstalled", installed);
    };
  }, []);
  if (!installEvent) return null;
  async function install() {
    if (!installEvent || busy) return;
    setBusy(true);
    try {
      await installEvent.prompt();
      await installEvent.userChoice;
    } catch {
      // The prompt may have expired; the browser menu remains available.
    } finally {
      setInstallEvent(null);
      setBusy(false);
    }
  }
  return <button type="button" className={styles.icon} aria-label="Install Celestial" title="Install Celestial" disabled={busy} onClick={()=>void install()}><Download size={18}/></button>;
}
