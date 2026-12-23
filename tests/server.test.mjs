import test from "node:test"
import assert from "node:assert/strict"
import path from "node:path"
import os from "node:os"
import fs from "node:fs/promises"
import { createProfileOps } from "../src/ops.js"
import { splitModelWithVariant, splitModel, parseFrontmatterModel, locateStringTargets, pathKey } from "../src/core.js"

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const MODELS = [
  { providerID: "p1", modelID: "m1", name: "P1 M1", variants: ["low", "high"] },
  { providerID: "p1", modelID: "m2", name: "P1 M2", variants: ["low", "high"] },
  { providerID: "p2", modelID: "m1", name: "P2 M1", variants: ["low", "high"] },
]

const INITIAL_AGENT_MODELS = {
  analyst: "p1/m1#low",
  coder: "p1/m1#high",
  reviewer: "p1/m1#high",
  designer: "p1/m1#high",
}

const INITIAL_CONFIG = [
  "{",
  "  // keep comment",
  '  "$schema": "https://opencode.ai/config.json",',
  '  "model": "p1/m1",',
  '  "agents": {',
  '    "compaction": {',
  '      /* inner comment */ "model": "p1/m1"',
  "    }",
  "  },",
  '  "other": 42',
  "}",
  "",
].join("\r\n")

const PROFILE_ALPHA = {
  model: "p2/m1",
  agent: {
    analyst: { model: "p2/m1", reasoningEffort: "low" },
    coder: { model: "p2/m1", reasoningEffort: "high" },
    reviewer: { model: "p1/m2" },
    designer: { model: "p2/m1" },
    compaction: { model: "p2/m1" },
  },
}

const PROFILE_BETA = {
  model: "p1/m2",
  agent: {
    analyst: { model: "p1/m2", reasoningEffort: "high" },
    coder: { model: "p1/m2", reasoningEffort: "low" },
    reviewer: { model: "p2/m1", reasoningEffort: "high" },
    designer: { model: "p1/m2", reasoningEffort: "low" },
    compaction: { model: "p1/m2" },
  },
}

function agentMd(name, model) {
  return "---\ndescription: " + name + "\nmode: subagent\nmodel: " + model + "\n---\nbody " + name + "\n"
}

async function createFixture(t, opts = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "opencode-profile-test-"))
  t.after(async () => {
    await fs.rm(root, { recursive: true, force: true })
  })
  await fs.mkdir(path.join(root, "agents"), { recursive: true })
  await fs.mkdir(path.join(root, "profiles"), { recursive: true })
  await fs.writeFile(path.join(root, "opencode.jsonc"), opts.configText ?? INITIAL_CONFIG, "utf8")
  const agentModels = opts.agentModels ?? INITIAL_AGENT_MODELS
  for (const [name, model] of Object.entries(agentModels)) {
    const text = (opts.agentText && opts.agentText[name]) ?? agentMd(name, model)
    await fs.writeFile(path.join(root, "agents", name + ".md"), text, "utf8")
  }
  const profiles = opts.profiles ?? { alpha: PROFILE_ALPHA, beta: PROFILE_BETA }
  for (const [name, data] of Object.entries(profiles)) {
    const text = typeof data === "string" ? data : JSON.stringify(data, null, 2) + "\n"
    await fs.writeFile(path.join(root, "profiles", name + ".json"), text, "utf8")
  }
  return {
    root,
    ops: createProfileOps({ configDir: root, io: opts.io }),
    ctx: makeCtx(root),
    context: makeContext(),
  }
}

function makeContext() {
  const calls = []
  return {
    calls,
    error(type, message, data) {
      calls.push({ type, message, data })
      return { type, message, data, isError: true }
    },
  }
}

async function readAgents(root) {
  const agents = []
  const dir = path.join(root, "agents")
  let names = []
  try {
    names = (await fs.readdir(dir))
      .filter((n) => n.endsWith(".md"))
      .map((n) => n.slice(0, -3))
      .sort()
  } catch {}
  for (const name of names) {
    try {
      const text = await fs.readFile(path.join(dir, name + ".md"), "utf8")
      const parsed = parseFrontmatterModel(text)
      if (parsed.error) continue
      const ref = splitModelWithVariant(parsed.value)
      if (ref) {
        agents.push({
          id: name,
          name,
          model: { providerID: ref.providerID, modelID: ref.modelID, variant: ref.variant ?? undefined },
        })
      }
    } catch {}
  }
  try {
    const text = await fs.readFile(path.join(root, "opencode.jsonc"), "utf8")
    const found = locateStringTargets(text, [["agents", "compaction", "model"]])
    const list = found.get(pathKey(["agents", "compaction", "model"])) || []
    if (list.length === 1) {
      const ref = splitModel(list[0].value)
      if (ref) {
        agents.push({
          id: "compaction",
          name: "compaction",
          model: { providerID: ref.providerID, modelID: ref.modelID, variant: undefined },
        })
      }
    }
  } catch {}
  return agents
}

