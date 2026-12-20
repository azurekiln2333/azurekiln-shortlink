/** Shared date helpers for the public workspace and admin forms. */

/**
 * Convert a MySQL datetime (`YYYY-MM-DD HH:mm:ss`) or ISO string into the value
 * shape required by `<input type="datetime-local">` (`YYYY-MM-DDTHH:mm`).
 */
export function toDatetimeLocal(value: string | null | undefined): string {
  if (!value) return '';
  const normalized = value.replace(' ', 'T');
  return normalized.length > 16 ? normalized.slice(0, 16) : normalized;
}

/** Render `YYYY-MM-DD HH:mm:ss` as a readable `YYYY年M月D日` label. */
export function formatDateLabel(value: string | null | undefined): string {
  if (!value) return '—';
  const date = new Date(value.replace(' ', 'T'));
  if (Number.isNaN(date.getTime())) return value;
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日`;
}
