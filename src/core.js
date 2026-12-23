export const pathKey = (p) => p.join("\u0000")

const FAVORITE_REF_RE = /^[^/]+\/.+$/
const FAVORITES_LIMIT = 500

export function validateFavorites(value, limit = FAVORITES_LIMIT) {
  if (!Array.isArray(value) || value.length > limit) return null
  const out = []
  for (const item of value) {
    if (typeof item !== "string" || item.length < 3 || item.length > 200 || !FAVORITE_REF_RE.test(item)) return null
    if (!out.includes(item)) out.push(item)
  }
  return out
}

export function splitModel(ref) {
  if (typeof ref !== "string" || ref.trim() !== ref || /\s/.test(ref)) return null
  const i = ref.indexOf("/")
  if (i <= 0 || i === ref.length - 1) return null
  return { providerID: ref.slice(0, i), modelID: ref.slice(i + 1) }
}

export function splitModelWithVariant(ref) {
  if (typeof ref !== "string" || ref.trim() !== ref || /\s/.test(ref)) return null
  const hash = ref.indexOf("#")
  const base = hash >= 0 ? ref.slice(0, hash) : ref
  const variant = hash >= 0 ? ref.slice(hash + 1) : null
  if (hash >= 0 && variant === "") return null
  const parsed = splitModel(base)
  if (!parsed) return null
  return { providerID: parsed.providerID, modelID: parsed.modelID, variant }
}

export function locateStringTargets(text, targetPaths) {
  const wanted = new Map(targetPaths.map((p) => [pathKey(p), []]))
  let i = 0
  const len = text.length
  function fail(msg) {
    throw new Error(msg + " at offset " + i)
  }
  function skipTrivia() {
    while (i < len) {
      const c = text[i]
      if (c === " " || c === "\n" || c === "\r" || c === "\t" || c === "\ufeff") {
        i++
        continue
      }
      if (c === "/" && text[i + 1] === "/") {
        i += 2
        while (i < len && text[i] !== "\n") i++
        continue
      }
      if (c === "/" && text[i + 1] === "*") {
        i += 2
        while (i < len && !(text[i] === "*" && text[i + 1] === "/")) i++
        i += 2
        continue
      }
      break
    }
  }
  function parseString() {
    skipTrivia()
    if (text[i] !== '"') fail("Expected string")
    const start = i
    i++
    while (i < len) {
      const c = text[i]
      if (c === "\\") {
        i += 2
        continue
      }
      if (c === '"') {
        i++
        break
      }
      i++
    }
    if (text[i - 1] !== '"') fail("Unterminated string")
    const raw = text.slice(start, i)
    let value
    try {
      value = JSON.parse(raw)
    } catch {
      fail("Invalid JSON string")
    }
    return { value, start, end: i }
  }
  function parseObject(curPath) {
    i++
    skipTrivia()
    if (text[i] === "}") {
      i++
      return
    }
    while (true) {
      skipTrivia()
      if (text[i] === "}") {
        i++
        return
      }
      const key = parseString()
      skipTrivia()
      if (text[i] !== ":") fail("Expected :")
      i++
      parseValue([...curPath, key.value])
      skipTrivia()
      if (text[i] === ",") {
        i++
        continue
      }
      if (text[i] === "}") {
        i++
        return
      }
      fail("Expected , or }")
    }
  }
  function parseArray(curPath) {
    i++
    skipTrivia()
    if (text[i] === "]") {
      i++
      return
    }
    while (true) {
      skipTrivia()
      if (text[i] === "]") {
        i++
        return
      }
      parseValue([...curPath, "[]"])
      skipTrivia()
      if (text[i] === ",") {
        i++
        continue
      }
      if (text[i] === "]") {
        i++
        return
      }
      fail("Expected , or ]")
    }
  }
  function parseValue(curPath) {
    skipTrivia()
    const c = text[i]
    if (c === '"') {
      const s = parseString()
      const key = pathKey(curPath)
      if (wanted.has(key)) wanted.get(key).push({ innerStart: s.start + 1, innerEnd: s.end - 1, value: s.value })
      return
    }
    if (c === "{") {
      parseObject(curPath)
      return
    }
    if (c === "[") {
      parseArray(curPath)
      return
    }
    const start = i
    while (i < len && !",}] \t\r\n".includes(text[i])) i++
    if (i === start) fail("Unexpected token")
  }
  skipTrivia()
  if (text[i] !== "{") fail("Expected top-level object")
  parseValue([])
  skipTrivia()
  return wanted
}

export function replaceStringSpans(text, replacements) {
  let out = text
  const sorted = [...replacements].sort((a, b) => b.innerStart - a.innerStart)
  for (const r of sorted) {
    const escaped = JSON.stringify(r.value).slice(1, -1)
    out = out.slice(0, r.innerStart) + escaped + out.slice(r.innerEnd)
  }
  return out
}

export function parseFrontmatterModel(text) {
  const open = /^---\r?\n/.exec(text)
  if (!open) return { error: "missing frontmatter" }
  const fmStart = open[0].length
  const rest = text.slice(fmStart)
  const close = /^---(?=\r?\n|$)/m.exec(rest)
  if (!close) return { error: "missing closing frontmatter delimiter" }
  const fmEnd = fmStart + close.index
  const fm = text.slice(fmStart, fmEnd)
  const lines = fm.split("\n")
  const modelLines = []
  lines.forEach((line, idx) => {
    if (line.startsWith("model:")) modelLines.push(idx)
  })
  if (modelLines.length !== 1) {
    return { error: "expected exactly one model: line in frontmatter, found " + modelLines.length }
  }
  const line = lines[modelLines[0]]
  return {
    value: line.slice("model:".length).replace(/\r$/, "").trim(),
    fmStart,
    fmEnd,
    lines,
    lineIndex: modelLines[0],
  }
}

export function parseFrontmatterMode(text) {
  if (typeof text !== "string") return null
  const open = /^---\r?\n/.exec(text)
  if (!open) return null
  const rest = text.slice(open[0].length)
  const close = /^---(?=\r?\n|$)/m.exec(rest)
  if (!close) return null
  for (const raw of rest.slice(0, close.index).split("\n")) {
    const m = /^mode:\s*(.*)$/.exec(raw.replace(/\r$/, ""))
    if (!m) continue
    const value = m[1].trim().replace(/^["']|["']$/g, "")
    return value === "" ? null : value
  }
  return null
}

export function replaceFrontmatterModel(text, newValue) {
  const parsed = parseFrontmatterModel(text)
  if (parsed.error) return parsed
  const lines = parsed.lines.slice()
  const cr = lines[parsed.lineIndex].endsWith("\r") ? "\r" : ""
  lines[parsed.lineIndex] = "model: " + newValue + cr
  const newFm = lines.join("\n")
  return { text: text.slice(0, parsed.fmStart) + newFm + text.slice(parsed.fmEnd) }
}
