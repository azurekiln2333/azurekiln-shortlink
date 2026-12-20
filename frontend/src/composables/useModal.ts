import { onBeforeUnmount, onMounted } from 'vue';

let openModalCount = 0;

/** Reference-counted `html.ak-modal-open` lock so stacked dialogs never unlock early. */
export function lockModalScroll(): () => void {
  if (typeof document === 'undefined') return () => {};
  openModalCount += 1;
  document.documentElement.classList.add('ak-modal-open');
  let released = false;
  return () => {
    if (released) return;
    released = true;
    openModalCount = Math.max(0, openModalCount - 1);
    if (openModalCount === 0) {
      document.documentElement.classList.remove('ak-modal-open');
    }
  };
}

/** Escape-key wiring; the handler only fires while `isActive()` is true. */
export function useEscapeKey(handler: () => void, isActive: () => boolean): void {
  function onKeydown(event: KeyboardEvent): void {
    if (event.key !== 'Escape' || !isActive()) return;
    event.preventDefault();
    handler();
  }

  onMounted(() => window.addEventListener('keydown', onKeydown));
  onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown));
}
