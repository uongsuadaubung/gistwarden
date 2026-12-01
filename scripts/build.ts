import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative } from "node:path";
import * as esbuild from "esbuild";
import { solidPlugin } from "esbuild-plugin-solid";
import { zipSync } from "fflate";

const startTime = performance.now();
const projectRoot = join(import.meta.dirname || ".", "..");
const distDir = join(projectRoot, "dist");
const chromeDir = join(distDir, "chrome");
const _firefoxDir = join(distDir, "firefox");
const webDistDir = join(distDir, "web");
const extSrcDir = join(projectRoot, "apps", "extension", "src");
const webSrcDir = join(projectRoot, "apps", "web", "src");
const uiDir = join(projectRoot, "packages", "ui", "src");

// Determine build target and flags from arguments
const args = process.argv.slice(2);
const validTargets = ["extension", "chrome", "firefox", "web", "all", "dev"];
const targetArg = args.find((a) => validTargets.includes(a)) || "extension";
const isFastDev = args.includes("--fast") || targetArg === "dev";

const buildChrome = ["extension", "chrome", "all", "dev"].includes(targetArg);
const buildFirefox = ["extension", "firefox", "all"].includes(targetArg);
const buildWeb = ["web", "all"].includes(targetArg);
const buildExtension = buildChrome || buildFirefox;

// Clean and create target output directories
if (buildExtension) {
  if (existsSync(chromeDir)) rmSync(chromeDir, { recursive: true });
  mkdirSync(chromeDir, { recursive: true });
}
if (buildWeb) {
  if (existsSync(webDistDir)) rmSync(webDistDir, { recursive: true });
  mkdirSync(webDistDir, { recursive: true });
}

function bundleCss(entryPath: string): string {
  if (!existsSync(entryPath)) return "";
  const dir = dirname(entryPath);
  let content = readFileSync(entryPath, "utf8");
  content = content.replace(
    /@import\s+["'](\.\/[^"']+)["'];/g,
    (_, relPath) => {
      const importedFilePath = join(dir, relPath);
      return bundleCss(importedFilePath);
    },
  );
  return content;
}

function copyAssets() {
  console.log(`Copying assets (${targetArg.toUpperCase()} mode)...`);

  const constantsContent = readFileSync(
    join(projectRoot, "packages", "domain", "src", "constants.ts"),
    "utf8",
  );
  const appNameMatch = constantsContent.match(
    /export const APP_NAME = "([^"]+)";/,
  );
  const appName = appNameMatch?.[1] ? appNameMatch[1] : "Gistwarden";
  const appNameLower = appName.toLowerCase().replace(/[^a-z0-9]/g, "");
  const bundledAppCss = bundleCss(join(uiDir, "styles", "app.css"));

  function copyDirRecursive(src: string, dest: string) {
    if (!existsSync(src)) return;
    if (!existsSync(dest)) mkdirSync(dest, { recursive: true });
    readdirSync(src).forEach((item) => {
      if (item === "svg" || item.endsWith(".ts") || item.endsWith(".tsx")) {
        return;
      }
      const srcPath = join(src, item);
      const destPath = join(dest, item);
      if (statSync(srcPath).isDirectory()) {
        copyDirRecursive(srcPath, destPath);
      } else {
        copyFileSync(srcPath, destPath);
      }
    });
  }

  if (buildExtension) {
    const assets = ["manifest.json", "popup.html", "guide.html"];
    const copyExtensionAssets = (targetDir: string, isFirefox = false) => {
      assets.forEach((file) => {
        const filePath = join(extSrcDir, file);
        if (!existsSync(filePath)) return;
        let content = readFileSync(filePath, "utf8");

        if (file === "manifest.json") {
          const manifestObj = JSON.parse(content);
          manifestObj.name = appName;
          manifestObj.action.default_title = appName;

          if (isFirefox) {
            manifestObj.background = {
              scripts: ["background.js"],
              type: "module",
            };
            manifestObj.browser_specific_settings = {
              gecko: {
                id: `${appNameLower}@uongsuadaubung.github.io`,
                strict_min_version: "142.0",
                data_collection_permissions: {
                  required: ["none"],
                },
              },
            };
          }
          content = JSON.stringify(manifestObj, null, 2);
        }
        writeFileSync(join(targetDir, file), content);
      });

      copyDirRecursive(join(uiDir, "icons"), join(targetDir, "icons"));
      copyDirRecursive(join(extSrcDir, "icons"), join(targetDir, "icons"));
      copyDirRecursive(join(uiDir, "images"), join(targetDir, "images"));
      copyDirRecursive(join(extSrcDir, "images"), join(targetDir, "images"));
      copyDirRecursive(join(uiDir, "fonts"), join(targetDir, "fonts"));

      // Copy bundled CSS assets
      writeFileSync(join(targetDir, "popup.css"), bundledAppCss);
      writeFileSync(join(targetDir, "guide.css"), bundledAppCss);
    };

    copyExtensionAssets(chromeDir);
  }

  if (buildWeb) {
    const webHtmlPath = join(webSrcDir, "index.html");
    if (existsSync(webHtmlPath)) {
      let webHtmlContent = readFileSync(webHtmlPath, "utf8");
      webHtmlContent = webHtmlContent.replace("web-entry.tsx", "web-entry.js");
      writeFileSync(join(webDistDir, "index.html"), webHtmlContent);
    }
    copyDirRecursive(join(uiDir, "icons"), join(webDistDir, "icons"));
    copyDirRecursive(join(extSrcDir, "icons"), join(webDistDir, "icons"));
    copyDirRecursive(join(uiDir, "images"), join(webDistDir, "images"));
    copyDirRecursive(join(extSrcDir, "images"), join(webDistDir, "images"));
    copyDirRecursive(join(uiDir, "fonts"), join(webDistDir, "fonts"));
    writeFileSync(join(webDistDir, "web.css"), bundledAppCss);
  }

  console.log("✓ Assets copied successfully.");
}

