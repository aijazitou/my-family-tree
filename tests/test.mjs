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
const env = { DB: { prepare: stmt }, SITE_ORIGIN: 'x' };
for (const u of ['a', 'b']) {
  db.prepare('INSERT INTO users VALUES (?, ?, 0)').run(u, u);
  db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run(createHash('sha256').update(u).digest('hex'), u, Date.now() + 1e6);
}
const call = async (who, path, body) => {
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
console.log('All tests passed.');
