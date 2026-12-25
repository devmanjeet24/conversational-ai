// Password strength for the sign-up meter: 0 (empty) .. 4. Pure, unit-tested.
// This is a hint for the user. The server's own rule (>= 8 characters) is what actually gates sign-up.
export const MIN_PASSWORD_LENGTH = 8;
export const STRENGTH_LABELS = ["", "Weak", "Fair", "Good", "Strong"];

const COMMON = new Set([
  "password", "password1", "password123", "12345678", "123456789", "1234567890", "qwerty123",
  "qwertyuiop", "iloveyou", "11111111", "abcdefgh", "abc12345", "letmein1", "welcome1", "admin123",
]);

export function scorePassword(pw) {
  if (!pw) return { score: 0, label: "" };
  const classes =
    (/[a-z]/.test(pw) ? 1 : 0) + (/[A-Z]/.test(pw) ? 1 : 0) + (/\d/.test(pw) ? 1 : 0) + (/[^A-Za-z0-9]/.test(pw) ? 1 : 0);
  const unique = new Set(pw).size;

  let score = 0;
  if (pw.length >= MIN_PASSWORD_LENGTH) score += 1;
  if (pw.length >= 12) score += 1;
  if (classes >= 3) score += 1;
  if (pw.length >= 16 || (classes === 4 && pw.length >= 12)) score += 1;

  // Too short to be accepted, a well-known password, or one repeated character: never above "Weak".
  if (pw.length < MIN_PASSWORD_LENGTH || COMMON.has(pw.toLowerCase()) || unique <= 2) score = Math.min(score, 1);
  score = Math.max(1, Math.min(4, score));
  return { score, label: STRENGTH_LABELS[score] };
}
