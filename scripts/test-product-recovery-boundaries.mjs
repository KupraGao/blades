// node --import ./scripts/register-test-imports.mjs --test scripts/test-product-recovery-boundaries.mjs
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { beginProductImageWrite } from "../src/lib/products/product-image-storage-key.ts";
import { deleteGalleryImageRecord } from "../src/lib/products/delete-gallery-image-record.ts";
import { verifyProductRollback } from "./verify-product-rollback.mjs";

test("finishWrite retries database and transport failures with the same token", async () => {
  for (const first of ["returned", "thrown", "persistent"]) {
    let token, releases = 0;
    const client = { from: () => ({
      insert: async row => { token = row.token; return { error:null }; },
      delete: () => ({ eq: async (column, value) => {
        assert.equal(column, "token");
        assert.equal(value, token);
        releases++;
        if (first === "thrown" && releases === 1) throw Error("transport disconnected");
        return {error: releases === 1 || first === "persistent" ? { code: "08006" } : null};
      } }),
    }) };
    const finish = await beginProductImageWrite(client, "fixture", [], true);
    const warnings = [];
    const warn = console.warn;
    try {
      console.warn = (...args) => warnings.push(args);
      await finish();
    } finally { console.warn = warn; }
    assert.equal(releases, 2);
    assert.equal(warnings.length, first === "persistent" ? 1 : 0);
  }
});

test("rollback build denies both actions for an authenticated admin before any catalog or Storage access", async () => {
  const hooks = registerHooks({ resolve(specifier, context, next) {
    if (context.parentURL?.endsWith("/actions/products/delete-products-bulk.ts")) {
      const mock = {
        "next/cache": "export function revalidatePath(){throw Error('unexpected cache call')}",
        "@/lib/auth/require-admin": "export async function requireAdmin(){return {id:'current-admin'}}",
        "@/lib/supabase/admin": "export function createAdminClient(){throw Error('unexpected privileged access')}",
      }[specifier];
      if (mock) return { url:"data:text/javascript,"+encodeURIComponent(mock), shortCircuit:true };
    }
    return next(specifier, context);
  } });
  const original = process.env.CATALOG_PRODUCT_DELETE_ENABLED;
  try {
    const { deleteProduct } = await import("../src/actions/products/delete-product.ts");
    const { deleteProductsBulk } = await import("../src/actions/products/delete-products-bulk.ts");
    const id = "11111111-1111-4111-8111-111111111111";
    for (const setting of [undefined, "false", "TRUE"]) {
      if (setting === undefined) delete process.env.CATALOG_PRODUCT_DELETE_ENABLED;
      else process.env.CATALOG_PRODUCT_DELETE_ENABLED = setting;
      assert.equal(await deleteProduct(id), "productDeletePaused");
      assert.equal(await deleteProductsBulk({ productIds:[id] }), "productDeletePaused");
    }
    process.env.CATALOG_PRODUCT_DELETE_ENABLED = "true";
    assert.equal(await deleteProduct("invalid"), "productDeleteFailed");
    await assert.rejects(deleteProduct(id), /unexpected privileged access/);
  } finally {
    hooks.deregister();
    if (original === undefined) delete process.env.CATALOG_PRODUCT_DELETE_ENABLED;
    else process.env.CATALOG_PRODUCT_DELETE_ENABLED = original;
  }
});

test("rollback credential check requires both gateways to reject the old key and accept the replacement", async () => {
  const env = { CATALOG_PROJECT_REF:"iardzinooopwrdekrpbx", CATALOG_PREVIOUS_SUPABASE_KEY:"old", SUPABASE_SECRET_KEY:"new" };
  function gateway(oldRest, oldStorage, current = 200) {
    return async (url, options) => {
      assert.equal(options.method, "GET");
      assert.equal(options.redirect, "error");
      const rest = new URL(url).pathname.startsWith("/rest/");
      if (rest) assert.equal(options.headers["Accept-Profile"], "public");
      return {status: options.headers.apikey === "new" ? current : rest ? oldRest : oldStorage,
        json:async () => rest ? [] : { id:"product-images" }};
    };
  }
  await verifyProductRollback("--before", env, gateway(200, 200));
  await verifyProductRollback("--after", env, gateway(401, 401));
  for (const partial of [gateway(200,401), gateway(401,200), gateway(403,403), gateway(401,401,503)]) {
    await assert.rejects(verifyProductRollback("--after", env, partial), /Unexpected HTTP/);
  }
});

test("existing gallery image deletion loses the file if its final DB write fails", async t => {
  const key = "11111111-1111-4111-8111-111111111111-product-image.webp";
  const row = { product_id:"fixture", image_url:"https://fixture.invalid/storage/v1/object/public/product-images/"+key };
  const objects = new Set([key]);
  const ops = {
    select: () => ({ eq: () => ({ single: async () => ({ data:row }) }) }),
    update: () => ({ eq: () => ({ eq: () => ({ select: async () => ({ data:[{id:"image"}] }) }) }) }),
    delete: () => ({ eq: async () => {
      assert.ok(!objects.has(key));
      return { error:{ code:"40001", message:"simulated DB failure" } };
    } }),
  };
  t.mock.method(console, "log", () => {});
  t.mock.method(console, "error", () => {});
  const client = { from: () => ops, storage:{ from: () => ({ remove: async keys => {
    for (const name of keys) objects.delete(name);
    return {error:null};
  } }) } };
  await assert.rejects(deleteGalleryImageRecord(client, "image", {admin:true}), /simulated DB failure/);
  assert.equal((await ops.select().eq().single()).data.image_url, row.image_url);
  assert.ok(!objects.has(key));
});
