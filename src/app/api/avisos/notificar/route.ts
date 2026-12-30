import * as push from "web-push";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireSameOrigin, apiError, AccessError } from "@/lib/admin-access";

export async function POST(request: Request) {
  let requestId: string | null = null;
  try {
    requireSameOrigin(request);
    const body = await request.json().catch(() => null);
    if (typeof body?.id !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.id))
      throw new AccessError(400,"Aviso inválido.");
    const client = await createClient();
    const auth = await client.auth.getUser();
    if (auth.error || !auth.data.user) throw new AccessError(401,"Inicia sesión.");
    const { CRON_SECRET, VAPID_PRIVATE_KEY, NEXT_PUBLIC_VAPID_KEY, VAPID_CONTACT } = process.env;
    if (!CRON_SECRET || !VAPID_PRIVATE_KEY || !NEXT_PUBLIC_VAPID_KEY || !VAPID_CONTACT)
      throw new AccessError(503,"Web Push no está configurado.");
    const admin = createAdminClient();
    const claim = await client.rpc("claim_notice_push",{p_notice:body.id});
    if (claim.error) throw new AccessError(claim.error.code==="42501"?403:409, claim.error.code==="42501"?"Aviso no disponible o sin permiso.":"No se pudo iniciar el envío. Espera cinco minutos antes de reenviar.");
    requestId = claim.data as string;
    const notice = await admin.from("announcements").select("id,title,description").eq("id",body.id).single();
    if (notice.error || !notice.data) throw new Error();
    const payload = JSON.stringify({
      title: "RCCES · " + notice.data.title.slice(0, 100),
      body: notice.data.description.slice(0, 240),
      noticeId: notice.data.id,
    });
    type Device = {endpoint:string;keys:{auth:string;p256dh:string}};
    const devices: Device[] = [];
    for (let from=0;;from+=500) {
      const page=await admin.rpc("notice_push_targets",{p_request:requestId}).range(from,from+499);
      if(page.error) throw new Error();
      devices.push(...(page.data??[]));
      if(!page.data || page.data.length<500)break;
    }
    let sent=0,failed=0;
    for(let i=0;i<devices.length;i+=8) await Promise.all(devices.slice(i,i+8).map(async device=>{
      try {
        const url=new URL(device.endpoint);
        if(url.protocol!=="https:" || url.port || url.username || url.password ||
          !["fcm.googleapis.com","updates.push.services.mozilla.com","web.push.apple.com"].includes(url.hostname)) throw new Error();
        await push.sendNotification(device,payload,{
          TTL:21600,timeout:4000,vapidDetails:{subject:VAPID_CONTACT,publicKey:NEXT_PUBLIC_VAPID_KEY,privateKey:VAPID_PRIVATE_KEY}
        });
        sent++;
      } catch { failed++; }
    }));
    const audit=await admin.from("notice_push_requests").update({sent,failed,finished_at:new Date().toISOString()}).eq("id",requestId);
    return Response.json({sent,failed,auditRecorded:!audit.error});
  } catch(error) {
    if(requestId) return Response.json({error:"No se pudo completar el envío. Revisa el historial antes de reintentar."},{status:503});
    return apiError(error);
  }
}
