# Developing and maintaining yubin

[README](../README.en.md) · [日本語](./development.md)

## Run the CI checks locally

Use the Node.js version in `.nvmrc` and the pnpm version in the `packageManager` field of `package.json`. The example uses nvm and Corepack. Install [actionlint](https://github.com/rhysd/actionlint/releases) first, using the version set by `ACTIONLINT_VERSION` in `.github/workflows/ci.yml`.

When resolving direct and transitive dependencies, pnpm waits 72 hours after each version appears on npm. The `minimumReleaseAge` setting in `pnpm-workspace.yaml` is in minutes. Installing an existing lockfile with `--frozen-lockfile` does not recheck publication dates.

```sh
nvm install
corepack enable pnpm
pnpm install --frozen-lockfile
actionlint
pnpm lint
pnpm download:data
pnpm build:data
pnpm typecheck
pnpm test
pnpm --dir playground exec playwright install --only-shell chromium
pnpm test:playground
pnpm check:package
pnpm exec knip
```

Run Knip after `pnpm test:playground`, which includes the build, so it can resolve the packaged dictionaries. The public API, Playground and benchmark entry points are listed in `knip.json`.

## Building the library

The dictionary and library build commands run `pnpm build:scripts` to compile the development scripts into `raw/tools/`. Run the scripts from the repository root.

`pnpm build` runs `build.config.ts` with the settings in `tsconfig.build.json`. The script generates declarations with the TypeScript 7.1 synchronous API (`typescript/sync`) and uses esbuild to emit the five synchronous entry points as ESM and CommonJS. Emitting separate files lets `yubin` and `yubin/lite` share the address dictionary cache.

The four async browser entry points (`yubin/async`, `yubin/async/lite`, `yubin/async/suggest` and `yubin/async/reverse`) are ESM only. Keep the relative path in `new Worker(new URL(..., import.meta.url), { type: "module" })` a string literal so bundlers can discover each worker. `pnpm build` checks each worker URL, verifies the dictionaries bundled with each worker, and checks that `dist/async/` contains no CommonJS code or declarations.

Use extensionless relative paths to import TypeScript files under `src/`. The build rewrites references in JavaScript and declarations for each format. Both formats share dictionaries through `#dict/*` imports in place of `__generated__/*.cjs`.

## Measuring bundle size

Run `pnpm size:browser` after `pnpm build`. The script retains all exports for each entry point and measures the browser bundle after minification with esbuild and compression with gzip level 6 (1 KB = 1,000 B).

`all` bundles the five synchronous entry points together, counting each shared dictionary once. For each async entry point, the script compresses the client (`clientGzip`) and the worker with its dictionaries (`workerGzip`) separately and reports their sum as `gzip`.

### Comparing size and lookup time in CI

After `pnpm build:data` and `pnpm build`, run `node scripts/benchmark/report.mjs` from the repository root. CI reuses the build and shows gzip bytes per entry point and lookup times in the Actions job summary. Positive deltas indicate larger bundles or slower lookups. Fluctuations alone do not fail CI.

The [benchmark](../scripts/benchmark/postal-db.mjs) reports medians across five fresh Node.js processes per case. First lookup time includes the ESM import. Repeat time is the mean per call after warm-up. Standard and office postal codes run 10,000 times each. Suggestions for 晴海, reverse lookup for 中央区晴海 and office reverse lookup run 1,000 times each. These cases use 500 warm-up calls. The first 20 results for 大 (suggestWide) and reverse lookup for 本町 (reverseWide) use 50 warm-up calls and 100 measured calls.

Check Node.js, OS, CPU and the data identifiers (the first 12 SHA-256 digits of the two Japan Post files and the town snapshot). Results across environments or datasets are indicative only. To update the reference, repeat the measurement in a consistent environment, then copy the JSON at the end of the chosen CI comparison step into [baseline.json](../scripts/benchmark/baseline.json). To use a local baseline, run `node scripts/benchmark/report.mjs --update`. Review the changes and the reason for the update in a PR.

## Dictionary structure and updates

yubin removes repeated address and postal code data, then uses [Kotopack](https://github.com/tk1024/kotopack) to compress each dictionary with Brotli quality 11. The ESM and CommonJS builds share five binary files in `dist/data/`. Each module format includes its own JavaScript decoder. Applications need no separate Kotopack installation.

### Binary dictionaries

| File | Contents | Used by |
|---|---|---|
| `chunks.bin` | Records grouped by the first two digits of the postal code, plus a dictionary of municipality names and common town names | Postal code lookup |
| `kana.bin` | Kana readings of prefecture, municipality, town, and business names | Standard postal code lookup |
| `offices.bin` | Business names, addresses, postal codes and aliases in CSV order | Postal code lookup and reverse lookup |
| `address.bin` | Nationwide addresses and search index | Suggestions and reverse lookup |
| `reverse.bin` | Postal codes and matching conditions by prefecture, plus a supplemental address index | Reverse lookup |

Each dictionary decompresses on first use. Postal code lookup reconstructs rows for the region matching the first two digits. Standard addresses do not load the business dictionary. The first business lookup reconstructs all business rows. The code and name indexes are built separately as needed.

Suggestions and reverse lookup reconstruct search keys from the address hierarchy and sort candidates for each initial character on first use. Reverse lookup references addresses in the nationwide and supplemental indexes by ID. Always use dictionaries and decoders from the same build.

### Checking the npm package

`pnpm build:data` generates the dictionaries above from the Japan Post CSV files fetched by `pnpm download:data` and a snapshot of the Digital Agency’s town register. See [sources and terms](../DATA-LICENSES.md), [CSV checksums](../postal-data.json) and [snapshot metadata](../snapshots/towns.json).

Run `pnpm check:package` after `pnpm build`.

- The script compares the code, declarations and dictionaries in the `npm pack` tarball with the local build and checks that it includes the data manifest and licensing information. To verify an existing tarball from the same build, run `pnpm check:package ./yubin-x.y.z.tgz`.
- publint checks the package metadata for all nine entry points. Are the Types Wrong? (`attw`) checks type resolution for the five synchronous entry points in both ESM and CommonJS and uses the `esm-only` profile for the four async entry points.
- A 64 KiB limit per JavaScript file helps catch accidental embedding of large dictionaries in code.

After publication, select the new version on [Socket](https://socket.dev/npm/package/yubin) and check for obfuscation alerts. Version 0.2.5 embedded compressed address data as Base64 in JavaScript. If an alert persists, compare the flagged file with the source used for the release. If the evidence indicates a false positive, include the version, file and build steps in a [report to Socket](https://docs.socket.dev/docs/socket-firewall-free).

### Updating the nationwide town and locality register

Regular builds use the `snapshots/towns.jsonl.br` file checked into Git. Geographic restrictions prevent GitHub Actions runners outside Japan from downloading the official ZIP file, so updates to the register run separately from daily Japan Post updates.

`pnpm check:towns` compares the last update date listed in the Digital Agency’s [public catalog](https://dataset.address-br.digital.go.jp/api/feed/dcat-us/1.1.json) description with the `Last-Modified` value recorded for the ZIP file. GitHub Actions runs this check daily at 09:53 JST and opens one issue per new version. The check fails if it cannot identify the download URL or update date.

To update the snapshot, install the dependencies on a machine in Japan that can download the official ZIP file, then run the following commands.

```bash
pnpm update:towns
pnpm download:data
pnpm build:data
pnpm test
git diff -- snapshots/towns.json
```

`update:towns` validates the official ZIP file and discards obsolete records. Each array contains the prefecture, district, municipality, ward, town, smaller locality used for reverse lookup, and Kyoto street name, in that order. The command removes duplicates in order of first occurrence, writes one JSON array per line, and compresses the result with Brotli. The repository does not retain the original ZIP or CSV files.

`snapshots/towns.json` records the download URL, upstream modification time, SHA-256 hashes of the ZIP, CSV, and compressed snapshot, the CSV row count, and the number of records before compression. Include this file and `towns.jsonl.br` in the same pull request. While the same upstream version is available, you can regenerate the snapshot and verify it with `git diff --exit-code -- snapshots/`. Once the publisher replaces the ZIP, you may no longer be able to retrieve the previous version.

### Address data for development

To verify mappings between locality IDs and postal codes, the development build combines both Japan Post files with the Digital Agency’s nationwide register and locality-to-postal-code mapping table. Install the dependencies, then run these commands in order.

```bash
pnpm download:address
pnpm build:address
```

The build writes `raw/addresses.jsonl`. The `source` field identifies each record type.

| source | Contents |
|---|---|
| `ken_all` / `jigyosyo` | Every Japan Post record, including towns and businesses that share a postal code |
| `town` | Active localities matched by municipality code and locality ID, with Kyoto street names stored separately in `kyotoStreet` |
| `unmatched` | Mappings with a missing locality ID, no standard postal code in the same municipality, or no matching active locality |
| `manifest` | Final record with counts by type and SHA-256 hashes of the four input CSV files |

`town.postalCodes` is an array of candidate postal codes. An empty array means no match was found. If there are multiple candidates, check conditions such as the city block (丁目) or lot number (番地). The npm package and daily releases exclude this intermediate dataset.

The download URL and column definitions reflect the register’s December 2026 format. The Digital Agency will stop updating the old format after its [system migration](https://www.digital.go.jp/policies/base_registry_address/csv-format-change). Review both the URL and the column definitions to keep using the latest data.

To build dictionaries from the intermediate data and Japan Post’s standard and business CSV files, run `pnpm build:address-index` next. The command writes `chunks.bin`, `kana.bin`, `address.bin`, `reverse.bin`, `offices.bin`, and their loader modules to `src/__generated__/`.

### Downloading and verifying data for lookups and suggestions

```bash
pnpm install --frozen-lockfile
pnpm download:data
pnpm build:data
pnpm typecheck && pnpm test && pnpm build
```

`download:data` downloads both Japan Post files and validates the HTTP responses, ZIP archives, character encodings, CSV formats, and minimum record counts.

`build:data` verifies the compressed locality snapshot’s SHA-256 hash and record count, then builds the dictionaries for postal code lookup, suggestions, and reverse lookup. It records SHA-256 hashes and record counts for both Japan Post files in `postal-data.json`. The npm package includes this file so you can check which data it contains.

### Fetching and verifying Kotopack

On first use, `pnpm build:data` and `pnpm build:address-index` fetch the GitHub source archive for the commit pinned in [scripts/kotopack.ts](../scripts/kotopack.ts). The build caches the ZIP at `raw/kotopack-<commit SHA>.zip` and verifies its SHA-256 digest before every extraction. It compiles Kotopack with yubin’s TypeScript compiler, without installing Kotopack or running its package scripts.

To update the pin, review the commit diff, compare the archive contents with that commit and update the commit SHA and ZIP digest together. A verification failure leaves the existing dictionaries intact. If GitHub regenerates the ZIP for the same commit, check its contents before updating the digest.

The build checks addresses, readings and candidate order against the input data. It opens each dictionary with its distribution loader and compares the result byte for byte with the uncompressed data before replacing all five dictionaries and their decoders together.

### Daily updates

The daily update workflow in `.github/workflows/release.yml` runs at 09:23 JST.

1. Download both Japan Post files and validate them together with the locality snapshot in Git.
2. Compare the data with `postal-data.json` in the latest published npm package. If the previous release lacks this file, treat the run as the first update.
3. If the data has changed, select a patch version and run linting, type checks, tests, and the build.
4. After verification, commit the version and download metadata to main, publish to npm, and create a GitHub Release.

Changes to the locality register alone take effect in the next package release. If publication to npm fails, the next run can retry because it compares the data against the version actually available on npm.

After npm accepts a publication request, scanning can delay availability. Only runs with a successful publication request poll npm every 30 seconds for up to 30 minutes. If the version is still unavailable, the workflow records “受付済み・取得未確認” (accepted, availability unconfirmed) in the summary and stops. Confirm that npm serves the version before rerunning the workflow.

If only GitHub Release creation fails, the workflow retries that step before publishing the next version. The release tag points to the source commit recorded by npm, even if main has moved ahead. A failed download or npm query stops publication and marks the run as failed. The workflow uses the same CSV files throughout the run.

To keep GitHub from disabling scheduled workflows due to inactivity, the workflow commits download metadata to main once a month even when the data is unchanged. GitHub Actions needs `contents: write` and permission to push to main. Adjust the update process if branch protection restricts writes.

Use the existing `release.yml` for npm Trusted Publishing. You can also start `Release and update postal data` manually from GitHub Actions. Manual releases via `v*` tags remain supported. Make sure the tag matches the version in `package.json`.

If the version in `package.json` on main is higher than the published version, the next scheduled run publishes it. For data-only releases, keep npm’s `latest` tag on the newest stable version. The workflow summary includes the published version and data hashes alongside the run status.

When publishing, the workflow records the current commit as `gitHead` after any data update commit. It packs the existing build once and publishes the same archive verified by `pnpm check:package`. Publishing from a local directory still runs `prepublishOnly`.

### Recovering an interrupted dictionary build

`pnpm build:data` and `pnpm build:address-index` stage the dictionaries and manifest in `raw/.dictionary-build/`. If an interruption or a failed rollback leaves this directory behind, the next build stops to protect the backups.

1. Confirm that no dictionary build is running in this working directory. Rename `raw/.dictionary-build/` to keep a copy.
2. If the copy contains `next/`, the swap did not finish. Restore `previous/` to `src/__generated__/` and `previous.json` to `postal-data.json` at the repository root, skipping any missing backup. Move any existing destination aside first. If `next/` is absent, leave the backups alone because cleanup after a successful swap may have partially removed them.
3. Rerun the original build command. Wait for it to succeed before using the dictionaries or deleting the saved copy.

## Developing the Playground

The Playground is a private pnpm workspace. CI tests both the library and the Playground. The npm release job installs only the root dependencies with `pnpm --filter yubin install --frozen-lockfile` and skips the Playground tests.

Run these commands from the repository root.

```sh
pnpm install --frozen-lockfile
pnpm download:data
pnpm build:data
pnpm build
pnpm playground
```

Run `pnpm playground` for subsequent site changes. Run `pnpm build` again after editing the library.

Install Chromium once with `pnpm --dir playground exec playwright install --only-shell chromium`, then run `pnpm test:playground` to test the site in a browser. CI runs the same tests against the existing site build.

`pnpm build:playground` generates the static site in `playground/dist/`. In CI (`.github/workflows/ci.yml`), the `test` job generates the dictionaries once and uses them for type checking, tests, and the library and site builds.

With GitHub Actions configured as the Pages source, a push to `main` deploys the site built in that run only after both `lint` and `test` pass. To redeploy manually, open **CI** in GitHub Actions, choose **Run workflow**, and select `main`. Pull requests never deploy.

### Recovering an interrupted data update

Japan Post downloads use `raw/.postal-update/`, Address Base Registry downloads use `raw/.abr-update/`, and town snapshots use `snapshots/.towns-update/`.
Confirm that no update is running, then rename the staging directory to preserve it. Files ending in `.previous` are backups. Some original files may still be in the parent directory. Restore the entire previous set or regenerate the full set from the same inputs before building the dictionaries. Avoid mixing versions.

If any backup is missing, download or regenerate the entire set instead of restoring individual files.

## Checking dependency versions

The CI `dependencies` job counts direct and transitive package versions in the pnpm lockfile, including platform-specific packages. An upgrade counts as one removal and one addition.

Pull requests compare the base with the merge result. Pushes to main compare the previous and current revisions. Manual runs compare the same commit and skip publication time checks.

Before installation, CI checks npm publication times for newly added versions. If a version is less than 72 hours old, rerun CI after the UTC timestamp shown in the log. A missing publication time also stops the check. Verify the registry response, package name and version.
