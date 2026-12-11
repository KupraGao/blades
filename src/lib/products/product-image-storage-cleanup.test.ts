import assert from "node:assert/strict";
import test from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isExactProductImageObjectName, processProductCleanup } from "./product-image-storage-cleanup";

const root = "12345678-abcd-1234-abcd-000000000001-product-image";
test("only exact catalog keys are removable", () => {
  for (const suffix of ["", "-w128", "-w384", "-w768", "-w1280"]) {
    assert.ok(isExactProductImageObjectName(root + suffix + ".webp"));
  }
  for (const name of ["", root + ".webp\n", "../" + root + ".webp", root + "-w0128.webp", root + ".png"]) {
    assert.equal(isExactProductImageObjectName(name), false);
  }
});

test("worker only removes leased names and acknowledges partial Storage responses", async () => {
  const calls: string[] = [];
  const key = root + ".webp";
  const client = {
    async rpc(name: string) {
      calls.push(name);
      return { data: [{ name: key }], error: null };
    },
    storage: { from(bucket: string) {
      assert.equal(bucket, "product-images");
      return { async remove(names: string[]) {
        assert.deepEqual(names, [key]);
        calls.push("remove");
        return { error: { message: "partial" } };
      }};
    }},
  };
  await assert.rejects(processProductCleanup(client as unknown as SupabaseClient, null), /incomplete/);
  assert.deepEqual(calls, ["claim_product_cleanup","remove","finish_product_cleanup"]);
});

test("a failed or invalid claim never reaches Storage", async () => {
  for (const result of [{error:{code:"timeout"}}, {data:[{name:"another/bucket"}]}]) {
    const client = { rpc: async () => result };
    await assert.rejects(processProductCleanup(client as unknown as SupabaseClient, null), /cleanup_(claim_failed|invalid_key)/);
  }
});
