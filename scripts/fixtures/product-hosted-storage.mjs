import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseEnv } from "node:util";
import { createClient } from "@supabase/supabase-js";
import { processProductCleanup } from "../../src/lib/products/product-image-storage-cleanup.ts";
import { productImageStorageFileName } from "../../src/lib/products/product-image-storage-key.ts";
import { uploadMainImage } from "../../src/lib/products/upload-main-image.ts";

const ref = "iardzinooopwrdekrpbx";
const origin = "https://" + ref + ".supabase.co";
const host = "aws-0-ap-southeast-1.pooler.supabase.com";
const bucket = "product-images";
const caUrl = "https://supabase-downloads.s3-ap-southeast-1.amazonaws.com/prod/ssl/prod-ca-2021.crt";
const bytes = Buffer.from("UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA", "base64");
const file = new File([bytes], "test.webp", {type:"image/webp"});

function checked(result) {
  if (result.error) throw Error(result.error.message);
  return result.data;
}

// All catalog mutations and DDL are local. The worker reads the actual TEST
// Storage metadata via a SELECT-only foreign table over verified PostgreSQL TLS.
async function connectMetadata(db, env, root) {
  const ca = await fetch(caUrl, { redirect:"error" });
  assert.ok(ca.ok);
  const caPath = join(root, "supabase-ca.crt");
  writeFileSync(caPath, await ca.text());
  await db.query("create extension postgres_fdw");
  const createServer = await db.query(
    "select format('create server hosted_storage foreign data wrapper postgres_fdw options(host %L, dbname %L, sslmode %L, sslrootcert %L, updatable %L, connect_timeout %L)', $1::text,'postgres','verify-full',$2::text,'false','10') as ddl",
    [host, caPath]);
  await db.query(createServer.rows[0].ddl);
  const mapping = await db.query(
    "select format('create user mapping for service_role server hosted_storage options(user %L,password %L)', $1::text,$2::text) as ddl",
    ["postgres."+ref, env.SUPABASE_DB_PASSWORD]);
  await db.query(mapping.rows[0].ddl);
  await db.query(`drop table storage.objects;
    create foreign table storage.objects(bucket_id text, name text) server hosted_storage
      options(schema_name 'storage', table_name 'objects', updatable 'false');
    grant usage on foreign server hosted_storage to service_role;
    grant select on storage.objects to service_role`);
}

