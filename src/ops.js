import path from "node:path"
import fs from "node:fs/promises"
import { pathKey, splitModel, splitModelWithVariant, locateStringTargets, replaceStringSpans, parseFrontmatterModel, parseFrontmatterMode, replaceFrontmatterModel, validateFavorites } from "./core.js"

export function createProfileOps({ configDir, io } = {}) {
if (typeof configDir !== "string" || configDir.trim() === "") throw new Error("createProfileOps requires configDir")
const CONFIG_DIR = path.resolve(configDir)
const PROFILES_DIR = path.join(CONFIG_DIR, "profiles")
const AGENTS_DIR = path.join(CONFIG_DIR, "agents")
const CONFIG_FILE = path.join(CONFIG_DIR, "opencode.jsonc")
const BACKUP_ROOT = path.join(CONFIG_DIR, ".profile-backup")
const BACKUP_HISTORY_DIR = path.join(BACKUP_ROOT, "history")
const BACKUP_LEGACY_DIR = path.join(BACKUP_ROOT, "last")
const BACKUP_LIMIT = 5
const BACKUP_META = "meta.json"
const BACKUP_ID_RE = /^[A-Za-z0-9_-]+$/
let legacyMigrated = false

const NAME_RE = /^[A-Za-z0-9_-]+$/
const PATH_TOP = ["model"]
const PATH_COMP = ["agents", "compaction", "model"]

function profileLabel(name) {
  return name
    .split("-")
    .map((part) => (part.length ? part[0].toUpperCase() + part.slice(1) : part))
    .join(" ")
}

async function discoverProfileNames() {
  const entries = await fs.readdir(PROFILES_DIR, { withFileTypes: true })
  return entries
    .filter((e) => e.isFile() && e.name.endsWith(".json"))
    .map((e) => e.name.slice(0, -5))
    .filter((name) => NAME_RE.test(name))
    .sort()
}

async function readProfileFile(name) {
  const text = await fs.readFile(path.join(PROFILES_DIR, name + ".json"), "utf8")
  return JSON.parse(text)
}

async function fileExists(file) {
  try {
    await fs.access(file)
    return true
  } catch {
    return false
  }
}

async function loadModelArray(ctx) {
  const res = await ctx.model.list()
  const arr = Array.isArray(res) ? res : res && Array.isArray(res.data) ? res.data : null
  if (!arr) {
    const shape = res && typeof res === "object" ? Object.keys(res).join(",") : typeof res
    throw new Error("ctx.model.list() returned unexpected shape: " + shape)
  }
  return arr
}

async function loadCatalog(ctx) {
  const arr = await loadModelArray(ctx)
  const set = new Set()
  for (const m of arr) {
    const providerID = m && m.providerID
    const modelID = m && (m.modelID ?? m.id)
    if (typeof providerID === "string" && typeof modelID === "string") set.add(providerID + "/" + modelID)
  }
  return set
}

async function validateProfileData(data, catalog) {
  const invalid = (message) => ({ ok: false, code: "invalid_profile", message })
  if (!data || typeof data !== "object" || Array.isArray(data)) return invalid("Profile must be a JSON object")
  const topRef = splitModel(data.model)
  if (!topRef) return invalid("model must be a provider/model string")
  if (!data.agent || typeof data.agent !== "object" || Array.isArray(data.agent)) {
    return invalid("agent must be an object")
  }
  if (!Object.prototype.hasOwnProperty.call(data.agent, "compaction")) {
    return invalid("agent.compaction is required")
  }
  const entries = []
  for (const [agent, entry] of Object.entries(data.agent)) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      return invalid("agent " + agent + " must be an object")
    }
    const ref = splitModel(entry.model)
    if (!ref) return invalid("agent " + agent + ": model must be a provider/model string")
    if (
      entry.reasoningEffort !== undefined &&
      (typeof entry.reasoningEffort !== "string" || entry.reasoningEffort.trim() === "")
    ) {
      return invalid("agent " + agent + ": reasoningEffort must be a non-empty string")
    }
    entries.push([agent, entry])
  }
  for (const [agent] of entries) {
    if (agent === "compaction") continue
    if (!NAME_RE.test(agent)) return { ok: false, code: "unknown_agent", message: "Unknown agent: " + agent }
    if (!(await fileExists(path.join(AGENTS_DIR, agent + ".md")))) {
      return { ok: false, code: "unknown_agent", message: "Unknown agent: " + agent }
    }
  }
  const models = new Set([data.model])
  for (const [, entry] of entries) models.add(entry.model)
  for (const model of models) {
    if (!catalog.has(model)) return { ok: false, code: "unknown_model", message: "Unknown model: " + model }
  }
  return { ok: true, profile: data }
}

function diskReader(rel) {
  return fs.readFile(path.join(CONFIG_DIR, rel), "utf8")
}

async function computeCurrent(validProfiles, readText = diskReader) {
  if (validProfiles.length === 0) return null
  let configText
  try {
    configText = await readText("opencode.jsonc")
  } catch {
    return null
  }
  let found
  try {
    found = locateStringTargets(configText, [PATH_TOP, PATH_COMP])
  } catch {
    return null
  }
  const topList = found.get(pathKey(PATH_TOP)) || []
  const compList = found.get(pathKey(PATH_COMP)) || []
  if (topList.length !== 1) return null
  const topValue = topList[0].value
  const compValue = compList.length === 1 ? compList[0].value : undefined
  const mdCache = new Map()
  async function mdModel(agent) {
    if (!mdCache.has(agent)) {
      try {
        const text = await readText("agents/" + agent + ".md")
        const parsed = parseFrontmatterModel(text)
        mdCache.set(agent, parsed.error ? undefined : parsed.value)
      } catch {
        mdCache.set(agent, undefined)
      }
    }
    return mdCache.get(agent)
  }
  for (const { name, profile } of validProfiles) {
    if (profile.model !== topValue) continue
    let ok = true
    for (const [agent, entry] of Object.entries(profile.agent)) {
      if (agent === "compaction") {
        if (entry.model !== compValue) {
          ok = false
          break
        }
        continue
      }
      const expected = entry.reasoningEffort ? entry.model + "#" + entry.reasoningEffort : entry.model
      if ((await mdModel(agent)) !== expected) {
        ok = false
        break
      }
    }
    if (ok) return name
  }
  return null
}

async function readConfigModels() {
  let defaultModel = null
  let compactionModel = null
  try {
    const text = await fs.readFile(CONFIG_FILE, "utf8")
    const found = locateStringTargets(text, [PATH_TOP, PATH_COMP])
    const top = found.get(pathKey(PATH_TOP)) || []
    if (top.length === 1) {
      const ref = splitModel(top[0].value)
      if (ref) defaultModel = { providerID: ref.providerID, modelID: ref.modelID }
    }
    const comp = found.get(pathKey(PATH_COMP)) || []
    if (comp.length === 1) {
      const ref = splitModel(comp[0].value)
      if (ref) compactionModel = { providerID: ref.providerID, modelID: ref.modelID, variant: null }
    }
  } catch {}
  return { defaultModel, compactionModel }
}

