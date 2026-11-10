import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { demoFlight } from "../src/core/demo";
import { fileFor } from "../src/core/flight";

test("actual PostgreSQL migration enforces identity, quota, RLS, expiry and deletion", async (t) => {
  const db = new PGlite();
  const alice = randomUUID(),
    bob = randomUUID();
  try {
    await db.exec(`CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS; CREATE SCHEMA auth;
      CREATE TABLE auth.users(id uuid primary key);
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      GRANT USAGE ON SCHEMA public,auth TO anon,authenticated,service_role;
      GRANT EXECUTE ON FUNCTION auth.uid() TO anon,authenticated,service_role;`);
    await db.query("INSERT INTO auth.users VALUES($1),($2)", [alice, bob]);
    await db.exec(
      await readFile(
        "supabase/migrations/20261110133350_soartrace.sql",
        "utf8",
      ),
    );
    async function asUser(uid: string, role = "authenticated") {
      await db.exec("RESET ROLE");
      await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)", [
        uid,
      ]);
      await db.exec(`SET ROLE ${role}`);
    }
    function document(id: string) {
      return { ...fileFor(demoFlight()), id };
    }
    async function save(id: string, owner = alice, doc = document(id)) {
      return db.query("SELECT public.save_flight($1,$2,$3)", [
        id,
        JSON.stringify(doc),
        owner,
      ]);
    }
    const ids = [randomUUID(), randomUUID(), randomUUID()];
    await t.test(
      "anonymous users cannot read flights or call save",
      async () => {
        await asUser("", "anon");
        await assert.rejects(save(randomUUID()), /permission denied/);
        await assert.rejects(
          db.query("SELECT * FROM flights"),
          /permission denied/,
        );
      },
    );
    await t.test(
      "free saves are idempotent and a fourth slot is rejected",
      async () => {
        await asUser(alice);
        for (const id of ids) await save(id);
        await save(ids[0]!);
        await assert.rejects(save(randomUUID()), /quota_exceeded/);
        assert.equal(
          (await db.query<{ n: number }>("SELECT count(*)::int n FROM flights"))
            .rows[0]?.n,
          3,
        );
      },
    );
    await t.test(
      "client cannot insert directly, grant itself Pro, or alter plans",
      async () => {
        await assert.rejects(
          db.query("INSERT INTO flights VALUES($1,$2,$3,now())", [
            randomUUID(),
            alice,
            "{}",
          ]),
          /permission denied/,
        );
        await assert.rejects(
          db.query(
            "INSERT INTO entitlements VALUES($1,now()+interval '1 year',now())",
            [alice],
          ),
          /permission denied/,
        );
        await assert.rejects(
          db.exec("UPDATE plan_limits SET free_limit=999"),
          /permission denied/,
        );
      },
    );
    await t.test(
      "other accounts cannot see, overwrite or delete a flight",
      async () => {
        await asUser(bob);
        assert.equal((await db.query("SELECT * FROM flights")).rows.length, 0);
        await db.query("DELETE FROM flights WHERE id=$1", [ids[0]]);
        await assert.rejects(save(ids[0]!, bob), /flight_id_conflict/);
        await assert.rejects(save(randomUUID(), alice), /account_changed/);
        await assert.rejects(
          db.query("SELECT library_status($1)", [alice]),
          /account_changed/,
        );
        await asUser(alice);
        assert.equal((await db.query("SELECT * FROM flights")).rows.length, 3);
      },
    );
    let fourth: string;
    await t.test(
      "server-issued Pro adds capacity, expiry keeps existing flights readable",
      async () => {
        await db.exec("RESET ROLE");
        await db.query(
          "INSERT INTO entitlements VALUES($1,now()+interval '1 hour',now())",
          [alice],
        );
        await asUser(alice);
        fourth = randomUUID();
        await save(fourth);
        await db.exec("RESET ROLE");
        await db.query(
          "UPDATE entitlements SET pro_until=now()-interval '1 second' WHERE owner_id=$1",
          [alice],
        );
        await asUser(alice);
        assert.equal((await db.query("SELECT * FROM flights")).rows.length, 4);
        await save(fourth);
        await assert.rejects(save(randomUUID()), /quota_exceeded/);
      },
    );
    await t.test(
      "malformed coordinates and decreasing timestamps cannot be stored",
      async () => {
        await asUser(bob);
        const id = randomUUID(),
          bad = document(id);
        bad.fixes[1]!.lat = 91;
        await assert.rejects(save(id, bob, bad), /invalid_coordinates/);
        const reversed = document(id);
        reversed.fixes.reverse();
        await assert.rejects(save(id, bob, reversed), /invalid_coordinates/);
      },
    );
    await t.test(
      "account deletion cascades to routes and entitlements",
      async () => {
        await db.exec("RESET ROLE");
        await db.query("DELETE FROM auth.users WHERE id=$1", [alice]);
        assert.equal((await db.query("SELECT * FROM flights")).rows.length, 0);
        assert.equal(
          (await db.query("SELECT * FROM entitlements")).rows.length,
          0,
        );
      },
    );
  } finally {
    await db.close();
  }
});
