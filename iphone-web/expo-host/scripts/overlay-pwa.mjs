import { cpSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_FILE_PATH = fileURLToPath(import.meta.url);
const PROJECT_DIRECTORY = path.resolve(path.dirname(SCRIPT_FILE_PATH), "..");
const SOURCE_DIRECTORY = path.resolve(PROJECT_DIRECTORY, "..", "dist");
const TARGET_DIRECTORY = path.resolve(PROJECT_DIRECTORY, "dist");
const ENVIRONMENT_FILE_PATH = path.resolve(
  PROJECT_DIRECTORY,
  "..",
  "..",
  ".env",
);

/**
 * Parse the public build settings from an environment file.
 * @param {string} contents - UTF-8 file contents.
 * @returns {Record<string,string>} Named environment values.
 * @warning Never copy secret keys into the browser configuration.
 */
function parseEnvironment(contents) {
  const entries = contents.split(/\r?\n/).map((line) => {
    const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
    return match ? [match[1], match[2].trim().replace(/^['"]|['"]$/g, "")] : [];
  });
  return Object.fromEntries(entries.filter((entry) => entry.length === 2));
}

/**
 * Write public account settings into the exported web app.
 * @param {Record<string,string>} environment - Parsed settings.
 * @returns {void} Nothing.
 * @warning Values written here become visible to every visitor.
 */
function writePublicAccountConfig(environment) {
  const url = environment.EXPO_PUBLIC_SUPABASE_URL;
  const key = environment.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url?.startsWith("https://") || !key?.startsWith("sb_publishable_")) {
    return;
  }
  const googleClientId = environment.EXPO_PUBLIC_GOOGLE_OAUTH_CLIENT_ID;
  const publicConfig = { url, key, googleClientId };
  const outputPath = path.join(TARGET_DIRECTORY, "supabase-config.js");
  writeFileSync(
    outputPath,
    `window.SOARTRACE_SUPABASE_CONFIG = ${JSON.stringify(publicConfig)};\n`,
  );
}

/**
 * Copy the maintained PWA into Expo's static export.
 * @returns {void} Nothing.
 * @warning Run Expo's web export before this entry point.
 */
function main() {
  if (!existsSync(path.join(TARGET_DIRECTORY, "index.html"))) {
    throw new Error("Expo web export must finish before overlaying Soartrace.");
  }
  cpSync(SOURCE_DIRECTORY, TARGET_DIRECTORY, {
    recursive: true,
    force: true,
  });
  if (existsSync(ENVIRONMENT_FILE_PATH)) {
    const contents = readFileSync(ENVIRONMENT_FILE_PATH, "utf8");
    writePublicAccountConfig(parseEnvironment(contents));
  }
  console.log("Soartrace Home Screen app copied into Expo web export.");
}

if (process.argv[1] && path.resolve(process.argv[1]) === SCRIPT_FILE_PATH) {
  main();
}