async function discoverMdAgents() {
  let entries = []
  try {
    entries = await fs.readdir(AGENTS_DIR, { withFileTypes: true })
  } catch {}
  const names = entries
    .filter((e) => e.isFile() && e.name.endsWith(".md"))
    .map((e) => e.name.slice(0, -3))
    .sort()
  const agents = []
  for (const name of names) {
    let model = null
    // Custom agents default to "primary" (opencode V2); built-ins are not in agents/*.md.
    let mode = "primary"
    try {
      const text = await fs.readFile(path.join(AGENTS_DIR, name + ".md"), "utf8")
      const parsed = parseFrontmatterModel(text)
      if (!parsed.error) model = splitModelWithVariant(parsed.value)
      const parsedMode = parseFrontmatterMode(text)
      if (parsedMode === "primary" || parsedMode === "subagent" || parsedMode === "all") mode = parsedMode
    } catch {}
    agents.push({ name, source: "md", model, mode })
  }
  return agents
}

async function listAgents() {
  const { defaultModel, compactionModel } = await readConfigModels()
  const agents = await discoverMdAgents()
  agents.push({ name: "compaction", source: "config", model: compactionModel })
  return { defaultModel, agents }
}

async function loadProviderNames(ctx) {
  const names = new Map()
  try {
    if (!ctx.provider || typeof ctx.provider.list !== "function") return names
    const res = await ctx.provider.list()
    const arr = Array.isArray(res) ? res : res && Array.isArray(res.data) ? res.data : null
    if (!arr) return names
    for (const p of arr) {
      const id = p && (p.id ?? p.providerID ?? (p.provider && p.provider.id))
      const name = p && (p.name ?? p.title ?? id)
      if (typeof id === "string") {
        names.set(id, typeof name === "string" && name.trim() !== "" ? name : id)
      }
    }
  } catch (err) {
    console.error("[profile] provider.list failed:", err)
  }
  return names
}

async function listProviders(ctx) {
  const models = await loadModelArray(ctx)
  const providerNames = await loadProviderNames(ctx)
  const groups = new Map()
  for (const m of models) {
    const providerID = m && m.providerID
    const modelID = m && (m.modelID ?? m.id)
    if (typeof providerID !== "string" || typeof modelID !== "string") continue
    if (!groups.has(providerID)) groups.set(providerID, [])
    let variants = null
    if (Array.isArray(m.variants)) {
      variants = m.variants
        .map((v) => (typeof v === "string" ? v : v && v.id))
        .filter((v) => typeof v === "string")
    }
    const label =
      typeof m.name === "string" && m.name.trim() !== ""
        ? m.name
        : typeof m.title === "string" && m.title.trim() !== ""
          ? m.title
          : modelID
    const item = { id: modelID, label, variants }
    if (m.capabilities && Array.isArray(m.capabilities.input)) {
      const modalities = m.capabilities.input.filter((v) => typeof v === "string")
      if (modalities.length) item.modalities = modalities
    }
    if (m.limit && typeof m.limit.context === "number" && Number.isFinite(m.limit.context)) {
      item.contextWindow = m.limit.context
    }
    groups.get(providerID).push(item)
  }
  const providers = [...groups.entries()].map(([id, list]) => ({
    id,
    name: providerNames.get(id) || id,
    models: list.sort((a, b) => a.label.localeCompare(b.label) || a.id.localeCompare(b.id)),
  }))
  providers.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
  return { providers }
}

async function buildProfiles(ctx, catalog, names, reader = diskReader) {
  const profiles = []
  const validProfiles = []
  for (const name of names) {
    let data = null
    let readError = null
    try {
      data = await readProfileFile(name)
    } catch (err) {
      readError = err
    }
    const metaLabel = data && typeof data.label === "string" && data.label.trim() !== "" ? data.label : undefined
    const description =
      data && typeof data.description === "string" && data.description.trim() !== "" ? data.description : undefined
    const order = data && typeof data.order === "number" && Number.isFinite(data.order) ? data.order : undefined
    const entry = { name, label: metaLabel || profileLabel(name) }
    if (description !== undefined) entry.description = description
    if (order !== undefined) entry.order = order
    if (readError) {
      entry.valid = false
      entry.error = "invalid_profile: " + readError.message
      profiles.push(entry)
      continue
    }
    try {
      const result = await validateProfileData(data, catalog)
      if (result.ok) {
        entry.valid = true
        profiles.push(entry)
        validProfiles.push({ name, profile: data })
      } else {
        entry.valid = false
        entry.error = result.code + ": " + result.message
        profiles.push(entry)
      }
    } catch (err) {
      entry.valid = false
      entry.error = "invalid_profile: " + err.message
      profiles.push(entry)
    }
  }
  profiles.sort((a, b) => {
    const ao = a.order !== undefined ? a.order : Number.POSITIVE_INFINITY
    const bo = b.order !== undefined ? b.order : Number.POSITIVE_INFINITY
    if (ao !== bo) return ao - bo
    return a.label.localeCompare(b.label) || a.name.localeCompare(b.name)
  })
  const current = await computeCurrent(validProfiles, reader)
  return { profiles, validProfiles, current }
}

async function collectProfileData(ctx, catalog, reader = diskReader) {
  let names
  try {
    names = await discoverProfileNames()
  } catch {
    return { profiles: [], validProfiles: [], current: null }
  }
  return await buildProfiles(ctx, catalog, names, reader)
}

async function collectProfiles(ctx, catalog, reader = diskReader) {
  const data = await collectProfileData(ctx, catalog, reader)
  return { profiles: data.profiles, current: data.current }
}

async function listProfiles(ctx) {
  let names
  try {
    names = await discoverProfileNames()
  } catch {
    return { profiles: [], current: null }
  }
  const catalog = await loadCatalog(ctx)
  const data = await buildProfiles(ctx, catalog, names)
  return { profiles: data.profiles, current: data.current }
}

function asAgentArray(res) {
  if (Array.isArray(res)) return res
  if (res && Array.isArray(res.data)) return res.data
  return null
}

function agentsMatchExpected(res, expected) {
  const list = asAgentArray(res)
  if (!list) return false
  const agents = expected instanceof Map ? expected : expected.agents
  for (const [agent, exp] of agents) {
    const info = list.find(
      (x) =>
        x &&
        (x.id === agent ||
          x.name === agent ||
          (typeof x.id === "string" && x.id.toLowerCase() === agent)),
    )
    if (!info || !info.model) return false
    const modelID = info.model.modelID ?? info.model.id
    if (info.model.providerID !== exp.providerID || modelID !== exp.modelID) return false
    if ((info.model.variant ?? undefined) !== (exp.variant ?? undefined)) return false
  }
  return true
}

