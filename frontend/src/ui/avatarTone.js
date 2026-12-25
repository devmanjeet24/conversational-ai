// One of 6 warm tones (1..6), chosen by hashing the name, so a person always gets the same colour.
export function toneIndex(name = "") {
  const s = String(name).trim().toLowerCase();
  if (!s) return 1;
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (Math.abs(h) % 6) + 1;
}