function getFolderFilesRecursive(
  dir: string,
  baseDir: string,
): Record<string, Uint8Array> {
  const files: Record<string, Uint8Array> = {};
  const entries = readdirSync(dir);
  for (const entry of entries) {
    const fullPath = join(dir, entry);
    const relPath = relative(baseDir, fullPath).replace(/\\/g, "/");
    if (statSync(fullPath).isDirectory()) {
      Object.assign(files, getFolderFilesRecursive(fullPath, baseDir));
    } else {
      files[relPath] = new Uint8Array(readFileSync(fullPath));
    }
  }
  return files;
}

async function _zipFolderNative(
  sourceDir: string,
  outputFile: string,
): Promise<void> {
  if (!existsSync(sourceDir)) return;
  const filesMap = getFolderFilesRecursive(sourceDir, sourceDir);
  if (Object.keys(filesMap).length === 0) return;
  const compressionLevel = isFastDev ? 1 : 9;
  const zipped = zipSync(filesMap, { level: compressionLevel });
  try {
    if (existsSync(outputFile)) {
      rmSync(outputFile, { force: true });
    }
    writeFileSync(outputFile, zipped);
  } catch (e) {
    console.warn(
      `[Build] Warning: Could not write ${outputFile} (file may be locked by browser):`,
      e,
    );
  }
}

function getFirefoxManifestContent(): string {
  const filePath = join(extSrcDir, "manifest.json");
  if (!existsSync(filePath)) return "";
  const content = readFileSync(filePath, "utf8");
  const manifestObj = JSON.parse(content);
  const constantsContent = readFileSync(
    join(projectRoot, "packages", "domain", "src", "constants.ts"),
    "utf8",
  );
  const appNameMatch = constantsContent.match(
    /export const APP_NAME = "([^"]+)";/,
  );
  const appName = appNameMatch?.[1] ? appNameMatch[1] : "Gistwarden";
  const appNameLower = appName.toLowerCase().replace(/[^a-z0-9]/g, "");

  manifestObj.name = appName;
  manifestObj.permissions = manifestObj.permissions.filter(
    (permission: string) => permission !== "idle",
  );
  manifestObj.action.default_title = appName;
  manifestObj.background = {
    scripts: ["background.js"],
    type: "module",
  };
  manifestObj.browser_specific_settings = {
    gecko: {
      id: `${appNameLower}@uongsuadaubung.github.io`,
      strict_min_version: "142.0",
      data_collection_permissions: {
        required: ["none"],
      },
    },
  };
  return JSON.stringify(manifestObj, null, 2);
}

async function createZipPackages() {
  if (!buildExtension) return;

  const chromeZipPath = join(distDir, "chrome.zip");
  const firefoxZipPath = join(distDir, "firefox.zip");

  console.log("Creating ZIP packages...");
  try {
    const chromeFilesMap = getFolderFilesRecursive(chromeDir, chromeDir);
    const level = isFastDev ? 1 : 9;

    // 1. Create chrome.zip (skip in dev mode since Chrome uses unpacked dist/chrome)
    if (!isFastDev && !args.includes("--no-zip-chrome")) {
      const zippedChrome = zipSync(chromeFilesMap, { level });
      try {
        if (existsSync(chromeZipPath)) rmSync(chromeZipPath, { force: true });
        writeFileSync(chromeZipPath, zippedChrome);
      } catch (e) {
        console.warn(`[Build] Warning: Could not write ${chromeZipPath}:`, e);
      }
    }

    // 2. Create firefox.zip by swapping manifest in memory (3x faster!)
    if (!args.includes("--no-zip-firefox")) {
      chromeFilesMap["manifest.json"] = new TextEncoder().encode(
        getFirefoxManifestContent(),
      );
      const zippedFirefox = zipSync(chromeFilesMap, { level });
      try {
        if (existsSync(firefoxZipPath)) rmSync(firefoxZipPath, { force: true });
        writeFileSync(firefoxZipPath, zippedFirefox);
      } catch (e) {
        console.warn(`[Build] Warning: Could not write ${firefoxZipPath}:`, e);
      }
    }

    console.log("✓ ZIP packaging successful.");
  } catch (zipErr) {
    console.error("ZIP packaging failed:", zipErr);
    process.exit(1);
  }
}