function expectedFromProfile(profile) {
  const topRef = splitModel(profile.model)
  const expected = {
    agents: new Map(),
    defaultModel: topRef ? { providerID: topRef.providerID, modelID: topRef.modelID } : null,
  }
  for (const [agent, entry] of Object.entries(profile.agent)) {
    const ref = splitModel(entry.model)
    expected.agents.set(agent, {
      providerID: ref.providerID,
      modelID: ref.modelID,
      variant: entry.reasoningEffort ?? undefined,
    })
  }
  return expected
}

async function defaultModelMatches(ctx, expected) {
  if (!expected.defaultModel) return true
  try {
    const res = await ctx.model.default()
    const info = res && res.data ? res.data : res
    const modelID = info && (info.modelID ?? info.id)
    return (
      Boolean(info) &&
      info.providerID === expected.defaultModel.providerID &&
      modelID === expected.defaultModel.modelID
    )
  } catch {
    return false
  }
}

async function expectedApplied(ctx, expected) {
  const res = await ctx.agent.list()
  if (!agentsMatchExpected(res, expected)) return false
  return await defaultModelMatches(ctx, expected)
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

let operationQueue = Promise.resolve()

function serialize(operation) {
  const result = operationQueue.then(operation, operation)
  operationQueue = result.then(
    () => undefined,
    () => undefined,
  )
  return result
}

// Reload mechanism: the OpenCode config watcher applies file changes itself
// (verified: location agents update after writing agents/*.md / opencode.jsonc).
// We poll ctx.agent.list() for the expected models; ctx.agent.reload() /
// ctx.model.reload() are only a fallback if the watcher has not applied in time.
async function waitForExpectedAgents(ctx, expected, timeoutMs) {
  const deadline = Date.now() + timeoutMs
  let lastError
  while (Date.now() < deadline) {
    try {
      if (await expectedApplied(ctx, expected)) return
    } catch (err) {
      lastError = err
    }
    await sleep(150)
  }
  try {
    await ctx.agent.reload()
  } catch (err) {
    lastError = err
  }
  try {
    if (await expectedApplied(ctx, expected)) return
  } catch (err) {
    lastError = err
  }
  try {
    await ctx.model.reload()
  } catch (err) {
    lastError = err
  }
  try {
    if (await expectedApplied(ctx, expected)) return
  } catch (err) {
    lastError = err
  }
  throw new Error("reload did not apply" + (lastError ? ": " + lastError.message : ""))
}

async function applyFilesAtomic(files) {
  const staged = []
  try {
    for (const f of files) {
      const dir = path.dirname(f.target)
      await fs.mkdir(dir, { recursive: true })
      const tmp = path.join(
        dir,
        "." + path.basename(f.target) + ".tmp-" + process.pid + "-" + Date.now() + "-" + Math.random().toString(36).slice(2),
      )
      await fs.writeFile(tmp, f.text, "utf8")
      staged.push({ tmp, target: f.target, renamed: false })
    }
    for (const s of staged) {
      await fs.rename(s.tmp, s.target)
      s.renamed = true
    }
  } catch (err) {
    for (const s of staged) {
      if (!s.renamed) await fs.rm(s.tmp, { force: true }).catch(() => {})
    }
    throw err
  }
}

function newBackupId(date = new Date()) {
  const stamp = date.toISOString().replace(/[-:.]/g, "")
  return stamp + "-" + Math.random().toString(16).slice(2, 6)
}

function backupDir(id) {
  return path.join(BACKUP_HISTORY_DIR, id)
}

async function listBackupIds() {
  let entries
  try {
    entries = await fs.readdir(BACKUP_HISTORY_DIR, { withFileTypes: true })
  } catch {
    return []
  }
  return entries
    .filter((e) => e.isDirectory() && BACKUP_ID_RE.test(e.name))
    .map((e) => e.name)
    .sort()
    .reverse()
}

async function migrateLegacyBackup() {
  if ((await listBackupIds()).length > 0) return
  if (!(await fileExists(BACKUP_LEGACY_DIR))) return
  let rels
  try {
    rels = await listFilesRecursive(BACKUP_LEGACY_DIR)
  } catch {
    return
  }
  if (rels.length === 0) return
  let createdAt = new Date().toISOString()
  try {
    createdAt = (await fs.stat(BACKUP_LEGACY_DIR)).mtime.toISOString()
  } catch {}
  const id = newBackupId(new Date(createdAt))
  const tmp = path.join(BACKUP_HISTORY_DIR, ".tmp-" + id)
  try {
    await fs.mkdir(tmp, { recursive: true })
    for (const rel of rels) {
      const dst = path.join(tmp, rel)
      await fs.mkdir(path.dirname(dst), { recursive: true })
      await fs.copyFile(path.join(BACKUP_LEGACY_DIR, rel), dst)
    }
    await fs.writeFile(path.join(tmp, BACKUP_META), JSON.stringify({ id, createdAt }, null, 2) + "\n", "utf8")
    await fs.rename(tmp, backupDir(id))
    await fs.rm(BACKUP_LEGACY_DIR, { recursive: true, force: true }).catch(() => {})
  } catch (err) {
    await fs.rm(tmp, { recursive: true, force: true }).catch(() => {})
    console.error("[profile] legacy backup migration failed:", err)
  }
}

async function migrateLegacyOnce() {
  if (legacyMigrated) return
  await migrateLegacyBackup()
  legacyMigrated = true
}

function mutate(operation) {
  return serialize(async () => {
    await migrateLegacyOnce()
    return await operation()
  })
}

async function pruneBackups() {
  const ids = await listBackupIds()
  for (const id of ids.slice(BACKUP_LIMIT)) {
    await fs.rm(backupDir(id), { recursive: true, force: true }).catch(() => {})
  }
}

async function writeBackupSnapshot(plans, profile) {
  await fs.mkdir(BACKUP_HISTORY_DIR, { recursive: true })
  const id = newBackupId()
  const dir = backupDir(id)
  const tmp = path.join(BACKUP_HISTORY_DIR, ".tmp-" + id)
  const meta = { id, createdAt: new Date().toISOString() }
  if (profile) meta.profile = profile
  try {
    await fs.mkdir(tmp, { recursive: true })
    for (const plan of plans) {
      const dest = path.join(tmp, plan.rel)
      await fs.mkdir(path.dirname(dest), { recursive: true })
      await fs.writeFile(dest, plan.oldText, "utf8")
    }
    await fs.writeFile(path.join(tmp, BACKUP_META), JSON.stringify(meta, null, 2) + "\n", "utf8")
    await fs.rename(tmp, dir)
  } catch (err) {
    await fs.rm(tmp, { recursive: true, force: true }).catch(() => {})
    throw err
  }
  await pruneBackups()
  return { id, dir }
}

async function restoreFromBackup(dir, rels) {
  for (const rel of rels) {
    const src = path.join(dir, rel)
    const dst = path.join(CONFIG_DIR, rel)
    let content
    try {
      content = await fs.readFile(src)
    } catch {
      continue
    }
    await fs.mkdir(path.dirname(dst), { recursive: true })
    await fs.writeFile(dst, content)
  }
}

async function readBackupMeta(id) {
  let createdAt = ""
  let profile
  try {
    const meta = JSON.parse(await fs.readFile(path.join(backupDir(id), BACKUP_META), "utf8"))
    if (typeof meta.createdAt === "string") createdAt = meta.createdAt
    if (typeof meta.profile === "string" && meta.profile) profile = meta.profile
  } catch {}
  if (!createdAt) {
    try {
      createdAt = (await fs.stat(backupDir(id))).mtime.toISOString()
    } catch {}
  }
  const item = { id, createdAt }
  if (profile) item.profile = profile
  return item
}

async function listBackups() {
  const ids = (await listBackupIds()).slice(0, BACKUP_LIMIT)
  const backups = []
  for (const id of ids) backups.push(await readBackupMeta(id))
  return { backups }
}

async function buildSelectPlan(name, ctx, context) {
  const detail = (value) => ({ detail: value })
  if (typeof name !== "string" || !NAME_RE.test(name)) {
    return { error: context.error("unknown_profile", "Unknown profile: " + String(name), detail(String(name))) }
  }
  let names
  try {
    names = await discoverProfileNames()
  } catch (err) {
    return { error: context.error("unknown_profile", "Unknown profile: " + name, detail(err.message)) }
  }
  if (!names.includes(name)) {
    return { error: context.error("unknown_profile", "Unknown profile: " + name, detail(name)) }
  }
  let data
  try {
    data = await readProfileFile(name)
  } catch (err) {
    return { error: context.error("invalid_profile", "Invalid profile " + name + ": " + err.message, detail(err.message)) }
  }
  const catalog = await loadCatalog(ctx)
  const validation = await validateProfileData(data, catalog)
  if (!validation.ok) {
    return { error: context.error(validation.code, validation.message, detail(validation.message)) }
  }
  const profile = validation.profile

  let configText
  try {
    configText = await fs.readFile(CONFIG_FILE, "utf8")
  } catch (err) {
    return { error: context.error("write_failed", "Cannot read opencode.jsonc: " + err.message, detail(err.message)) }
  }
  const needCompaction = Boolean(profile.agent.compaction)
  const targetPaths = needCompaction ? [PATH_TOP, PATH_COMP] : [PATH_TOP]
  let found
  try {
    found = locateStringTargets(configText, targetPaths)
  } catch (err) {
    return { error: context.error("conflict", "Cannot parse opencode.jsonc: " + err.message, detail(err.message)) }
  }
  const topMatches = found.get(pathKey(PATH_TOP)) || []
  if (topMatches.length !== 1) {
    return {
      error: context.error(
        "conflict",
        "Expected exactly one top-level model in opencode.jsonc, found " + topMatches.length,
        detail("top-level model count=" + topMatches.length),
      ),
    }
  }
  const replacements = [
    { innerStart: topMatches[0].innerStart, innerEnd: topMatches[0].innerEnd, value: profile.model },
  ]
  if (needCompaction) {
    const compMatches = found.get(pathKey(PATH_COMP)) || []
    if (compMatches.length !== 1) {
      return {
        error: context.error(
          "conflict",
          "Expected exactly one agents.compaction.model in opencode.jsonc, found " + compMatches.length,
          detail("agents.compaction.model count=" + compMatches.length),
        ),
      }
    }
    replacements.push({
      innerStart: compMatches[0].innerStart,
      innerEnd: compMatches[0].innerEnd,
      value: profile.agent.compaction.model,
    })
  }
  const newConfigText = replaceStringSpans(configText, replacements)
  const plans = [{ rel: "opencode.jsonc", target: CONFIG_FILE, oldText: configText, newText: newConfigText }]

  for (const [agent, entry] of Object.entries(profile.agent)) {
    if (agent === "compaction") continue
    const rel = "agents/" + agent + ".md"
    const target = path.join(AGENTS_DIR, agent + ".md")
    let oldText
    try {
      oldText = await fs.readFile(target, "utf8")
    } catch (err) {
      return { error: context.error("conflict", "Cannot read " + rel + ": " + err.message, detail(err.message)) }
    }
    const expectedValue = entry.reasoningEffort ? entry.model + "#" + entry.reasoningEffort : entry.model
    const replaced = replaceFrontmatterModel(oldText, expectedValue)
    if (replaced.error) {
      return { error: context.error("conflict", rel + ": " + replaced.error, detail(replaced.error)) }
    }
    plans.push({ rel, target, oldText, newText: replaced.text })
  }
  return {
    ok: true,
    profileName: name,
    profile,
    catalog,
    plans,
    expected: expectedFromProfile(profile),
  }
}

async function runPlans(plans, expected, ctx, catalog) {
  const changedPlans = plans.filter((p) => p.oldText !== p.newText)
  if (changedPlans.length === 0) return { ok: true, changedPlans }
  const writeFiles = io && typeof io.applyFilesAtomic === "function" ? io.applyFilesAtomic : applyFilesAtomic
  let snapshot
  try {
    const before = (await collectProfiles(ctx, catalog).catch(() => ({ current: null }))).current
    snapshot = await writeBackupSnapshot(plans, before || undefined)
  } catch (err) {
    return { ok: false, stage: "backup", error: err }
  }
  try {
    await writeFiles(changedPlans.map((p) => ({ target: p.target, text: p.newText })))
  } catch (err) {
    await restoreFromBackup(snapshot.dir, plans.map((p) => p.rel)).catch(() => {})
    await fs.rm(snapshot.dir, { recursive: true, force: true }).catch(() => {})
    return { ok: false, stage: "apply", error: err }
  }
  try {
    await waitForExpectedAgents(ctx, expected, 3000)
  } catch (err) {
    await restoreFromBackup(snapshot.dir, plans.map((p) => p.rel)).catch(() => {})
    await fs.rm(snapshot.dir, { recursive: true, force: true }).catch(() => {})
    return { ok: false, stage: "reload", error: err }
  }
  return { ok: true, changedPlans }
}

async function selectProfile(name, ctx, context) {
  const detail = (value) => ({ detail: value })
  const plan = await buildSelectPlan(name, ctx, context)
  if (!plan.ok) return plan.error
  const run = await runPlans(plan.plans, plan.expected, ctx, plan.catalog)
  if (!run.ok) {
    if (run.stage === "backup") {
      return context.error("write_failed", "Cannot write backup: " + run.error.message, detail(run.error.message))
    }
    if (run.stage === "apply") {
      return context.error("write_failed", "Failed to write files: " + run.error.message, detail(run.error.message))
    }
    return context.error("write_failed", "Config reload failed: " + run.error.message, detail(run.error.message))
  }
  return { ok: true, profile: plan.profileName, changed: run.changedPlans.map((p) => p.rel) }
}

async function listFilesRecursive(dir, base = dir) {
  const entries = await fs.readdir(dir, { withFileTypes: true })
  const out = []
  for (const entry of entries) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) out.push(...(await listFilesRecursive(full, base)))
    else if (entry.isFile()) out.push(path.relative(base, full).split(path.sep).join("/"))
  }
  return out.sort()
}

