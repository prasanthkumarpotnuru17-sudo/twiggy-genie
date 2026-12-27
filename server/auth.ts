import { Problem, type Profile } from "./model.ts";
import type { Database } from "./db.ts";
import { z } from "zod";
const bytes = new TextEncoder();
const hex = (b: ArrayBuffer) =>
  Array.from(new Uint8Array(b), (v) => v.toString(16).padStart(2, "0")).join(
    "",
  );
export const secret = () =>
  hex(crypto.getRandomValues(new Uint8Array(32)).buffer);
export const digest = async (s: string) =>
  hex(await crypto.subtle.digest("SHA-256", bytes.encode(s)));
export const credentials = z.object({
  email: z.email().max(254).toLowerCase(),
  password: z.string().min(10).max(256),
});
export const lifetime = 7 * 86400;
// Workers cap each PBKDF2 invocation at 100k iterations.
async function hash(password: string, salt: string) {
  let input = bytes.encode(password);
  for (let i = 0; i < 6; i++) {
    const key = await crypto.subtle.importKey("raw", input, "PBKDF2", false, [
      "deriveBits",
    ]);
    input = new Uint8Array(
      await crypto.subtle.deriveBits(
        {
          name: "PBKDF2",
          salt: bytes.encode(salt + ":" + i),
          iterations: 100000,
          hash: "SHA-256",
        },
        key,
        256,
      ),
    );
  }
  return salt + "." + hex(input.buffer);
}
export async function createUser(
  db: Database,
  p: Profile,
  login?: z.infer<typeof credentials>,
) {
  const id = crypto.randomUUID();
  const password = login ? await hash(login.password, secret()) : null;
  const changed = await db.run(
    "INSERT INTO users(id,email,password_hash,profile,created) VALUES(?,?,?,?,?) ON CONFLICT(email) DO NOTHING",
    id,
    login?.email ?? null,
    password,
    JSON.stringify(p),
    Date.now(),
  );
  if (!changed) throw new Problem("EMAIL", "Email is already registered.", 409);
  return issue(db, id);
}
export async function login(
  db: Database,
  { email, password }: z.infer<typeof credentials>,
) {
  const user = await db.first<{ id: string; password_hash: string }>(
    "SELECT id,password_hash FROM users WHERE email=?",
    email,
  );
  const result = await hash(
    password,
    user?.password_hash.split(".")[0] ?? secret(),
  );
  let diff = 0;
  for (let i = 0; i < result.length; i++)
    diff |= result.charCodeAt(i) ^ (user?.password_hash.charCodeAt(i) ?? 0);
  if (!user || diff !== 0)
    throw new Problem("LOGIN", "Email or password is incorrect.", 401);
  return issue(db, user.id);
}
async function issue(db: Database, owner: string) {
  const token = secret();
  await db.run(
    "INSERT INTO sessions VALUES(?,?,?)",
    await digest(token),
    owner,
    Date.now() + lifetime * 1000,
  );
  return token;
}
export async function authenticate(db: Database, token?: string) {
  if (token && /^[a-f0-9]{64}$/.test(token)) {
    const s = await db.first<{ owner: string }>(
      "SELECT owner FROM sessions WHERE digest=? AND expires>?",
      await digest(token),
      Date.now(),
    );
    if (s) return s.owner;
  }
  throw new Problem(
    "UNAUTHORIZED",
    "Sign in or provide a valid bearer token.",
    401,
  );
}
export async function limit(db: Database, source: string, max: number) {
  const now = Date.now(),
    window = Math.floor(now / 60000);
  const id = await digest(source + "|" + window);
  const r = await db.first<{ count: number }>(
    "INSERT INTO attempts VALUES(?,1,?) ON CONFLICT(bucket) DO UPDATE SET count=count+1 RETURNING count",
    id,
    (window + 1) * 60000,
  );
  if (!r || r.count > max)
    throw new Problem("LIMIT", "Please try again in a minute.", 429);
  if (r.count === 1) {
    await db.run("DELETE FROM attempts WHERE expires<?", now);
    await db.run("DELETE FROM sessions WHERE expires<?", now);
    await db.run(
      "DELETE FROM users WHERE email IS NULL AND created<? AND NOT EXISTS(SELECT 1 FROM sessions WHERE owner=users.id)",
      now - lifetime * 1000,
    );
  }
}
