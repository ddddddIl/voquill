const hashAppTargetName = (value: string): string => {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
};

export const normalizeAppTargetId = (name: string): string => {
  const trimmed = name.trim().toLowerCase();
  const sanitized = trimmed
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .replace(/_+/g, "_");

  if (sanitized.length === 0) {
    return `app_target_${hashAppTargetName(trimmed)}`;
  }

  if (/[^a-z0-9 _.-]/.test(trimmed)) {
    return `${sanitized}_${hashAppTargetName(trimmed)}`;
  }

  return sanitized;
};
