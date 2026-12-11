import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

export async function testCreateRecovery({ db, other, owner, base }) {
  const name = () => randomUUID() + "-product-image.webp";
  const insert = (client, id) => client.query(
    "insert into products(id,title,price) values($1,'recovery fixture',10)", [id]);
  const attach = (id, key) => db.query("insert into product_images(product_id,image_url) values ($1,$2)", [id, base+key]);
  const register = (id, names, expired = true) => db.query(
    "insert into product_image_writers(token,creating_product_id,master_names,expires_at) values(gen_random_uuid(),$1,$2,now()+$3::interval)",
    [id, names, expired ? "-1 minute" : "15 minutes"]);
  const claim = async (lease = randomUUID()) => (await db.query("select name from claim_product_cleanup($1,null)", [lease])).rows.map(r => r.name);
  const productCount = async id => (await db.query("select count(*)::int as n from products where id=$1", [id])).rows[0].n;
  const insertObject = key => owner.query("insert into storage.objects values('product-images',$1)", [key]);
  const markReady = id => owner.query("update product_cleanup_files set available_at=now() where request_id=$1", [id]);
  await db.query("set role service_role");
  await other.query("set role service_role");
  await other.query("set statement_timeout='8s'");

  const orphan = randomUUID(), active = randomUUID(), survivor = randomUUID();
  const master = name(), shared = name(), activeName = name();
  await insert(db, survivor);
  await attach(survivor, shared.replace("-product", "%2Dproduct"));
  await register(active, [activeName], false);
  await register(orphan, [master, shared, "../invalid.webp"]);
  await insertObject(master);
  await insertObject(shared);
  await db.query("begin");
  const lease = randomUUID();
  const names = await claim(lease);
  assert.deepEqual(names.sort(), ["", "-w128", "-w384", "-w768", "-w1280"].map(s => master.slice(0,-5)+s+".webp").sort());
  assert.equal(await productCount(orphan), 0);
  const pid = (await other.query("select pg_backend_pid() as pid")).rows[0].pid;
  const lateInsert = assert.rejects(insert(other, orphan), /catalog:create_expired/);
  let blocked = false;
  try {
    for (let i=0; i<100 && !blocked; i++) {
      blocked = (await owner.query("select cardinality(pg_blocking_pids($1))>0 as blocked", [pid])).rows[0].blocked;
      if (!blocked) await delay(10);
    }
    assert.ok(blocked, "late INSERT must wait for the reaper transaction");
  } finally {
    await db.query("commit");
    await lateInsert;
  }
  await assert.rejects(insert(other, orphan), /catalog:create_expired/);
  assert.equal(await productCount(orphan), 0);
  await assert.rejects(attach(survivor, master), /catalog:image_retired/);
  console.log("PASS expired orphan, exact names, shared owner, active lease and late INSERT fence");

  // Simulate partial removal and an object uploaded after an earlier successful cleanup.
  await db.query("select finish_product_cleanup($1)", [lease]);
  await markReady(orphan);
  const retry = randomUUID();
  assert.deepEqual(await claim(retry), [master]);
  await owner.query("delete from storage.objects where bucket_id='product-images' and name=$1", [master]);
  await db.query("select finish_product_cleanup($1)", [retry]);
  await markReady(orphan);
  assert.deepEqual(await claim(), []);
  await insertObject(master);
  assert.deepEqual(await claim(), [master]);
  assert.equal((await owner.query("select 1 from storage.objects where name=$1", [shared])).rowCount, 1);
  console.log("PASS durable retry, missing files, repeated cleanup and delayed Storage upload (simulated objects)");

  const pending = randomUUID(), pendingName = name(), interruptedGallery = name();
  await register(pending, [pendingName, interruptedGallery]);
  await other.query("begin");
  await insert(other, pending);
  assert.deepEqual(await claim(), []);
  await other.query("commit");
  assert.deepEqual(await claim(), []);
  const held = await db.query("select expires_at>now() as renewed from product_image_writers where creating_product_id=$1", [pending]);
  assert.deepEqual(held.rows, [{ renewed: true }]);
  await attach(pending, pendingName);
  await owner.query("update product_image_writers set expires_at=now() where creating_product_id=$1", [pending]);
  const partial = await claim();
  assert.equal(partial.length, 5);
  assert.ok(partial.every(key => key.startsWith(interruptedGallery.slice(0,-5))));
  await assert.rejects(attach(pending, interruptedGallery), /catalog:image_retired/);
  assert.equal(await productCount(pending), 1);

  const finished = randomUUID(), finishedName = name();
  await register(finished, [finishedName]);
  await insert(db, finished);
  await attach(finished, finishedName);
  await owner.query("update product_image_writers set expires_at=now() where creating_product_id=$1", [finished]);
  assert.deepEqual(await claim(), []);
  assert.equal((await db.query("select 1 from product_image_writers where creating_product_id=$1", [finished])).rowCount, 0);
  assert.equal((await db.query("select 1 from product_cleanup_files where name=$1", [finishedName])).rowCount, 0);
  console.log("PASS INSERT wins race, delayed image attachment and completed create with unreleased lease");

  const pendingShared = name(), interrupted = randomUUID();
  await register(interrupted, [pendingShared]);
  const writeToken = randomUUID();
  await db.query("insert into product_image_writers(token,product_id,master_names) values($1,$2,$3)", [writeToken,survivor,[pendingShared]]);
  assert.deepEqual(await claim(), []);
  assert.equal((await db.query("select 1 from product_image_writers where creating_product_id=$1", [interrupted])).rowCount, 1);
  await attach(survivor, pendingShared);
  await db.query("delete from product_image_writers where token=$1", [writeToken]);
  assert.deepEqual(await claim(), []);
  assert.equal((await db.query("select 1 from product_image_writers where creating_product_id=$1", [interrupted])).rowCount, 0);
  console.log("PASS ownership reserved by another live upload before its image row exists");

  const deleted = randomUUID(), owned = name();
  await insert(db, deleted);
  await attach(deleted, owned);
  await attach(deleted, shared);
  const request = randomUUID();
  await db.query("select delete_catalog_products($1,$2,$3)", [request, [deleted], base]);
  const queued = await db.query("select name from product_cleanup_files where request_id=$1", [request]);
  assert.equal(queued.rowCount, 5);
  assert.ok(queued.rows.every(r => r.name.startsWith(owned.slice(0,-5))));
  assert.equal(await productCount(survivor), 1);
  console.log("PASS existing product DELETE still excludes surviving owners with the common queue");
}
