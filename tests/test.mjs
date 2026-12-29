/* run: node tests/test.mjs <folder with the Worker files>  (Node 22.5 or newer) */
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';

const dir = resolve(process.argv[2] || '.');
const worker = (await import(pathToFileURL(dir + '/index.js'))).default;
const db = new DatabaseSync(':memory:');
db.exec(readFileSync(dir + '/schema.sql', 'utf8'));
const stmt = (sql, a = []) => ({
  bind: (...b) => stmt(sql, b),
  first: async () => db.prepare(sql).get(...a) ?? null,
  all: async () => ({ results: db.prepare(sql).all(...a) }),
  run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...a).changes) } })
});
/* like D1, a batch is one transaction */
const batch = async list => {
  db.exec('BEGIN');
  try { const out = []; for (const s of list) out.push(await s.run()); db.exec('COMMIT'); return out; }
  catch (e) { db.exec('ROLLBACK'); throw e; }
};
const env = { DB: { prepare: stmt, batch }, SITE_ORIGIN: 'x' };
for (const u of ['a', 'b']) {
  db.prepare('INSERT INTO users VALUES (?, ?, 0)').run(u, u);
  db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run(createHash('sha256').update(u).digest('hex'), u, Date.now() + 1e6);
}
env.OWNER_EMAIL = 'boss';
db.prepare("INSERT INTO users VALUES ('boss', 'boss', 0)").run();
db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run(createHash('sha256').update('boss').digest('hex'), 'boss', Date.now() + 1e6);
const call = async (who, path, body) => {
  /* unless the test names a tree, use the caller's own */
  if (/^\/tree(\/|$)/.test(path) && !path.includes('?')) {
    const own = who && db.prepare('SELECT id FROM trees WHERE owner = ?').get(who);
    if (own) path += '?t=' + own.id;
  }
  const r = await worker.fetch(new Request('https://w' + path, { method: body ? 'POST' : 'GET',
    headers: who ? { Authorization: 'Bearer ' + who } : {}, body: body && JSON.stringify(body) }), env);
  return { status: r.status, ...await r.json() };
};
const people = n => Array.from({ length: n }, (_, i) => ({ id: 'p' + i, name: 'Test ' + i, photo: 'x', parents: i ? ['p0'] : [] }));

for (const [path, body] of [['/tree'], ['/tree', { name: 'n' }], ['/tree/import', { people: people(1) }], ['/tree/home', { id: 'p0' }]])
  assert.equal((await call(null, path, body)).status, 401);
assert.equal((await call('a', '/tree', { name: 'A', allowParents: false })).status, 200);
assert.equal((await call('a', '/tree', { name: 'A2' })).status, 409);
assert.equal((await call('a', '/tree/import', { people: people(101) })).status, 409);
assert.equal((await call('a', '/tree/import', { people: [{ id: '"><x', name: 'n' }] })).status, 400);
assert.equal((await call('a', '/tree/import', { people: [{ id: 'a', name: 'n', parents: ['zz'] }] })).status, 400);
assert.equal((await call('a', '/tree/import', { people: people(3) })).status, 200);
assert.equal((await call('a', '/tree/import', { people: people(3) })).status, 409);
const a = await call('a', '/tree');
assert.equal(a.people.length, 3);
assert.equal(a.tree.allowParents, false);
assert.ok(!('photo' in a.people[0]));
assert.equal((await call('b', '/tree')).tree, null);
assert.equal((await call('b', '/tree/home', { id: 'p1' })).status, 404);
assert.equal((await call('b', '/tree/import', { people: people(1) })).status, 404);
assert.equal((await call('a', '/tree/home', { id: 'p1' })).status, 200);

/* adding people */
const add = (who, body) => call(who, '/tree/person', body);
const man = { name: 'Man', g: 'm' }, woman = { name: 'Woman', g: 'f' };
assert.equal((await add(null, { relation: 'self', ...man })).status, 401);
assert.equal((await add('b', { relation: 'child', to: 'p0', ...man })).status, 404);   /* someone else's tree */
assert.equal((await add('a', { relation: 'self', ...man })).status, 409);              /* tree has people */
assert.equal((await add('a', { relation: 'parent', to: 'p0', ...man })).status, 403);  /* parents off */
assert.equal((await add('a', { relation: 'child', to: 'zz', ...man })).status, 404);
const count = async who => (await call(who, '/tree')).people.length;
assert.equal(await count('a'), 3);

