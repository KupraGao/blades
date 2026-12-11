// Usage: node --import ./scripts/register-test-imports.mjs scripts/test-product-deletion.mjs <PG bin directory> <pg module directory>
// Always creates a loopback-only catalog. Only --hosted-storage uses TEST Storage credentials.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { createRequire, registerHooks } from "node:module";
import { mkdtempSync, readFileSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname, basename } from "node:path";
import net from "node:net";
import { processProductCleanup } from "../src/lib/products/product-image-storage-cleanup.ts";
import { testCreateRecovery } from "./fixtures/product-create-recovery.mjs";

const [binDir, moduleDir] = process.argv.slice(2);
const { Client } = createRequire(import.meta.url)(resolve(moduleDir));
const root = mkdtempSync(join(tmpdir(), "blades-deletion-test-"));
const dataDir = join(root, "pg");
const password = randomUUID();
const passfile = join(root, "password");
writeFileSync(passfile, password, {mode: 0o600});
const portProbe = net.createServer();
await new Promise(resolve => portProbe.listen(0, "127.0.0.1", resolve));
const port = portProbe.address().port;
await new Promise(resolve => portProbe.close(resolve));
const config = { host: "127.0.0.1", port, user: "postgres", database: "postgres", password, connectionTimeoutMillis: 5000 };
const db = new Client(config);
const other = new Client(config);
const storageDb = new Client(config);
function pg(command, args) {
  execFileSync(join(binDir,command), args, {windowsHide:true, stdio:"inherit", timeout:90000});
}
function read(path) { return readFileSync(new URL(path, import.meta.url), "utf8"); }
async function scalar(sql, params = [], client = db) {
  return Object.values((await client.query(sql,params)).rows[0])[0];
}
const base = "https://fixture.invalid/storage/v1/object/public/product-images/";
async function product() {
  return scalar("insert into products(id,title,stock,price) values(gen_random_uuid(),'fixture',4,10) returning id");
}
async function image(id, name, url = base + name) {
  await db.query("insert into product_images(product_id,image_url) values ($1,$2)",[id,url]);
}
function del(ids, request = randomUUID(), client = db) {
  return scalar("select delete_catalog_products($1,$2,$3)",[request,ids,base], client);
}
function hold(productId, key = randomUUID(), client = db) {
  return scalar("select ensure_checkout_selection_hold($1,null,$2)",[key,JSON.stringify([{product_id:productId,quantity:1}])],client);
}
function receipt(attemptId, client = db) {
  return scalar("select apply_checkout_payment_receipt($1,$2,'completed','10','10','0','GEL')",["bank-"+attemptId,attemptId],client);
}
let started = false;
try {
  pg("initdb",["-D",dataDir,"-U","postgres","-A","scram-sha-256","--pwfile",passfile,"--locale=C","--encoding=UTF8","--no-sync"]);
  pg("pg_ctl",["-D",dataDir,"-l",join(root,"postgres.log"),"-o","-h 127.0.0.1 -p "+port,"-w","start"]);
  started = true;
  await db.connect();
  await other.connect();
  await storageDb.connect();
  console.log("PostgreSQL", await scalar("show server_version"));
  await db.query(read("./fixtures/product-deletion.sql"));
  const bog = read("../docs/sql/add-bog-payment-lifecycle.sql");
  await db.query(bog.slice(bog.indexOf("CREATE TABLE IF NOT EXISTS public.payment_events"),bog.indexOf("CREATE INDEX IF NOT EXISTS payment_events_order_id_idx")));
  await db.query(read("../docs/sql/add-checkout-lifecycle.sql"));
  await db.query(read("../docs/sql/add-checkout-hold-ttl.sql"));
  if (process.argv.includes("--hosted-storage")) {
    const { testHostedStorage } = await import("./fixtures/product-hosted-storage.mjs");
    await testHostedStorage({ db, root, migration: read("../docs/sql/add-safe-product-deletion.sql") });
  } else if (process.argv.includes("--recovery-only")) {
    await db.query(read("../docs/sql/add-safe-product-deletion.sql"));
    await testCreateRecovery({ db, other, owner: storageDb, base });
  } else {
    await testProductDeletion();
  }
} finally {
  await Promise.allSettled([db.end(),other.end(),storageDb.end()]);
  if (started) pg("pg_ctl",["-D",dataDir,"-m","fast","-w","stop"]);
  if (dirname(root) === resolve(tmpdir()) && basename(root).startsWith("blades-deletion-test-")) {
    rmSync(root,{recursive:true,force:true});
  }
}

