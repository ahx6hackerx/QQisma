#!/usr/bin/env node
// ---------------------------------------------------------------------------
// Qisma — API guard regression tests
//
// Covers the behaviours that are easy to break silently: role/account-type
// guards, the "every ledger edit needs a reason" rule, one-answer-per-link
// confirmations, broker lead deletion with notes, and the delete-property
// confirmation. Run against a seeded dev API:
//
//   cd backend && npm run seed && npm run dev     # in one terminal
//   cd backend && npm run test:guards             # in another
//
// BASE_URL can point elsewhere (default http://127.0.0.1:4000/api).
// The script needs the seeded demo accounts (password123) and creates one
// throwaway transaction plus a temporary broker account on each run.
// ---------------------------------------------------------------------------

const BASE = process.env.BASE_URL ?? "http://127.0.0.1:4000/api";
const PASSWORD = "password123";

const results = [];

async function call(method, path, { token, body } = {}) {
  const headers = {};
  let payload;
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    payload = JSON.stringify(body);
  }
  let res;
  try {
    res = await fetch(BASE + path, { method, headers, body: payload });
  } catch (err) {
    return { status: 0, json: null, text: String(err) };
  }
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}
  return { status: res.status, json, text, headers: res.headers };
}

function check(name, result, expected) {
  const wanted = Array.isArray(expected) ? expected : [expected];
  const ok = wanted.includes(result.status);
  results.push({ ok, name, status: result.status, body: ok ? "" : result.text.slice(0, 200) });
  console.log(`${ok ? "PASS" : "FAIL"}  ${String(result.status).padEnd(3)}  ${name}`);
  return ok;
}

function assert(name, condition, detail = "") {
  results.push({ ok: Boolean(condition), name, status: "-", body: condition ? "" : detail });
  console.log(`${condition ? "PASS" : "FAIL"}  ---  ${name}`);
  return Boolean(condition);
}

const login = (email) => call("POST", "/auth/login", { body: { email, password: PASSWORD } });

