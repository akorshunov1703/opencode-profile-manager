const plugin = require("@opencode/plugin")
const ui = require("@opencode/ui")
// Pure helpers for the Desktop GUI. Kept in this file because the GUI host loads init.js
// as a standalone script and does not resolve relative sibling modules.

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

const Models = {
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

const INDICATOR_VALUES = ["panel", "composerPill", "windowBottom", "panelEnd", "tuiSidebar", "none"]
const FALLBACK_EFFORTS = ["low", "medium", "high", "max"]
const AGENT_GROUPS = ["primary", "subagent", "system"]
const ROW_GAP = 8
const ROW_MAX_W = 420

module.exports = plugin.defineWindow((ctx) => {
  const Server = ctx.GetService("Server")
  const Toast = ctx.GetService("Toast")
  const Dialog = ctx.GetService("Dialog")
  const Layout = ctx.GetService("Layout")
  const Commands = ctx.GetService("Commands")
  const I18n = ctx.GetService("I18n")

  const redraw = ctx.CreateSignal()
  const newNameEditor = ctx.CreateEditor("")
  const actionNameEditor = ctx.CreateEditor("")
  const searchEditor = ctx.CreateEditor("")
  const importEditor = ctx.CreateEditor("")

  let profiles = []
  let current = null
  let profileChoice = ""
  let indicator = "panel"
  let agents = []
  let defaultModel = null
  let providers = []
  let drafts = {}
  let defaultDraft = null
  let bulkDraft = { providerID: "", modelID: "", reasoningEffort: null }
  let substitutions = []
  let loadError = ""
  let favorites = []
  let favoritesOnly = false
  let defaultOnly = false
  let copySource = ""
  let backups = []

  function t(key, args) {
    return I18n.T(key, args)
  }

  function fire() {
    redraw.Fire()
  }

  newNameEditor.Changed.Connect(function () {
    fire()
  })
  actionNameEditor.Changed.Connect(function () {
    fire()
  })
  searchEditor.Changed.Connect(function () {
    fire()
  })
  importEditor.Changed.Connect(function () {
    fire()
  })
  I18n.Changed.Connect(function () {
    fire()
  })

  function errorText(err) {
    if (!err) return t("profile.common.unknownError")
    if (typeof err === "string") return err
    if (err && err.message) return String(err.message)
    if (err && err.error && err.error.message) return String(err.error.message)
    return String(err)
  }

  function toastError(title, err) {
    Toast.Show({ variant: "error", title: title, description: errorText(err) })
  }

  function toastSuccess(title, description) {
    Toast.Show({ variant: "success", title: title, description: description })
  }

  function normalizeIndicator(value) {
    return INDICATOR_VALUES.indexOf(value) >= 0 ? value : "panel"
  }

  function makeRpcError(res) {
    const body = res && res.json
    let info = null
    if (body && typeof body === "object") {
      if (body.error && typeof body.error === "object") info = body.error
      else if (body.output && typeof body.output === "object" && (body.output.type || body.output.message)) info = body.output
      else if (body.type || body.message) info = body
    }
    let message = ""
    if (info) {
      if (typeof info.message === "string") message = info.message
      else if (info.data && typeof info.data.detail === "string") message = info.data.detail
    }
    if (!message && body) {
      if (typeof body === "string") message = body
      else if (typeof body.error === "string") message = body.error
      else if (typeof body.message === "string") message = body.message
    }
    if (!message) message = (res && (res.error || res.text)) || t("profile.common.unknownError")
    const err = new Error(String(message))
    if (info && info.type) err.type = String(info.type)
    if (info && info.data && info.data.detail) err.detail = String(info.data.detail)
    if (res && typeof res.status === "number") err.status = res.status
    err.body = info
    return err
  }

  async function rpcCall(method, input) {
    const res = await Server.RpcAsync("profile", method, input === undefined ? {} : input)
    if (!res || res.ok !== true) throw makeRpcError(res)
    let out = res.json
    if (out && typeof out === "object" && Object.prototype.hasOwnProperty.call(out, "output")) out = out.output
    return out || {}
  }

  function setLoadFailure(prefix, err) {
    const message = prefix + ": " + errorText(err)
    loadError = message
    console.error("[profile] " + message)
  }

  function formatBackupTime(value) {
    if (!value) return ""
    try {
      const ms = Date.parse(String(value))
      if (!Number.isFinite(ms)) return String(value)
      return I18n.Date(ms, "dateTime")
    } catch (err) {
      return String(value)
    }
  }

  async function loadProfiles(silent) {
    try {
      const res = await rpcCall("list", {})
      profiles = Array.isArray(res && res.profiles) ? res.profiles : []
      current = res && res.current != null ? res.current : null
      profileChoice = current || ""
      fire()
      return true
    } catch (err) {
      const title = t("profile.error.loadProfiles")
      setLoadFailure(title, err)
      if (!silent) toastError(title, err)
      fire()
      return false
    }
  }

  async function loadUi(silent) {
    try {
      const res = await rpcCall("ui.get", {})
      indicator = normalizeIndicator(res && res.indicator)
      favorites = res && Array.isArray(res.favorites) ? res.favorites.slice() : []
      fire()
      return true
    } catch (err) {
      const title = t("profile.error.loadIndicator")
      setLoadFailure(title, err)
      if (!silent) toastError(title, err)
      fire()
      return false
    }
  }

  async function loadAgents(silent, preserveDrafts) {
    try {
      const both = await Promise.all([rpcCall("agents.list", {}), rpcCall("providers.list", {})])
      const agentRes = both[0] || {}
      const providerRes = both[1] || {}
      const list = Array.isArray(agentRes.agents) ? agentRes.agents : []
      const provs = Array.isArray(providerRes.providers) ? providerRes.providers : []
      agents = list
      providers = provs
      if (list.length && !list.some(function (a) { return a.name === copySource })) {
        copySource = list[0].name
      }
      defaultModel = agentRes.defaultModel != null ? agentRes.defaultModel : null
      const nextDrafts = {}
      for (const a of list) {
        nextDrafts[a.name] = a.model
          ? {
              providerID: a.model.providerID,
              modelID: a.model.modelID,
              reasoningEffort: a.model.variant != null ? a.model.variant : null,
            }
          : { providerID: "", modelID: "", reasoningEffort: null }
      }
      if (!preserveDrafts) drafts = nextDrafts
      const def = agentRes.defaultModel
      defaultDraft = def ? { providerID: def.providerID, modelID: def.modelID } : null
      if (bulkDraft.providerID && !provs.some(function (p) { return p.id === bulkDraft.providerID })) {
        bulkDraft = { providerID: "", modelID: "", reasoningEffort: null }
      }
      fire()
      return true
    } catch (err) {
      const title = t("profile.error.loadAgentsProviders")
      setLoadFailure(title, err)
      if (!silent) toastError(title, err)
      fire()
      return false
    }
  }

  async function loadBackups(silent) {
    try {
      const res = await rpcCall("backups.list", {})
      backups = res && Array.isArray(res.backups) ? res.backups : []
      fire()
      return true
    } catch (err) {
      console.error("[profile] backups load failed: " + errorText(err))
      if (!silent) toastError(t("profile.error.loadBackups"), err)
      fire()
      return false
    }
  }

  async function refreshAll() {
    loadError = ""
    const results = await Promise.all([loadProfiles(true), loadUi(true), loadAgents(true), loadBackups(true)])
    if (results.indexOf(false) >= 0) {
      Toast.Show({
        variant: "error",
        title: t("profile.error.loadSettingsTitle"),
        description: loadError || t("profile.error.loadDataFallback"),
      })
    }
    fire()
  }

  function formatWarning(warning) {
    const args = Object.assign({}, warning.args)
    if (args.label === null || args.label === undefined) args.label = t("profile.settings.defaultModel.title")
    return t(warning.key, args)
  }

  // A provider switch may replace a row's model; keep the notice only while the row still
  // holds the substituted value.
  function substitutionWarnings() {
    const out = []
    for (const s of substitutions) {
      const draft = drafts[s.name]
      if (!draft || draft.providerID !== s.providerID || draft.modelID !== s.to) continue
      out.push({
        key: "profile.warning.substituted",
        args: { name: s.name, provider: s.providerID, from: s.from, to: s.to },
      })
    }
    return out
  }

  async function previewAndConfirm(input, title) {
    let res
    try {
      res = await rpcCall("preview", input)
    } catch (err) {
      toastError(t("profile.preview.checkFailed"), err)
      return false
    }
    if (res && res.noop) {
      Toast.Show({ title: t("profile.preview.noopTitle"), description: t("profile.preview.noopDescription") })
      return false
    }
    const files = res && Array.isArray(res.files) ? res.files : []
    const lines = files.slice(0, 5).map(function (f) { return f.rel })
    if (files.length > 5) lines.push(t("profile.preview.more", { count: files.length - 5 }))
    const warnings = Models.validatePatch(input, providers)
    if (input && (input.agent || input.model)) warnings.push(...substitutionWarnings())
    const warningLines = warnings.map(formatWarning)
    const description =
      t("profile.preview.files", { count: files.length }) +
      (lines.length ? "\n" + lines.join("\n") : "") +
      (res && res.currentAfter !== undefined
        ? "\n" + t("profile.preview.after", { name: res.currentAfter != null ? res.currentAfter : t("profile.common.custom") })
        : "") +
      (warningLines.length
        ? "\n\n" + t("profile.preview.warnings", { count: warningLines.length }) + "\n" + warningLines.slice(0, 8).join("\n")
        : "")
    const confirmed = await Dialog.ConfirmAsync({
      title: title || t("profile.preview.confirmTitle"),
      body: description,
      confirmLabel: t("profile.common.apply"),
      cancelLabel: t("profile.common.cancel"),
    })
    return Boolean(confirmed)
  }

  function selectedProfile() {
    for (const p of profiles) {
      if (p.name === profileChoice) return p
    }
    return null
  }

  function profileOptions() {
    return profiles.map(function (p) {
      return {
        value: p.name,
        label:
          p.label +
          (p.name === current ? t("profile.common.currentSuffix") : "") +
          (p.valid ? "" : t("profile.common.invalidSuffix")),
      }
    })
  }

  function providerOptions() {
    return providers.map(function (p) {
      return { value: p.id, label: p.name + " (" + p.id + ")" }
    })
  }

  function indicatorOptions() {
    return [
      { value: "panel", label: t("profile.indicator.panel") },
      { value: "composerPill", label: t("profile.indicator.composerPill") },
      { value: "windowBottom", label: t("profile.indicator.windowBottom") },
      { value: "panelEnd", label: t("profile.indicator.panelEnd") },
      { value: "tuiSidebar", label: t("profile.indicator.tuiSidebar") },
      { value: "none", label: t("profile.indicator.none") },
    ]
  }

  function favoriteRef(providerID, modelID) {
    return providerID + "/" + modelID
  }

  function isFavorite(providerID, modelID) {
    if (!providerID || !modelID) return false
    return favorites.indexOf(favoriteRef(providerID, modelID)) >= 0
  }

  async function toggleFavorite(providerID, modelID) {
    if (!providerID || !modelID) return
    const ref = favoriteRef(providerID, modelID)
    const prev = favorites.slice()
    const next = prev.indexOf(ref) >= 0
      ? prev.filter(function (x) { return x !== ref })
      : prev.concat([ref])
    favorites = next
    fire()
    try {
      const res = await rpcCall("ui.set", { favorites: next })
      favorites = res && Array.isArray(res.favorites) ? res.favorites : next
      fire()
    } catch (err) {
      favorites = prev
      fire()
      toastError(t("profile.error.saveFavoritesFailed"), err)
    }
  }

  function modelOptionsFor(providerID) {
    return Models.filterModelOptions(Models.findProvider(providers, providerID), {
      query: searchEditor.Text(),
      favorites: favorites,
      favoritesOnly: favoritesOnly,
    })
  }

  function draftModelValue(agentName) {
    const draft = drafts[agentName]
    return draft && draft.modelID ? draft.modelID : undefined
  }

  function defaultDraftModelValue() {
    const draft = defaultDraft
    return draft && draft.modelID ? draft.modelID : undefined
  }

  function draftEffortValue(agentName) {
    const draft = drafts[agentName]
    if (!draft) return ""
    const variants =
      draft.providerID && draft.modelID ? Models.modelVariants(providers, draft.providerID, draft.modelID) : null
    if (Array.isArray(variants) && variants.length === 0) return ""
    return draft.reasoningEffort ? draft.reasoningEffort : ""
  }

  function effortOptionsForDraft(draft) {
    const variants =
      draft && draft.providerID && draft.modelID ? Models.modelVariants(providers, draft.providerID, draft.modelID) : null
    if (Array.isArray(variants)) {
      if (variants.length === 0) return [{ value: "", label: t("profile.effort.none") }]
      const options = [{ value: "", label: "—" }]
      for (const v of variants) options.push({ value: v, label: v })
      return options
    }
    const options = [{ value: "", label: "—" }]
    for (const v of FALLBACK_EFFORTS) options.push({ value: v, label: v })
    return options
  }

  function effortOptionsFor(agentName) {
    return effortOptionsForDraft(drafts[agentName])
  }

  // Applies one provider to every row (and the default model), keeping each row's model when
  // the provider has it and falling back to that provider's first model otherwise.
  function onBulkProviderChange(providerID) {
    bulkDraft = Models.applyProviderToDraft(providers, bulkDraft, providerID)
    const result = Models.applyProviderToDrafts(
      providers,
      agents.map(function (a) { return { name: a.name, draft: drafts[a.name] } }),
      providerID,
    )
    drafts = result.drafts
    substitutions = result.replaced
    fire()
  }

  function onBulkModelChange(modelID) {
    const variants = Models.modelVariants(providers, bulkDraft.providerID, modelID)
    let effort = bulkDraft.reasoningEffort
    if (effort && Array.isArray(variants) && variants.indexOf(effort) < 0) effort = null
    bulkDraft = { providerID: bulkDraft.providerID, modelID: modelID, reasoningEffort: effort }
    fire()
  }

  function onBulkEffortChange(value) {
    bulkDraft = Object.assign({}, bulkDraft, { reasoningEffort: value ? value : null })
    fire()
  }

  function onAgentProviderChange(agentName, providerID) {
    const result = Models.applyProviderToDrafts(providers, [{ name: agentName, draft: drafts[agentName] }], providerID)
    drafts = Object.assign({}, drafts, result.drafts)
    substitutions = result.replaced
    fire()
  }

  function onAgentModelChange(agentName, modelID) {
    const prev = drafts[agentName] || { providerID: "", modelID: "", reasoningEffort: null }
    const variants = Models.modelVariants(providers, prev.providerID, modelID)
    let effort = agentName === "compaction" ? null : prev.reasoningEffort
    if (effort && Array.isArray(variants) && variants.indexOf(effort) < 0) effort = null
    drafts = Object.assign({}, drafts)
    drafts[agentName] = { providerID: prev.providerID, modelID: modelID, reasoningEffort: effort }
    fire()
  }

  function onAgentEffortChange(agentName, value) {
    const prev = drafts[agentName]
    if (!prev) return
    drafts = Object.assign({}, drafts)
    drafts[agentName] = Object.assign({}, prev, { reasoningEffort: value ? value : null })
    fire()
  }

  function onDefaultProviderChange(providerID) {
    const next = Models.applyProviderToDraft(providers, defaultDraft, providerID)
    defaultDraft = { providerID: next.providerID, modelID: next.modelID }
    fire()
  }

  function onDefaultModelChange(modelID) {
    const providerID = defaultDraft && defaultDraft.providerID ? defaultDraft.providerID : ""
    defaultDraft = { providerID: providerID, modelID: modelID }
    fire()
  }

  function applyBulkModelToAll() {
    if (!bulkDraft.providerID || !bulkDraft.modelID) {
      Toast.Show({
        variant: "error",
        title: t("profile.error.noDefaultModelTitle"),
        description: t("profile.error.noDefaultModelDescription"),
      })
      return
    }
    const next = {}
    for (const a of agents) {
      next[a.name] = {
        providerID: bulkDraft.providerID,
        modelID: bulkDraft.modelID,
        reasoningEffort: a.name === "compaction" ? null : bulkDraft.reasoningEffort,
      }
    }
    drafts = next
    toastSuccess(t("profile.toast.defaultAppliedTitle"), t("profile.toast.defaultAppliedDescription"))
    fire()
  }

  function copyFromAgent() {
    let source = null
    for (const a of agents) {
      if (a.name === copySource) source = a
    }
    if (!source) {
      Toast.Show({ variant: "error", title: t("profile.error.selectSourceAgent") })
      return
    }
    const draft = drafts[source.name]
    const providerID = draft && draft.providerID ? draft.providerID : source.model && source.model.providerID
    const modelID = draft && draft.modelID ? draft.modelID : source.model && source.model.modelID
    if (!providerID || !modelID) {
      Toast.Show({ variant: "error", title: t("profile.error.sourceAgentNoModel") })
      return
    }
    let effort = null
    if (source.name !== "compaction") {
      const raw =
        draft && draft.providerID === providerID ? draft.reasoningEffort : source.model && source.model.variant
      const model = Models.findModel(providers, providerID, modelID)
      effort = raw && (!model || !Array.isArray(model.variants) || model.variants.indexOf(raw) >= 0) ? raw : null
    }
    const next = {}
    for (const a of agents) {
      if (a.name === source.name) continue
      next[a.name] = {
        providerID: providerID,
        modelID: modelID,
        reasoningEffort: a.name === "compaction" ? null : effort,
      }
    }
    drafts = next
    toastSuccess(t("profile.toast.copiedTitle"), t("profile.toast.defaultAppliedDescription"))
    fire()
  }

  async function selectProfileByName(name) {
    const prevChoice = profileChoice
    let meta = null
    for (const p of profiles) {
      if (p.name === name) meta = p
    }
    if (meta && !meta.valid) {
      Toast.Show({
        variant: "error",
        title: t("profile.error.invalidProfile", { name: name }),
        description: meta.error || t("profile.common.invalid"),
      })
      profileChoice = prevChoice
      await loadProfiles(true)
      fire()
      return
    }
    const confirmed = await previewAndConfirm({ name: name }, t("profile.preview.confirmSelect", { name: name }))
    if (!confirmed) {
      profileChoice = prevChoice
      await loadProfiles(true)
      fire()
      return
    }
    profileChoice = name
    fire()
    try {
      const res = await rpcCall("select", { name: name })
      const changed = res && Array.isArray(res.changed) ? res.changed : []
      toastSuccess(
        t("profile.toast.profileApplied", { name: name }),
        changed.length ? changed.join(", ") : t("profile.common.alreadyApplied"),
      )
      await Promise.all([loadProfiles(true), loadAgents(true), loadBackups(true)])
    } catch (err) {
      toastError(t("profile.error.applyProfileFailed", { name: name }), err)
      profileChoice = prevChoice
      await loadProfiles(true)
      profileChoice = prevChoice
      fire()
    }
  }

  async function openProfileDialog() {
    let res
    try {
      res = await rpcCall("list", {})
    } catch (err) {
      toastError(t("profile.error.loadProfiles"), err)
      return
    }
    profiles = res && Array.isArray(res.profiles) ? res.profiles : []
    current = res && res.current != null ? res.current : null
    profileChoice = current || ""
    fire()
    const list = profiles
    if (!list.length) {
      Toast.Show({ variant: "error", title: t("profile.error.noProfilesTitle") })
      return
    }
    const options = list.map(function (p) {
      return {
        value: p.name,
        label:
          p.label +
          (p.name === res.current ? t("profile.common.currentSuffix") : "") +
          (p.valid ? "" : t("profile.common.invalidSuffix")),
        description: p.valid ? p.name : p.error || t("profile.common.invalid"),
      }
    })
    const picked = await Dialog.SelectAsync({
      title: t("profile.common.profilesTitle"),
      value: res.current != null ? res.current : undefined,
      options: options,
      placeholder: t("profile.command.placeholder"),
    })
    if (!picked) return
    let target = null
    for (const p of list) {
      if (p.name === picked) target = p
    }
    if (!target || !target.valid) {
      Toast.Show({
        variant: "error",
        title: t("profile.error.invalidProfile", { name: picked }),
        description: target && target.error ? target.error : t("profile.common.invalid"),
      })
      return
    }
    await selectProfileByName(picked)
  }

  async function runProfileCommand(input) {
    const arg = typeof input === "string" ? input.trim() : ""
    if (!arg) { await openProfileDialog(); return }
    let res
    try {
      res = await rpcCall("list", {})
    } catch (err) {
      toastError(t("profile.error.loadProfiles"), err)
      return
    }
    const list = res && Array.isArray(res.profiles) ? res.profiles : []
    profiles = list
    current = res && res.current != null ? res.current : null
    profileChoice = current || ""
    fire()
    const lower = arg.toLowerCase()
    let target = null
    for (const p of list) {
      if (p.name.toLowerCase() === lower) { target = p; break }
    }
    if (!target) {
      for (const p of list) {
        if (String(p.label || "").toLowerCase() === lower) { target = p; break }
      }
    }
    if (!target) {
      Toast.Show({
        variant: "error",
        title: t("profile.error.profileNotFoundTitle", { name: arg }),
        description: list.length
          ? t("profile.error.availableProfiles", { names: list.map(function (p) { return p.name }).join(", ") })
          : t("profile.error.noProfilesTitle"),
      })
      return
    }
    if (!target.valid) {
      Toast.Show({
        variant: "error",
        title: t("profile.error.invalidProfile", { name: target.name }),
        description: target.error || t("profile.common.invalid"),
      })
      return
    }
    await selectProfileByName(target.name)
  }

  async function saveProfileFromUi(rawName, overwrite) {
    const name = String(rawName == null ? "" : rawName).trim()
    if (!name) {
      Toast.Show({ variant: "error", title: t("profile.error.enterProfileName") })
      return
    }
    try {
      const input = { name: name }
      if (overwrite) input.overwrite = true
      await rpcCall("profiles.save", input)
      toastSuccess(t("profile.toast.saved", { name: name }))
      if (!overwrite) newNameEditor.SetText("")
      await loadProfiles(true)
    } catch (err) {
      const exists = Boolean(err && (err.type === "profile_exists" || /already exists|profile_exists/i.test(errorText(err))))
      if (exists) {
        Toast.Show({
          variant: "error",
          title: t("profile.error.alreadyExistsTitle", { name: name }),
          description: t("profile.error.alreadyExistsDescription"),
          actions: [
            {
              label: t("profile.action.overwrite"),
              run: function () { void saveProfileFromUi(name, true) },
            },
          ],
        })
        return
      }
      toastError(t("profile.error.saveFailed", { name: name }), err)
    }
  }

  async function deleteProfileByName(name) {
    if (!name) return
    const confirmed = await Dialog.ConfirmAsync({
      title: t("profile.settings.delete.title"),
      body: t("profile.settings.delete.confirm", { name: name }),
      confirmLabel: t("profile.common.delete"),
      cancelLabel: t("profile.common.cancel"),
      destructive: true,
    })
    if (!confirmed) return
    try {
      await rpcCall("profiles.delete", { name: name })
      toastSuccess(t("profile.toast.deleted", { name: name }))
      await loadProfiles(true)
    } catch (err) {
      toastError(t("profile.error.deleteFailed", { name: name }), err)
      await loadProfiles(true)
    }
  }

  async function duplicateProfileFromUi() {
    const source = profileChoice
    if (!source) {
      Toast.Show({ variant: "error", title: t("profile.error.selectProfile") })
      return
    }
    const target = actionNameEditor.Text().trim()
    try {
      const input = { name: source }
      if (target) input.newName = target
      const res = await rpcCall("profiles.duplicate", input)
      toastSuccess(t("profile.toast.duplicated", { name: res && res.name ? res.name : target }))
      actionNameEditor.SetText("")
      await loadProfiles(true)
      if (res && res.name) profileChoice = res.name
      fire()
    } catch (err) {
      toastError(t("profile.error.duplicateFailed", { name: source }), err)
    }
  }

  async function renameProfileFromUi() {
    const source = profileChoice
    const target = actionNameEditor.Text().trim()
    if (!source) {
      Toast.Show({ variant: "error", title: t("profile.error.selectProfile") })
      return
    }
    if (!target) {
      Toast.Show({ variant: "error", title: t("profile.error.enterNewName") })
      return
    }
    try {
      const res = await rpcCall("profiles.rename", { name: source, newName: target })
      toastSuccess(t("profile.toast.renamed", { name: res && res.name ? res.name : target }))
      actionNameEditor.SetText("")
      await loadProfiles(true)
      if (res && res.name) profileChoice = res.name
      fire()
    } catch (err) {
      toastError(t("profile.error.renameFailed", { name: source }), err)
      await loadProfiles(true)
    }
  }

  async function exportProfileFromUi() {
    const source = profileChoice
    if (!source) return
    try {
      const res = await rpcCall("profiles.export", { name: source })
      const content = res && res.content != null ? String(res.content) : ""
      await Dialog.AlertAsync({
        title: t("profile.toast.exportedTitle", { name: source }),
        body: t("profile.toast.exportedDescription", { count: content.length }) + "\n\n" + content,
        okLabel: t("profile.common.done"),
      })
    } catch (err) {
      toastError(t("profile.error.exportFailed", { name: source }), err)
    }
  }

  async function importProfileFromUi() {
    const text = importEditor.Text().trim()
    if (!text) {
      Toast.Show({ variant: "error", title: t("profile.error.enterJson") })
      return
    }
    let data
    try {
      data = JSON.parse(text)
    } catch (err) {
      Toast.Show({ variant: "error", title: t("profile.error.invalidJsonTitle"), description: String((err && err.message) || err) })
      return
    }
    const shape = Models.validateProfileShape(data)
    if (!shape.ok) {
      Toast.Show({
        variant: "error",
        title: t("profile.error.invalidJsonShapeTitle"),
        description: t(shape.errorKey, shape.errorArgs),
      })
      return
    }
    const name = actionNameEditor.Text().trim()
    if (!name) {
      Toast.Show({ variant: "error", title: t("profile.error.enterProfileName") })
      return
    }
    try {
      const res = await rpcCall("profiles.import", { name: name, content: text })
      const saved = res && res.name ? res.name : name
      toastSuccess(t("profile.toast.imported", { name: saved }))
      importEditor.SetText("")
      actionNameEditor.SetText("")
      await loadProfiles(true)
      profileChoice = saved
      fire()
    } catch (err) {
      toastError(t("profile.error.importFailed", { name: name }), err)
    }
  }

  async function revertLastProfile() {
    const last = backups.length ? backups[0] : null
    const confirmed = await Dialog.ConfirmAsync({
      title: t("profile.settings.revert.title"),
      body: last
        ? t("profile.settings.revert.description", {
            time: formatBackupTime(last.createdAt),
            profile: last.profile ? t("profile.settings.revert.profileNote", { profile: last.profile }) : "",
          })
        : t("profile.settings.revert.descriptionNoBackup"),
      confirmLabel: t("profile.settings.revert.confirm"),
      cancelLabel: t("profile.settings.revert.cancel"),
      destructive: true,
    })
    if (!confirmed) return
    try {
      const res = await rpcCall("revert", {})
      const restored = res && Array.isArray(res.restored) ? res.restored : []
      toastSuccess(
        t("profile.toast.revertedTitle"),
        restored.length ? restored.join(", ") : t("profile.common.done"),
      )
      await Promise.all([loadProfiles(true), loadAgents(true), loadBackups(true)])
    } catch (err) {
      toastError(t("profile.error.revertFailed"), err)
      await Promise.all([loadProfiles(true), loadAgents(true), loadBackups(true)])
    }
  }

  // No supported plugin API switches an already-open session's model: per opencode session
  // semantics a session keeps its manually selected model (session selection overrides config
  // and is not rewritten). The reload is the real effect, so report it honestly.
  function reportApplyResult(changed) {
    substitutions = []
    const detail = changed.length ? changed.join(", ") : t("profile.common.noChanges")
    Toast.Show({
      variant: "success",
      title: t("profile.common.applied"),
      description: detail + "\n" + t("profile.liveSession.fallback"),
    })
  }

  async function applyDrafts() {
    if (defaultOnly) {
      const draftDef = defaultDraft
      if (!draftDef || !draftDef.providerID || !draftDef.modelID) {
        Toast.Show({ variant: "error", title: t("profile.error.selectDefaultModel") })
        return
      }
      const input = { model: draftDef.providerID + "/" + draftDef.modelID }
      const confirmedDefault = await previewAndConfirm(input, t("profile.preview.confirmApplyDefaultOnly"))
      if (!confirmedDefault) return
      try {
        const res = await rpcCall("apply", input)
        const changed = res && Array.isArray(res.changed) ? res.changed : []
        reportApplyResult(changed)
        await Promise.all([loadProfiles(true), loadAgents(true, true), loadBackups(true)])
      } catch (err) {
        toastError(t("profile.error.applyDefaultFailed"), err)
      }
      return
    }
    const agentPatch = {}
    for (const a of agents) {
      const draft = drafts[a.name]
      if (!draft || !draft.providerID || !draft.modelID) continue
      const model = draft.providerID + "/" + draft.modelID
      const currentModel = a.model ? a.model.providerID + "/" + a.model.modelID : null
      if (a.name === "compaction") {
        if (model !== currentModel) agentPatch[a.name] = { model: model }
      } else {
        const effort = draft.reasoningEffort ? draft.reasoningEffort : null
        const currentEffort = a.model && a.model.variant ? a.model.variant : null
        if (model !== currentModel || effort !== currentEffort) {
          agentPatch[a.name] = { model: model, reasoningEffort: effort }
        }
      }
    }
    const input = {}
    if (Object.keys(agentPatch).length) input.agent = agentPatch
    const draftDef = defaultDraft
    if (draftDef && draftDef.providerID && draftDef.modelID) {
      const curDef = defaultModel ? defaultModel.providerID + "/" + defaultModel.modelID : null
      const nextDef = draftDef.providerID + "/" + draftDef.modelID
      if (nextDef !== curDef) input.model = nextDef
    }
    if (!Object.keys(input).length) {
      Toast.Show({ title: t("profile.error.noChangesToApply") })
      return
    }
    const confirmed = await previewAndConfirm(input, t("profile.preview.confirmApplyAgents"))
    if (!confirmed) return
    try {
      const res = await rpcCall("apply", input)
      const changed = res && Array.isArray(res.changed) ? res.changed : []
      reportApplyResult(changed)
      await Promise.all([loadProfiles(true), loadAgents(true), loadBackups(true)])
    } catch (err) {
      toastError(t("profile.error.applyChangesFailed"), err)
    }
  }

  async function updateIndicator(value) {
    const prev = indicator
    const normalized = normalizeIndicator(value)
    indicator = normalized
    fire()
    try {
      const res = await rpcCall("ui.set", { indicator: normalized })
      indicator = normalizeIndicator(res && res.indicator)
      fire()
      toastSuccess(t("profile.toast.indicatorUpdated"))
    } catch (err) {
      indicator = prev
      fire()
      toastError(t("profile.error.saveIndicatorFailed"), err)
    }
  }

  function favoriteButton(view, providerID, modelID, key) {
    const fav = isFavorite(providerID, modelID)
    return ui.iconButton({
      key: key,
      icon: fav ? "star-filled" : "star",
      label: fav ? t("profile.favorites.remove") : t("profile.favorites.add"),
      variant: "ghost",
      size: "small",
      pressed: fav,
      disabled: !providerID || !modelID,
      onPress: view.Handler(async function () { await toggleFavorite(providerID, modelID) }),
    })
  }

  function settingsEntries() {
    const keys = [
      "current", "save", "revert",
      "modelSearch", "favoritesFilter", "defaultModel", "provider", "bulkDefault", "bulkCopy", "defaultOnly", "apply",
      "newName", "manage", "rename", "import", "export", "delete",
      "indicator",
    ]
    const ids = {
      current: "profile-current",
      save: "profile-save",
      revert: "profile-revert",
      newName: "profile-new-name",
      manage: "profile-manage",
      rename: "profile-rename",
      import: "profile-import",
      export: "profile-export",
      delete: "profile-delete",
      provider: "profile-provider",
      modelSearch: "profile-model-search",
      favoritesFilter: "profile-favorites-filter",
      defaultModel: "profile-default-model",
      bulkDefault: "profile-bulk-default",
      bulkCopy: "profile-bulk-copy",
      defaultOnly: "profile-default-only",
      apply: "profile-apply",
      indicator: "profile-indicator",
    }
    return keys.map(function (k) {
      return {
        id: ids[k],
        title: t("profile.settings.entry." + k + ".title"),
        keywords: t("profile.settings.entry." + k + ".keywords"),
      }
    })
  }

  function buildSettings(view) {
    const selected = selectedProfile()
    const last = backups.length ? backups[0] : null
    const rowsProfiles = [
      ui.settingsRow(
        {
          id: "profile-current",
          title: t("profile.settings.current.title"),
          description: t("profile.settings.current.description"),
        },
        ui.col({ gap: ROW_GAP, w: "full", maxW: ROW_MAX_W }, [
          ui.select({
            key: "profile-choice",
            value: profileChoice || undefined,
            placeholder: t("profile.settings.current.placeholder"),
            options: profileOptions(),
            onChange: view.Handler(async function (event) { await selectProfileByName(event.value || "") }),
          }),
          selected && selected.description
            ? ui.text(selected.description, { size: 12, color: "text-weak", wrap: true })
            : null,
          selected
            ? ui.text(
                selected.valid
                  ? t("profile.settings.current.valid")
                  : t("profile.settings.current.invalid", { error: selected.error || t("profile.common.invalid") }),
                { size: 12, color: selected.valid ? "text-weak" : "status-danger", wrap: true },
              )
            : null,
        ]),
      ),
      ui.settingsRow(
        {
          id: "profile-save",
          title: t("profile.settings.save.title"),
          description: t("profile.settings.save.description"),
        },
        ui.row({ gap: ROW_GAP, align: "center", w: "full", maxW: ROW_MAX_W, wrap: true }, [
          ui.field({
            key: "profile-save-name",
            editor: newNameEditor,
            placeholder: "my-profile",
            grow: 1,
            onSubmit: view.Handler(async function () { await saveProfileFromUi(newNameEditor.Text(), false) }),
          }),
          ui.button({
            text: t("profile.common.save"),
            disabled: newNameEditor.Text().trim().length === 0,
            onPress: view.Handler(async function () { await saveProfileFromUi(newNameEditor.Text(), false) }),
          }),
        ]),
      ),
      ui.settingsRow(
        {
          id: "profile-revert",
          title: t("profile.settings.revert.title"),
          description: last
            ? t("profile.settings.revert.lastBackup", {
                time: formatBackupTime(last.createdAt),
                profile: last.profile ? t("profile.settings.revert.profileNote", { profile: last.profile }) : "",
              })
            : t("profile.settings.revert.noBackups"),
        },
        ui.button({
          text: t("profile.settings.revert.confirm"),
          variant: "danger",
          disabled: backups.length === 0,
          onPress: view.Handler(async function () { await revertLastProfile() }),
        }),
      ),
    ]

    const rowsManage = [
      ui.settingsRow(
        {
          id: "profile-new-name",
          title: t("profile.settings.newName.title"),
          description: t("profile.settings.newName.description"),
        },
        ui.field({
          key: "profile-action-name",
          editor: actionNameEditor,
          placeholder: "new-name",
          w: 260,
        }),
      ),
      ui.settingsRow(
        {
          id: "profile-manage",
          title: t("profile.settings.duplicate.title"),
          description: t("profile.settings.duplicate.description"),
        },
        ui.button({
          text: t("profile.common.duplicate"),
          disabled: !profileChoice,
          onPress: view.Handler(async function () { await duplicateProfileFromUi() }),
        }),
      ),
      ui.settingsRow(
        {
          id: "profile-rename",
          title: t("profile.settings.rename.title"),
          description: t("profile.settings.rename.description"),
        },
        ui.button({
          text: t("profile.common.rename"),
          disabled: !profileChoice || !actionNameEditor.Text().trim(),
          onPress: view.Handler(async function () { await renameProfileFromUi() }),
        }),
      ),
      ui.settingsRow(
        {
          id: "profile-import",
          title: t("profile.settings.import.title"),
          description: t("profile.settings.import.description"),
        },
        ui.row({ gap: ROW_GAP, align: "center", w: "full", maxW: ROW_MAX_W, wrap: true }, [
          ui.field({
            key: "profile-import-json",
            editor: importEditor,
            placeholder: '{"model":"provider/model",…}',
            grow: 1,
          }),
          ui.button({
            text: t("profile.common.importJson"),
            onPress: view.Handler(async function () { await importProfileFromUi() }),
          }),
        ]),
      ),
      ui.settingsRow(
        {
          id: "profile-export",
          title: t("profile.settings.export.title"),
          description: t("profile.settings.export.description"),
        },
        ui.button({
          text: t("profile.common.exportJson"),
          disabled: !profileChoice,
          onPress: view.Handler(async function () { await exportProfileFromUi() }),
        }),
      ),
      ui.settingsRow(
        {
          id: "profile-delete",
          title: t("profile.settings.delete.title"),
          description: t("profile.settings.delete.rowDescription"),
        },
        ui.button({
          text: t("profile.common.delete"),
          variant: "danger",
          disabled: !profileChoice,
          onPress: view.Handler(async function () { await deleteProfileByName(profileChoice) }),
        }),
      ),
    ]

    const agentItems = []
    for (const group of AGENT_GROUPS) {
      const list = agents.filter(function (a) { return Models.agentGroup(a) === group })
      if (!list.length) continue
      agentItems.push({ key: "group-" + group, group: group })
      for (const a of list) agentItems.push({ key: a.name, agent: a })
    }
    const agentRows = ui.each(
      agentItems,
      function (item) { return item.key },
      function () { return redraw.Version() },
      function (item) {
        if (!item.agent) {
          return ui.col({ w: "full", pad: 4 }, [
            ui.text(t("profile.settings.group." + item.group), { size: 13, weight: "semibold", wrap: true }),
          ])
        }
        const a = item.agent
        const title =
          a.name + (a.source === "config" && a.name !== "compaction" ? t("profile.common.compactionSuffix") : "")
        const draft = drafts[a.name] || { providerID: "", modelID: "", reasoningEffort: null }
        const controls = [
          ui.select({
            key: "profile-agent-provider-" + a.name,
            value: draft.providerID || undefined,
            placeholder: t("profile.settings.provider.placeholder"),
            options: providerOptions(),
            w: 260,
            onChange: view.Handler(function (event) { onAgentProviderChange(a.name, event.value || "") }),
          }),
          ui.select({
            key: "profile-agent-model-" + a.name,
            value: draftModelValue(a.name),
            placeholder: t("profile.common.modelPlaceholder"),
            options: modelOptionsFor(draft.providerID),
            w: 270,
            onChange: view.Handler(function (event) { onAgentModelChange(a.name, event.value || "") }),
          }),
        ]
        if (a.name !== "compaction") {
          controls.push(
            ui.select({
              key: "profile-agent-effort-" + a.name,
              value: draftEffortValue(a.name),
              placeholder: "—",
              options: effortOptionsFor(a.name),
              w: 100,
              onChange: view.Handler(function (event) { onAgentEffortChange(a.name, event.value || "") }),
            }),
          )
        } else {
          // Reserve the effort track so compaction's model column lines up with other agents.
          controls.push(ui.col({ w: 100 }, []))
        }
        return ui.col({ key: "profile-agent-" + a.name, w: "full", py: 12, gap: ROW_GAP }, [
          ui.row({ gap: ROW_GAP, w: "full", align: "center", justify: "between" }, [
            ui.text(title, {
              size: 13,
              weight: "medium",
              lineHeight: 16,
              tracking: -0.04,
              wrap: true,
              grow: 1,
              shrink: true,
              minW: 0,
            }),
            favoriteButton(view, draft.providerID, draft.modelID, "profile-fav-" + a.name),
          ]),
          // Full-width controls let provider, model and effort share one row inside the settings column.
          ui.row({ gap: ROW_GAP, align: "center", w: "full", wrap: true }, controls),
        ])
      },
    )

    const rowsModels = [
      ui.settingsRow(
        {
          id: "profile-model-search",
          title: t("profile.settings.search.title"),
          description: t("profile.settings.search.description"),
        },
        ui.field({
          key: "profile-model-search-field",
          editor: searchEditor,
          placeholder: t("profile.settings.search.placeholder"),
          w: 260,
        }),
      ),
      ui.settingsRow(
        {
          id: "profile-favorites-filter",
          title: t("profile.settings.favoritesOnly.title"),
          description: t("profile.settings.favoritesOnly.description"),
        },
        ui.switch({
          checked: favoritesOnly,
          onChange: view.Handler(function (event) { favoritesOnly = event.checked === true; fire() }),
        }),
      ),
      ui.settingsRow(
        {
          id: "profile-default-model",
          title: t("profile.settings.defaultModel.title"),
          description: t("profile.settings.defaultModel.description"),
        },
        ui.row({ gap: ROW_GAP, align: "center", w: "full", maxW: ROW_MAX_W, wrap: true }, [
          ui.select({
            key: "profile-default-provider-select",
            value: defaultDraft && defaultDraft.providerID ? defaultDraft.providerID : undefined,
            placeholder: t("profile.settings.provider.placeholder"),
            options: providerOptions(),
            w: 260,
            onChange: view.Handler(function (event) { onDefaultProviderChange(event.value || "") }),
          }),
          ui.select({
            key: "profile-default-model-select",
            value: defaultDraftModelValue(),
            placeholder: t("profile.common.modelPlaceholder"),
            options: modelOptionsFor(defaultDraft && defaultDraft.providerID),
            w: 270,
            onChange: view.Handler(function (event) { onDefaultModelChange(event.value || "") }),
          }),
          favoriteButton(
            view,
            defaultDraft ? defaultDraft.providerID : "",
            defaultDraftModelValue() || "",
            "profile-fav-default",
          ),
        ]),
      ),
      ui.settingsRow(
        {
          id: "profile-provider",
          title: t("profile.settings.provider.title"),
          description: t("profile.settings.provider.description"),
        },
        ui.select({
          key: "profile-provider-select",
          value: bulkDraft.providerID || undefined,
          placeholder: t("profile.settings.provider.placeholder"),
          options: providerOptions(),
          w: 260,
          onChange: view.Handler(function (event) { onBulkProviderChange(event.value || "") }),
        }),
      ),
      ui.settingsRow(
        {
          id: "profile-bulk-default",
          title: t("profile.settings.bulkDefault.title"),
          description: t("profile.settings.bulkDefault.description"),
        },
        ui.col({ gap: ROW_GAP, w: "full", maxW: ROW_MAX_W, align: "end" }, [
          ui.row({ gap: ROW_GAP, align: "center", w: "full", justify: "end", wrap: true }, [
            ui.select({
              key: "profile-bulk-model-select",
              value: bulkDraft.modelID || undefined,
              placeholder: t("profile.common.modelPlaceholder"),
              options: modelOptionsFor(bulkDraft.providerID),
              w: 270,
              onChange: view.Handler(function (event) { onBulkModelChange(event.value || "") }),
            }),
            ui.select({
              key: "profile-bulk-effort-select",
              value: bulkDraft.reasoningEffort || "",
              placeholder: "—",
              options: effortOptionsForDraft(bulkDraft),
              w: 100,
              onChange: view.Handler(function (event) { onBulkEffortChange(event.value || "") }),
            }),
          ]),
          ui.button({
            text: t("profile.settings.bulkDefault.button"),
            disabled: !bulkDraft.providerID || !bulkDraft.modelID,
            onPress: view.Handler(function () { applyBulkModelToAll() }),
          }),
        ]),
      ),
      ui.settingsRow(
        {
          id: "profile-bulk-copy",
          title: t("profile.settings.bulkCopy.title"),
          description: t("profile.settings.bulkCopy.description"),
        },
        ui.row({ gap: ROW_GAP, align: "center", w: "full", maxW: ROW_MAX_W, wrap: true }, [
          ui.select({
            key: "profile-bulk-copy-source",
            value: copySource || undefined,
            placeholder: t("profile.settings.bulkCopy.sourcePlaceholder"),
            options: agents.map(function (a) { return { value: a.name, label: a.name } }),
            w: 220,
            onChange: view.Handler(function (event) { copySource = event.value || ""; fire() }),
          }),
          ui.button({
            text: t("profile.settings.bulkCopy.button"),
            onPress: view.Handler(function () { copyFromAgent() }),
          }),
        ]),
      ),
    ].concat(agentRows).concat([
      ui.settingsRow(
        {
          id: "profile-default-only",
          title: t("profile.settings.defaultOnly.title"),
          description: t("profile.settings.defaultOnly.description"),
        },
        ui.switch({
          checked: defaultOnly,
          onChange: view.Handler(function (event) { defaultOnly = event.checked === true; fire() }),
        }),
      ),
      ui.settingsRow(
        {
          id: "profile-apply",
          title: t("profile.settings.apply.title"),
          description: t("profile.settings.apply.description"),
        },
        ui.button({
          text: t("profile.common.apply"),
          variant: "contrast",
          onPress: view.Handler(async function () { await applyDrafts() }),
        }),
      ),
    ])

    const rowsIndicator = [
      ui.settingsRow(
        {
          id: "profile-indicator",
          title: t("profile.settings.indicator.title"),
          description: t("profile.settings.indicator.description"),
        },
        ui.select({
          key: "profile-indicator-select",
          value: indicator,
          placeholder: t("profile.indicator.panel"),
          options: indicatorOptions(),
          w: 260,
          onChange: view.Handler(async function (event) { await updateIndicator(event.value || "panel") }),
        }),
      ),
    ]

    const children = []
    if (loadError) {
      children.push(ui.text(loadError, { size: 12, color: "status-danger", wrap: true }))
    }
    children.push(
      ui.settingsList({ title: t("profile.settings.sectionProfiles"), w: "full" }, rowsProfiles),
      ui.settingsList({ title: t("profile.settings.sectionProvider"), w: "full" }, rowsModels),
      ui.settingsList({ title: t("profile.settings.sectionManage"), w: "full" }, rowsManage),
      ui.settingsList({ title: t("profile.settings.sectionIndicator"), w: "full" }, rowsIndicator),
    )
    return ui.col({ w: "full", pad: 16, gap: 16, align: "stretch" }, children)
  }

  function buildPanel(view, props) {
    const name = current || t("profile.common.custom")
    const items = profiles.length
      ? ui.each(
          profiles,
          function (p) { return p.name },
          function () { return redraw.Version() },
          function (p) {
            const label =
              p.label +
              (current === p.name ? t("profile.common.currentSuffix") : "") +
              (p.valid ? "" : t("profile.common.invalidSuffix"))
            return ui.row({ w: "full", gap: 8, align: "center", justify: "between" }, [
              ui.col({ gap: 2, grow: 1, shrink: true }, [
                ui.text(label, { size: 13, noWrap: true, truncate: true }),
                ui.text(p.valid ? p.name : p.error || t("profile.common.invalid"), {
                  size: 11,
                  color: "text-weak",
                  noWrap: true,
                  truncate: true,
                }),
              ]),
              ui.button({
                text: t("profile.common.apply"),
                size: "small",
                disabled: !p.valid || current === p.name,
                onPress: view.Handler(async function () { await selectProfileByName(p.name) }),
              }),
            ])
          },
        )
      : [ui.text(t("profile.error.noProfilesTitle"), { size: 12, color: "text-weak" })]

    return ui.col({ w: "full", pad: 12, gap: 12, align: "stretch" }, [
      ui.col({ gap: 2 }, [
        ui.text(t("profile.panel.title", { name: name }), { weight: "semibold", wrap: true }),
        ui.text(t("profile.panel.subtitle"), { size: 11, color: "text-weak" }),
      ]),
      ui.col({ gap: 8, w: "full" }, items),
      ui.button({
        text: t("profile.common.refresh"),
        variant: "ghost",
        onPress: view.Handler(async function () { await refreshAll() }),
      }),
    ])
  }

  ctx.AddCommand({
    id: "profile",
    get title() { return t("profile.command.title") },
    get description() { return t("profile.command.description") },
    get group() { return t("profile.command.group") },
    slash: { name: "profile", arguments: true },
    run: function (input) { return runProfileCommand(input) },
  })

  ctx.AddSettingsPage({
    id: "profile",
    get title() { return t("profile.settings.title") },
    get description() { return t("profile.settings.description") },
    icon: "server",
    get entries() { return settingsEntries() },
    render: function (view) {
      return view.Memo("profile-settings-page", redraw.Version(), function () { return buildSettings(view) })
    },
    renderActions: function (view) {
      return ui.button({
        text: t("profile.common.refresh"),
        icon: "refresh",
        variant: "ghost",
        size: "small",
        onPress: view.Handler(async function () { await refreshAll() }),
      })
    },
  })

  ctx.AddPanel({
    id: "profile",
    get title() { return t("profile.panel.tabTitle") },
    icon: "server",
    enabled: function () { redraw.Version(); return indicator === "panel" },
    render: function (view, props) {
      return view.Memo("profile-panel", String(props.sessionId) + ":" + redraw.Version(), function () {
        return buildPanel(view, props)
      })
    },
  })

  ctx.AddComposerPill({
    id: "profile",
    order: 0,
    show: function () {
      redraw.Version()
      if (indicator !== "composerPill") return null
      const list = profiles
      if (!list.length) return null
      const rows = list.map(function (p) {
        const row = {
          id: p.name,
          label:
            p.label +
            (current === p.name ? t("profile.common.currentSuffix") : "") +
            (p.valid ? "" : t("profile.common.invalidSuffix")),
          detail: p.valid ? p.name : t("profile.common.invalid"),
          run: function () {
            if (p.valid) {
              void selectProfileByName(p.name)
            } else {
              Toast.Show({
                variant: "error",
                title: t("profile.error.invalidProfile", { name: p.name }),
                description: p.error || t("profile.common.invalid"),
              })
            }
          },
        }
        if (p.valid) {
          if (current === p.name) row.tone = "success"
        } else {
          row.tone = "danger"
        }
        return row
      })
      return {
        label: current || t("profile.common.custom"),
        title: t("profile.common.profilesTitle"),
        rows: rows,
      }
    },
  })

  ctx.AddSlot({
    id: "profile-bottom",
    at: "window.bottom",
    order: 10,
    render: function (view, props) {
      if (indicator !== "windowBottom") return null
      return view.Memo("profile-bottom-strip", String(props.width) + ":" + redraw.Version(), function () {
        return ui.row({ w: "full", gap: 8, align: "center", justify: "start", pad: 4 }, [
          ui.button({
            text: t("profile.bottom.label", { name: current || t("profile.common.custom") }),
            variant: "ghost",
            size: "small",
            onPress: view.Handler(function () { Layout.OpenSettings("profile") }),
          }),
          ui.text(t("profile.bottom.hint"), { size: 11, color: "text-weak" }),
        ])
      })
    },
  })

  ctx.AddSlot({
    id: "profile-panel-end",
    at: "session.panel.end",
    order: 10,
    render: function (view, props) {
      if (indicator !== "panelEnd") return null
      return view.Memo("profile-panel-end", String(props.sessionId) + ":" + redraw.Version(), function () {
        return ui.button({
          text: current || t("profile.common.custom"),
          variant: "ghost",
          size: "small",
          onPress: view.Handler(function () {
            if (!Commands.Run(ctx.id + ".profile")) void openProfileDialog()
          }),
        })
      })
    },
  })

  try {
    const changed = Server.OnEvent("rpc.profile.changed")
    changed.Connect(function () { void refreshAll() })
    Server.Connected.Connect(function (connected) {
      if (connected) void refreshAll()
    })
  } catch (err) {
    console.error("[profile] rpc event subscription failed: " + errorText(err))
  }

  refreshAll().catch(function (err) {
    console.error("[profile] initial refresh failed: " + errorText(err))
  })
})