function makeStorageCtx(root, initial = {}) {
  const store = new Map(Object.entries(initial))
  return {
    ...makeCtx(root),
    store,
    storage: {
      async get(key) {
        return store.has(key) ? store.get(key) : null
      },
      async set(key, value) {
        store.set(key, value)
      },
      async remove(key) {
        store.delete(key)
      },
    },
  }
}

function makeCtx(root) {
  return {
    model: {
      list: async () => MODELS.map((m) => ({ ...m })),
      default: async () => {
        try {
          const text = await fs.readFile(path.join(root, "opencode.jsonc"), "utf8")
          const found = locateStringTargets(text, [["model"]])
          const list = found.get(pathKey(["model"])) || []
          if (list.length !== 1) return null
          return splitModel(list[0].value)
        } catch {
          return null
        }
      },
      reload: async () => {},
    },
    agent: {
      list: async () => readAgents(root),
      reload: async () => {},
    },
  }
}

async function snapshotTree(root) {
  const out = {}
  async function walk(dir, rel = "") {
    let entries = []
    try {
      entries = await fs.readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    entries.sort((a, b) => a.name.localeCompare(b.name))
    for (const entry of entries) {
      const full = path.join(dir, entry.name)
      const relative = rel ? rel + "/" + entry.name : entry.name
      if (entry.isDirectory()) {
        out[relative + "/"] = { type: "dir" }
        await walk(full, relative)
      } else if (entry.isFile()) {
        const stat = await fs.stat(full)
        out[relative] = {
          type: "file",
          content: await fs.readFile(full, "utf8"),
          mtimeMs: stat.mtimeMs,
        }
      }
    }
  }
  await walk(root)
  return out
}

async function fileContentTree(root) {
  const tree = await snapshotTree(root)
  const out = {}
  for (const [rel, info] of Object.entries(tree)) {
    if (info.type === "file" && !rel.startsWith(".profile-backup/")) out[rel] = info.content
  }
  return out
}

async function historyIds(root) {
  try {
    const entries = await fs.readdir(path.join(root, ".profile-backup", "history"), { withFileTypes: true })
    return entries
      .filter((e) => e.isDirectory())
      .map((e) => e.name)
      .sort()
      .reverse()
  } catch {
    return []
  }
}

const CHANGED_ALL = [
  "opencode.jsonc",
  "agents/analyst.md",
  "agents/coder.md",
  "agents/reviewer.md",
  "agents/designer.md",
]

test("1. select profile changes all agent md files and opencode.jsonc", async (t) => {
  const { root, ops, ctx, context } = await createFixture(t)
  const res = await ops.select("alpha", ctx, context)
  assert.equal(res.ok, true)
  assert.deepEqual([...res.changed].sort(), [...CHANGED_ALL].sort())
  const config = await fs.readFile(path.join(root, "opencode.jsonc"), "utf8")
  assert.match(config, /"model": "p2\/m1"/)
  assert.match(config, /\/\* inner comment \*\/ "model": "p2\/m1"/)
  assert.ok(config.includes("// keep comment"))
  assert.ok(config.includes("\r\n"))
  const coder = await fs.readFile(path.join(root, "agents", "coder.md"), "utf8")
  assert.match(coder, /^model: p2\/m1#high$/m)
  assert.match(await fs.readFile(path.join(root, "agents", "reviewer.md"), "utf8"), /^model: p1\/m2$/m)
  const list = await ops.listProfiles(ctx)
  assert.equal(list.current, "alpha")
})

test("2. select same profile twice is no-op without rewriting files or growing history", async (t) => {
  const { root, ops, ctx, context } = await createFixture(t)
  const first = await ops.select("alpha", ctx, context)
  assert.equal(first.ok, true)
  const beforeTree = await snapshotTree(root)
  const beforeBackups = await v_Backups(ops)
  await sleep(20)
  const second = await ops.select("alpha", ctx, context)
  assert.equal(second.ok, true)
  assert.deepEqual(second.changed, [])
  const afterTree = await snapshotTree(root)
  assert.deepEqual(afterTree, beforeTree)
  const afterBackups = await v_Backups(ops)
  assert.deepEqual(afterBackups, beforeBackups)
})

async function v_Backups(ops) {
  return (await ops.listBackups()).backups
}

test("3. backup history stores old versions and is capped at 5", async (t) => {
  const { root, ops, ctx, context } = await createFixture(t)
  await sleep(2)
  const res = await ops.select("alpha", ctx, context)
  assert.equal(res.ok, true)
  const backupsAfterFirst = (await ops.listBackups()).backups
  assert.equal(backupsAfterFirst.length, 1)
  const firstId = backupsAfterFirst[0].id
  assert.equal(typeof backupsAfterFirst[0].createdAt, "string")
  const snapConfig = await fs.readFile(path.join(root, ".profile-backup", "history", firstId, "opencode.jsonc"), "utf8")
  assert.equal(snapConfig, INITIAL_CONFIG)
  const snapAnalyst = await fs.readFile(path.join(root, ".profile-backup", "history", firstId, "agents", "analyst.md"), "utf8")
  assert.equal(snapAnalyst, agentMd("analyst", INITIAL_AGENT_MODELS.analyst))

  await sleep(3)
  await ops.select("beta", ctx, context)
  assert.equal((await ops.listBackups()).backups.length, 2)

  const targets = [
    { model: "p1/m1", reasoningEffort: "low" },
    { model: "p1/m2", reasoningEffort: "high" },
    { model: "p1/m1", reasoningEffort: "low" },
    { model: "p1/m2", reasoningEffort: "high" },
  ]
  for (const target of targets) {
    await sleep(3)
    const res2 = await ops.apply({ agent: { analyst: target } }, ctx, context)
    assert.equal(res2.ok, true)
    assert.deepEqual(res2.changed, ["agents/analyst.md"])
  }
  const backups = (await ops.listBackups()).backups
  assert.equal(backups.length, 5)
  assert.equal((await historyIds(root)).length, 5)
})

test("4. revert restores newest backup, supports explicit id, and reports no_backup", async (t) => {
  const { root, ops, ctx, context } = await createFixture(t)
  const initialTree = await fileContentTree(root)
  await sleep(3)
  const selectAlpha = await ops.select("alpha", ctx, context)
  assert.equal(selectAlpha.ok, true)
  const firstId = (await ops.listBackups()).backups[0].id
  await sleep(3)
  const selectBeta = await ops.select("beta", ctx, context)
  assert.equal(selectBeta.ok, true)
  assert.equal((await ops.listProfiles(ctx)).current, "beta")

  const revertLast = await ops.revert({}, ctx, context)
  assert.equal(revertLast.ok, true)
  assert.equal(typeof revertLast.generation, "string")
  const afterRevert = await ops.listProfiles(ctx)
  assert.equal(afterRevert.current, "alpha")
  const alphaConfig = await fs.readFile(path.join(root, "opencode.jsonc"), "utf8")
  assert.match(alphaConfig, /"model": "p2\/m1"/)
  const alphaAgents = {
    analyst: "p2/m1#low",
    coder: "p2/m1#high",
    reviewer: "p1/m2",
    designer: "p2/m1",
  }
  for (const [name, model] of Object.entries(alphaAgents)) {
    const parsed = parseFrontmatterModel(await fs.readFile(path.join(root, "agents", name + ".md"), "utf8"))
    assert.equal(parsed.error, undefined)
    assert.equal(parsed.value, model)
  }

  const revertById = await ops.revert({ id: firstId }, ctx, context)
  assert.equal(revertById.ok, true)
  assert.equal(revertById.generation, firstId)
  assert.deepEqual(await fileContentTree(root), initialTree)
  assert.equal((await ops.listProfiles(ctx)).current, null)
  assert.equal((await ops.listBackups()).backups.length, 4)

  const beforeBad = await snapshotTree(root)
  const bad = await ops.revert({ id: "does-not-exist" }, ctx, context)
  assert.equal(bad.isError, true)
  assert.equal(bad.type, "no_backup")
  assert.deepEqual(await snapshotTree(root), beforeBad)
  assert.equal((await ops.listBackups()).backups.length, 4)
})

test("5. partial apply changes only the targeted md and recomputes current as null", async (t) => {
  const { root, ops, ctx, context } = await createFixture(t)
  const beforeConfig = await fs.readFile(path.join(root, "opencode.jsonc"), "utf8")
  const beforeAnalyst = await fs.readFile(path.join(root, "agents", "analyst.md"), "utf8")
  const beforeReviewer = await fs.readFile(path.join(root, "agents", "reviewer.md"), "utf8")
  const res = await ops.apply({ agent: { coder: { model: "p1/m2", reasoningEffort: "low" } } }, ctx, context)
  assert.equal(res.ok, true)
  assert.deepEqual(res.changed, ["agents/coder.md"])
  assert.equal(res.current, null)
  assert.equal(await fs.readFile(path.join(root, "opencode.jsonc"), "utf8"), beforeConfig)
  assert.equal(await fs.readFile(path.join(root, "agents", "analyst.md"), "utf8"), beforeAnalyst)
  assert.equal(await fs.readFile(path.join(root, "agents", "reviewer.md"), "utf8"), beforeReviewer)
  assert.match(await fs.readFile(path.join(root, "agents", "coder.md"), "utf8"), /^model: p1\/m2#low$/m)
  assert.equal((await ops.listProfiles(ctx)).current, null)
})

test("6. conflict errors leave files untouched", async (t) => {
  const dupMd = "---\ndescription: coder\nmodel: p1/m1#high\nmodel: p1/m2#low\n---\nbody\n"
  const f1 = await createFixture(t, { agentText: { coder: dupMd } })
  const before1 = await snapshotTree(f1.root)
  const conflict1 = await f1.ops.select("alpha", f1.ctx, f1.context)
  assert.equal(conflict1.isError, true)
  assert.equal(conflict1.type, "conflict")
  assert.match(conflict1.message, /found 2/)
  assert.deepEqual(await snapshotTree(f1.root), before1)
  assert.equal((await f1.ops.listBackups()).backups.length, 0)

  const dupConfig = [
    "{",
    '  "model": "p1/m1",',
    '  "model": "p2/m1",',
    '  "agents": { "compaction": { "model": "p1/m1" } }',
    "}",
  ].join("\n")
  const f2 = await createFixture(t, { configText: dupConfig })
  const before2 = await snapshotTree(f2.root)
  const conflict2 = await f2.ops.select("alpha", f2.ctx, f2.context)
  assert.equal(conflict2.isError, true)
  assert.equal(conflict2.type, "conflict")
  assert.deepEqual(await snapshotTree(f2.root), before2)
  assert.equal((await f2.ops.listBackups()).backups.length, 0)
})

test("7. validation errors leave files untouched", async (t) => {
  const profiles = {
    alpha: PROFILE_ALPHA,
    beta: PROFILE_BETA,
    "unknown-model": {
      model: "p1/zzz",
      agent: { compaction: { model: "p1/m1" }, analyst: { model: "p1/m1" } },
    },
    "unknown-agent": {
      model: "p1/m1",
      agent: { compaction: { model: "p1/m1" }, ghost: { model: "p1/m1" } },
    },
    broken: "{not json",
  }
  const { root, ops, ctx, context } = await createFixture(t, { profiles })
  const before = await fileContentTree(root)
  const cases = []
  cases.push([await ops.select("nope", ctx, context), "unknown_profile"])
  cases.push([await ops.select("unknown-model", ctx, context), "unknown_model"])
  cases.push([await ops.select("unknown-agent", ctx, context), "unknown_agent"])
  cases.push([await ops.select("broken", ctx, context), "invalid_profile"])
  cases.push([await ops.apply({ agent: { coder: { model: "p9/m9" } } }, ctx, context), "unknown_model"])
  cases.push([await ops.apply({ agent: { ghost: { model: "p1/m1" } } }, ctx, context), "unknown_agent"])
  cases.push([await ops.apply({ model: "no-slash" }, ctx, context), "invalid_profile"])
  for (const [res, type] of cases) {
    assert.equal(res.isError, true)
    assert.equal(res.type, type)
  }
  assert.deepEqual(await fileContentTree(root), before)
  assert.equal((await ops.listBackups()).backups.length, 0)
})

test("8. parallel selects are serialized and leave no mixed state", async (t) => {
  const { root, ops, ctx, context } = await createFixture(t)
  const [r1, r2] = await Promise.all([
    ops.select("alpha", ctx, context),
    ops.select("beta", ctx, context),
  ])
  assert.equal(r1.ok, true)
  assert.equal(r2.ok, true)
  const list = await ops.listProfiles(ctx)
  assert.equal(list.current, "beta")
  const config = await fs.readFile(path.join(root, "opencode.jsonc"), "utf8")
  const found = locateStringTargets(config, [["model"], ["agents", "compaction", "model"]])
  assert.equal(found.get(pathKey(["model"]))[0].value, "p1/m2")
  assert.equal(found.get(pathKey(["agents", "compaction", "model"]))[0].value, "p1/m2")
  const expected = {
    analyst: "p1/m2#high",
    coder: "p1/m2#low",
    reviewer: "p2/m1#high",
    designer: "p1/m2#low",
  }
  for (const [name, model] of Object.entries(expected)) {
    const text = await fs.readFile(path.join(root, "agents", name + ".md"), "utf8")
    const parsed = parseFrontmatterModel(text)
    assert.equal(parsed.error, undefined)
    assert.equal(parsed.value, model)
  }
  assert.equal((await ops.listBackups()).backups.length, 2)
  assert.equal((await historyIds(root)).length, 2)
})

test("9. partial write failure returns write_failed and rolls back all files", async (t) => {
  const io = {
    applyFilesAtomic: async (files) => {
      await fs.writeFile(files[0].target, files[0].text, "utf8")
      throw new Error("simulated write failure")
    },
  }
  const { root, ops, ctx, context } = await createFixture(t, { io })
  const initialTree = await fileContentTree(root)
  const res = await ops.select("alpha", ctx, context)
  assert.equal(res.isError, true)
  assert.equal(res.type, "write_failed")
  assert.match(res.message, /Failed to write files: simulated write failure/)
  assert.deepEqual(await fileContentTree(root), initialTree)
  assert.equal((await historyIds(root)).length, 0)
})

test("10. preview is read-only and reports files/noop/currentAfter", async (t) => {
  const { root, ops, ctx, context } = await createFixture(t)
  const before = await snapshotTree(root)
  const preview = await ops.preview({ name: "alpha" }, ctx, context)
  assert.equal(preview.ok, true)
  assert.equal(preview.noop, false)
  assert.deepEqual(preview.files.map((f) => f.rel).sort(), [...CHANGED_ALL].sort())
  for (const f of preview.files) {
    assert.ok(f.changes.length >= 1)
    assert.equal(typeof f.changes[0].old, "string")
    assert.equal(typeof f.changes[0].new, "string")
    assert.notEqual(f.changes[0].old, f.changes[0].new)
  }
  const configPreview = preview.files.find((f) => f.rel === "opencode.jsonc")
  assert.match(configPreview.changes[0].old, /"model": "p1\/m1"/)
  assert.match(configPreview.changes[0].new, /"model": "p2\/m1"/)
  assert.equal(preview.currentAfter, "alpha")
  assert.deepEqual(await snapshotTree(root), before)

  const bad = await ops.preview({ model: "p9/m9" }, ctx, context)
  assert.equal(bad.isError, true)
  assert.equal(bad.type, "unknown_model")
  assert.deepEqual(await snapshotTree(root), before)

  const partial = await ops.preview({ agent: { coder: { model: "p1/m2", reasoningEffort: "low" } } }, ctx, context)
  assert.equal(partial.ok, true)
  assert.equal(partial.noop, false)
  assert.deepEqual(partial.files.map((f) => f.rel), ["agents/coder.md"])
  assert.equal(partial.currentAfter, null)
  assert.deepEqual(await snapshotTree(root), before)

  await ops.select("alpha", ctx, context)
  const afterSelect = await snapshotTree(root)
  const noopPreview = await ops.preview({ name: "alpha" }, ctx, context)
  assert.equal(noopPreview.ok, true)
  assert.equal(noopPreview.noop, true)
  assert.deepEqual(noopPreview.files, [])
  assert.equal(noopPreview.currentAfter, "alpha")
  const partialPreview = await ops.preview({ agent: { analyst: { model: "p1/m2", reasoningEffort: "low" } } }, ctx, context)
  assert.equal(partialPreview.noop, false)
  assert.deepEqual(partialPreview.files.map((f) => f.rel), ["agents/analyst.md"])
  assert.equal(partialPreview.currentAfter, null)
  assert.deepEqual(await snapshotTree(root), afterSelect)
})

test("11. profile metadata is accepted, returned by list, and sorts by order then label", async (t) => {
  const metaA = { ...PROFILE_BETA, label: "Alpha meta", description: "desc a", order: 1 }
  const metaZ = { ...PROFILE_ALPHA, label: "Zeta", description: "desc z", order: 2 }
  const plain = { ...PROFILE_ALPHA }
  const { root, ops, ctx, context } = await createFixture(t, {
    profiles: { "a-meta": metaA, "z-meta": metaZ, plain },
  })
  const list = await ops.listProfiles(ctx)
  assert.deepEqual(list.profiles.map((p) => p.name), ["a-meta", "z-meta", "plain"])
  assert.equal(list.profiles[0].label, "Alpha meta")
  assert.equal(list.profiles[0].description, "desc a")
  assert.equal(list.profiles[0].order, 1)
  assert.equal(list.profiles[0].valid, true)
  assert.equal(list.profiles[1].label, "Zeta")
  assert.equal(list.profiles[2].label, "Plain")
  assert.equal(list.profiles[2].description, undefined)
  assert.equal(list.profiles[2].order, undefined)
  const sel = await ops.select("a-meta", ctx, context)
  assert.equal(sel.ok, true)
  assert.equal((await ops.listProfiles(ctx)).current, "a-meta")
})

test("12. profiles.duplicate copies with explicit or auto names and validates", async (t) => {
  const { root, ops, ctx, context } = await createFixture(t)
  const alphaContent = await fs.readFile(path.join(root, "profiles", "alpha.json"), "utf8")
  const r1 = await ops.duplicate({ name: "alpha" }, ctx, context)
  assert.equal(r1.ok, true)
  assert.equal(r1.name, "alpha-copy")
  assert.equal(await fs.readFile(path.join(root, "profiles", "alpha-copy.json"), "utf8"), alphaContent)
  const r2 = await ops.duplicate({ name: "alpha" }, ctx, context)
  assert.equal(r2.ok, true)
  assert.equal(r2.name, "alpha-copy-2")
  const r3 = await ops.duplicate({ name: "alpha", newName: "custom-copy" }, ctx, context)
  assert.equal(r3.ok, true)
  assert.equal(r3.name, "custom-copy")
  const r4 = await ops.duplicate({ name: "alpha", newName: "beta" }, ctx, context)
  assert.equal(r4.type, "profile_exists")
  const r5 = await ops.duplicate({ name: "nope" }, ctx, context)
  assert.equal(r5.type, "unknown_profile")
  const r6 = await ops.duplicate({ name: "alpha", newName: "bad/name" }, ctx, context)
  assert.equal(r6.type, "invalid_profile")
  const list = await ops.listProfiles(ctx)
  assert.deepEqual(list.profiles.map((p) => p.name).sort(), ["alpha", "alpha-copy", "alpha-copy-2", "beta", "custom-copy"])
  assert.ok(list.profiles.find((p) => p.name === "custom-copy").valid)
})

test("13. profiles.rename renames an existing profile and rejects conflicts/unknown", async (t) => {
  const { root, ops, ctx, context } = await createFixture(t)
  const alphaContent = await fs.readFile(path.join(root, "profiles", "alpha.json"), "utf8")
  const res = await ops.rename({ name: "alpha", newName: "renamed" }, ctx, context)
  assert.equal(res.ok, true)
  assert.equal(res.name, "renamed")
  assert.equal(await fs.readFile(path.join(root, "profiles", "renamed.json"), "utf8"), alphaContent)
  await assert.rejects(() => fs.access(path.join(root, "profiles", "alpha.json")))
  const unknown = await ops.rename({ name: "nope", newName: "renamed2" }, ctx, context)
  assert.equal(unknown.type, "unknown_profile")
  const exists = await ops.rename({ name: "beta", newName: "renamed" }, ctx, context)
  assert.equal(exists.type, "profile_exists")
  const invalid = await ops.rename({ name: "renamed", newName: "bad/name" }, ctx, context)
  assert.equal(invalid.type, "invalid_profile")
  const list = await ops.listProfiles(ctx)
  assert.deepEqual(list.profiles.map((p) => p.name).sort(), ["beta", "renamed"])
  assert.ok(list.profiles.every((p) => p.valid))
})

test("14. profiles.export/import preserve content, metadata, and validation errors", async (t) => {
  const { root, ops, ctx, context } = await createFixture(t)
  const alphaContent = await fs.readFile(path.join(root, "profiles", "alpha.json"), "utf8")
  const exported = await ops.export({ name: "alpha" }, ctx, context)
  assert.equal(exported.ok, true)
  assert.equal(exported.name, "alpha")
  assert.equal(exported.content, alphaContent)
  const unknownExport = await ops.export({ name: "nope" }, ctx, context)
  assert.equal(unknownExport.type, "unknown_profile")

  const base = JSON.parse(alphaContent)
  const withMeta = { ...base, label: "Imported Label", description: "imported desc", order: 0 }
  const imported = await ops.import({ name: "imported", content: JSON.stringify(withMeta) }, ctx, context)
  assert.equal(imported.ok, true)
  assert.equal(imported.name, "imported")
  const saved = JSON.parse(await fs.readFile(path.join(root, "profiles", "imported.json"), "utf8"))
  assert.deepEqual(saved, withMeta)
  const list = await ops.listProfiles(ctx)
  assert.equal(list.profiles[0].name, "imported")
  assert.equal(list.profiles[0].label, "Imported Label")
  assert.equal(list.profiles[0].description, "imported desc")
  assert.equal(list.profiles[0].order, 0)
  assert.equal(list.profiles[0].valid, true)

  const exists = await ops.import({ name: "imported", content: alphaContent }, ctx, context)
  assert.equal(exists.type, "profile_exists")
  const junk = await ops.import({ name: "junk", content: "{not json" }, ctx, context)
  assert.equal(junk.type, "invalid_profile")
  const badModel = await ops.import(
    { name: "bad-model", content: JSON.stringify({ model: "p1/zzz", agent: { compaction: { model: "p1/m1" }, analyst: { model: "p1/m1" } } }) },
    ctx,
    context,
  )
  assert.equal(badModel.type, "unknown_model")
  const badAgent = await ops.import(
    { name: "bad-agent", content: JSON.stringify({ model: "p1/m1", agent: { compaction: { model: "p1/m1" }, ghost: { model: "p1/m1" } } }) },
    ctx,
    context,
  )
  assert.equal(badAgent.type, "unknown_agent")
  for (const missing of ["junk", "bad-model", "bad-agent"]) {
    await assert.rejects(() => fs.access(path.join(root, "profiles", missing + ".json")))
  }
})

test("15. profiles.save overwrite keeps existing label/description/order metadata", async (t) => {
  const alphaMeta = { ...PROFILE_ALPHA, label: "Keep Label", description: "Keep desc", order: 7 }
  const { root, ops, ctx, context } = await createFixture(t, {
    profiles: { alpha: alphaMeta, beta: PROFILE_BETA },
  })
  const withoutOverwrite = await ops.save({ name: "alpha" }, ctx, context)
  assert.equal(withoutOverwrite.type, "profile_exists")
  const res = await ops.save({ name: "alpha", overwrite: true }, ctx, context)
  assert.equal(res.ok, true)
  assert.equal(res.name, "alpha")
  const saved = JSON.parse(await fs.readFile(path.join(root, "profiles", "alpha.json"), "utf8"))
  assert.equal(saved.label, "Keep Label")
  assert.equal(saved.description, "Keep desc")
  assert.equal(saved.order, 7)
  assert.equal(saved.model, "p1/m1")
  assert.equal(saved.agent.compaction.model, "p1/m1")
  assert.equal(saved.agent.analyst.reasoningEffort, "low")
})

test("16. revert is reversible: repeated revert toggles states and keeps history capped", async (t) => {
  const { root, ops, ctx, context } = await createFixture(t)
  await sleep(3)
  assert.equal((await ops.select("alpha", ctx, context)).ok, true)
  const alphaTree = await fileContentTree(root)
  await sleep(3)
  assert.equal((await ops.select("beta", ctx, context)).ok, true)
  const betaTree = await fileContentTree(root)
  assert.notDeepEqual(alphaTree, betaTree)

  await sleep(3)
  const r1 = await ops.revert({}, ctx, context)
  assert.equal(r1.ok, true)
  assert.equal((await ops.listProfiles(ctx)).current, "alpha")
  assert.deepEqual(await fileContentTree(root), alphaTree)
  assert.equal((await ops.listBackups()).backups.length, 3)

  await sleep(3)
  const r2 = await ops.revert({}, ctx, context)
  assert.equal(r2.ok, true)
  assert.equal((await ops.listProfiles(ctx)).current, "beta")
  assert.deepEqual(await fileContentTree(root), betaTree)
  assert.equal((await ops.listBackups()).backups.length, 4)

  await sleep(3)
  const r3 = await ops.revert({}, ctx, context)
  assert.equal(r3.ok, true)
  assert.equal((await ops.listProfiles(ctx)).current, "alpha")
  assert.deepEqual(await fileContentTree(root), alphaTree)
  assert.equal((await ops.listBackups()).backups.length, 5)
  assert.equal((await historyIds(root)).length, 5)

  await sleep(3)
  const r4 = await ops.revert({}, ctx, context)
  assert.equal(r4.ok, true)
  assert.equal((await ops.listProfiles(ctx)).current, "beta")
  assert.deepEqual(await fileContentTree(root), betaTree)
  assert.equal((await ops.listBackups()).backups.length, 5)
  assert.equal((await historyIds(root)).length, 5)
})

test("17. backups.list is read-only and legacy backup migrates once on first mutation", async (t) => {
  const { root, ops, ctx, context } = await createFixture(t)
  const before = await snapshotTree(root)
  assert.deepEqual(await ops.listBackups(), { backups: [] })
  assert.deepEqual(await snapshotTree(root), before)

  const legacyDir = path.join(root, ".profile-backup", "last")
  const legacyConfig = INITIAL_CONFIG.replace('"other": 42', '"other": 99')
  await fs.mkdir(path.join(legacyDir, "agents"), { recursive: true })
  await fs.writeFile(path.join(legacyDir, "opencode.jsonc"), legacyConfig, "utf8")
  await fs.writeFile(path.join(legacyDir, "agents", "analyst.md"), agentMd("analyst", INITIAL_AGENT_MODELS.analyst), "utf8")
  const beforeList = await snapshotTree(root)
  assert.deepEqual(await ops.listBackups(), { backups: [] })
  assert.deepEqual(await snapshotTree(root), beforeList)

  await sleep(5)
  assert.equal((await ops.select("alpha", ctx, context)).ok, true)
  await assert.rejects(() => fs.access(legacyDir))
  const backups = (await ops.listBackups()).backups
  assert.equal(backups.length, 2)
  let migrated = null
  for (const backup of backups) {
    const text = await fs.readFile(path.join(root, ".profile-backup", "history", backup.id, "opencode.jsonc"), "utf8")
    if (text === legacyConfig) migrated = backup.id
  }
  assert.equal(typeof migrated, "string")

  await sleep(5)
  assert.equal((await ops.select("alpha", ctx, context)).ok, true)
  assert.equal((await ops.listBackups()).backups.length, 2)
  assert.deepEqual((await historyIds(root)).sort(), backups.map((b) => b.id).sort())
})

test("18. ui.set/ui.get persist indicator and validate favorites", async (t) => {
  const { root, ops, context } = await createFixture(t)
  const ctx = makeStorageCtx(root)
  const setIndicator = await ops.uiSet({ indicator: "composerPill" }, ctx, context)
  assert.equal(setIndicator.indicator, "composerPill")
  assert.deepEqual(setIndicator.favorites, [])
  assert.equal(await ops.readUiIndicator(ctx), "composerPill")
  assert.deepEqual(await ops.readUiFavorites(ctx), [])

  const favorites = ["p1/m1", "p2/m1"]
  const setFavorites = await ops.uiSet({ favorites }, ctx, context)
  assert.equal(setFavorites.indicator, "composerPill")
  assert.deepEqual(setFavorites.favorites, favorites)
  assert.deepEqual(await ops.readUiFavorites(ctx), favorites)

  const badRefs = await ops.uiSet({ favorites: ["bad", "also bad"] }, ctx, context)
  assert.equal(badRefs.isError, true)
  assert.equal(badRefs.type, "invalid_favorites")
  const badShape = await ops.uiSet({ favorites: "p1/m1" }, ctx, context)
  assert.equal(badShape.isError, true)
  assert.equal(badShape.type, "invalid_favorites")
  const badIndicator = await ops.uiSet({ indicator: "nope" }, ctx, context)
  assert.equal(badIndicator.isError, true)
  assert.equal(badIndicator.type, "invalid_indicator")
  assert.deepEqual(await ops.readUiFavorites(ctx), favorites)
})

test("19. partial ui.set preserves the other field", async (t) => {
  const { root, ops, context } = await createFixture(t)
  const ctx = makeStorageCtx(root)
  const initial = await ops.uiSet({ indicator: "windowBottom", favorites: ["p1/m1"] }, ctx, context)
  assert.equal(initial.indicator, "windowBottom")
  assert.deepEqual(initial.favorites, ["p1/m1"])

  const onlyFavorites = await ops.uiSet({ favorites: ["p2/m1", "p1/m2"] }, ctx, context)
  assert.equal(onlyFavorites.indicator, "windowBottom")
  assert.deepEqual(onlyFavorites.favorites, ["p2/m1", "p1/m2"])
  assert.equal(await ops.readUiIndicator(ctx), "windowBottom")

  const onlyIndicator = await ops.uiSet({ indicator: "panelEnd" }, ctx, context)
  assert.equal(onlyIndicator.indicator, "panelEnd")
  assert.deepEqual(onlyIndicator.favorites, ["p2/m1", "p1/m2"])
  assert.equal(await ops.readUiIndicator(ctx), "panelEnd")
  assert.deepEqual(await ops.readUiFavorites(ctx), ["p2/m1", "p1/m2"])
})

test("20. legacy ui.indicators migrates to ui.indicator and removes the legacy key", async (t) => {
  const { root, ops, context } = await createFixture(t)
  const ctx = makeStorageCtx(root, { "ui.indicators": { panel: false, composerPill: true, windowBottom: true } })
  assert.equal(await ops.readUiIndicator(ctx), "composerPill")
  assert.deepEqual(await ctx.storage.get("ui.indicator"), { indicator: "composerPill" })
  assert.equal(await ctx.storage.get("ui.indicators"), null)

  const ctxPanel = makeStorageCtx(root, { "ui.indicators": { panel: true, composerPill: true } })
  assert.equal(await ops.readUiIndicator(ctxPanel), "panel")
  assert.deepEqual(await ctxPanel.storage.get("ui.indicator"), { indicator: "panel" })
  assert.equal(await ctxPanel.storage.get("ui.indicators"), null)
})

test("21. listAgents reports frontmatter mode, defaults custom agents to primary, compaction has none", async (t) => {
  const { ops } = await createFixture(t, {
    agentModels: { primaryOne: "p1/m1", subOne: "p1/m1", noMode: "p1/m1" },
    agentText: {
      primaryOne: "---\ndescription: prim\nmode: primary\nmodel: p1/m1\n---\nbody\n",
      subOne: "---\ndescription: sub\nmode: subagent\nmodel: p1/m1\n---\nbody\n",
      noMode: "---\ndescription: none\nmodel: p1/m1\n---\nbody\n",
    },
  })
  const res = await ops.listAgents()
  const byName = new Map(res.agents.map((a) => [a.name, a]))
  assert.equal(byName.get("primaryOne").mode, "primary")
  assert.equal(byName.get("subOne").mode, "subagent")
  assert.equal(byName.get("noMode").mode, "primary")
  assert.equal(byName.get("compaction").mode, undefined)
})
