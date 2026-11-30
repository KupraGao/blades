import assert from "node:assert/strict";
import test from "node:test";

import {
  isCheckoutPaymentSimulationEnabled,
  readCheckoutSimulationScenario,
} from "@/lib/payments/bog/checkout-payment-simulation";

const previous = {
  simulation: process.env.CHECKOUT_PAYMENT_SIMULATION,
  url: process.env.NEXT_PUBLIC_SUPABASE_URL,
  vercel: process.env.VERCEL_ENV,
};

function restore() {
  if (previous.simulation === undefined) delete process.env.CHECKOUT_PAYMENT_SIMULATION;
  else process.env.CHECKOUT_PAYMENT_SIMULATION = previous.simulation;
  if (previous.url === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  else process.env.NEXT_PUBLIC_SUPABASE_URL = previous.url;
  if (previous.vercel === undefined) delete process.env.VERCEL_ENV;
  else process.env.VERCEL_ENV = previous.vercel;
}

test("payment simulation stays off outside the isolated test project", () => {
  process.env.CHECKOUT_PAYMENT_SIMULATION = "test";
  process.env.VERCEL_ENV = "";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://kkdbbhddjfcacvtlitmw.supabase.co";
  assert.equal(isCheckoutPaymentSimulationEnabled(), false);
  assert.equal(readCheckoutSimulationScenario("completed"), null);

  process.env.VERCEL_ENV = "production";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://iardzinooopwrdekrpbx.supabase.co";
  assert.equal(isCheckoutPaymentSimulationEnabled(), false);

  delete process.env.CHECKOUT_PAYMENT_SIMULATION;
  process.env.VERCEL_ENV = "";
  assert.equal(readCheckoutSimulationScenario("http400"), null);
  restore();
});

test("payment simulation accepts only the three scenarios on the test project", () => {
  process.env.CHECKOUT_PAYMENT_SIMULATION = "test";
  process.env.VERCEL_ENV = "";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://iardzinooopwrdekrpbx.supabase.co";
  assert.equal(isCheckoutPaymentSimulationEnabled(), true);
  assert.equal(readCheckoutSimulationScenario("http400"), "http400");
  assert.equal(readCheckoutSimulationScenario("rejected"), "rejected");
  assert.equal(readCheckoutSimulationScenario("completed"), "completed");
  assert.equal(readCheckoutSimulationScenario("other"), null);
  restore();
});
