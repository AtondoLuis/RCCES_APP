import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { test } from "node:test";

const migrations = new URL("../supabase/migrations/", import.meta.url);
const id = (value) => `00000000-0000-4000-8000-${String(value).padStart(12, "0")}`;

test("server portal permissions isolate personal records, honor overrides, and scope notices", async () => {
  const db = new PGlite();
  try {
    await db.exec(`create schema auth;
      create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
      create role authenticated; create role anon; create role service_role bypassrls;`);
    let base = readFileSync(new URL("0001_initial_schema.sql", migrations), "utf8").replace(/^\uFEFF/, "").replace(/^(create extension if not exists pg_cron|select cron\.schedule).*$/gm, "").replace('create extension if not exists "pgcrypto";', "");
    base = base.slice(0, base.indexOf("insert into storage.buckets")) + base.slice(base.indexOf("alter table public.services add column if not exists stable_key"));
    await db.exec(base);
    for (const filename of readdirSync(migrations).filter((filename) => filename.endsWith(".sql") && filename !== "0001_initial_schema.sql").sort()) {
      await db.exec(readFileSync(new URL(filename, migrations), "utf8").replace(/^\uFEFF/, "").replace(/^(create extension if not exists pg_cron|select cron\.schedule).*$/gm, ""));
    }
    await db.exec("grant usage on schema public,auth to authenticated; grant select,insert,update,delete on all tables in schema public to authenticated;");
    await db.query("insert into parishes(id,name) values($1,'RCCES')", [id(100)]);
    await db.query("insert into auth.users(id) values($1),($2)", [id(1), id(2)]);
    await db.query("insert into people(id,parish_id,first_name,last_name,class_id) values($1,$2,'Ana','Lopez','crecimiento-5'),($3,$2,'Luis','Perez','crecimiento-4')", [id(10), id(100), id(11)]);
    await db.query("insert into profiles(id,role,parish_id,person_id,phone_contact) values($1,'ADMIN',$2,null,null),($3,'SERVIDOR',$2,$4,'+526641234567')", [id(1), id(100), id(2), id(10)]);
    await db.query("insert into service_categories(id,name) values($1,'Liturgia')", [id(20)]);
    await db.query("insert into services(id,category_id,name) values($1,$2,'Lectura')", [id(21), id(20)]);
    await db.query("insert into masses(id,parish_id,mass_date,title,status) values($1,$2,'2030-01-01','Comisión propia','published'),($3,$2,'2030-01-02','Comisión ajena','published'),($4,$2,'2030-01-03','Borrador','draft')", [id(30), id(100), id(31), id(32)]);
    await db.query("insert into mass_assignments(mass_id,service_id,person_id) values($1,$2,$3),($4,$2,$5),($6,$2,$3)", [id(30), id(21), id(10), id(31), id(11), id(32)]);

    await db.query("select set_config('test.uid',$1,false)", [id(1)]);
    await db.exec("set role authenticated");
    const noticeId = (await db.query("select create_announcement($1,$2,null,null,$3,$4,null,$5,$6) as id",
      ["Aviso general", "Información para todos", "normal", "all", [], "published"])).rows[0].id;
    await db.query("select create_announcement($1,$2,null,null,$3,$4,null,$5,$6)",
      ["Aviso privado", "Solo otro servidor", "normal", "selected", [id(11)], "published"]);
    await db.exec("reset role");
    await db.query("select set_config('test.uid',$1,false)", [id(2)]);
    await db.exec("set role authenticated");

    assert.equal((await db.query("select has_app_permission('portal.view') as allowed")).rows[0].allowed, true);
    assert.equal((await db.query("select * from service_responses()")).rows.length,1);
    await db.query("select answer_mass($1,true,array[$2::uuid],date '2030-01-01',null)",[id(30),id(21)]);
    assert.equal((await db.query("select attending from service_responses()")).rows[0].attending,true);
    await assert.rejects(db.query("select answer_mass($1,true,array[$2::uuid],date '2030-01-02',null)",[id(31),id(21)]));
    await db.exec("select portal_day((now() at time zone 'America/Tijuana')::date+1,true)");
    assert.equal((await db.query("select * from person_availability where portal_day")).rows.length,1);
    await assert.rejects(db.query("select * from daily_portal_devices()"));
    await db.exec("insert into prayers(body,shared) values('privada',false),('compartida',true)");
    assert.equal((await db.query("select body from prayers")).rows.length,2);
    assert.equal((await db.query("select * from mass_log")).rows.length,0);
    assert.equal((await db.query("select * from notice_audience($1)",[noticeId])).rows.length,0);
    assert.equal((await db.query("select phone_contact from profiles")).rows[0].phone_contact, "+526641234567");
    assert.deepEqual((await db.query("select id from people order by id")).rows.map((row) => row.id), [id(10)]);
    assert.deepEqual((await db.query("select title from masses order by title")).rows.map((row) => row.title), ["Comisión propia"]);
    assert.deepEqual((await db.query("select person_id from mass_assignments")).rows.map((row) => row.person_id), [id(10)]);
    assert.deepEqual((await db.query("select title from announcements")).rows.map((row) => row.title), ["Aviso general"]);
    await assert.rejects(db.query("select claim_notice_push($1)",[noticeId]));
    await assert.rejects(db.query("select * from notice_push_targets($1)",[noticeId]));
    await db.query("insert into announcement_reads(announcement_id,profile_id) values($1,$2)", [noticeId, id(2)]);
    assert.equal((await db.query("select count(*)::int as count from announcement_reads where profile_id=$1", [id(2)])).rows[0].count, 1);
    assert.equal((await db.query("select has_app_permission('treasury.view') as allowed")).rows[0].allowed, false);
    await assert.rejects(db.query("select create_announcement($1,$2,null,null,$3,$4,null,$5,$6)",
      ["No autorizado", "Sin permiso", "normal", "all", [], "published"]), /No autorizado/);
    await assert.rejects(db.query("select set_profile_permission_overrides($1,$2)", [id(2), JSON.stringify([{ permission_key: "treasury.view", allowed: true }])]), /No autorizado/);

    await db.exec("reset role");
    await db.query("select set_config('test.uid',$1,false)", [id(1)]);
    await db.exec("set role authenticated");
    assert.equal((await db.query("select * from coordination_totals()")).rows.length,1);
    assert.equal((await db.query("select * from service_responses()")).rows.length,2);
    assert.equal((await db.query("select * from mass_log")).rows.length>0,true);
    assert.equal((await db.query("select * from notice_audience($1)",[noticeId])).rows.length,1);
    await db.query("update masses set mass_date='2030-01-04' where id=$1",[id(30)]);
    assert.equal((await db.query("select attending from service_responses() where mass_id=$1",[id(30)])).rows[0].attending,null);
    assert.equal((await db.query("select body from prayers")).rows.length,1);
    assert.equal((await db.query("select body from prayers")).rows[0].body,"compartida");
    await db.query("select set_profile_permission_overrides($1,$2)", [id(2), JSON.stringify([{ permission_key: "treasury.view", allowed: true }])]);
    await db.exec("reset role");
    await db.query("select set_config('test.uid',$1,false)", [id(2)]);
    await db.exec("set role authenticated");
    assert.equal((await db.query("select has_app_permission('treasury.view') as allowed")).rows[0].allowed, true);

    await db.exec("reset role");
    await db.query("select set_config('test.uid',$1,false)", [id(1)]);
    await db.exec("set role authenticated");
    await db.query("select set_profile_permission_overrides($1,$2)", [id(2), JSON.stringify([{ permission_key: "treasury.view", allowed: true }, { permission_key: "users.manage_permissions", allowed: true }])]);
    await db.exec("reset role");
    await db.query("select set_config('test.uid',$1,false)", [id(2)]);
    await db.exec("set role authenticated");
    const managedProfiles = (await db.query("select * from list_permission_profiles()")).rows;
    assert.deepEqual(managedProfiles.map((row) => row.profile_id), [id(1)]);
    assert.equal("phone_contact" in managedProfiles[0], false);
    await db.query("select set_profile_permission_overrides($1,$2)", [id(1), JSON.stringify([{ permission_key: "notices.manage", allowed: true }])]);
    assert.equal((await db.query("select count(*)::int as count from permission_audit where target_profile_id=$1", [id(1)])).rows[0].count, 1);

    await db.exec("reset role");
    await db.query("select set_config('test.uid',$1,false)", [id(1)]);
    await db.exec("set role authenticated");
    const claim=(await db.query("select claim_notice_push($1) as id",[noticeId])).rows[0].id;
    assert.ok(claim);
    await assert.rejects(db.query("select claim_notice_push($1)",[noticeId]),/cinco minutos/);
    await db.exec("reset role");
    await db.query("insert into portal_devices(endpoint,owner_id,keys) values('https://fcm.googleapis.com/test',$1,'{}')",[id(2)]);
    assert.equal((await db.query("select * from notice_push_targets($1)",[claim])).rows.length,0);
    await db.query("delete from announcement_reads where announcement_id=$1 and profile_id=$2",[noticeId,id(2)]);
    assert.equal((await db.query("select * from notice_push_targets($1)",[claim])).rows.length,1);
    await db.exec("set role authenticated");
    await db.query("select set_profile_permission_overrides($1,'[]'::jsonb)", [id(2)]);
    assert.equal((await db.query("select count(*)::int as count from permission_audit where target_profile_id=$1", [id(2)])).rows[0].count, 4);
    await assert.rejects(db.query("select set_profile_permission_overrides($1,'[]'::jsonb)", [id(1)]), /No puedes modificar tus propios permisos/);
  } finally {
    await db.close();
  }
});
