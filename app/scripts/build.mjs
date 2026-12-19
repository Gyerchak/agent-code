import * as esbuild from "esbuild"
import { mkdir, readFile, rename, stat, writeFile } from "node:fs/promises"
import { execFile } from "node:child_process"
import { promisify } from "node:util"
import { createHash } from "node:crypto"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { transformSolidSource, resolveNodeSolidRuntimeImport } from "../node_modules/@opentui/solid/scripts/solid-transform.js"

const nativeSources = ["native/Makefile", "native/launcher.cpp", "native/desktop.cpp", "native/transcripts.cpp", "native/spend.hpp"]
const sharedViews = ["phone/workflow.js", "phone/workflow.css"]
async function rebuildNative() {
  if (process.platform !== "linux" || process.env.ACODE_NATIVE === "0") return
  const targets = []
  for (const file of ["dist/acode", "dist/acode-app", "dist/transcripts.node"]) {
    if (await stat(file).catch(() => undefined)) targets.push(file)
  }
  if (!targets.length) return
  await promisify(execFile)("make", ["-f", "native/Makefile", ...targets], {
    env: { ...process.env, PATH: path.dirname(process.execPath) + path.delimiter + process.env.PATH },
  })
}

const solidPlugin = {
  name: "solid",
  setup(build) {
    // One reactive Solid instance: the browser build that @opentui/solid imports directly.
    build.onResolve({ filter: /^solid-js$/ }, () => ({ path: "solid-js/dist/solid.js", external: true }))
    build.onResolve({ filter: /^solid-js\/dist\/solid\.js$/ }, () => ({ path: "solid-js/dist/solid.js", external: true }))
    build.onResolve({ filter: /^solid-js\/store(\/dist\/store\.js)?$/ }, () => ({
      path: fileURLToPath(new URL("../node_modules/solid-js/store/dist/store.js", import.meta.url)),
    }))
    build.onLoad({ filter: /[/\\]src[/\\].*\.[cm]?jsx?$/ }, async (args) => {
      const code = await readFile(args.path, "utf8")
      const contents = await transformSolidSource(code, {
        filename: args.path,
        resolvePath: resolveNodeSolidRuntimeImport,
      })
      const watchFiles = args.path === path.resolve("src/index.jsx")
        ? ["package.json", "web/index.html", "web/app.js", "web/style.css", "web/icon.svg", ...sharedViews, ...nativeSources].map((file) => path.resolve(file))
        : []
      return { contents, loader: "js", watchFiles }
    })
  },
}

const watch = process.argv.includes("--watch")
const digest = (...parts) => {
  const hash = createHash("sha256")
  for (const part of parts) hash.update(part)
  return hash.digest("hex")
}
async function publish(file, bytes) {
  const temp = `${file}.${process.pid}.tmp`
  await writeFile(temp, bytes)
  await rename(temp, file)
}

// A completed build is the only signal running windows follow. Build in memory,
// then publish the marker last. A failed compile leaves the previous build live.
const marker = "__ACODE_STAGED_BUILD_ID__"
const release = {
  name: "live-build",
  setup(build) {
    build.onEnd(async (result) => {
      if (result.errors.length) return
      const web = await esbuild.build({
        entryPoints: ["web/app.js", "web/style.css"],
        outdir: "dist/web", write: false, platform: "browser", format: "esm",
        target: "es2022", minify: !watch,
      })
      const asset = (name) => web.outputFiles.find((file) => path.basename(file.path) === name).contents
      const html = await readFile("web/index.html", "utf8")
      const icon = await readFile("web/icon.svg")
      const version = JSON.parse(await readFile("package.json", "utf8")).version
      const page = digest(html, asset("app.js"), icon, ...await Promise.all(sharedViews.map(file => readFile(file))))
      const css = digest(asset("style.css"))
      const entry = result.outputFiles.find((file) => file.path.endsWith("index.js"))
      await rebuildNative()
      const native = await readFile("dist/transcripts.node").catch(() => "")
      const runtime = digest(entry.contents, version, native)
      if (!entry.text.includes(marker)) throw new Error("Missing live build identifier")
      const code = entry.text.replaceAll(marker, runtime)
      const info = { runtime, version, page, css, bundle: digest(code) }
      await mkdir("dist/web", { recursive: true })
      await Promise.all([
        ...web.outputFiles.map((file) => publish(file.path, file.contents)),
        publish("dist/web/icon.svg", icon),
        publish("dist/web/index.html", html.replace("<html ", `<html data-page="${page}" data-css="${css}" `)),
        ...result.outputFiles.filter((file) => file !== entry).map((file) => publish(file.path, file.contents)),
      ])
      await publish(entry.path, code)
      await publish("dist/live.json", JSON.stringify(info))
    })
  },
}
const ctx = await esbuild.context({
  entryPoints: ["src/index.jsx"],
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  outfile: "dist/index.js",
  packages: "external",
  sourcemap: "linked",
  write: false,
  define: { ACODE_RUNTIME_BUILD_ID: JSON.stringify(marker) },
  plugins: [release, solidPlugin],
  logLevel: "info",
})
if (watch) await ctx.watch()
else {
  try { await ctx.rebuild() }
  finally { await ctx.dispose() }
}