async function main() {
  const stamp = Date.now().toString().slice(-6);
  const health = await call("GET", "/health");
  if (health.status !== 200) {
    console.error(`No API at ${BASE} — start the backend first (npm run dev).`);
    process.exit(1);
  }

  // ---- authentication -----------------------------------------------------
  check("unauthenticated request is rejected", await call("GET", "/properties"), 401);
  check(
    "wrong password is rejected",
    await call("POST", "/auth/login", { body: { email: "mohammad@qisma.test", password: "not-the-password" } }),
    400
  );

  const owner = await login("mohammad@qisma.test");
  const viewer = await login("sara@qisma.test");
  const accountant = await login("accountant@qisma.test");
  check("seeded owner can sign in", owner, 200);
  check("seeded viewer can sign in", viewer, 200);
  check("seeded accountant can sign in", accountant, 200);

  // ---- Zod 4 message mapping (Arabic) -----------------------------------
  const emptyLogin = await call("POST", "/auth/login", { body: {} });
  check("empty login is rejected", emptyLogin, 400);
  assert("login reports missing email in Arabic", String(emptyLogin.json?.error?.message ?? "").includes("email: مطلوب"), JSON.stringify(emptyLogin.json));
  assert("login reports missing password in Arabic", String(emptyLogin.json?.error?.message ?? "").includes("password: مطلوب"), JSON.stringify(emptyLogin.json));

  const badRegister = await call("POST", "/auth/register", { body: { fullName: "x", email: "not-an-email" } });
  check("bad register is rejected", badRegister, 400);
  assert("register reports short name in Arabic", String(badRegister.json?.error?.message ?? "").includes("fullName:") && (String(badRegister.json?.error?.message ?? "").includes("مطلوب") || String(badRegister.json?.error?.message ?? "").includes("الاسم")), JSON.stringify(badRegister.json));
  assert("register reports bad email in Arabic", String(badRegister.json?.error?.message ?? "").includes("email:") && String(badRegister.json?.error?.message ?? "").includes("غير صحيح"), JSON.stringify(badRegister.json));
  if (!owner.json?.token || !viewer.json?.token || !accountant.json?.token) {
    console.error("Seeded accounts are missing — run `npm run seed` first.");
    process.exit(1);
  }
  const ownerToken = owner.json.token;
  const viewerToken = viewer.json.token;
  const accountantToken = accountant.json.token;
  assert("seeded owner is an admin without extra setup", owner.json.user?.isAdmin === true, "isAdmin was false");

  const properties = await call("GET", "/properties", { token: ownerToken });
  check("owner lists properties", properties, 200);
  const propertyId = properties.json?.properties?.[0]?.id;
  if (!propertyId) {
    console.error("No property to test against — run `npm run seed` first.");
    process.exit(1);
  }

  // ---- account-type guard: brokers are not owners -------------------------
  const brokerEmail = `guards.broker.${stamp}@qisma.test`;
  const broker = await call("POST", "/auth/register", {
    body: { fullName: "Guards Broker", email: brokerEmail, password: PASSWORD, accountType: "BROKER" },
  });
  check("register a broker", broker, 201);
  const brokerToken = broker.json?.token;
  check("broker cannot open the owner dashboard", await call("GET", "/dashboard", { token: brokerToken }), 403);
  const brokerProperties = await call("GET", "/properties", { token: brokerToken });
  check("broker property list does not error", brokerProperties, 200);
  assert(
    "broker sees no owner properties",
    Array.isArray(brokerProperties.json?.properties) && brokerProperties.json.properties.length === 0,
    "broker received properties that are not theirs"
  );

  // ---- role guards inside a property --------------------------------------
  check(
    "viewer cannot record a transaction",
    await call("POST", `/properties/${propertyId}/transactions`, {
      token: viewerToken,
      body: { type: "INCOME", category: "إيجار", amount: 1, date: new Date().toISOString() },
    }),
    403
  );
  check(
    "accountant cannot close a month",
    await call("POST", `/properties/${propertyId}/closings`, {
      token: accountantToken,
      body: { year: new Date().getFullYear(), month: new Date().getMonth() + 1 },
    }),
    403
  );

  // ---- ledger edits must carry a reason -----------------------------------
  const tx = await call("POST", `/properties/${propertyId}/transactions`, {
    token: ownerToken,
    body: {
      type: "INCOME",
      category: "اختبار الحُرّاس",
      amount: 1,
      description: "guards test",
      date: new Date().toISOString(),
    },
  });
  check("owner records a transaction", tx, 201);
  const txId = tx.json?.transaction?.id;

  check(
    "editing without a reason is refused",
    await call("PATCH", `/properties/${propertyId}/transactions/${txId}`, { token: ownerToken, body: { amount: 2 } }),
    400
  );
  check(
    "a reason alone is not an edit",
    await call("PATCH", `/properties/${propertyId}/transactions/${txId}`, {
      token: ownerToken,
      body: { reason: "سبب كافٍ" },
    }),
    400
  );
  check(
    "editing with a reason is accepted",
    await call("PATCH", `/properties/${propertyId}/transactions/${txId}`, {
      token: ownerToken,
      body: { amount: 2, reason: "تصحيح مبلغ الاختبار" },
    }),
    200
  );

  // ---- one answer per confirmation link -----------------------------------
  const confirmation = await call("POST", `/properties/${propertyId}/transactions/${txId}/confirmation-request`, {
    token: ownerToken,
    body: { respondentName: "طرف الاختبار" },
  });
  check("create a confirmation request", confirmation, 201);
  const confirmationId = confirmation.json?.confirmation?.id;
  check(
    "the respondent answers once",
    await call("POST", `/public/confirmations/${confirmationId}/respond`, { body: { confirmed: true } }),
    200
  );
  check(
    "a second answer is refused",
    await call("POST", `/public/confirmations/${confirmationId}/respond`, {
      body: { confirmed: false, actualAmount: 1 },
    }),
    409
  );
  check("unknown confirmation link is a 404", await call("GET", "/public/confirmations/not-a-real-id"), 404);

  // ---- deleting a property needs its exact name ---------------------------
  check(
    "deleting with the wrong name is refused",
    await call("DELETE", `/properties/${propertyId}`, { token: ownerToken, body: { confirmName: "اسم غير مطابق" } }),
    400
  );

  // ---- broker lead deletion cascades its notes ----------------------------
  const listing = await call("POST", "/broker/listings", {
    token: brokerToken,
    body: { title: `إعلان اختبار ${stamp}`, propertyType: "APARTMENT", listingType: "SALE", price: 1000 },
  });
  check("broker creates a listing", listing, 201);
  const lead = await call("POST", "/broker/leads", {
    token: brokerToken,
    body: { fullName: "عميل الاختبار", phone: "0790000000", listingId: listing.json?.listing?.id },
  });
  check("broker creates a lead", lead, 201);
  const leadId = lead.json?.lead?.id;
  check(
    "broker adds a note to the lead",
    await call("POST", `/broker/leads/${leadId}/notes`, { token: brokerToken, body: { message: "ملاحظة اختبار" } }),
    201
  );
  check("lead with notes can be deleted (no 500)", await call("DELETE", `/broker/leads/${leadId}`, { token: brokerToken }), 204);
  if (listing.json?.listing?.id) {
    check(
      "listing can be deleted",
      await call("DELETE", `/broker/listings/${listing.json.listing.id}`, { token: brokerToken }),
      204
    );
  }

  // ---- dev-only convenience: loopback origins are allowed -----------------
  if (process.env.NODE_ENV !== "production") {
    const res = await fetch(BASE + "/health", { headers: { Origin: "http://127.0.0.1:5173" } });
    const allowed = res.headers.get("access-control-allow-origin");
    assert("127.0.0.1 dev origin is allowed by CORS", Boolean(allowed), "no access-control-allow-origin header");
  }

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} guard checks passed`);
  if (failed.length) {
    console.log("\nFailures:");
    for (const f of failed) console.log(`  ${f.status}  ${f.name}\n      ${f.body.replace(/\s+/g, " ")}`);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error("Guard tests crashed:", err);
  process.exit(1);
});
