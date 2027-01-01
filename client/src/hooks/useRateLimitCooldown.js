import { useState, useEffect, useCallback } from 'react';

/**
 * Manages a live 1-second cooldown countdown for forms that hit HTTP 429 rate limits.
 */
export function useRateLimitCooldown() {
  const [remainingSeconds, setRemainingSeconds] = useState(0);

  useEffect(() => {
    if (remainingSeconds <= 0) return undefined;
    const timer = setInterval(() => {
      setRemainingSeconds((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [remainingSeconds]);

  const startCooldown = useCallback((seconds) => {
    const parsed = Number(seconds);
    if (Number.isFinite(parsed) && parsed > 0) {
      setRemainingSeconds(Math.ceil(parsed));
    }
  }, []);

  const resetCooldown = useCallback(() => {
    setRemainingSeconds(0);
  }, []);

  return {
    remainingSeconds,
    isCoolingDown: remainingSeconds > 0,
    startCooldown,
    resetCooldown,
  };
}

export default useRateLimitCooldown;