function expectedFromRestoredFiles(files) {
  const expected = { agents: new Map(), defaultModel: null }
  for (const f of files) {
    const md = /^agents\/(.+)\.md$/.exec(f.rel)
    if (md) {
      const parsed = parseFrontmatterModel(f.text)
      if (!parsed.error) {
        const hash = parsed.value.indexOf("#")
        const model = hash >= 0 ? parsed.value.slice(0, hash) : parsed.value
        const variant = hash >= 0 ? parsed.value.slice(hash + 1) : undefined
        const ref = splitModel(model)
        if (ref) {
          expected.agents.set(md[1], {
            providerID: ref.providerID,
            modelID: ref.modelID,
            variant: variant || undefined,
          })
        }
      }
    }
    if (f.rel === "opencode.jsonc") {
      try {
        const found = locateStringTargets(f.text, [PATH_TOP, PATH_COMP])
        const top = found.get(pathKey(PATH_TOP)) || []
        if (top.length === 1) {
          const ref = splitModel(top[0].value)
          if (ref) expected.defaultModel = { providerID: ref.providerID, modelID: ref.modelID }
        }
        const comp = found.get(pathKey(PATH_COMP)) || []
        if (comp.length === 1) {
          const ref = splitModel(comp[0].value)
          if (ref) {
            expected.agents.set("compaction", {
              providerID: ref.providerID,
              modelID: ref.modelID,
              variant: undefined,
            })
          }
        }
      } catch {}
    }
  }
  return expected
}

