import { createHash } from "node:crypto";

const NON_LETTER_NUMBER = /[^a-z0-9]+/gi;
const EDGE_UNDERSCORES = /^_+|_+$/g;
const MAX_ID_LENGTH = 60;
const HASH_LENGTH = 8;

const sanitize = (value) => {
  if (!value) {
    return "";
  }

  return value
    .toLowerCase()
    .replace(NON_LETTER_NUMBER, "_")
    .replace(EDGE_UNDERSCORES, "")
    .replace(/_{2,}/g, "_");
};

const truncate = (value, maxLength = MAX_ID_LENGTH) => {
  if (value.length <= maxLength) {
    return value;
  }
  return value.slice(0, maxLength).replace(EDGE_UNDERSCORES, "");
};

const hashMessage = (value) =>
  createHash("sha256").update(value).digest("hex").slice(0, HASH_LENGTH);

export const createMessageId = (defaultMessage = "") => {
  const sanitized = sanitize(defaultMessage);
  if (!sanitized) {
    return "message";
  }
  if (sanitized.length <= MAX_ID_LENGTH) {
    return sanitized;
  }
  return `${truncate(sanitized)}_${hashMessage(defaultMessage)}`;
};

export const formatjsOverrideIdFn = (id, defaultMessage) => {
  if (id || !defaultMessage) {
    return id;
  }
  return createMessageId(defaultMessage);
};
