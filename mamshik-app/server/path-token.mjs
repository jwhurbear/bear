export function pathToken(value) {
  if (typeof value !== "string") return "";
  const token = value.trim();
  if (!token || token === "." || token === "..") return "";
  if (/[\\/\0?#]/.test(token)) return "";
  let decoded = token;
  try {
    decoded = decodeURIComponent(token);
  } catch {
    return "";
  }
  if (!decoded || decoded === "." || decoded === ".." || /[\\/\0?#]/.test(decoded)) {
    return "";
  }
  return token;
}
