// Line art for "no chats yet": two speech bubbles. Strokes only, currentColor, no fills.
export function EmptyChatsArt({ size = 120 }) {
  return (
    <svg width={size} height={(size * 96) / 120} viewBox="0 0 120 96" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M26 10h40a12 12 0 0 1 12 12v16a12 12 0 0 1-12 12H40L26 62V50a12 12 0 0 1-12-12V22a12 12 0 0 1 12-12z" />
      <path d="M28 24h30M28 34h18" />
      <path d="M76 58h18a12 12 0 0 1 12 12v4a12 12 0 0 1-12 12h-2l-10 8v-8h-6a12 12 0 0 1-12-12v-4a12 12 0 0 1 12-12z" strokeDasharray="3 4" />
      <circle cx="82" cy="72" r="1.5" fill="currentColor" stroke="none" />
      <circle cx="90" cy="72" r="1.5" fill="currentColor" stroke="none" />
      <circle cx="98" cy="72" r="1.5" fill="currentColor" stroke="none" />
    </svg>
  );
}
