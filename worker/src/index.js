const ALLOWED_ORIGIN = "https://a81826085-maker.github.io";
const corsHeaders = (origin) => ({
  "Access-Control-Allow-Origin": origin === ALLOWED_ORIGIN ? ALLOWED_ORIGIN : "null",
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Vary": "Origin"
});
const json = (data, status = 200, origin = "") =>
  new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders(origin), "Content-Type": "application/json", "Cache-Control": "no-store" }
  });

async function answerPreCheckout(env, query, ok, errorMessage) {
  return fetch("https://api.telegram.org/bot" + env.TELEGRAM_BOT_TOKEN + "/answerPreCheckoutQuery", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      pre_checkout_query_id: query.id,
      ok,
      ...(ok ? {} : { error_message: errorMessage || "Счёт недействителен. Создайте новый." })
    })
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin") || "";
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }

    if (url.pathname === "/health" && request.method === "GET") {
      return json({ ok: true, service: "ArtDonate API" }, 200, origin);
    }

    if (url.pathname === "/api/create-invoice" && request.method === "POST") {
      if (origin !== ALLOWED_ORIGIN) return json({ error: "Запрос с этого сайта запрещён" }, 403, origin);
      let body;
      try { body = await request.json(); } catch { return json({ error: "Некорректный запрос" }, 400, origin); }
      const amount = Number(body.amount);
      const nickname = String(body.nickname || "Аноним").trim().slice(0, 32) || "Аноним";
      const message = String(body.message || "").trim().slice(0, 180);
      if (!Number.isInteger(amount) || amount < 1 || amount > 100000) {
        return json({ error: "Сумма должна быть от 1 до 100000 Stars" }, 400, origin);
      }
      if (!env.TELEGRAM_BOT_TOKEN || !env.ALERTS) return json({ error: "Сервер ещё не настроен" }, 503, origin);

      const payload = crypto.randomUUID();
      await env.ALERTS.put("pending:" + payload, JSON.stringify({
        amount, nickname, message, created: Date.now()
      }), { expirationTtl: 3600 });

      const telegramResponse = await fetch("https://api.telegram.org/bot" + env.TELEGRAM_BOT_TOKEN + "/createInvoiceLink", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: "Донат на стрим",
          description: message || "Поддержка стрима",
          payload,
          provider_token: "",
          currency: "XTR",
          prices: [{ label: "Поддержка стрима", amount }]
        })
      });
      const data = await telegramResponse.json();
      if (!data.ok) {
        await env.ALERTS.delete("pending:" + payload);
        return json({ error: "Telegram не смог создать счёт" }, 502, origin);
      }
      return json({ url: data.result }, 200, origin);
    }

    if (url.pathname === "/telegram/webhook" && request.method === "POST") {
      if (!env.TELEGRAM_WEBHOOK_SECRET ||
          request.headers.get("X-Telegram-Bot-Api-Secret-Token") !== env.TELEGRAM_WEBHOOK_SECRET) {
        return new Response("Forbidden", { status: 403 });
      }
      if (!env.TELEGRAM_BOT_TOKEN || !env.ALERTS) return new Response("Not configured", { status: 503 });
      let update;
      try { update = await request.json(); } catch { return new Response("Bad Request", { status: 400 }); }

      if (update.pre_checkout_query) {
        const q = update.pre_checkout_query;
        const pendingRaw = q.invoice_payload ? await env.ALERTS.get("pending:" + q.invoice_payload) : null;
        let pending = null;
        try { pending = pendingRaw ? JSON.parse(pendingRaw) : null; } catch {}
        const valid = !!pending && q.currency === "XTR" && Number(q.total_amount) === pending.amount;
        await answerPreCheckout(env, q, valid, "Счёт недействителен или устарел. Создайте новый.");
      }

      const payment = update.message?.successful_payment;
      if (payment && payment.currency === "XTR") {
        const key = "pending:" + payment.invoice_payload;
        const raw = await env.ALERTS.get(key);
        if (raw) {
          const donor = JSON.parse(raw);
          if (Number(payment.total_amount) === donor.amount) {
            await env.ALERTS.delete(key);
            const event = {
              id: payment.telegram_payment_charge_id,
              amount: payment.total_amount,
              nickname: donor.nickname,
              message: donor.message,
              created: Date.now()
            };
            await env.ALERTS.put("latest", JSON.stringify(event), { expirationTtl: 86400 });
          }
        }
      }
      return new Response("ok");
    }

    if (url.pathname === "/api/latest-alert" && request.method === "GET") {
      if (origin !== ALLOWED_ORIGIN) return json({ error: "Запрос с этого сайта запрещён" }, 403, origin);
      if (!env.ALERTS) return json({ error: "KV не настроен" }, 503, origin);
      const raw = await env.ALERTS.get("latest");
      return json(raw ? JSON.parse(raw) : null, 200, origin);
    }
    return json({ error: "Not found" }, 404, origin);
  }
};