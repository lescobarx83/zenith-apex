import fs from "node:fs";
import path from "node:path";
import { run } from "node:test";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const TIER_FILES = {
  "1": [path.join(__dirname, "tier1-features.test.mjs")],
  "2": [path.join(__dirname, "tier2-boundaries.test.mjs")],
  "3": [path.join(__dirname, "tier3-combinations.test.mjs")],
  "4": [path.join(__dirname, "tier4-scenarios.test.mjs")],
};

function parseTierArg(argv) {
  let tier = "all";
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--tier") {
      if (i + 1 >= argv.length) {
        return { error: "Missing value after --tier. Expected: 1 | 2 | 3 | 4 | all" };
      }
      tier = argv[++i];
    } else if (arg.startsWith("--tier=")) {
      tier = arg.slice("--tier=".length);
    } else if (arg === "-h" || arg === "--help") {
      return { help: true };
    } else {
      return { error: `Unknown argument '${arg}'. Usage: node tests/run-e2e.mjs --tier <1|2|3|4|all>` };
    }
  }

  if (tier !== "all" && !(tier in TIER_FILES)) {
    return {
      error: `Invalid --tier '${tier}'. Expected one of: 1, 2, 3, 4, all`,
    };
  }
  return { tier };
}

function getFilesForTier(tier) {
  if (tier === "all") {
    return [
      ...TIER_FILES["1"],
      ...TIER_FILES["2"],
      ...TIER_FILES["3"],
      ...TIER_FILES["4"],
    ];
  }
  return TIER_FILES[tier];
}

const parsed = parseTierArg(process.argv.slice(2));
if (parsed.help) {
  console.log("Usage: node tests/run-e2e.mjs [--tier 1|2|3|4|all]");
  process.exit(0);
}
if (parsed.error) {
  console.error(`[run-e2e] ERROR: ${parsed.error}`);
  process.exit(1);
}

const files = getFilesForTier(parsed.tier);
for (const file of files) {
  if (!fs.existsSync(file)) {
    console.error(`[run-e2e] ERROR: Missing test file: ${file}`);
    process.exit(1);
  }
}

console.log(`[run-e2e] Running tier=${parsed.tier} (${files.length} test file(s)) on Node ${process.version}`);

let passed = 0;
let failed = 0;
let skipped = 0;
const failures = [];

const stream = run({
  files,
  concurrency: false,
  timeout: 180_000,
});

stream.on("test:pass", (data) => {
  if (data.nesting === 0) {
    passed++;
    console.log(`  PASS  ${data.name}`);
  }
});

stream.on("test:fail", (data) => {
  if (data.nesting === 0) {
    failed++;
    const errMsg =
      data.details?.error?.cause?.message ||
      data.details?.error?.message ||
      String(data.details?.error ?? "Test failed");
    failures.push({ name: data.name, file: path.basename(data.file ?? ""), message: errMsg });
    console.log(`  FAIL  ${data.name}\n        -> ${errMsg.replace(/\n/g, "\n           ")}`);
  }
});

stream.on("test:skip", (data) => {
  if (data.nesting === 0) {
    skipped++;
    console.log(`  SKIP  ${data.name}`);
  }
});

stream.on("test:diagnostic", (data) => {
  if (data.message && !data.message.startsWith("tests ")) {
    console.log(`  INFO  ${data.message}`);
  }
});

await new Promise((resolve) => {
  stream.on("end", resolve);
  stream.resume();
});

const total = passed + failed + skipped;
console.log("\n============================================================");
console.log(`[run-e2e] Summary (tier=${parsed.tier}): total=${total} passed=${passed} failed=${failed} skipped=${skipped}`);
if (failures.length > 0) {
  console.log(`[run-e2e] Failing tests (${failures.length}):`);
  for (const f of failures) {
    console.log(`  - [${f.file}] ${f.name}: ${f.message.split("\n")[0]}`);
  }
}
console.log("============================================================");

process.exit(failed === 0 && total > 0 ? 0 : 1);
