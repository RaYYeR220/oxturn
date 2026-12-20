// Rewrites the IDL for a new program id, keeping its formatting: address
// strings, PDA program-id byte arrays, and the VRF callback identity (scoped to
// the program id).
const fs = require("fs");
const { PublicKey } = require("@solana/web3.js");
const [, , src, dst, newId] = process.argv;
const raw = fs.readFileSync(src, "utf8");
const oldId = new PublicKey(JSON.parse(raw).address);
const nu = new PublicKey(newId);
const VRF = new PublicKey("Vrf1RNUjXmQGjmQrQLvJHs9SNkvDJEsRVFPkfSQUwGz");
const scoped = (id) => PublicKey.findProgramAddressSync([Buffer.from("identity"), id.toBuffer()], VRF)[0].toBase58();
const counts = {};
let text = raw;
for (const [a, b] of [[oldId.toBase58(), nu.toBase58()], [scoped(oldId), scoped(nu)]]) {
  counts[a] = text.split(`"${a}"`).length - 1;
  text = text.split(`"${a}"`).join(`"${b}"`);
}
const oldBytes = Array.from(oldId.toBytes());
const newBytes = Array.from(nu.toBytes());
const re = new RegExp(oldBytes.map((b) => `\\b${b}\\b`).join("(\\s*,\\s*)"), "g");
text = text.replace(re, (...m) => {
  counts.bytes = (counts.bytes ?? 0) + 1;
  const seps = m.slice(1, 32);
  return newBytes.map((b, i) => (i ? seps[i - 1] : "") + b).join("");
});
const parsed = JSON.parse(text);
const s = JSON.stringify(parsed);
if (s.includes(oldId.toBase58()) || s.includes(scoped(oldId)) || s.includes(`[${oldBytes.join(",")}]`)) throw new Error("old id left");
fs.writeFileSync(dst, text);
console.log(JSON.stringify(counts), "new identity", scoped(nu));
