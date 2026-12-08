import { useCallback, useEffect, useRef, useState } from 'react';

export function useChartScreen(selected: boolean, popped: boolean) {
  const panelRef = useRef<HTMLDivElement>(null);
  const [maximized, setMaximized] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const fallback = useRef(false);

  const toggleFullscreen = useCallback(async () => {
    const panel = panelRef.current;
    if (!panel) return;
    const doc = panel.ownerDocument;
    if (doc.fullscreenElement === panel) {
      await doc.exitFullscreen();
      return;
    }
    if (fallback.current) {
      fallback.current = false;
      setFullscreen(false);
      return;
    }
    try {
      if (!panel.requestFullscreen) throw new Error();
      await panel.requestFullscreen();
    } catch {
      fallback.current = true;
      setFullscreen(true);
    }
  }, []);
  useEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;
    const doc = panel.ownerDocument;
    const onFullscreen = () => {
      fallback.current = false;
      setFullscreen(doc.fullscreenElement === panel);
    };
    const onKey = (e: KeyboardEvent) => {
      if (
        (!selected && !popped) ||
        e.defaultPrevented ||
        e.repeat ||
        e.altKey ||
        e.ctrlKey ||
        e.metaKey ||
        e.shiftKey
      )
        return;
      const target = e.target as HTMLElement | null;
      if (
        target?.closest?.('input, textarea, select, [contenteditable=true], [role=dialog]') ||
        panel.querySelector('[data-drawing-active="true"]')
      )
        return;
      if (e.key.toLowerCase() === 'm' && !fullscreen) {
        e.preventDefault();
        setMaximized((v) => !v);
      }
      if (e.key.toLowerCase() === 'f') {
        e.preventDefault();
        void toggleFullscreen();
      }
      if (e.key === 'Escape') {
        if (fallback.current) {
          fallback.current = false;
          setFullscreen(false);
        } else if (!doc.fullscreenElement) setMaximized(false);
      }
    };
    doc.addEventListener('fullscreenchange', onFullscreen);
    doc.addEventListener('keydown', onKey);
    return () => {
      doc.removeEventListener('keydown', onKey);
      doc.removeEventListener('fullscreenchange', onFullscreen);
    };
  }, [selected, popped, fullscreen, toggleFullscreen]);
  return { panelRef, maximized, setMaximized, fullscreen, toggleFullscreen };
}