async function revertProfile(ctx, input, context) {
  const detail = (value) => ({ detail: value })
  const requested = input && typeof input.id === "string" ? input.id : undefined
  let id
  if (requested !== undefined) {
    if (!BACKUP_ID_RE.test(requested) || !(await fileExists(backupDir(requested)))) {
      return context.error("no_backup", "Backup not found: " + requested, detail(requested))
    }
    id = requested
  } else {
    const ids = await listBackupIds()
    if (ids.length === 0) return context.error("no_backup", "No profile backup found", detail("no backups"))
    id = ids[0]
  }
  const dir = backupDir(id)
  let rels
  try {
    rels = await listFilesRecursive(dir)
  } catch (err) {
    return context.error("no_backup", "No profile backup found", detail(err.message))
  }
  rels = rels.filter((rel) => rel !== BACKUP_META && (rel === "opencode.jsonc" || rel.startsWith("agents/")))
  if (rels.length === 0) return context.error("no_backup", "No profile backup files found", detail("empty backup"))

  const files = []
  for (const rel of rels) {
    const src = path.join(dir, rel)
    const dst = path.resolve(CONFIG_DIR, rel)
    if (!dst.startsWith(CONFIG_DIR + path.sep)) continue
    let text
    try {
      text = await fs.readFile(src, "utf8")
    } catch {
      continue
    }
    files.push({ rel, target: dst, text })
  }
  if (files.length === 0) return context.error("no_backup", "No profile backup files found", detail("empty backup"))

  const currentPlans = []
  for (const f of files) {
    let currentText
    try {
      currentText = await fs.readFile(f.target, "utf8")
    } catch (err) {
      return context.error("write_failed", "Cannot read current files: " + err.message, detail(err.message))
    }
    currentPlans.push({ rel: f.rel, target: f.target, oldText: currentText })
  }
  let snapshot
  try {
    snapshot = await writeBackupSnapshot(currentPlans)
  } catch (err) {
    console.error("[profile] revert backup failed:", err)
    return context.error("write_failed", "Cannot write backup: " + err.message, detail(err.message))
  }
  const writeFiles = io && typeof io.applyFilesAtomic === "function" ? io.applyFilesAtomic : applyFilesAtomic
  try {
    await writeFiles(files.map((f) => ({ target: f.target, text: f.text })))
  } catch (err) {
    await restoreFromBackup(snapshot.dir, files.map((f) => f.rel)).catch(() => {})
    await fs.rm(snapshot.dir, { recursive: true, force: true }).catch(() => {})
    console.error("[profile] revert write failed:", err)
    return context.error("write_failed", "Failed to restore files: " + err.message, detail(err.message))
  }

  try {
    await waitForExpectedAgents(ctx, expectedFromRestoredFiles(files), 3000)
  } catch (err) {
    console.error("[profile] revert reload failed:", err)
  }

  return { ok: true, restored: files.map((f) => f.rel), generation: id }
}

function expectedFromApply(topModel, targets) {
  const expected = { agents: new Map(), defaultModel: null }
  if (topModel) {
    const ref = splitModel(topModel)
    if (ref) expected.defaultModel = { providerID: ref.providerID, modelID: ref.modelID }
  }
  for (const t of targets) {
    const ref = splitModel(t.model)
    if (!ref) continue
    expected.agents.set(t.name, {
      providerID: ref.providerID,
      modelID: ref.modelID,
      variant: t.name === "compaction" ? undefined : t.variant || undefined,
    })
  }
  return expected
}

