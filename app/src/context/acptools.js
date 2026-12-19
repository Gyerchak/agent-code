import { randomUUID } from "node:crypto"
import { mkdtempSync, rmdirSync } from "node:fs"
import { createServer } from "node:net"
import os from "node:os"
import path from "node:path"
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js"
import { z } from "zod"
import { log } from "./log"

// ACP starts a stdio subprocess. Keep tool handlers in the tab so they use the live model,
// memory scope and checklist. No credentials, prompt text or memory files travel in argv.
const relay = `
const socket = require("node:net").connect(process.argv[1])
socket.on("error", () => process.exit(1))
socket.on("close", () => process.exit())
process.stdout.on("error", () => process.exit(1))
process.stdin.pipe(socket).pipe(process.stdout)
`

export async function acpTools(tools, active) {
  const dir = process.platform === "win32" ? undefined : mkdtempSync(path.join(os.tmpdir(), "acode-"))
  const address = dir ? path.join(dir, "tools") : "\\\\.\\pipe\\acode-" + randomUUID()
  const sockets = new Set()
  const server = createServer((socket) => {
    sockets.add(socket)
    const mcp = new McpServer({ name: "acode", version: "1.0.0" })
    socket.on("error", () => socket.destroy())
    socket.once("close", () => {
      sockets.delete(socket)
      void mcp.close().catch(() => {})
    })
    for (const { name, description, schema, run } of tools) {
      mcp.registerTool(name, { description, inputSchema: z.object(schema) }, async (args) => {
        if (!active(name)) throw new Error("This tool is disabled or its session has ended.")
        return run(args)
      })
    }
    void mcp.connect(new StdioServerTransport(socket, socket)).catch(() => socket.destroy())
  })
  const cleanup = () => {
    if (dir) try { rmdirSync(dir) } catch {}
  }
  server.once("close", cleanup)
  try {
    await new Promise((resolve, reject) => {
      server.once("error", reject)
      server.listen(address, resolve)
    })
  } catch (error) {
    cleanup()
    throw error
  }
  server.on("error", (error) => log("acode tools", String(error)))
  server.unref()
  return {
    entry: { name: "acode", command: process.execPath, args: ["--input-type=commonjs", "-e", relay, address], env: [] },
    close() {
      if (server.listening) server.close()
      for (const socket of sockets) socket.destroy()
    },
  }
}
