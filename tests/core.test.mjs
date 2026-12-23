import test from "node:test"
import assert from "node:assert/strict"
import {
  pathKey,
  splitModel,
  splitModelWithVariant,
  locateStringTargets,
  replaceStringSpans,
  parseFrontmatterModel,
  parseFrontmatterMode,
  replaceFrontmatterModel,
  validateFavorites,
} from "../src/core.js"

const TOP = ["model"]
const COMP = ["agents", "compaction", "model"]

test("locateStringTargets handles // and /* */ comments around target keys", () => {
  const text = [
    "{",
    "  // top-level comment before model",
    '  "model": "commandcode/deepseek/deepseek-v4.1-flash",',
    "  /* block comment */",
    '  "agents": {',
    '    // compaction comment',
    '    "compaction": {',
    '      /* inner */ "model": "opencode-go/deepseek-v4.1-flash"',
    "    }",
    "  }",
    "}",
  ].join("\n")
  const found = locateStringTargets(text, [TOP, COMP])
  assert.equal(found.get(pathKey(TOP)).length, 1)
  assert.equal(found.get(pathKey(TOP))[0].value, "commandcode/deepseek/deepseek-v4.1-flash")
  assert.equal(found.get(pathKey(COMP)).length, 1)
  assert.equal(found.get(pathKey(COMP))[0].value, "opencode-go/deepseek-v4.1-flash")

  const next = replaceStringSpans(text, [
    { ...found.get(pathKey(TOP))[0], value: "opencode-go/deepseek-v4.1-flash" },
    { ...found.get(pathKey(COMP))[0], value: "commandcode/deepseek/deepseek-v4.1-flash" },
  ])
  assert.match(next, /\/\/ top-level comment before model/)
  assert.match(next, /\/\* block comment \*\//)
  assert.match(next, /\/\/ compaction comment/)
  assert.match(next, /\/\* inner \*\//)
  assert.match(next, /"model": "opencode-go\/deepseek-v4.1-flash"/)
  assert.match(next, /"compaction": \{\n\s*\/\* inner \*\/ "model": "commandcode\/deepseek\/deepseek-v4.1-flash"/)
})

test("locateStringTargets counts duplicate and missing keys", () => {
  const dup = '{"model":"a/b","model":"c/d"}'
  const foundDup = locateStringTargets(dup, [TOP])
  assert.equal(foundDup.get(pathKey(TOP)).length, 2)

  const missing = '{"other":1,"agents":{"compaction":{}}}'
  const foundMissing = locateStringTargets(missing, [TOP, COMP])
  assert.equal(foundMissing.get(pathKey(TOP)).length, 0)
  assert.equal(foundMissing.get(pathKey(COMP)).length, 0)
})

test("locateStringTargets and replaceStringSpans preserve CRLF", () => {
  const text = '{\r\n  // comment\r\n  "model": "a/b",\r\n  "x": 1\r\n}\r\n'
  const found = locateStringTargets(text, [TOP])
  const match = found.get(pathKey(TOP))[0]
  assert.equal(match.value, "a/b")
  const next = replaceStringSpans(text, [{ ...match, value: "c/d" }])
  assert.equal(next, '{\r\n  // comment\r\n  "model": "c/d",\r\n  "x": 1\r\n}\r\n')
})

test("escaped quotes in string values are decoded and re-encoded", () => {
  const text = '{"model":"provider/a\\\"quoted\\\"b"}'
  const found = locateStringTargets(text, [TOP])
  const match = found.get(pathKey(TOP))[0]
  assert.equal(match.value, 'provider/a"quoted"b')
  const next = replaceStringSpans(text, [{ ...match, value: 'provider/x"y"' }])
  assert.equal(JSON.parse(next).model, 'provider/x"y"')
})

test("splitModel supports nested slash in modelID", () => {
  assert.deepEqual(splitModel("commandcode/deepseek/deepseek-v4.1-flash"), {
    providerID: "commandcode",
    modelID: "deepseek/deepseek-v4.1-flash",
  })
  assert.deepEqual(splitModel("opencode-go/deepseek-v4.1-flash"), {
    providerID: "opencode-go",
    modelID: "deepseek-v4.1-flash",
  })
  assert.equal(splitModel("no-slash"), null)
  assert.equal(splitModel("/empty-provider"), null)
  assert.equal(splitModel("empty-model/"), null)
  assert.equal(splitModel("a/b c"), null)
})

test("splitModelWithVariant parses optional variant", () => {
  assert.deepEqual(splitModelWithVariant("commandcode/z-ai/glm-5.3-flash#high"), {
    providerID: "commandcode",
    modelID: "z-ai/glm-5.3-flash",
    variant: "high",
  })
  assert.deepEqual(splitModelWithVariant("opencode-go/deepseek-v4.1-flash"), {
    providerID: "opencode-go",
    modelID: "deepseek-v4.1-flash",
    variant: null,
  })
  assert.equal(splitModelWithVariant("opencode-go/deepseek-v4.1-flash#"), null)
})

test("parseFrontmatterModel errors without model line and with duplicate model lines", () => {
  const noModel = "---\ndescription: test\nmode: subagent\n---\nbody\n"
  const parsedNo = parseFrontmatterModel(noModel)
  assert.match(parsedNo.error, /expected exactly one model:/)

  const twoModels =
    "---\ndescription: test\nmodel: a/b#low\nmodel: c/d#high\n---\nbody\n"
  const parsedTwo = parseFrontmatterModel(twoModels)
  assert.match(parsedTwo.error, /found 2/)

  assert.match(replaceFrontmatterModel(noModel, "a/b").error, /expected exactly one model:/)
  assert.match(replaceFrontmatterModel(twoModels, "a/b").error, /found 2/)
})

test("parseFrontmatterMode reads mode from frontmatter and tolerates quotes, CRLF and missing values", () => {
  assert.equal(parseFrontmatterMode("---\ndescription: x\nmode: subagent\nmodel: a/b\n---\nbody\n"), "subagent")
  assert.equal(parseFrontmatterMode("---\r\nmode: \"primary\"\r\n---\r\n"), "primary")
  assert.equal(parseFrontmatterMode("---\nmode:\n---\n"), null)
  assert.equal(parseFrontmatterMode("---\nmodel: a/b\n---\n"), null)
  assert.equal(parseFrontmatterMode("no frontmatter"), null)
})

test("replaceFrontmatterModel replaces only model line and preserves rest of frontmatter", () => {
  const text = [
    "---",
    'description: "keep me"',
    "mode: subagent",
    "model: commandcode/z-ai/glm-5.3-flash#high",
    "steps: 20",
    "permissions:",
    "  - action: read",
    "---",
    "body line",
    "",
  ].join("\n")
  const parsed = parseFrontmatterModel(text)
  assert.equal(parsed.value, "commandcode/z-ai/glm-5.3-flash#high")
  const replaced = replaceFrontmatterModel(text, "opencode-go/deepseek-v4.1-flash#low")
  assert.equal(replaced.error, undefined)
  assert.equal(
    replaced.text,
    [
      "---",
      'description: "keep me"',
      "mode: subagent",
      "model: opencode-go/deepseek-v4.1-flash#low",
      "steps: 20",
      "permissions:",
      "  - action: read",
      "---",
      "body line",
      "",
    ].join("\n"),
  )
})

test("replaceFrontmatterModel preserves CRLF and parses model value", () => {
  const text = "---\r\ndescription: crlf\r\nmodel: commandcode/deepseek/deepseek-v4.1-flash#high\r\n---\r\nbody\r\n"
  const parsed = parseFrontmatterModel(text)
  assert.equal(parsed.value, "commandcode/deepseek/deepseek-v4.1-flash#high")
  const replaced = replaceFrontmatterModel(text, "opencode-go/deepseek-v4.1-flash")
  assert.equal(
    replaced.text,
    "---\r\ndescription: crlf\r\nmodel: opencode-go/deepseek-v4.1-flash\r\n---\r\nbody\r\n",
  )
})

test("validateFavorites accepts provider/model refs, dedupes, and rejects bad input", () => {
  assert.deepEqual(
    validateFavorites(["commandcode/deepseek/deepseek-v4.1-flash", "opencode-go/deepseek-v4.1-flash", "commandcode/deepseek/deepseek-v4.1-flash"]),
    ["commandcode/deepseek/deepseek-v4.1-flash", "opencode-go/deepseek-v4.1-flash"],
  )
  assert.deepEqual(validateFavorites([]), [])
  assert.equal(validateFavorites("a/b"), null)
  assert.equal(validateFavorites(["noslash"]), null)
  assert.equal(validateFavorites(["/model"]), null)
  assert.equal(validateFavorites(["provider/"]), null)
  assert.equal(validateFavorites([42]), null)
  assert.equal(validateFavorites(Array.from({ length: 501 }, (_, i) => "p/m" + i)), null)
})
