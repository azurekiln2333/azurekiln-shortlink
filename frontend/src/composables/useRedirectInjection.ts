import { consumeInjectedRedirectState } from '@/composables/useAppState';
import type { RedirectStatePayload } from '@/types/api';

/**
 * `consumeInjectedRedirectState()` is single-shot by design (it deletes
 * `window.__AK_REDIRECT__`). Both the bootstrap module (`main.ts`) and the root
 * component (`App.vue`) need the same payload, so it is captured once here and
 * shared for the lifetime of the page load.
 */
let cached: RedirectStatePayload | null | undefined;

export function getInjectedRedirectState(): RedirectStatePayload | null {
  if (cached === undefined) {
    cached = consumeInjectedRedirectState();
  }
  return cached;
}

/** Alias kept next to `useAppState` naming for readability at call sites. */
export const useInjectedRedirectState = getInjectedRedirectState;
