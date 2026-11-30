// Deno tests for the shared SMS layer.
// Run: deno test --allow-env --allow-net supabase/tests/sms_test.ts
import { assertEquals, assert, assertStringIncludes } from "https://deno.land/std@0.177.0/testing/asserts.ts";
import { normalizePhone, buildSmsContent, sendSms, sendTemplatedSms } from "../functions/_shared/sms.ts";

Deno.test("normalizePhone handles Ghanaian formats for Intek", () => {
  // Intek expects digits only, without a leading '+'.
  assertEquals(normalizePhone("0243123456"), "233243123456");
  assertEquals(normalizePhone("233243123456"), "233243123456");
  assertEquals(normalizePhone("+233243123456"), "233243123456");
  assertEquals(normalizePhone("024 312 3456"), "233243123456");
  assertEquals(normalizePhone("00233243123456"), "233243123456");
});

Deno.test("normalizePhone rejects junk", () => {
  assertEquals(normalizePhone(""), null);
  assertEquals(normalizePhone(null), null);
  assertEquals(normalizePhone("12345"), null);
});

Deno.test("buildSmsContent personalizes and names the employee", () => {
  const onLeave = buildSmsContent("staff_on_leave", {
    recipient_name: "Mike",
    employee_name: "Ada",
    leave_type: "Annual",
    end_date: "2026-01-09",
    handover_name: "Bob",
  })!;
  assertStringIncludes(onLeave, "Hi Mike");
  assertStringIncludes(onLeave, "Ada");
  assertStringIncludes(onLeave, "2026-01-09");
  assertStringIncludes(onLeave, "Bob");

  const returned = buildSmsContent("staff_returned", {
    recipient_name: "Mike",
    employee_name: "Ada",
    leave_type: "Annual",
  })!;
  assertStringIncludes(returned, "Ada");
  assertStringIncludes(returned, "back");
});

Deno.test("buildSmsContent returns null for unknown types", () => {
  assertEquals(buildSmsContent("nope", {}), null);
});

Deno.test("sendSms skips without key", async () => {
  const prev = Deno.env.get("INTEK_SMS_API_KEY");
  Deno.env.delete("INTEK_SMS_API_KEY");
  try {
    const r = await sendSms({ to: "0243123456", content: "hi" });
    assertEquals(r.status, "skipped");
  } finally {
    if (prev) Deno.env.set("INTEK_SMS_API_KEY", prev);
  }
});

Deno.test("sendSms posts to Intek with approved numeric sender and normalized number", async () => {
  Deno.env.set("INTEK_SMS_API_KEY", "test_api_key");
  Deno.env.set("INTEK_SMS_SENDER_ID", "276");
  Deno.env.set("INTEK_SMS_URL", "https://inteksms.top/api/v1/messages/send");
  const original = globalThis.fetch;
  let captured: { url: string; init: any } | null = null;
  globalThis.fetch = ((url: string, init: any) => {
    captured = { url: String(url), init };
    return Promise.resolve(
      new Response(JSON.stringify({ ok: true, data: { campaign_id: 1 } }), { status: 200 })
    );
  }) as unknown as typeof fetch;
  try {
    const r = await sendSms({ to: "0243123456", content: "hello" });
    assertEquals(r.status, "sent");
    assertStringIncludes(captured!.url, "inteksms.top/api/v1/messages/send");
    assertEquals(captured!.init.headers.Authorization, "Bearer test_api_key");
    const body = JSON.parse(captured!.init.body);
    assertEquals(body.sender_id, 276);
    assertEquals(body.recipients[0], "233243123456");
    assertEquals(body.message, "hello");
  } finally {
    globalThis.fetch = original;
    Deno.env.delete("INTEK_SMS_API_KEY");
    Deno.env.delete("INTEK_SMS_SENDER_ID");
    Deno.env.delete("INTEK_SMS_URL");
  }
});

Deno.test("sendSms flags Intek error responses as failed", async () => {
  Deno.env.set("INTEK_SMS_API_KEY", "test_api_key");
  const original = globalThis.fetch;
  globalThis.fetch = (() =>
    Promise.resolve(
      new Response(JSON.stringify({ ok: false, error: "Sender ID not found/approved for this account" }), { status: 403 })
    )) as unknown as typeof fetch;
  try {
    const r = await sendSms({ to: "0243123456", content: "hello" });
    assertEquals(r.status, "failed");
    assertStringIncludes(r.error || "", "Sender ID not approved");
  } finally {
    globalThis.fetch = original;
    Deno.env.delete("INTEK_SMS_API_KEY");
  }
});

Deno.test("sendTemplatedSms logs skipped sends", async () => {
  const prev = Deno.env.get("INTEK_SMS_API_KEY");
  Deno.env.delete("INTEK_SMS_API_KEY");
  let logged: any = null;
  const fakeSupabase = {
    from: () => ({
      insert: (row: any) => {
        logged = row;
        return Promise.resolve({ data: null, error: null });
      },
    }),
  } as any;
  try {
    const ok = await sendTemplatedSms(fakeSupabase, "staff_returned", "0243123456", {
      recipient_name: "Mike",
      employee_name: "Ada",
      leave_type: "Annual",
    });
    assertEquals(ok, false);
    assert(logged);
    assertEquals(logged.status, "skipped");
    assertStringIncludes(logged.content, "Ada");
  } finally {
    if (prev) Deno.env.set("INTEK_SMS_API_KEY", prev);
  }
});

Deno.test("sendTemplatedSms logs successful sends", async () => {
  Deno.env.set("INTEK_SMS_API_KEY", "test_api_key");
  Deno.env.set("INTEK_SMS_SENDER_ID", "276");
  Deno.env.set("INTEK_SMS_URL", "https://inteksms.top/api/v1/messages/send");
  const original = globalThis.fetch;
  globalThis.fetch = (() =>
    Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200 }))) as unknown as typeof fetch;
  let logged: any = null;
  const fakeSupabase = {
    from: () => ({
      insert: (row: any) => {
        logged = row;
        return Promise.resolve({ data: null, error: null });
      },
    }),
  } as any;
  try {
    const ok = await sendTemplatedSms(fakeSupabase, "staff_on_leave", "0243123456", {
      recipient_name: "Mike",
      employee_name: "Ada",
      leave_type: "Annual",
      end_date: "2026-01-09",
    });
    assertEquals(ok, true);
    assert(logged);
    assertEquals(logged.status, "sent");
    assertEquals(logged.to_phone, "0243123456");
  } finally {
    globalThis.fetch = original;
    Deno.env.delete("INTEK_SMS_API_KEY");
    Deno.env.delete("INTEK_SMS_SENDER_ID");
    Deno.env.delete("INTEK_SMS_URL");
  }
});
