import * as push from "web-push";
import { createAdminClient } from "@/lib/supabase/admin";
import { parishDay } from "@/lib/parish-time";

export async function GET(req: Request) {
  const {
    CRON_SECRET,
    VAPID_PRIVATE_KEY,
    NEXT_PUBLIC_VAPID_KEY,
    VAPID_CONTACT,
  } = process.env;
  if (
    !CRON_SECRET ||
    req.headers.get("authorization") !== "Bearer " + CRON_SECRET
  )
    return new Response(null, { status: 401 });
  if (!VAPID_PRIVATE_KEY || !NEXT_PUBLIC_VAPID_KEY || !VAPID_CONTACT)
    return new Response(null, { status: 503 });
  const db = createAdminClient();
  const { data, error } = await db.rpc("daily_portal_devices");
  if (error) return new Response(null, { status: 503 });
  let sent = 0,
    failed = 0;
  const devices: push.PushSubscription[] = data ?? [];
  for (let i = 0; i < devices.length; i += 8)
    await Promise.all(
      devices.slice(i, i + 8).map(async (device) => {
        try {
          const u = new URL(device.endpoint);
          if (
            u.protocol !== "https:" ||
            u.port ||
            u.username ||
            u.password ||
            ![
              "fcm.googleapis.com",
              "updates.push.services.mozilla.com",
              "web.push.apple.com",
            ].includes(u.hostname)
          )
            return;
          await push.sendNotification(
            device,
            JSON.stringify({
              body: "Hay novedades o recordatorios para ti. Revisa Mi portal.",
            }),
            {
              TTL: 21600,
              timeout: 4000,
              vapidDetails: {
                subject: VAPID_CONTACT,
                publicKey: NEXT_PUBLIC_VAPID_KEY,
                privateKey: VAPID_PRIVATE_KEY,
              },
            },
          );
          const result = await db
            .from("portal_devices")
            .update({ delivered: parishDay() })
            .eq("endpoint", device.endpoint);
          if (result.error) failed++;
          else sent++;
        } catch (e) {
          failed++;
          if (
            e instanceof push.WebPushError &&
            [404, 410].includes(e.statusCode)
          )
            await db
              .from("portal_devices")
              .delete()
              .eq("endpoint", device.endpoint);
        }
      }),
    );
  return Response.json({ sent, failed });
}
