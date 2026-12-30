import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { cpus } from "node:os";
import { fileURLToPath } from "node:url";
import postal from "../../postal-data.json" with { type: "json" };
import towns from "../../snapshots/towns.json" with { type: "json" };
import { bundleSizes } from "../bundle-size.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const baseline = new URL("./baseline.json", import.meta.url);
const trials = 5;

function measure() {
  const sizes = bundleSizes();
  const { runs } = JSON.parse(
    execFileSync(
      process.execPath,
      ["scripts/benchmark/postal-db.mjs", String(trials), "dist"],
      { cwd: root, encoding: "utf8" },
    ),
  );
  const hashes = [...postal.sources.map((s) => s.sha256), towns.sha256];
  return {
    environment: `${process.version} / ${process.platform} / ${cpus()[0]?.model ?? process.arch}`,
    data: hashes.map((s) => s.slice(0, 12)).join(" "),
    gzip: Object.fromEntries(sizes.map(({ name, gzip }) => [name, gzip])),
    searches: Object.fromEntries(
      Object.entries(runs[0].results).map(([name, result]) => [
        name,
        {
          coldMs: Number(result.coldMs.median.toFixed(2)),
          warmUs: Number(result.warmUs.median.toFixed(3)),
        },
      ]),
    ),
  };
}

function diff(value, before) {
  if (before === undefined) return "new";
  const delta = Number((value - before).toFixed(3));
  return delta > 0 ? `+${delta}` : String(delta);
}

function report(current, base) {
  const lines = [
    "## yubin performance",
    "",
    `Baseline: ${base.environment} · data \`${base.data}\``,
    "",
    `Current: ${current.environment} · data \`${current.data}\``,
    "",
    "| Browser bundle | gzip (B) | Δ (B) |",
    "|---|---:|---:|",
  ];
  for (const [name, size] of Object.entries(current.gzip))
    lines.push(`| ${name} | ${size} | ${diff(size, base.gzip[name])} |`);
  lines.push(
    "",
    `Median of ${trials} processes. Timing differences across machines are indicative only.`,
    "",
    "| Search | First (ms) | Δ (ms) | Repeat (µs) | Δ (µs) |",
    "|---|---:|---:|---:|---:|",
  );
  for (const [name, { coldMs, warmUs }] of Object.entries(current.searches)) {
    const old = base.searches[name];
    lines.push(
      `| ${name} | ${coldMs} | ${diff(coldMs, old?.coldMs)} | ${warmUs} | ${diff(warmUs, old?.warmUs)} |`,
    );
  }
  return `${lines.join("\n")}\n`;
}

const current = measure();
if (process.argv.includes("--update")) {
  writeFileSync(baseline, `${JSON.stringify(current, null, 2)}\n`);
} else {
  const summary = report(current, JSON.parse(readFileSync(baseline, "utf8")));
  console.log(summary);
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
    // 同じCI環境で次の比較基準を選べるよう、保存用の値もログに残す。
    console.log(JSON.stringify(current, null, 2));
  }
}
