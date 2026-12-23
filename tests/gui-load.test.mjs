import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const INIT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "gui", "init.js")
const source = fs.readFileSync(INIT, "utf8")

function loadGui() {
  const module = { exports: {} }
  function requireStub(id) {
    if (id === "@opencode/plugin") return { defineWindow: function (def) { return { kind: "window", def: def } } }
    if (id === "@opencode/ui") return {}
    throw new Error("module not found: " + JSON.stringify(id))
  }
  const factory = new Function("require", "module", "exports", source)
  factory(requireStub, module, module.exports)
  return module.exports
}

test("gui/init.js has no relative module require", () => {
  const relative = source.match(/require\s*\(\s*["'](\.\.?\/[^"']*)["']\s*\)/g) || []
  assert.deepEqual(relative, [])
})

test("gui/init.js loads with only the @opencode virtual modules", () => {
  const exported = loadGui()
  assert.equal(typeof exported.def, "function")
})
