import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { removePurchasedQuantities } from "@/context/cart/actions/selection";
import type { CartItem } from "@/context/cart/types";

const sql = readFileSync(
  new URL("../../../docs/sql/add-checkout-lifecycle.sql", import.meta.url),
  "utf8",
);

assert.match(sql, /payment_attempts_one_open_uidx/);
assert.match(sql, /orders_checkout_id_uidx/);
assert.match(sql, /payment_attempts_bog_order_id_uidx/);
assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.begin_online_checkout/);
assert.match(sql, /TO service_role/);
assert.doesNotMatch(sql, /GRANT EXECUTE[\s\S]{0,180}TO anon/);
assert.match(sql, /FUNCTION public\.checkout_claim_and_release_prepared_unsent/);
assert.match(sql, /checkout_claim_and_release_prepared_unsent\(v_open_attempt_id\)/);
assert.match(sql, /reserved_quantity = product\.reserved_quantity - item\.quantity/);
assert.match(sql, /stock = product\.stock - item\.quantity/);
const releaseAt = sql.indexOf("FUNCTION public.checkout_release_held");
const consumeAt = sql.indexOf("FUNCTION public.checkout_consume_held");
const stockAt = sql.indexOf("stock = product.stock - item.quantity");
assert.ok(releaseAt >= 0 && consumeAt > releaseAt && stockAt > consumeAt);
assert.equal(sql.slice(releaseAt, consumeAt).includes("product.stock -"), false);
assert.match(sql, /'paid',/);
assert.match(sql, /'order_received'/);
assert.match(sql, /'payment_confirmed'/);
assert.match(sql, /'admin_paid_order_notification'/);
assert.doesNotMatch(sql, /#10024/);
assert.match(sql, /bog_create_order_attempted/);
assert.match(sql, /FUNCTION public\.escalate_unresolved_payment_attempts/);
assert.match(sql, /FUNCTION public\.release_payment_attempt_by_operator/);
assert.match(sql, /FUNCTION public\.remember_payment_attempt_request/);
const escalateAt = sql.indexOf("FUNCTION public.escalate_unresolved_payment_attempts");
const releaseByOperatorAt = sql.indexOf("FUNCTION public.release_payment_attempt_by_operator");
assert.equal(sql.slice(escalateAt, releaseByOperatorAt).includes("checkout_release_held"), true);
assert.match(sql, /reservation_released/);
assert.doesNotMatch(sql, /reservation_kept/);
assert.match(sql, /completed_after_release/);
assert.match(sql, /uncertain_create_order/);
const uncertainAt = sql.indexOf("IF p_outcome = 'uncertain'");
assert.ok(uncertainAt > 0);
assert.equal(
  sql.slice(uncertainAt, uncertainAt + 2000).includes("checkout_release_held"),
  true,
);

type Reservation = "held" | "released" | "consumed";
type AttemptStatus = "prepared" | "sending" | "awaiting" | "rejected" | "succeeded" | "needs_review";

type Attempt = {
  id: string;
  status: AttemptStatus;
  dispatch: "unsent" | "attempted" | "accepted";
  quantity: number;
  reservation: Reservation;
};

type World = {
  stock: number;
  reserved: number;
  attempts: Attempt[];
  orders: number;
  notices: string[];
  consumed: number;
  released: number;
};

function openAttempt(world: World): Attempt | undefined {
  return world.attempts.find((attempt) =>
    attempt.status === "prepared"
    || attempt.status === "sending"
    || attempt.status === "awaiting"
    || attempt.status === "needs_review",
  );
}

function sellable(world: World): number {
  return world.stock - world.reserved;
}

function begin(world: World, quantity: number): Attempt {
  const current = openAttempt(world);
  if (current) return current;
  if (sellable(world) < quantity) {
    throw new Error("insufficient_stock");
  }
  const attempt: Attempt = {
    id: `attempt-${world.attempts.length + 1}`,
    status: "prepared",
    dispatch: "unsent",
    quantity,
    reservation: "held",
  };
  world.reserved += quantity;
  world.attempts.push(attempt);
  return attempt;
}

function reject(world: World, attempt: Attempt): void {
  if (attempt.reservation === "held") {
    world.reserved -= attempt.quantity;
    attempt.reservation = "released";
    world.released += 1;
  }
  attempt.status = "rejected";
}

function complete(world: World, attempt: Attempt): void {
  if (attempt.status === "succeeded") return;
  if (attempt.reservation !== "held") {
    attempt.status = "needs_review";
    return;
  }
  if (world.orders > 0) {
    attempt.status = "needs_review";
    return;
  }
  world.reserved -= attempt.quantity;
  world.stock -= attempt.quantity;
  attempt.reservation = "consumed";
  attempt.status = "succeeded";
  world.orders += 1;
  world.consumed += 1;
  world.notices.push("order_received", "payment_confirmed", "admin_paid_order_notification");
}

function scenarioA(): void {
  const world: World = { stock: 5, reserved: 0, attempts: [], orders: 0, notices: [], consumed: 0, released: 0 };
  for (let index = 0; index < 3; index += 1) {
    const attempt = begin(world, 1);
    reject(world, attempt);
  }
  assert.equal(world.orders, 0);
  assert.equal(world.stock, 5);
  assert.equal(world.reserved, 0);
  assert.equal(world.notices.length, 0);
  assert.equal(world.released, 3);
  assert.equal(world.attempts.length, 3);
}

function scenarioB(): void {
  const world: World = { stock: 5, reserved: 0, attempts: [], orders: 0, notices: [], consumed: 0, released: 0 };
  reject(world, begin(world, 1));
  reject(world, begin(world, 1));
  complete(world, begin(world, 1));
  complete(world, world.attempts[2]);
  assert.equal(world.attempts.length, 3);
  assert.equal(world.orders, 1);
  assert.equal(world.consumed, 1);
  assert.equal(world.stock, 4);
  assert.equal(world.notices.filter((event) => event === "order_received").length, 1);
  assert.equal(world.notices.filter((event) => event === "payment_confirmed").length, 1);
  assert.equal(world.notices.filter((event) => event === "admin_paid_order_notification").length, 1);
}

function scenarioC(): void {
  const world: World = { stock: 2, reserved: 0, attempts: [], orders: 0, notices: [], consumed: 0, released: 0 };
  const first = begin(world, 1);
  const second = begin(world, 1);
  assert.equal(first.id, second.id);
  assert.equal(world.reserved, 1);
  complete(world, first);
  complete(world, second);
  assert.equal(world.orders, 1);
  assert.equal(world.stock, 1);
  reject(world, first);
  assert.equal(world.stock, 1);
  assert.equal(world.released, 0);
}

function scenarioD(): void {
  const world: World = { stock: 3, reserved: 0, attempts: [], orders: 0, notices: [], consumed: 0, released: 0 };
  const attempt = begin(world, 1);
  attempt.status = "awaiting";
  attempt.dispatch = "attempted";
  const again = begin(world, 1);
  assert.equal(again.id, attempt.id);
  assert.equal(world.orders, 0);
  assert.equal(world.reserved, 1);
  assert.equal(world.stock, 3);
}

function scenarioE(): void {
  const stock = { physical: 1, reserved: 0 };
  function hold(): boolean {
    if (stock.physical - stock.reserved < 1) return false;
    stock.reserved += 1;
    return true;
  }
  const results = [hold(), hold()];
  assert.deepEqual(results.sort(), [false, true]);
  assert.equal(stock.physical, 1);
  assert.equal(stock.reserved, 1);
  assert.ok(stock.physical - stock.reserved >= 0);
}

scenarioA();
scenarioB();
scenarioC();
scenarioD();
scenarioE();

const item = (quantity: number): CartItem => ({
  id: "product-1",
  title: "Blade",
  price: 10,
  image: "",
  quantity,
  stock: 5,
  selected: true,
});

const kept = removePurchasedQuantities({
  currentItems: [item(3), { ...item(1), id: "product-2" }],
  lines: [{ productId: "product-1", quantity: 1 }],
});
assert.equal(kept.find((line) => line.id === "product-1")?.quantity, 2);
assert.equal(kept.find((line) => line.id === "product-2")?.quantity, 1);

const cleared = removePurchasedQuantities({
  currentItems: kept,
  lines: [{ productId: "product-1", quantity: 1 }],
});
assert.equal(cleared.find((line) => line.id === "product-1")?.quantity, 1);
