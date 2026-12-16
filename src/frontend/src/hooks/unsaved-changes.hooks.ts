import { useEffect, useRef, useState } from 'react';
import { useHistory } from 'react-router-dom';
import { Location } from 'history';

/**
 * Warns before leaving the page while there are unsaved changes.
 * - Tab close / refresh / external navigation: browser's native dialog (beforeunload)
 * - In-app navigation (links, history.push, back/forward): returns state for a custom modal
 */
export const useUnsavedChangesBlocker = (when: boolean) => {
  const history = useHistory();
  const [pendingLocation, setPendingLocation] = useState<Location | null>(null);
  const bypassRef = useRef(false);

  // Tab close / refresh
  useEffect(() => {
    if (!when) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [when]);

  // In-app navigation
  useEffect(() => {
    if (!when) return;
    const unblock = history.block((location) => {
      if (bypassRef.current) return;
      setPendingLocation(location);
      return false;
    });
    return unblock;
  }, [when, history]);

  const navigateWithoutPrompt = (to: string | Location) => {
    bypassRef.current = true;
    history.push(to);
    bypassRef.current = false;
  };

  const confirmLeave = () => {
    if (pendingLocation) navigateWithoutPrompt(pendingLocation);
    setPendingLocation(null);
  };

  const cancelLeave = () => setPendingLocation(null);

  return { isBlocked: pendingLocation !== null, confirmLeave, cancelLeave, navigateWithoutPrompt };
};