assert.equal((await call('b', '/tree', { name: 'B' })).status, 200);
const self = await add('b', { relation: 'self', ...man, born: 1980 });
assert.equal(self.status, 200);
assert.equal((await call('b', '/tree')).tree.home, self.id);
assert.equal((await add('a', { relation: 'spouse', to: self.id, ...woman })).status, 404);
assert.equal((await add('b', { relation: 'spouse', to: self.id, ...man })).status, 400);
const wife = await add('b', { relation: 'spouse', to: self.id, ...woman });
assert.equal((await add('b', { relation: 'child', to: self.id, other: 'p0', ...man })).status, 400);
assert.equal((await add('b', { relation: 'child', to: self.id, ...man, born: 1970 })).status, 400);
assert.equal((await add('b', { relation: 'child', to: self.id, ...man, born: 'x' })).status, 400);
const son = await add('b', { relation: 'child', to: self.id, other: wife.id, ...man });
const dau = await add('b', { relation: 'child', to: self.id, ...woman });
const dad = await add('b', { relation: 'parent', to: self.id, ...man, born: 1950 });
const sis = await add('b', { relation: 'child', to: dad.id, ...woman });
assert.equal((await add('b', { relation: 'parent', to: self.id, ...man })).status, 409);
assert.equal((await add('b', { relation: 'parent', to: self.id, ...woman, share: [son.id] })).status, 400);
const mum = await add('b', { relation: 'parent', to: self.id, ...woman, share: [sis.id] });
assert.equal((await add('b', { relation: 'parent', to: self.id, ...woman })).status, 409);
const got = Object.fromEntries((await call('b', '/tree')).people.map(p => [p.id, p]));
assert.deepEqual(got[self.id].spouses, [wife.id]);
assert.deepEqual(got[wife.id].spouses, [self.id]);
assert.deepEqual(got[son.id].parents, [self.id, wife.id]);
assert.deepEqual(got[dau.id].parents, [self.id]);
assert.deepEqual(got[self.id].parents, [dad.id, mum.id]);
assert.deepEqual(got[sis.id].parents, [dad.id, mum.id]);
assert.deepEqual(got[dad.id].spouses, [mum.id]);
assert.deepEqual(got[mum.id].spouses, [dad.id]);