async function buildApplyPlan(input, ctx, context) {
  const detail = (value) => ({ detail: value })
  const fail = (code, message) => ({ error: context.error(code, message, detail(message)) })
  if (!input || typeof input !== "object" || Array.isArray(input)) return fail("invalid_profile", "Input must be an object")

  const hasModel = input.model !== undefined
  let topModel = null
  if (hasModel) {
    if (typeof input.model !== "string" || !splitModel(input.model)) {
      return fail("invalid_profile", "model must be a provider/model string")
    }
    topModel = input.model
  }

  const rawAgents = input.agent === undefined ? {} : input.agent
  if (!rawAgents || typeof rawAgents !== "object" || Array.isArray(rawAgents)) {
    return fail("invalid_profile", "agent must be an object")
  }
  const targets = []
  for (const [agent, raw] of Object.entries(rawAgents)) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      return fail("invalid_profile", "agent " + agent + " must be an object")
    }
    if (typeof raw.model !== "string" || !splitModel(raw.model)) {
      return fail("invalid_profile", "agent " + agent + ": model must be a provider/model string")
    }
    let variant = null
    if (raw.reasoningEffort !== undefined && raw.reasoningEffort !== null) {
      if (typeof raw.reasoningEffort !== "string" || raw.reasoningEffort.trim() === "") {
        return fail("invalid_profile", "agent " + agent + ": reasoningEffort must be a non-empty string or null")
      }
      variant = raw.reasoningEffort
    }
    targets.push({ name: agent, model: raw.model, variant })
  }
  for (const t of targets) {
    if (t.name === "compaction") continue
    if (!NAME_RE.test(t.name)) return fail("unknown_agent", "Unknown agent: " + t.name)
    if (!(await fileExists(path.join(AGENTS_DIR, t.name + ".md")))) {
      return fail("unknown_agent", "Unknown agent: " + t.name)
    }
  }
  const catalog = await loadCatalog(ctx)
  const models = new Set()
  if (topModel) models.add(topModel)
  for (const t of targets) models.add(t.model)
  for (const model of models) {
    if (!catalog.has(model)) return fail("unknown_model", "Unknown model: " + model)
  }

  const compTarget = targets.find((t) => t.name === "compaction")
  const needConfig = hasModel || Boolean(compTarget)
  const plans = []
  if (needConfig) {
    let configText
    try {
      configText = await fs.readFile(CONFIG_FILE, "utf8")
    } catch (err) {
      return fail("write_failed", "Cannot read opencode.jsonc: " + err.message)
    }
    const targetPaths = []
    if (hasModel) targetPaths.push(PATH_TOP)
    if (compTarget) targetPaths.push(PATH_COMP)
    let found
    try {
      found = locateStringTargets(configText, targetPaths)
    } catch (err) {
      return fail("conflict", "Cannot parse opencode.jsonc: " + err.message)
    }
    const replacements = []
    if (hasModel) {
      const topMatches = found.get(pathKey(PATH_TOP)) || []
      if (topMatches.length !== 1) {
        return fail("conflict", "Expected exactly one top-level model in opencode.jsonc, found " + topMatches.length)
      }
      replacements.push({ innerStart: topMatches[0].innerStart, innerEnd: topMatches[0].innerEnd, value: topModel })
    }
    if (compTarget) {
      const compMatches = found.get(pathKey(PATH_COMP)) || []
      if (compMatches.length !== 1) {
        return fail("conflict", "Expected exactly one agents.compaction.model in opencode.jsonc, found " + compMatches.length)
      }
      replacements.push({
        innerStart: compMatches[0].innerStart,
        innerEnd: compMatches[0].innerEnd,
        value: compTarget.model,
      })
    }
    const newConfigText = replaceStringSpans(configText, replacements)
    plans.push({ rel: "opencode.jsonc", target: CONFIG_FILE, oldText: configText, newText: newConfigText })
  }

  for (const t of targets) {
    if (t.name === "compaction") continue
    const rel = "agents/" + t.name + ".md"
    const target = path.join(AGENTS_DIR, t.name + ".md")
    let oldText
    try {
      oldText = await fs.readFile(target, "utf8")
    } catch (err) {
      return fail("conflict", "Cannot read " + rel + ": " + err.message)
    }
    const expectedValue = t.variant ? t.model + "#" + t.variant : t.model
    const replaced = replaceFrontmatterModel(oldText, expectedValue)
    if (replaced.error) return fail("conflict", rel + ": " + replaced.error)
    plans.push({ rel, target, oldText, newText: replaced.text })
  }
  return {
    ok: true,
    plans,
    catalog,
    expected: expectedFromApply(hasModel ? topModel : null, targets),
  }
}

async function applyConfig(ctx, input, context) {
  const detail = (value) => ({ detail: value })
  const fail = (code, message) => context.error(code, message, detail(message))
  const plan = await buildApplyPlan(input, ctx, context)
  if (!plan.ok) return plan.error
  const run = await runPlans(plan.plans, plan.expected, ctx, plan.catalog)
  if (!run.ok) {
    if (run.stage === "backup") return fail("write_failed", "Cannot write backup: " + run.error.message)
    if (run.stage === "apply") return fail("write_failed", "Failed to write files: " + run.error.message)
    return fail("write_failed", "Config reload failed: " + run.error.message)
  }
  const data = await collectProfiles(ctx, plan.catalog)
  return { ok: true, changed: run.changedPlans.map((p) => p.rel), current: data.current }
}

async function buildPreviewPlan(input, ctx, context) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { error: context.error("invalid_profile", "Input must be an object", { detail: "Input must be an object" }) }
  }
  if (input.name !== undefined) return buildSelectPlan(input.name, ctx, context)
  return buildApplyPlan(input, ctx, context)
}

async function previewProfile(ctx, input, context) {
  const plan = await buildPreviewPlan(input, ctx, context)
  if (!plan.ok) return plan.error
  const changedPlans = plan.plans.filter((p) => p.oldText !== p.newText)
  const overlay = new Map(plan.plans.map((p) => [p.rel, p.newText]))
  const reader = async (rel) => (overlay.has(rel) ? overlay.get(rel) : diskReader(rel))
  const data = await collectProfileData(ctx, plan.catalog, reader)
  const files = changedPlans.map((p) => ({
    rel: p.rel,
    changes: [{ old: p.oldText, new: p.newText }],
  }))
  return {
    ok: true,
    noop: changedPlans.length === 0,
    files,
    currentAfter: data.current,
  }
}

async function saveProfile(ctx, input, context) {
  const detail = (value) => ({ detail: value })
  const name = input ? input.name : undefined
  const overwrite = Boolean(input && input.overwrite === true)
  if (typeof name !== "string" || !NAME_RE.test(name)) {
    return context.error("invalid_profile", "Invalid profile name: " + String(name), detail(String(name)))
  }
  const file = path.join(PROFILES_DIR, name + ".json")
  if (!overwrite && (await fileExists(file))) {
    return context.error("profile_exists", "Profile already exists: " + name, detail(name))
  }
  const listed = await listAgents()
  if (!listed.defaultModel) {
    return context.error("invalid_profile", "Cannot determine default model from opencode.jsonc", detail("default model missing"))
  }
  const agent = {}
  for (const a of listed.agents) {
    if (!a.model) {
      return context.error("invalid_profile", "Agent " + a.name + " has no model", detail(a.name))
    }
    const model = a.model.providerID + "/" + a.model.modelID
    if (a.name === "compaction" || a.source === "config") {
      agent[a.name] = { model }
    } else {
      const item = { model }
      if (a.model.variant) item.reasoningEffort = a.model.variant
      agent[a.name] = item
    }
  }
  const snapshot = {
    model: listed.defaultModel.providerID + "/" + listed.defaultModel.modelID,
    agent,
  }
  if (overwrite) {
    try {
      const existing = JSON.parse(await fs.readFile(file, "utf8"))
      if (existing && typeof existing === "object" && !Array.isArray(existing)) {
        if (typeof existing.label === "string") snapshot.label = existing.label
        if (typeof existing.description === "string") snapshot.description = existing.description
        if (typeof existing.order === "number" && Number.isFinite(existing.order)) snapshot.order = existing.order
      }
    } catch {}
  }
  const catalog = await loadCatalog(ctx)
  const validation = await validateProfileData(snapshot, catalog)
  if (!validation.ok) {
    return context.error(validation.code, validation.message, detail(validation.message))
  }
  try {
    await applyFilesAtomic([{ target: file, text: JSON.stringify(snapshot, null, 2) + "\n" }])
  } catch (err) {
    return context.error("write_failed", "Failed to write profile: " + err.message, detail(err.message))
  }
  return { ok: true, name }
}

