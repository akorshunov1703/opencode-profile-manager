"use strict"

// Pure helpers shared by the Desktop GUI (gui/init.js) and node:test.
// CommonJS on purpose: gui/init.js is loaded with require().

function splitRef(ref) {
  if (typeof ref !== "string" || ref.trim() !== ref || /\s/.test(ref)) return null
  const i = ref.indexOf("/")
  if (i <= 0 || i === ref.length - 1) return null
  return { providerID: ref.slice(0, i), modelID: ref.slice(i + 1) }
}

function parseRef(ref) {
  if (typeof ref !== "string") return null
  const hash = ref.indexOf("#")
  const base = hash >= 0 ? ref.slice(0, hash) : ref
  const variant = hash >= 0 ? ref.slice(hash + 1) : null
  if (hash >= 0 && variant === "") return null
  const parsed = splitRef(base)
  if (!parsed) return null
  return { providerID: parsed.providerID, modelID: parsed.modelID, variant }
}

function findProvider(providers, providerID) {
  if (!Array.isArray(providers)) return null
  for (const p of providers) if (p && p.id === providerID) return p
  return null
}

function findModel(providers, providerID, modelID) {
  const provider = findProvider(providers, providerID)
  if (!provider || !Array.isArray(provider.models)) return null
  for (const m of provider.models) if (m && m.id === modelID) return m
  return null
}

function modelVariants(providers, providerID, modelID) {
  const model = findModel(providers, providerID, modelID)
  return model && Array.isArray(model.variants) ? model.variants : null
}

function capabilityMarkers(model) {
  const modalities = model && Array.isArray(model.modalities) ? model.modalities : []
  const markers = []
  if (modalities.indexOf("image") >= 0) markers.push("[image]")
  if (modalities.indexOf("pdf") >= 0) markers.push("[pdf]")
  return markers.length ? " " + markers.join(" ") : ""
}

function filterModelOptions(provider, options) {
  const opts = options || {}
  if (!provider || !Array.isArray(provider.models)) return []
  const query = typeof opts.query === "string" ? opts.query.trim().toLowerCase() : ""
  const favorites = Array.isArray(opts.favorites) ? opts.favorites : []
  const out = []
  for (const m of provider.models) {
    if (!m || typeof m.id !== "string") continue
    if (opts.favoritesOnly && favorites.indexOf(provider.id + "/" + m.id) < 0) continue
    if (query) {
      const label = String(m.label || m.id).toLowerCase()
      if (m.id.toLowerCase().indexOf(query) < 0 && label.indexOf(query) < 0) continue
    }
    out.push({ value: m.id, label: (m.label || m.id) + capabilityMarkers(m) })
  }
  return out
}

function firstModelID(providers, providerID) {
  const provider = findProvider(providers, providerID)
  if (!provider || !Array.isArray(provider.models) || provider.models.length === 0) return ""
  return provider.models[0].id
}

function hasModel(providers, providerID, modelID) {
  return Boolean(findModel(providers, providerID, modelID))
}

// Provider switch for many rows at once; also reports rows whose model had to be replaced
// so the GUI can surface the substitution before writing anything.
function applyProviderToDrafts(providers, entries, providerID) {
  const drafts = {}
  const replaced = []
  for (const entry of entries) {
    const next = applyProviderToDraft(providers, entry.draft, providerID)
    drafts[entry.name] = next
    if (entry.draft && entry.draft.modelID && next.modelID && entry.draft.modelID !== next.modelID) {
      replaced.push({ name: entry.name, providerID, from: entry.draft.modelID, to: next.modelID })
    }
  }
  return { drafts, replaced }
}

function applyProviderToDraft(providers, draft, providerID) {
  const current = draft || { providerID: "", modelID: "", reasoningEffort: null }
  const modelID = hasModel(providers, providerID, current.modelID)
    ? current.modelID
    : firstModelID(providers, providerID)
  let reasoningEffort = current.reasoningEffort || null
  const variants = modelVariants(providers, providerID, modelID)
  if (reasoningEffort && Array.isArray(variants) && variants.indexOf(reasoningEffort) < 0) reasoningEffort = null
  return { providerID, modelID, reasoningEffort }
}