db.prepare("UPDATE trees SET people_limit = ? WHERE owner = 'b'").run(Object.keys(got).length);
const full = await add('b', { relation: 'spouse', to: son.id, ...woman });
assert.equal(full.status, 409);
assert.match(full.error, /limit/);
assert.deepEqual((await call('b', '/tree')).people.find(p => p.id === son.id).spouses, []);   /* no half-saved link */
/* editing, linking and deleting */
const edit = (who, body) => call(who, '/tree/person/edit', body);
const del = (who, id) => call(who, '/tree/person/delete', { id });
const link = (who, relation, to, ...ids) => call(who, '/tree/link', { relation, to, ids });
const by = async () => Object.fromEntries((await call('b', '/tree')).people.map(p => [p.id, p]));
db.prepare("UPDATE trees SET people_limit = 100 WHERE owner = 'b'").run();
assert.equal((await edit(null, { id: son.id, ...man })).status, 401);
assert.equal((await del(null, son.id)).status, 401);
assert.equal((await link(null, 'spouse', son.id, dau.id)).status, 401);
assert.equal((await edit('a', { id: son.id, ...man })).status, 404);   /* someone else's tree */
assert.equal((await del('a', son.id)).status, 404);
assert.equal((await link('a', 'child', self.id, son.id)).status, 404);
assert.equal((await edit('b', { id: son.id, name: 'Renamed', g: 'm', born: 2001, deceased: true, died: 2020 })).status, 200);
let now = await by();
assert.deepEqual([now[son.id].name, now[son.id].born, now[son.id].died, now[son.id].deceased], ['Renamed', 2001, 2020, true]);
assert.deepEqual(now[son.id].parents, [self.id, wife.id]);
assert.equal((await edit('b', { id: son.id, name: 'x', g: 'm', born: 1970 })).status, 400);
assert.equal((await edit('b', { id: wife.id, name: 'x', g: 'm' })).status, 400);
/* second parent: must be husband or wife of the first; several children at once */
const kid = await add('b', { relation: 'child', to: self.id, ...man });
assert.equal((await link('b', 'child', wife.id, dau.id, kid.id)).status, 200);
now = await by();
assert.deepEqual(now[dau.id].parents, [self.id, wife.id]);
assert.deepEqual(now[kid.id].parents, [self.id, wife.id]);
assert.equal((await link('b', 'child', son.id, self.id)).status, 409);      /* two parents already */
assert.equal((await link('b', 'child', son.id, dad.id)).status, 400);       /* would make a loop */
assert.equal((await link('b', 'spouse', son.id, dau.id)).status, 400);      /* brother and sister */
/* parents are off: a new one can't be added, an existing person can be linked */
const bride = await add('b', { relation: 'spouse', to: son.id, ...woman });
assert.equal((await link('b', 'spouse', son.id, bride.id)).status, 409);
db.prepare("UPDATE trees SET allow_parents = 0 WHERE owner = 'b'").run();
assert.equal((await add('b', { relation: 'parent', to: bride.id, ...man })).status, 403);
/* delete */
assert.equal((await del('b', wife.id)).status, 409);                        /* has children */
const gk = await add('b', { relation: 'child', to: son.id, other: bride.id, ...man });
const gkw = await add('b', { relation: 'spouse', to: gk.id, ...woman });
assert.equal((await del('b', gk.id)).status, 409);                          /* would cut off the wife */
assert.equal((await del('b', gkw.id)).status, 200);
assert.equal((await call('b', '/tree/home', { id: gk.id })).status, 200);
assert.equal((await del('b', gk.id)).status, 200);
assert.equal((await call('b', '/tree')).tree.home, null);
now = await by();
assert.ok(!now[gk.id]);
assert.deepEqual(now[bride.id].spouses, [son.id]);
/* access: nobody else, not even the website owner, can see or change a tree */
assert.equal((await call(null, '/trees')).status, 401);
const mine = (await call('a', '/trees'));
assert.deepEqual([mine.trees.length, mine.trees[0].name, mine.trees[0].people, mine.canCreate], [1, 'A', 3, false]);
assert.deepEqual((await call('boss', '/trees')).trees, []);
const before = JSON.stringify(await call('a', '/tree'));
for (const who of ['b', 'boss']) {
  const at = path => path + '?t=' + mine.trees[0].id;
  assert.equal((await call(who, at('/tree'))).tree, null);
  for (const [path, body] of [['/tree/home', { id: 'p2' }], ['/tree/import', { people: people(1) }],
    ['/tree/person', { relation: 'child', to: 'p0', ...man }], ['/tree/person/edit', { id: 'p1', ...man }],
    ['/tree/person/delete', { id: 'p2' }], ['/tree/link', { relation: 'spouse', to: 'p1', ids: ['p2'] }]])
    assert.equal((await call(who, at(path), body)).status, 404, who + ' ' + path);
}
assert.equal(JSON.stringify(await call('a', '/tree')), before);
assert.equal((await call('a', '/tree?t=nope')).tree, null);
/* share link */
const tid = mine.trees[0].id;
for (const who of ['b', 'boss']) {
  assert.equal((await call(who, '/tree/share?t=' + tid)).status, 404);
  assert.equal((await call(who, '/tree/share?t=' + tid, { action: 'new', days: 7 })).status, 404);
}
const { link: shared } = await call('a', '/tree/share', { action: 'new', days: 30 });
const seen = await call(null, '/view', { token: shared.token });
assert.ok(seen.people.length);
assert.ok(seen.people.every(p => !('born' in p) && !('died' in p) && !('added' in p)));
db.prepare('UPDATE links SET exp = 1').run();
assert.equal((await call(null, '/view', { token: shared.token })).status, 410);
await call('a', '/tree/share', { action: 'extend', days: 0 });
assert.ok((await call(null, '/view', { token: shared.token })).tree);
const next = (await call('a', '/tree/share', { action: 'new', days: 7 })).link;
assert.equal((await call(null, '/view', { token: shared.token })).status, 410);
await call('a', '/tree/share', { action: 'off' });
assert.equal((await call(null, '/view', { token: next.token })).status, 410);
/* admins */
const at = path => path + '?t=' + tid;
assert.equal((await call('b', at('/tree/admins'), { action: 'add', email: 'b@x.com' })).status, 404);
db.prepare("INSERT INTO admins VALUES (?, 'b')").run(tid);
assert.equal((await call('b', at('/tree'))).tree.owner, false);
assert.equal((await call('b', '/trees')).trees.find(t => t.id === tid).owned, 0);
for (const [path, body] of [['/tree/share'], ['/tree/share', { action: 'new', days: 7 }], ['/tree/admins'],
  ['/tree/admins', { action: 'remove', email: 'b' }], ['/tree/home', { id: 'p1' }], ['/tree/import', { people: people(1) }]])
  assert.equal((await call('b', at(path), body)).status, 404, 'admin ' + path);
db.prepare("UPDATE limits SET value = 1 WHERE name IN ('adds_per_day', 'deletes_per_day')").run();
const newKid = { relation: 'child', to: 'p0', ...man };
assert.ok((await call('b', at('/tree/person'), { ...newKid, name: '' })).status === 400);
const added = await call('b', at('/tree/person'), newKid);
assert.ok(added.id, 'a failed try does not use up the allowance');
assert.equal((await call('b', at('/tree/person'), newKid)).status, 429);
assert.ok((await call('b', at('/tree/person/delete'), { id: added.id })).ok);
assert.equal((await call('b', at('/tree/person/delete'), { id: added.id })).status, 429);
assert.ok((await call('a', at('/tree/person'), newKid)).ok, 'the owner has no daily limit');
assert.ok((await call('a', at('/tree/admins'), { action: 'remove', email: 'b' })).admins.length === 0);
assert.equal((await call('b', at('/tree'))).tree, null);
console.log('All tests passed.');
