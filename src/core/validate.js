// Server-side validation. Each function returns an error message, or null when the value is fine.
export function validateUsername(value) {
  if (!/^[A-Za-z0-9_]{3,30}$/.test(value)) return 'Use 3 to 30 letters, numbers or underscores.';
  return null;
}

export function validateEmail(value) {
  if (value.length > 254 || !/^[^\s@<>]{1,64}@[^\s@<>]+\.[^\s@<>]{2,}$/.test(value)) return 'Enter a valid email address.';
  return null;
}

export const PASSWORD_RULES = ['At least 8 characters', 'One capital letter', 'One number', 'One symbol'];

export function validatePassword(value, { username = '' } = {}) {
  if (value.length < 8) return 'Use at least 8 characters.';
  if (value.length > 128) return 'Use at most 128 characters.';
  if (!/\p{Lu}/u.test(value)) return 'Add at least one capital letter.';
  if (!/\d/.test(value)) return 'Add at least one number.';
  if (!/[^\p{L}\p{N}\s]/u.test(value)) return 'Add at least one symbol, such as ! or #.';
  if (username.length >= 3 && value.toLowerCase().includes(username.toLowerCase())) return 'The password must not contain your username.';
  return null;
}