async function runCommandOrExit(
  name: string,
  command: string,
  cmdArgs: string[],
) {
  const proc = Bun.spawn([command, ...cmdArgs], {
    stdout: "pipe",
    stderr: "pipe",
    cwd: projectRoot,
  });

  const [stdoutStr, stderrStr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);

  if (exitCode !== 0) {
    console.error(`\n❌ ${name} failed! Error output:\n`);
    if (stdoutStr.trim()) console.error(stdoutStr);
    if (stderrStr.trim()) console.error(stderrStr);
    process.exit(exitCode ?? 1);
  }
}

async function runVerifications() {
  console.log("Running Linter & TypeCheck...");
  try {
    await Promise.all([
      runCommandOrExit("bun lint", "bun", ["lint"]),
      runCommandOrExit("custom lint", "bun", ["run", "lint:custom"]),
      runCommandOrExit("bun check", "bun", ["check", "-b"]),
    ]);
    console.log("✓ Linter & TypeCheck passed.");
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    console.error(errorMsg);
    process.exit(1);
  }
}

function getAppVersionFromManifest(): string {
  const manifestPath = join(extSrcDir, "manifest.json");
  if (existsSync(manifestPath)) {
    try {
      const manifestObj = JSON.parse(readFileSync(manifestPath, "utf8"));
      if (manifestObj.version) {
        return manifestObj.version;
      }
    } catch (_) {}
  }
  return "1.0.0";
}

async function buildTargetDirectory(outputDir: string, appVersion: string) {
  const enableSourcemap = !isFastDev;

  const esmEntryPoints = [
    { in: join(extSrcDir, "extension/background.ts"), out: "background" },
    { in: join(extSrcDir, "popup-entry.tsx"), out: "popup" },
    { in: join(extSrcDir, "guide-entry.tsx"), out: "guide" },
  ];

  const iifeEntryPoints = [
    {
      in: join(extSrcDir, "extension/fido2-content-script.ts"),
      out: "fido2-content-script",
    },
    {
      in: join(extSrcDir, "extension/fido2-page-script.ts"),
      out: "fido2-page-script",
    },
    {
      in: join(extSrcDir, "extension/autofill-content-script.ts"),
      out: "autofill-content-script",
    },
  ];

  await esbuild.build({
    entryPoints: esmEntryPoints,
    bundle: true,
    outdir: outputDir,
    format: "esm",
    target: "es2022",
    minify: !isFastDev,
    plugins: [solidPlugin()],
    define: {
      "process.env.NODE_ENV": '"production"',
      APP_VERSION: JSON.stringify(appVersion),
    },
    sourcemap: enableSourcemap,
  });

  await esbuild.build({
    entryPoints: iifeEntryPoints,
    bundle: true,
    outdir: outputDir,
    format: "iife",
    target: "es2022",
    minify: !isFastDev,
    plugins: [solidPlugin()],
    define: {
      "process.env.NODE_ENV": '"production"',
      APP_VERSION: JSON.stringify(appVersion),
    },
    sourcemap: enableSourcemap,
  });
}

async function runBuild() {
  copyAssets();
  console.log(`Bundling with esbuild (${targetArg.toUpperCase()})...`);
  const appVersion = getAppVersionFromManifest();
  try {
    if (buildExtension) {
      await buildTargetDirectory(chromeDir, appVersion);
    }

    if (buildWeb) {
      await esbuild.build({
        entryPoints: [
          { in: join(webSrcDir, "web-entry.tsx"), out: "web-entry" },
        ],
        bundle: true,
        outdir: webDistDir,
        format: "esm",
        target: "es2022",
        minify: !isFastDev,
        plugins: [solidPlugin()],
        define: {
          "process.env.NODE_ENV": '"production"',
          APP_VERSION: JSON.stringify(appVersion),
        },
        sourcemap: false,
      });
    }

    console.log("✓ Bundling successful.");
    if (buildExtension) {
      await createZipPackages();
    }

    console.log("\nDone! Output files in /dist:");
    if (buildExtension) {
      console.log("  - chrome/        (unpacked Extension)");
      if (!isFastDev && !args.includes("--no-zip-chrome")) {
        console.log("  - chrome.zip     (packed Chrome ZIP)");
      }
      if (!args.includes("--no-zip-firefox")) {
        console.log("  - firefox.zip    (packed Firefox ZIP)");
      }
    }
    if (buildWeb) {
      console.log("  - web/           (standalone Web App)");
    }
  } catch (e) {
    console.error("esbuild failed:", e);
    process.exit(1);
  }
}

if (!args.includes("--no-test")) {
  await Promise.all([runVerifications(), runBuild()]);
} else {
  await runBuild();
}
const duration = ((performance.now() - startTime) / 1000).toFixed(2);
console.log(`\n🎉 Total build time: ${duration}s`);
