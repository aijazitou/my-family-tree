/* create and read a tree; set its home person. Owner only. */
import { reply } from './http.js';
import { limit } from './limits.js';

/* the tree named in the address (?t=), only if this user owns it. Every tree request goes through this. */
export const myTree = (env, user, req) =>
  env.DB.prepare('SELECT * FROM trees WHERE id = ? AND owner = ?').bind(new URL(req.url).searchParams.get('t') || '', user.email).first();

/* the trees this user owns, and whether they may create another */
export async function listTrees(env, req, user) {
  const { results } = await env.DB.prepare('SELECT id, name, (SELECT COUNT(*) FROM people WHERE tree_id = trees.id) AS people FROM trees WHERE owner = ? ORDER BY created').bind(user.email).all();
  return reply(env, { trees: results, canCreate: results.length < await limit(env, 'trees_per_account') });
}

export async function getTree(env, req, user) {
  const t = await myTree(env, user, req);
  if (!t) return reply(env, { tree: null });
  const { results } = await env.DB.prepare('SELECT data FROM people WHERE tree_id = ? ORDER BY rowid').bind(t.id).all();
  return reply(env, {
    tree: { name: t.name, home: t.home, allowParents: !!t.allow_parents },
    people: results.map(r => JSON.parse(r.data))
  });
}

export async function createTree(env, req, user) {
  const body = await req.json().catch(() => null);
  const name = String(body?.name || '').trim().slice(0, 80);
  if (!name) return reply(env, { error: 'Enter a name for the tree.' }, 400);
  const id = crypto.randomUUID();
  const r = await env.DB.prepare('INSERT INTO trees (id, owner, name, allow_parents, created) SELECT ?, ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM trees WHERE owner = ?) < ?')
    .bind(id, user.email, name, body.allowParents === false ? 0 : 1, Date.now(), user.email, await limit(env, 'trees_per_account')).run();
  return r.meta.changes ? reply(env, { ok: true, id }) : reply(env, { error: 'You have reached your limit of trees.' }, 409);
}

export async function setHome(env, req, user) {
  const body = await req.json().catch(() => null), t = await myTree(env, user, req);
  if (!t) return reply(env, { error: 'Not found.' }, 404);
  const r = await env.DB.prepare('UPDATE trees SET home = ? WHERE id = ? AND EXISTS (SELECT 1 FROM people WHERE tree_id = ? AND id = ?)')
    .bind(String(body?.id), t.id, t.id, String(body?.id)).run();
  return r.meta.changes ? reply(env, { ok: true }) : reply(env, { error: 'That person is not in the tree.' }, 400);
}
