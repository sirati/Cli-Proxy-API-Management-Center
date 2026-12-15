/**
 * When the proxy last saw a quota part, as a wall-clock time such as `14:32`.
 *
 * Time only, in the browser's timezone and locale: the record is at most a
 * session old, so the date adds nothing.
 */
export function formatQueriedAtTime(
  value: string | null | undefined,
  locale?: string
): string | null {
  if (!value) return null;
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
}