// Non-blocking pre-apply warnings from already-loaded provider data. Each entry is
// { key, args } so the GUI localizes it with t(); an empty array means clean.
// args.label is an agent name, or null for the top-level default model.
function validatePatch(input, providers) {
  const warnings = []
  const push = (key, args) => warnings.push({ key, args })
  const check = (label, ref, explicitVariant) => {
    const parsed = parseRef(ref)
    if (!parsed) {
      push("profile.warning.invalidRef", { label, ref: String(ref) })
      return
    }
    if (!findProvider(providers, parsed.providerID)) {
      push("profile.warning.providerUnavailable", { label, provider: parsed.providerID })
      return
    }
    const model = findModel(providers, parsed.providerID, parsed.modelID)
    if (!model) {
      push("profile.warning.modelUnavailable", { label, provider: parsed.providerID, model: parsed.modelID })
      return
    }
    const variant = explicitVariant != null ? explicitVariant : parsed.variant
    if (variant && Array.isArray(model.variants) && model.variants.indexOf(variant) < 0) {
      push("profile.warning.unknownVariant", { label, variant, ref: parsed.providerID + "/" + parsed.modelID })
    }
  }
  if (input && typeof input.model === "string") {
    if (input.model.indexOf("#") >= 0) push("profile.warning.rootVariant", {})
    else check(null, input.model, null)
  }
  const agents =
    input && input.agent && typeof input.agent === "object" && !Array.isArray(input.agent) ? input.agent : {}
  for (const name of Object.keys(agents)) {
    const entry = agents[name]
    if (!entry || typeof entry.model !== "string") continue
    check(name, entry.model, entry.reasoningEffort != null ? entry.reasoningEffort : undefined)
  }
  return warnings
}

// Mirrors validateProfileData in src/ops.js: same required fields and same rejection of a
// null/empty reasoningEffort, so a paste fails locally with the backend's semantics.
function validateProfileShape(data) {
  const fail = (errorKey, errorArgs) => ({ ok: false, errorKey, errorArgs: errorArgs || {} })
  if (!data || typeof data !== "object" || Array.isArray(data)) return fail("profile.import.error.notObject")
  if (typeof data.model !== "string" || !splitRef(data.model)) return fail("profile.import.error.model")
  if (!data.agent || typeof data.agent !== "object" || Array.isArray(data.agent)) {
    return fail("profile.import.error.agentObject")
  }
  if (!Object.prototype.hasOwnProperty.call(data.agent, "compaction")) {
    return fail("profile.import.error.compactionRequired")
  }
  for (const name of Object.keys(data.agent)) {
    const entry = data.agent[name]
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      return fail("profile.import.error.entryObject", { name })
    }
    if (typeof entry.model !== "string" || !splitRef(entry.model)) {
      return fail("profile.import.error.entryModel", { name })
    }
    if (
      entry.reasoningEffort !== undefined &&
      (typeof entry.reasoningEffort !== "string" || entry.reasoningEffort.trim() === "")
    ) {
      return fail("profile.import.error.reasoningEffort", { name })
    }
  }
  return { ok: true }
}

function agentGroup(agent) {
  if (!agent) return "primary"
  if (agent.name === "compaction" || agent.source === "config") return "system"
  if (agent.mode === "subagent") return "subagent"
  return "primary"
}

module.exports = {
  splitRef,
  parseRef,
  findProvider,
  findModel,
  modelVariants,
  capabilityMarkers,
  filterModelOptions,
  firstModelID,
  hasModel,
  applyProviderToDraft,
  applyProviderToDrafts,
  validatePatch,
  validateProfileShape,
  agentGroup,
}
