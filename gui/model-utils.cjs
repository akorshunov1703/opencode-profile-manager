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

// Non-blocking pre-apply warnings from already-loaded provider data. Empty = clean.
function validatePatch(input, providers) {
  const warnings = []
  const check = (label, ref, explicitVariant) => {
    const parsed = parseRef(ref)
    if (!parsed) {
      warnings.push(label + ": invalid model reference '" + String(ref) + "'")
      return
    }
    if (!findProvider(providers, parsed.providerID)) {
      warnings.push(label + ": provider '" + parsed.providerID + "' is not available (missing or no credentials)")
      return
    }
    const model = findModel(providers, parsed.providerID, parsed.modelID)
    if (!model) {
      warnings.push(label + ": model '" + parsed.modelID + "' is not available for provider '" + parsed.providerID + "'")
      return
    }
    const variant = explicitVariant != null ? explicitVariant : parsed.variant
    if (variant && Array.isArray(model.variants) && model.variants.indexOf(variant) < 0) {
      warnings.push(label + ": unknown variant '" + variant + "' for " + parsed.providerID + "/" + parsed.modelID)
    }
  }
  if (input && typeof input.model === "string") {
    if (input.model.indexOf("#") >= 0) warnings.push("default: the default model must not include a variant")
    else check("default", input.model, null)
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

function validateProfileShape(data) {
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return { ok: false, error: "Profile must be a JSON object" }
  }
  if (typeof data.model !== "string" || !splitRef(data.model)) {
    return { ok: false, error: "model must be a provider/model string" }
  }
  if (!data.agent || typeof data.agent !== "object" || Array.isArray(data.agent)) {
    return { ok: false, error: "agent must be an object" }
  }
  for (const name of Object.keys(data.agent)) {
    const entry = data.agent[name]
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      return { ok: false, error: "agent " + name + " must be an object" }
    }
    if (typeof entry.model !== "string" || !splitRef(entry.model)) {
      return { ok: false, error: "agent " + name + ": model must be a provider/model string" }
    }
    if (
      entry.reasoningEffort !== undefined &&
      entry.reasoningEffort !== null &&
      (typeof entry.reasoningEffort !== "string" || entry.reasoningEffort.trim() === "")
    ) {
      return { ok: false, error: "agent " + name + ": reasoningEffort must be a non-empty string" }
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
  validatePatch,
  validateProfileShape,
  agentGroup,
}
