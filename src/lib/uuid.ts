import { v4 as uuidv4 } from "uuid";

export function generateUuid(): string {
  const cryptoApi = globalThis.crypto;
  if (!cryptoApi || typeof cryptoApi.getRandomValues !== "function") {
    throw new Error("Secure random number generation is unavailable in this environment.");
  }

  const randomBytes = cryptoApi.getRandomValues(new Uint8Array(16));
  return uuidv4({ random: randomBytes });
}
