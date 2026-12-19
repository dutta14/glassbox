// Contract: specs/roadmap-architecture/notes-01-workspace-adoption.md

const toHex = (digest: ArrayBuffer): string =>
  [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");

/** SHA-256 as lowercase hex. A string is hashed as its UTF-8 bytes. */
export const sha256Hex = async (
  data: string | ArrayBuffer,
): Promise<string> => {
  const bytes =
    typeof data === "string" ? new TextEncoder().encode(data) : data;
  return toHex(await crypto.subtle.digest("SHA-256", bytes));
};

export const bytesToBase64 = (bytes: Uint8Array): string => {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
};
