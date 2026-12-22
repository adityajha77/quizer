/** crypto.randomUUID only exists on https, and phones often test over plain http on the local network. */
export const newId = () => [...crypto.getRandomValues(new Uint8Array(10))].map((b) => b.toString(36).padStart(2, "0")).join("");
