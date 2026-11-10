import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

const functions = [
  "delete-account",
  "refresh-entitlement",
  "revenuecat-webhook",
];
const shared = await readFile("supabase/functions/_shared/server.ts", "utf8");
const output = join(".tools", "supabase-dashboard");
await mkdir(output, { recursive: true });

for (const name of functions) {
  const source = await readFile(`supabase/functions/${name}/index.ts`, "utf8");
  const sharedImport =
    /^import\s+[\s\S]*?from\s+["']\.\.\/_shared\/server\.ts["'];\r?\n/;
  if (!sharedImport.test(source))
    throw new Error(`Expected shared import in ${name}`);
  const standalone = [
    "// Generated from the version-controlled Supabase function sources.",
    "// Paste into the Supabase Dashboard editor only when CLI deployment is unavailable.",
    shared.trimEnd(),
    source.replace(sharedImport, "").trimStart(),
  ].join("\n\n");
  await writeFile(join(output, `${name}.ts`), standalone);
  console.log(`Prepared ${name}.ts`);
}