async function testProductDeletion() {
  const historical = await product();
  const originalKey = randomUUID();
  const original = await hold(historical,originalKey);
  assert.equal((await hold(historical,originalKey)).attempt_id,original.attempt_id);
  await scalar("select checkout_claim_and_release_prepared_unsent($1)",[original.attempt_id]);
  await db.query(read("../docs/sql/add-safe-product-deletion.sql"));
  assert.equal(await scalar("select catalog_product_id from checkout_items where product_id=$1",[historical]),historical);
  await db.query("set role service_role");
  await other.query("set role service_role");
  await other.query("set statement_timeout='5s'");

  const fresh = await product();
  const owned = randomUUID()+"-product-image.webp";
  const shared = randomUUID()+"-product-image.webp";
  const survivor = await product();
  await image(fresh,owned);
  await image(fresh,shared);
  await image(survivor,shared,base+shared.replace("-product", "%2Dproduct"));
  await db.query("insert into product_categories values ($1)",[fresh]);
  for (const name of [owned,shared]) writeFileSync(join(root,name), "synthetic object");
  await db.query("reset role");
  await db.query("insert into storage.objects values ('product-images',$1),('product-images',$2)",[owned,shared]);
  await db.query("set role service_role");

  const active = await product();
  const activeKey = randomUUID();
  const attempt = await hold(active,activeKey);
  await assert.rejects(del([active,fresh]), /catalog:payment/);
  assert.equal(await scalar("select count(*)::int from product_images where product_id=$1",[fresh]),2);
  assert.equal(await scalar("select count(*)::int from product_deletions"),0);
  const token = randomUUID();
  await db.query("insert into product_image_writers(token,product_id) values($1,$2)",[token,fresh]);
  await assert.rejects(del([fresh]),/catalog:busy/);
  await db.query("delete from product_image_writers where token=$1",[token]);
  console.log("PASS blocked batch preserves products, references, files and writer leases");

  const request = randomUUID();
  await db.query("begin");
  assert.equal(await del([fresh,historical],request), request);
  assert.deepEqual((await other.query("select * from claim_product_cleanup($1,$2)",[randomUUID(),request])).rows,[]);
  const competing = del([fresh],randomUUID(),other);
  await assert.rejects(competing,e => e.code === "55P03");
  const late = receipt(original.attempt_id,other);
  await db.query("commit");
  assert.equal((await late).result,"quarantine_late_completed");
  assert.equal((await receipt(original.attempt_id)).result,"already_recorded");
  assert.equal(await scalar("select count(*)::int from orders"),0);
  const hist = (await db.query("select product_id,catalog_product_id,title,unit_price::int,quantity from checkout_items where payment_attempt_id=$1",[original.attempt_id])).rows[0];
  assert.deepEqual(hist,{product_id:historical,catalog_product_id:null,title:"fixture",unit_price:10,quantity:1});
  assert.equal(await del([historical,fresh],request),request);
  await assert.rejects(del([survivor],request),/catalog:invalid/);
  assert.equal(await scalar("select count(*)::int from product_categories where product_id=$1",[fresh]),0);
  await assert.rejects(image(survivor,owned),/catalog:image_retired/);
  assert.equal(await scalar("select count(*)::int from product_cleanup_files where request_id=$1",[request]),5);
  console.log("PASS migration of historical rows, transaction visibility, overlap, replay and late callback");

  // Exercise the actual worker against the local DB and disposable files.
  await db.query("reset role");
  let failRemove = true;
  const storageClient = {
    async rpc(name, args) {
      if (name === "claim_product_cleanup") {
        return {data:(await db.query("select * from claim_product_cleanup($1,$2)",[args.p_lease,args.p_request])).rows};
      }
      assert.equal(name,"finish_product_cleanup");
      await db.query("select finish_product_cleanup($1)",[args.p_lease]);
      return {error:null};
    },
    storage:{ from(bucket) {
      assert.equal(bucket,"product-images");
      return { async remove(names) {
        for (const name of names) {
          assert.equal(basename(name),name);
          assert.notEqual(name,shared);
          if (name === owned && failRemove) continue;
          rmSync(join(root,name),{force:true});
          await storageDb.query("delete from storage.objects where bucket_id=$1 and name=$2",[bucket,name]);
        }
        return {error:failRemove ? {message:"interrupted"} : null};
      }};
    }},
  };
  const orphanLease=randomUUID();
  assert.equal((await db.query("select * from claim_product_cleanup($1,$2)",[orphanLease,request])).rowCount,5);
  assert.equal(await processProductCleanup(storageClient,request),0);
  await db.query("update product_cleanup_files set available_at=now() where lease_id=$1",[orphanLease]);
  await assert.rejects(processProductCleanup(storageClient,request),/incomplete/);
  assert.equal(await scalar("select count(*)::int from product_cleanup_files where not done"),1);
  failRemove=false;
  await db.query("update product_cleanup_files set available_at=now() where not done");
  assert.equal(await processProductCleanup(storageClient,null),1);
  assert.ok(existsSync(join(root,shared)));
  assert.ok(!existsSync(join(root,owned)));
  assert.equal(await scalar("select count(*)::int from product_cleanup_files where not done"),0);
  // A late Storage write after a lost response must re-enter the retry queue.
  writeFileSync(join(root,owned),"late synthetic upload");
  await db.query("insert into storage.objects values ('product-images',$1)",[owned]);
  await db.query("update product_cleanup_files set available_at=now() where name=$1",[owned]);
  assert.equal(await processProductCleanup(storageClient,null),1);
  assert.ok(!existsSync(join(root,owned)));
  console.log("PASS worker crash, lease expiry, partial deletion, restart and shared encoded URL");

  await db.query("set role service_role");
  const interrupted=await product();
  const abandoned=randomUUID()+"-product-image.webp";
  await db.query("insert into product_image_writers(token,creating_product_id,master_names) values(gen_random_uuid(),$1,$2)",[interrupted,[abandoned]]);
  await assert.rejects(del([interrupted]),/catalog:busy/);
  await db.query("reset role");
  await db.query("update product_image_writers set expires_at=now() where creating_product_id=$1",[interrupted]);
  await db.query("set role service_role");
  await del([interrupted]);
  assert.equal(await scalar("select count(*)::int from product_cleanup_files where name=$1",[abandoned]),1);
  const left=await product();
  const right=await product();
  const joint=randomUUID()+"-product-image.webp";
  await image(left,joint);
  await image(right,joint);
  await image(left,"external","https://outside.invalid/" + randomUUID()+"-product-image.webp");
  await image(left,"legacy",base+"legacy.png");
  const together=randomUUID();
  await db.query("begin");
  await del([left,right],together);
  const attach=other.query("insert into product_images(product_id,image_url) values ($1,$2)",[survivor,base+joint]);
  const rejectedAttach=assert.rejects(attach,/catalog:image_retired/);
  await db.query("commit");
  await rejectedAttach;
  assert.equal(await scalar("select count(*)::int from product_cleanup_files where request_id=$1",[together]),5);
  console.log("PASS abandoned create upload, last shared owners, concurrent attachment and legacy URLs");
  for (const [status,dispatch,review] of [["rejected","attempted",false],["rejected","unsent",true],
    ["needs_review","attempted",true],["sending","attempted",false],["awaiting","accepted",false]]) {
    const id=await product();
    const line=await hold(id);
    await scalar("select checkout_claim_and_release_prepared_unsent($1)",[line.attempt_id]);
    await db.query("update payment_attempts set status=$1,dispatch_state=$2,review_required=$3 where id=$4",[status,dispatch,review,line.attempt_id]);
    await assert.rejects(del([id]),/catalog:payment/);
  }
  const another=await product();
  await other.query("begin");
  await hold(another,randomUUID(),other);
  await assert.rejects(del([another]),e=>e.code==="55P03");
  await other.query("commit");
  await assert.rejects(del([another]),/catalog:payment/);
  const sending=await scalar("select claim_payment_attempt_send($1)",[attempt.attempt_id]);
  assert.equal(sending.result,"claimed");
  await scalar("select record_payment_attempt_result($1,'accepted',$2,'https://fixture.invalid/pay')",[attempt.attempt_id,"bank-"+attempt.attempt_id]);
  await other.query("begin");
  assert.equal((await receipt(attempt.attempt_id,other)).result,"applied_paid");
  await assert.rejects(del([active]),e=>e.code==="55P03");
  await other.query("commit");
  await assert.rejects(del([active]),/catalog:order/);
  assert.equal((await receipt(attempt.attempt_id)).result,"already_recorded");
  assert.equal((await hold(active,activeKey)).result,"already_paid");
  assert.equal(await scalar("select count(*)::int from order_items where product_id=$1",[active]),1);
  assert.equal(await scalar("select stock from products where id=$1",[active]),3);
  assert.equal(await scalar("select reserved_quantity from products where id=$1",[active]),0);
  console.log("PASS sent/review guards, parallel reservation and paid callback, idempotent stock and order");

  // Run both production Server Actions. Substitute only their Next.js/Supabase
  // boundaries; delete_catalog_products still runs inside the real database.
  const invalidated = [];
  let simulateOutage = false;
  let authorized = true;
  const actionClient = {
    async rpc(name,args) {
      if (name === "delete_catalog_products") {
        try {
          return {data:await scalar("select delete_catalog_products($1,$2,$3)",[args.p_request,args.p_ids,args.p_image_base])};
        } catch (error) {
          return {error:{code:error.code,message:error.message}};
        }
      }
      if (simulateOutage) throw new Error("offline");
      return storageClient.rpc(name,args);
    },
    storage:storageClient.storage,
    from(table) {
      assert.equal(table,"product_cleanup_files");
      return {select:()=>({eq:(_key,request)=>({eq:async()=>({
        count:await scalar("select count(*)::int from product_cleanup_files where request_id=$1 and not done",[request]),
      })})})};
    },
  };
  const bindings = {requireAdmin:async()=>{if (!authorized) throw new Error("Unauthorized");},
    createAdminClient:()=>actionClient,revalidatePath:path=>invalidated.push(path)};
  const imports = new Map([["next/cache","revalidatePath"],["@/lib/auth/require-admin","requireAdmin"],
    ["@/lib/supabase/admin","createAdminClient"]]);
  globalThis.__productDeletionTest = bindings;
  const hooks = registerHooks({resolve(specifier,context,next) {
    const name = imports.get(specifier);
    if (name && context.parentURL?.endsWith("/actions/products/delete-products-bulk.ts")) {
      return {url:"data:text/javascript,export const "+name+"=globalThis.__productDeletionTest."+name,shortCircuit:true};
    }
    return next(specifier,context);
  }});
  try {
    process.env.NEXT_PUBLIC_SUPABASE_URL = new URL(base).origin;
    process.env.CATALOG_PRODUCT_DELETE_ENABLED = "true";
    const {deleteProduct} = await import("../src/actions/products/delete-product.ts");
    const {deleteProductsBulk} = await import("../src/actions/products/delete-products-bulk.ts");
    assert.equal(await deleteProduct(active),"productDeleteOrder");
    assert.equal(await deleteProduct(another),"productDeletePayment");
    assert.equal(await deleteProduct("invalid"),"productDeleteFailed");
    assert.equal(invalidated.length,0);
    const single=await product();
    authorized=false;
    await assert.rejects(deleteProduct(single),/Unauthorized/);
    authorized=true;
    assert.equal(await deleteProduct(single),"productDeleted");
    assert.equal(await deleteProduct(single),"productDeleted");
    assert.ok(invalidated.includes("/admin/products"));
    const one=await product();
    const two=await product();
    await image(one,randomUUID()+"-product-image.webp");
    simulateOutage=true;
    assert.equal(await deleteProductsBulk({productIds:[one,two]}),"productCleanupPending");
    simulateOutage=false;
    assert.equal(await deleteProductsBulk({productIds:[two,one]}),"productDeleted");
    console.log("PASS single/bulk Server Actions, admin gate, error messages, cache invalidation and pending retry");
  } finally {
    hooks.deregister();
    delete globalThis.__productDeletionTest;
  }
}
