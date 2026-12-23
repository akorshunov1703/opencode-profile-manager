import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

// The helpers live inside the self-contained gui/init.js; evaluate that real file with the
// GUI host's virtual modules stubbed and expose the module-scope helpers for these tests.
const INIT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "gui", "init.js")
const source =
  fs.readFileSync(INIT, "utf8") +
  "\nmodule.exports = { splitRef, parseRef, filterModelOptions, applyProviderToDraft, applyProviderToDrafts, validatePatch, validateProfileShape, agentGroup }\n"
const guiModule = { exports: {} }
const factory = new Function("require", "module", "exports", source)
factory(
  function (id) {
    if (id === "@opencode/plugin") return { defineWindow: function (def) { return def } }
    if (id === "@opencode/ui") return {}
    throw new Error("module not found: " + JSON.stringify(id))
  },
  guiModule,
  guiModule.exports,
)
const {
  splitRef,
  parseRef,
  filterModelOptions,
  applyProviderToDraft,
  applyProviderToDrafts,
  validatePatch,
  validateProfileShape,
  agentGroup,
} = guiModule.exports

const PROVIDERS = [
  {
    id: "p1",
    name: "P1",
    models: [
      { id: "m1", label: "P1 M1", variants: ["low", "high"], modalities: ["text", "image"] },
      { id: "m2", label: "P1 M2", variants: [] },
    ],
  },
  { id: "p2", name: "P2", models: [{ id: "m1", label: "P2 M1", variants: null }] },
]

test("splitRef and parseRef split provider/model and optional variant", () => {
  assert.deepEqual(splitRef("p1/deep/model"), { providerID: "p1", modelID: "deep/model" })
  assert.equal(splitRef("no-slash"), null)
  assert.equal(splitRef("p1/"), null)
  assert.deepEqual(parseRef("p1/m1#high"), { providerID: "p1", modelID: "m1", variant: "high" })
  assert.deepEqual(parseRef("p1/m1"), { providerID: "p1", modelID: "m1", variant: null })
  assert.equal(parseRef("p1/m1#"), null)
})

test("filterModelOptions filters by search text, favorites, and adds capability markers", () => {
  const p1 = PROVIDERS[0]
  assert.deepEqual(filterModelOptions(p1, {}).map((o) => o.value), ["m1", "m2"])
  assert.match(filterModelOptions(p1, {}).find((o) => o.value === "m1").label, / \[image\]$/)
  assert.deepEqual(filterModelOptions(p1, { query: "m2" }).map((o) => o.value), ["m2"])
  assert.deepEqual(filterModelOptions(p1, { query: "p1 m1" }).map((o) => o.value), ["m1"])
  assert.deepEqual(filterModelOptions(p1, { favoritesOnly: true, favorites: ["p1/m2"] }).map((o) => o.value), ["m2"])
  assert.deepEqual(filterModelOptions(null, {}), [])
})

test("applyProviderToDraft keeps a valid model, falls back to the first model, and drops invalid effort", () => {
  assert.deepEqual(
    applyProviderToDraft(PROVIDERS, { providerID: "p2", modelID: "m1", reasoningEffort: "high" }, "p1"),
    { providerID: "p1", modelID: "m1", reasoningEffort: "high" },
  )
  assert.deepEqual(
    applyProviderToDraft(PROVIDERS, { providerID: "p1", modelID: "m2", reasoningEffort: null }, "p2"),
    { providerID: "p2", modelID: "m1", reasoningEffort: null },
  )
  // p2/m1 declares no variants (null): the effort is kept and flagged by validation.
  assert.deepEqual(
    applyProviderToDraft(PROVIDERS, { providerID: "p1", modelID: "m1", reasoningEffort: "high" }, "p2"),
    { providerID: "p2", modelID: "m1", reasoningEffort: "high" },
  )
  // p1/m1 declares variants and "max" is not one of them: dropped.
  assert.deepEqual(
    applyProviderToDraft(PROVIDERS, { providerID: "p1", modelID: "m1", reasoningEffort: "max" }, "p1"),
    { providerID: "p1", modelID: "m1", reasoningEffort: null },
  )
  assert.deepEqual(applyProviderToDraft(PROVIDERS, null, "p1"), { providerID: "p1", modelID: "m1", reasoningEffort: null })
})

