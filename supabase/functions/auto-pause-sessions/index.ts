// supabase/functions/auto-pause-sessions/index.ts
//
// Server-side safety net: pauses sessions whose 2-hour window elapsed while the
// browser was closed. Deploy:
//   supabase functions deploy auto-pause-sessions --no-verify-jwt
//   supabase secrets set CRON_SECRET=<long-random-string>
//
// Schedule it every minute with pg_cron + pg_net (run in the SQL editor):
//
//   create extension if not exists pg_cron;
//   create extension if not exists pg_net;
//
//   select cron.schedule(
//     'auto-pause-sessions',
//     '* * * * *',
//     $$
//     select net.http_post(
//       url     := 'https://<PROJECT_REF>.supabase.co/functions/v1/auto-pause-sessions',
//       headers := jsonb_build_object('Authorization', 'Bearer <CRON_SECRET>')
//     );
//     $$
//   );
//
// Even simpler (no Edge Function at all): schedule the SQL function directly:
//   select cron.schedule('auto-pause-sql', '* * * * *', $$ select public.auto_pause_expired_sessions(); $$);

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

Deno.serve(async (req) => {
  const expected = `Bearer ${Deno.env.get("CRON_SECRET")}`;
  if (!Deno.env.get("CRON_SECRET") || req.headers.get("Authorization") !== expected) {
    return new Response("Unauthorized", { status: 401 });
  }

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false } },
  );

  const { data, error } = await supabase.rpc("auto_pause_expired_sessions");

  if (error) {
    console.error("auto-pause failed", error);
    return new Response(JSON.stringify({ ok: false, error: error.message }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }

  return new Response(JSON.stringify({ ok: true, paused: data }), {
    headers: { "Content-Type": "application/json" },
  });
});
