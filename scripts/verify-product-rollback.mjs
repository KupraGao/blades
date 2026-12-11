import { pathToFileURL } from "node:url";

// Read-only checks for server credentials from a specific deployment's inventory.
export async function verifyProductRollback(mode, env, request = fetch) {
  const allowed = ["kkdbbhddjfcacvtlitmw", "iardzinooopwrdekrpbx"];
  if (!allowed.includes(env.CATALOG_PROJECT_REF)) throw Error("Unknown catalog project");
  const origin = "https://" + env.CATALOG_PROJECT_REF + ".supabase.co";
  const previousKey = env.CATALOG_PREVIOUS_SUPABASE_KEY;
  const currentKey = env.SUPABASE_SECRET_KEY;
  if (!["--before", "--after"].includes(mode) || !previousKey) throw Error("Missing phase or previous key");
  if (mode === "--after" && (!currentKey || currentKey === previousKey)) throw Error("A distinct replacement key is required");

  async function probe(key, expectedStatus) {
    for (const path of ["/rest/v1/admin_users?select=user_id,display_name,is_active&limit=0", "/storage/v1/bucket/product-images"]) {
      const headers = { apikey: key, Authorization: "Bearer " + key };
      if (path.startsWith("/rest/")) headers["Accept-Profile"] = "public";
      const response = await request(origin + path, { method: "GET", headers, redirect: "error", cache: "no-store" });
      if (response.status !== expectedStatus) throw Error("Unexpected HTTP " + response.status + " from " + path.split("/")[1]);
      if (expectedStatus === 200) {
        const body = await response.json();
        if (path.startsWith("/rest/") ? !Array.isArray(body) || body.length > 0 : body.id !== "product-images") {
          throw Error("Unexpected response from catalog project");
        }
      }
    }
  }
  await probe(previousKey, mode === "--before" ? 200 : 401);
  if (mode === "--after") await probe(currentKey, 200);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await verifyProductRollback(process.argv[2], process.env);
    console.log("PASS", process.argv[2], "PostgREST and Storage");
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