test("validatePatch is empty for a clean patch and flags provider, model, variant and legacy refs", () => {
  const clean = {
    model: "p1/m2",
    agent: { coder: { model: "p1/m1", reasoningEffort: "high" }, compaction: { model: "p2/m1" } },
  }
  assert.deepEqual(validatePatch(clean, PROVIDERS), [])

  const warnings = validatePatch(
    {
      model: "p9/m1",
      agent: {
        a: { model: "p1/zzz" },
        b: { model: "p1/m1", reasoningEffort: "ultra" },
        c: { model: "bare-model#low" },
      },
    },
    PROVIDERS,
  )
  assert.equal(warnings.length, 4)
  assert.deepEqual(validatePatch({ model: "p1/m1#high" }, PROVIDERS), [{ key: "profile.warning.rootVariant", args: {} }])
  const byKey = (key) => warnings.find((w) => w.key === key)
  assert.deepEqual(byKey("profile.warning.providerUnavailable").args, { label: null, provider: "p9" })
  assert.deepEqual(byKey("profile.warning.modelUnavailable").args, { label: "a", provider: "p1", model: "zzz" })
  assert.deepEqual(byKey("profile.warning.unknownVariant").args, { label: "b", variant: "ultra", ref: "p1/m1" })
  assert.deepEqual(byKey("profile.warning.invalidRef").args, { label: "c", ref: "bare-model#low" })
})

test("applyProviderToDrafts reports rows whose model was substituted", () => {
  const kept = applyProviderToDrafts(
    PROVIDERS,
    [
      { name: "keep", draft: { providerID: "p2", modelID: "m1", reasoningEffort: null } },
      { name: "same", draft: { providerID: "p1", modelID: "m2", reasoningEffort: null } },
    ],
    "p1",
  )
  assert.deepEqual(kept.drafts.keep, { providerID: "p1", modelID: "m1", reasoningEffort: null })
  assert.deepEqual(kept.drafts.same, { providerID: "p1", modelID: "m2", reasoningEffort: null })
  assert.deepEqual(kept.replaced, [])

  const swapped = applyProviderToDrafts(
    PROVIDERS,
    [{ name: "x", draft: { providerID: "p1", modelID: "m2", reasoningEffort: null } }],
    "p2",
  )
  assert.deepEqual(swapped.replaced, [{ name: "x", providerID: "p2", from: "m2", to: "m1" }])
})

test("validateProfileShape accepts the profile shape and reports clear errors", () => {
  assert.deepEqual(validateProfileShape({ model: "p1/m1", agent: { compaction: { model: "p1/m1" } } }), { ok: true })
  assert.deepEqual(validateProfileShape(null), { ok: false, errorKey: "profile.import.error.notObject", errorArgs: {} })
  assert.equal(validateProfileShape([]).errorKey, "profile.import.error.notObject")
  assert.equal(validateProfileShape({ agent: {} }).errorKey, "profile.import.error.model")
  assert.equal(validateProfileShape({ model: "p1/m1", agent: [] }).errorKey, "profile.import.error.agentObject")
  assert.equal(
    validateProfileShape({ model: "p1/m1", agent: { a: { model: "p1/m1" } } }).errorKey,
    "profile.import.error.compactionRequired",
  )
  assert.equal(
    validateProfileShape({ model: "p1/m1", agent: { compaction: { model: "p1/m1" }, a: [] } }).errorKey,
    "profile.import.error.entryObject",
  )
  assert.equal(
    validateProfileShape({ model: "p1/m1", agent: { compaction: { model: "p1/m1" }, a: { model: "nope" } } }).errorKey,
    "profile.import.error.entryModel",
  )
  assert.equal(
    validateProfileShape({
      model: "p1/m1",
      agent: { compaction: { model: "p1/m1" }, a: { model: "p1/m1", reasoningEffort: "" } },
    }).errorKey,
    "profile.import.error.reasoningEffort",
  )
  assert.equal(
    validateProfileShape({
      model: "p1/m1",
      agent: { compaction: { model: "p1/m1" }, a: { model: "p1/m1", reasoningEffort: null } },
    }).errorKey,
    "profile.import.error.reasoningEffort",
  )
})

test("agentGroup classifies primary, subagent and system agents", () => {
  assert.equal(agentGroup({ name: "coder", source: "md", mode: "primary" }), "primary")
  assert.equal(agentGroup({ name: "coder", source: "md" }), "primary")
  assert.equal(agentGroup({ name: "explore", source: "md", mode: "subagent" }), "subagent")
  assert.equal(agentGroup({ name: "compaction", source: "config" }), "system")
  assert.equal(agentGroup({ name: "odd", source: "config", mode: "subagent" }), "system")
})