async function deleteProfile(ctx, input, context) {
  const detail = (value) => ({ detail: value })
  const name = input ? input.name : undefined
  if (typeof name !== "string" || !NAME_RE.test(name)) {
    return context.error("unknown_profile", "Unknown profile: " + String(name), detail(String(name)))
  }
  const file = path.join(PROFILES_DIR, name + ".json")
  if (!(await fileExists(file))) {
    return context.error("unknown_profile", "Unknown profile: " + name, detail(name))
  }
  try {
    await fs.rm(file)
  } catch (err) {
    return context.error("write_failed", "Failed to delete profile: " + err.message, detail(err.message))
  }
  return { ok: true, name }
}

async function duplicateProfile(ctx, input, context) {
  const detail = (value) => ({ detail: value })
  const name = input ? input.name : undefined
  if (typeof name !== "string" || !NAME_RE.test(name)) {
    return context.error("unknown_profile", "Unknown profile: " + String(name), detail(String(name)))
  }
  const source = path.join(PROFILES_DIR, name + ".json")
  if (!(await fileExists(source))) {
    return context.error("unknown_profile", "Unknown profile: " + name, detail(name))
  }
  let newName
  if (input && input.newName !== undefined) {
    newName = input.newName
    if (typeof newName !== "string" || !NAME_RE.test(newName)) {
      return context.error("invalid_profile", "Invalid profile name: " + String(newName), detail(String(newName)))
    }
    if (await fileExists(path.join(PROFILES_DIR, newName + ".json"))) {
      return context.error("profile_exists", "Profile already exists: " + newName, detail(newName))
    }
  } else {
    const base = name + "-copy"
    newName = base
    let counter = 2
    while (await fileExists(path.join(PROFILES_DIR, newName + ".json"))) {
      newName = base + "-" + counter
      counter++
    }
  }
  try {
    const text = await fs.readFile(source, "utf8")
    await applyFilesAtomic([{ target: path.join(PROFILES_DIR, newName + ".json"), text }])
  } catch (err) {
    return context.error("write_failed", "Failed to duplicate profile: " + err.message, detail(err.message))
  }
  return { ok: true, name: newName }
}

async function renameProfile(ctx, input, context) {
  const detail = (value) => ({ detail: value })
  const name = input ? input.name : undefined
  const newName = input ? input.newName : undefined
  if (typeof name !== "string" || !NAME_RE.test(name)) {
    return context.error("unknown_profile", "Unknown profile: " + String(name), detail(String(name)))
  }
  if (typeof newName !== "string" || !NAME_RE.test(newName)) {
    return context.error("invalid_profile", "Invalid profile name: " + String(newName), detail(String(newName)))
  }
  const source = path.join(PROFILES_DIR, name + ".json")
  if (!(await fileExists(source))) {
    return context.error("unknown_profile", "Unknown profile: " + name, detail(name))
  }
  const target = path.join(PROFILES_DIR, newName + ".json")
  if (await fileExists(target)) {
    return context.error("profile_exists", "Profile already exists: " + newName, detail(newName))
  }
  try {
    await fs.rename(source, target)
  } catch (err) {
    return context.error("write_failed", "Failed to rename profile: " + err.message, detail(err.message))
  }
  return { ok: true, name: newName }
}

async function exportProfile(ctx, input, context) {
  const detail = (value) => ({ detail: value })
  const name = input ? input.name : undefined
  if (typeof name !== "string" || !NAME_RE.test(name)) {
    return context.error("unknown_profile", "Unknown profile: " + String(name), detail(String(name)))
  }
  const file = path.join(PROFILES_DIR, name + ".json")
  if (!(await fileExists(file))) {
    return context.error("unknown_profile", "Unknown profile: " + name, detail(name))
  }
  try {
    const content = await fs.readFile(file, "utf8")
    return { ok: true, name, content }
  } catch (err) {
    return context.error("write_failed", "Failed to read profile: " + err.message, detail(err.message))
  }
}

async function importProfile(ctx, input, context) {
  const detail = (value) => ({ detail: value })
  const name = input ? input.name : undefined
  if (typeof name !== "string" || !NAME_RE.test(name)) {
    return context.error("invalid_profile", "Invalid profile name: " + String(name), detail(String(name)))
  }
  const file = path.join(PROFILES_DIR, name + ".json")
  if (await fileExists(file)) {
    return context.error("profile_exists", "Profile already exists: " + name, detail(name))
  }
  const content = input ? input.content : undefined
  if (typeof content !== "string") {
    return context.error("invalid_profile", "Profile content must be a JSON string", detail("content"))
  }
  let data
  try {
    data = JSON.parse(content)
  } catch (err) {
    return context.error("invalid_profile", "Invalid profile JSON: " + err.message, detail(err.message))
  }
  const catalog = await loadCatalog(ctx)
  const validation = await validateProfileData(data, catalog)
  if (!validation.ok) {
    return context.error(validation.code, validation.message, detail(validation.message))
  }
  try {
    await applyFilesAtomic([{ target: file, text: JSON.stringify(data, null, 2) + "\n" }])
  } catch (err) {
    return context.error("write_failed", "Failed to write profile: " + err.message, detail(err.message))
  }
  return { ok: true, name }
}

const UI_INDICATORS = ["panel", "composerPill", "windowBottom", "panelEnd", "tuiSidebar", "none"]
const UI_DEFAULT_INDICATOR = "panel"
const UI_STORAGE_KEY = "ui.indicator"
const UI_FAVORITES_STORAGE_KEY = "ui.favorites"
const UI_LEGACY_STORAGE_KEY = "ui.indicators"
const UI_FILE = path.join(CONFIG_DIR, "profile-ui.json")

function isUiIndicator(value) {
  return typeof value === "string" && UI_INDICATORS.includes(value)
}

