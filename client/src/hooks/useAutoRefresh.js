import { useEffect, useRef } from 'react';

/**
 * Menjalankan callback secara berkala (polling) untuk data real-time.
 * - Hanya berjalan saat tab terlihat (document.visibilityState === 'visible').
 * - Langsung refresh saat tab kembali aktif.
 * - Tidak menumpuk request jika callback masih berjalan.
 *
 * @param {() => void | Promise<void>} callback
 * @param {{ interval?: number, enabled?: boolean }} options
 */
export function useAutoRefresh(callback, { interval = 30000, enabled = true } = {}) {
  const savedRef = useRef(callback);
  const runningRef = useRef(false);

  useEffect(() => {
    savedRef.current = callback;
  }, [callback]);

  useEffect(() => {
    if (!enabled) return undefined;

    let cancelled = false;

    const run = async () => {
      if (cancelled || runningRef.current) return;
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      runningRef.current = true;
      try {
        await savedRef.current();
      } catch {
        /* silent: error ditangani oleh masing-masing halaman */
      } finally {
        runningRef.current = false;
      }
    };

    const timer = setInterval(run, interval);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') run();
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      cancelled = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [interval, enabled]);
}

export default useAutoRefresh;