export async function testHostedStorage({ db, root, migration }) {
  const env = parseEnv(readFileSync(new URL("../../.env.test.local", import.meta.url), "utf8"));
  assert.equal(new URL(env.NEXT_PUBLIC_SUPABASE_URL).origin, origin);
  assert.equal(env.SUPABASE_DB_HOST, host);
  assert.ok(env.SUPABASE_SECRET_KEY && env.SUPABASE_DB_PASSWORD);
  assert.equal(db.host, "127.0.0.1");
  await connectMetadata(db, env, root);
  await db.query(migration);
  await db.query("set role service_role");

  const client = createClient(origin, env.SUPABASE_SECRET_KEY, {
    auth:{persistSession:false,autoRefreshToken:false},
    global:{ fetch:(url, options) => {
      assert.equal(new URL(url).origin, origin);
      return fetch(url, {...options, redirect:"error"});
    } },
  });
  const objects = client.storage.from(bucket);
  const shared = productImageStorageFileName(), owned = productImageStorageFileName();
  const orphan = productImageStorageFileName(), variant = owned.replace(".webp","-w128.webp");
  const uploaded = [owned, variant, shared, orphan];
  const allowed = new Set([owned, orphan].flatMap(master =>
    ["","-w128","-w384","-w768","-w1280"].map(s => master.slice(0,-5)+s+".webp")));
  const presence = async key => (await db.query(
    "select 1 from storage.objects where bucket_id=$1 and name=$2", [bucket,key])).rowCount;
  const download = async key => Buffer.from(await checked(await objects.download(key)).arrayBuffer());
  assert.equal(await presence(owned), 0); // Establish FDW TLS before the first hosted write.
  assert.ok(!checked(await client.storage.listBuckets()).some(b => b.id===bucket), "Dedicated TEST bucket must be absent");
  checked(await client.storage.createBucket(bucket, { public:true, allowedMimeTypes:["image/webp"] }));
  console.log("Created dedicated TEST bucket", ref, bucket, "fixture names", uploaded);
  try {
    const base = origin+"/storage/v1/object/public/"+bucket+"/";
    for (const key of [owned, shared]) assert.equal(await uploadMainImage(client,file,key), base+key);
    checked(await objects.upload(variant,file));
    assert.deepEqual(await download(owned),bytes);
    assert.equal(await presence(variant),1);
    console.log("PASS real upload, byte-for-byte authenticated download and hosted metadata");

    const target = randomUUID(), survivor = randomUUID(), request = randomUUID(), unfinished = randomUUID();
    await db.query("insert into products(id,title,price) values($1,'target',10),($2,'survivor',10)",[target,survivor]);
    await db.query("insert into product_images(product_id,image_url) values($1,$3),($1,$4),($2,$4)",
      [target,survivor,base+owned,base+shared]);
    await db.query("insert into product_image_writers(token,creating_product_id,master_names) values(gen_random_uuid(),$1,$2)",
      [unfinished,[orphan]]);
    assert.equal(await uploadMainImage(client,file,orphan),base+orphan);
    assert.equal(await presence(orphan),1);
    // Stop this create before the product INSERT. Advance only its local lease.
    await db.query("update product_image_writers set expires_at=now() where creating_product_id=$1",[unfinished]);
    await db.query("select delete_catalog_products($1,$2,$3)",[request,[target],base]);
    assert.equal(await presence(owned),1);
    assert.equal((await db.query("select 1 from products where id=$1",[target])).rowCount,0);

    const batches = [];
    let splitFirstBatch = true;
    const worker = {
      async rpc(fn, args) {
        if (fn==="claim_product_cleanup") {
          const { rows } = await db.query("select * from claim_product_cleanup($1,$2)",[args.p_lease,args.p_request]);
          return {data:rows};
        }
        assert.equal(fn,"finish_product_cleanup");
        await db.query("select finish_product_cleanup($1)",[args.p_lease]);
        return {data:null};
      },
      storage:{from(id) {
        assert.equal(id,bucket);
        return {async remove(keys) {
          assert.ok(keys.length && keys.every(key => allowed.has(key)), "Unexpected file in cleanup");
          batches.push([...keys]);
          if (splitFirstBatch) {
            splitFirstBatch=false;
            // Actually delete the first part through the Storage API, then inject
            // a transport failure before the rest. The acknowledgement uses live SQL.
            assert.ok(keys.includes(owned) && keys.includes(variant));
            checked(await objects.remove([owned]));
            return {error:{message:"injected connection interruption"}};
          }
          return objects.remove(keys);
        }};
      }},
    };
    await assert.rejects(processProductCleanup(worker,request), /cleanup_incomplete/);
    assert.equal(await presence(owned),0);
    assert.equal(await presence(variant),1);
    const pending = await db.query("select name from product_cleanup_files where request_id=$1 and not done",[request]);
    assert.deepEqual(pending.rows,[{name:variant}]);
    await db.query("update product_cleanup_files set available_at=now() where request_id=$1",[request]);
    assert.equal(await processProductCleanup(worker,request),1);
    assert.deepEqual(batches.at(-1),[variant]);
    assert.equal(await presence(variant),0);
    assert.equal(await processProductCleanup(worker,request),0);
    assert.deepEqual(await download(shared),bytes);
    console.log("PASS partial real removal, one pending variant, exact retry, repeat and surviving shared bytes");

    assert.equal(await processProductCleanup(worker,null),5);
    assert.equal(await presence(orphan),0);
    assert.equal(await processProductCleanup(worker,null),0);
    assert.equal((await db.query("select 1 from product_cleanup_files where request_id=$1 and not done",[unfinished])).rowCount,0);
    await assert.rejects(db.query("insert into products(id,title,price) values($1,'late',10)",[unfinished]),/catalog:create_expired/);
    assert.deepEqual(await download(shared),bytes);
    console.log("PASS interrupted create reconciled, already-missing objects handled, late INSERT fenced");
  } finally {
    // The hosted bucket was created by this run. Never empty a bucket recursively.
    // deleteBucket also refuses if anyone else added an object in the meantime.
    checked(await objects.remove(uploaded));
    assert.deepEqual(checked(await objects.list("",{limit:1})),[]);
    checked(await client.storage.deleteBucket(bucket));
    assert.ok(!checked(await client.storage.listBuckets()).some(b => b.id===bucket));
    console.log("PASS all fixture objects and this run's empty TEST bucket removed");
  }
}
