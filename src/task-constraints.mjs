// Constraints describe permitted work, independently of subject keywords.
export function requestConstraints(hint = "", intent) {
  const text = String(hint).normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/g, "d").toLowerCase();
  const prohibited = /\b(?:do not|don't|dont|without|never|no)\s+(?:(?:fix|edit|change|modify|write|implement)(?:\s+or\s+)?)+\b|\b(?:khong|dung)\s+(?:sua|chinh sua|thay doi|viet)\b|\bread[- ]only\b/.test(text);
  const reviewOnly = /^(?:please\s+|chi\s+|just\s+|only\s+)?(?:review|audit|explain|investigate|diagnose|danh gia|giai thich)\b/.test(text)
    && !/\b(?:and|then|roi|va)\s+(?:fix|implement|edit|sua|thay doi)\b/.test(text);
  return { read_only: prohibited || reviewOnly || ["review", "investigate", "status"].includes(intent) };
}