function extractUiIndicator(value) {
  if (isUiIndicator(value)) return value
  if (value && typeof value === "object" && isUiIndicator(value.indicator)) return value.indicator
  return null
}

function extractUiFavorites(value) {
  if (Array.isArray(value)) return validateFavorites(value)
  if (value && typeof value === "object" && Array.isArray(value.favorites)) return validateFavorites(value.favorites)
  return null
}

function migrateLegacyIndicators(value) {
  const source =
    value && typeof value === "object" && value.indicators && typeof value.indicators === "object"
      ? value.indicators
      : value
  if (!source || typeof source !== "object" || Array.isArray(source)) return null
  if (source.panel === true) return "panel"
  for (const key of ["composerPill", "windowBottom", "panelEnd", "tuiSidebar"]) {
    if (source[key] === true) return key
  }
  return "none"
}

async function persistLegacyMigration(ctx, indicator) {
  if (!ctx.storage || typeof ctx.storage.set !== "function") return
  try {
    await ctx.storage.set(UI_STORAGE_KEY, { indicator })
    if (typeof ctx.storage.remove === "function") {
      await ctx.storage.remove(UI_LEGACY_STORAGE_KEY)
    }
  } catch (err) {
    console.error("[profile] ui storage migration failed:", err)
  }
}

async function readUiFile() {
  try {
    return JSON.parse(await fs.readFile(UI_FILE, "utf8"))
  } catch {
    return null
  }
}

async function readUiIndicator(ctx) {
  if (ctx.storage && typeof ctx.storage.get === "function") {
    try {
      const saved = await ctx.storage.get(UI_STORAGE_KEY)
      const direct = extractUiIndicator(saved)
      if (direct) return direct
      const legacy = await ctx.storage.get(UI_LEGACY_STORAGE_KEY)
      const migrated = migrateLegacyIndicators(legacy)
      if (migrated) {
        await persistLegacyMigration(ctx, migrated)
        return migrated
      }
    } catch (err) {
      console.error("[profile] ui storage get failed:", err)
    }
  }
  try {
    const parsed = await readUiFile()
    const direct = extractUiIndicator(parsed)
    if (direct) return direct
    const migrated = migrateLegacyIndicators(parsed)
    if (migrated) return migrated
  } catch {}
  return UI_DEFAULT_INDICATOR
}

async function readUiFavorites(ctx) {
  if (ctx.storage && typeof ctx.storage.get === "function") {
    try {
      const saved = await ctx.storage.get(UI_FAVORITES_STORAGE_KEY)
      const direct = extractUiFavorites(saved)
      if (direct) return direct
      const stored = await ctx.storage.get(UI_STORAGE_KEY)
      const legacy = extractUiFavorites(stored)
      if (legacy) return legacy
    } catch (err) {
      console.error("[profile] ui storage get failed:", err)
    }
  }
  try {
    const parsed = await readUiFile()
    const fromFile = extractUiFavorites(parsed)
    if (fromFile) return fromFile
  } catch {}
  return []
}

async function writeUiIndicator(ctx, indicator) {
  if (ctx.storage && typeof ctx.storage.set === "function") {
    try {
      await ctx.storage.set(UI_STORAGE_KEY, { indicator })
      return "storage"
    } catch (err) {
      console.error("[profile] ui storage set failed:", err)
    }
  }
  const parsed = await readUiFile()
  const favorites = extractUiFavorites(parsed) || []
  await applyFilesAtomic([
    { target: UI_FILE, text: JSON.stringify({ indicator, favorites }, null, 2) + "\n" },
  ])
  return "file"
}

async function writeUiFavorites(ctx, favorites) {
  if (ctx.storage && typeof ctx.storage.set === "function") {
    try {
      await ctx.storage.set(UI_FAVORITES_STORAGE_KEY, favorites)
      return "storage"
    } catch (err) {
      console.error("[profile] ui storage set failed:", err)
    }
  }
  const indicator = await readUiIndicator(ctx)
  await applyFilesAtomic([
    { target: UI_FILE, text: JSON.stringify({ indicator, favorites }, null, 2) + "\n" },
  ])
  return "file"
}

async function setUiSettings(ctx, input, context) {
  const detail = (value) => ({ detail: value })
  const hasIndicator = Boolean(input && Object.prototype.hasOwnProperty.call(input, "indicator"))
  const hasFavorites = Boolean(input && Object.prototype.hasOwnProperty.call(input, "favorites"))
  let indicator
  let favorites
  if (hasIndicator) {
    if (!isUiIndicator(input.indicator)) {
      return context.error("invalid_indicator", "Invalid indicator: " + String(input.indicator), detail(String(input.indicator)))
    }
    indicator = input.indicator
  }
  if (hasFavorites) {
    favorites = validateFavorites(input.favorites)
    if (!favorites) return context.error("invalid_favorites", "Invalid favorites list", detail("favorites"))
  }
  try {
    if (hasIndicator) await writeUiIndicator(ctx, indicator)
    if (hasFavorites) await writeUiFavorites(ctx, favorites)
  } catch (err) {
    console.error("[profile] ui save failed:", err)
    return context.error("write_failed", "Failed to save UI settings: " + err.message, detail(err.message))
  }
  return {
    indicator: hasIndicator ? indicator : await readUiIndicator(ctx),
    favorites: hasFavorites ? favorites : await readUiFavorites(ctx),
  }
}

  return {
    listProfiles: (ctx) => listProfiles(ctx),
    listAgents: () => listAgents(),
    listProviders: (ctx) => listProviders(ctx),
    listBackups: () => listBackups(),
    select: (name, ctx, context) => mutate(() => selectProfile(name, ctx, context)),
    apply: (input, ctx, context) => mutate(() => applyConfig(ctx, input || {}, context)),
    preview: (input, ctx, context) => serialize(() => previewProfile(ctx, input || {}, context)),
    revert: (input, ctx, context) => mutate(() => revertProfile(ctx, input || {}, context)),
    save: (input, ctx, context) => mutate(() => saveProfile(ctx, input || {}, context)),
    delete: (input, ctx, context) => mutate(() => deleteProfile(ctx, input || {}, context)),
    duplicate: (input, ctx, context) => mutate(() => duplicateProfile(ctx, input || {}, context)),
    rename: (input, ctx, context) => mutate(() => renameProfile(ctx, input || {}, context)),
    export: (input, ctx, context) => exportProfile(ctx, input || {}, context),
    import: (input, ctx, context) => mutate(() => importProfile(ctx, input || {}, context)),
    readUiIndicator: (ctx) => readUiIndicator(ctx),
    readUiFavorites: (ctx) => readUiFavorites(ctx),
    uiSet: (input, ctx, context) => mutate(() => setUiSettings(ctx, input || {}, context)),
    selectProfile,
    applyConfig,
    previewProfile,
    revertProfile,
    serialize,
  }
}

