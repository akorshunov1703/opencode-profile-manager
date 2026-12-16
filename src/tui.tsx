import { Plugin } from "@opencode/plugin/tui"
import { ProfileRpc } from "./rpc.js"

function errorText(err) {
  if (!err) return "Unknown error"
  if (typeof err === "string") return err
  if (typeof err === "object" && err.message) return String(err.message)
  return String(err)
}

export default Plugin.define({
  id: "profile.tui",
  async setup(context) {
    const rpc = () => context.client.rpc(ProfileRpc)
    const [profileState, updateProfile] = context.storage.memory("profile", { initial: { name: "" } })
    let cachedProfiles = []

    function showToast(title, message, variant = "info") {
      context.ui.toast.show({ title, message, variant })
    }

    async function fetchProfiles() {
      const res = await rpc().list({})
      cachedProfiles = res.profiles || []
      return { profiles: cachedProfiles, current: res.current ?? null }
    }

    async function refresh() {
      try {
        const res = await fetchProfiles()
        updateProfile((draft) => {
          draft.name = res.current || ""
        })
        return res
      } catch (err) {
        console.error("[profile.tui] refresh failed: " + errorText(err))
        return null
      }
    }

    async function selectProfile(name) {
      const meta = cachedProfiles.find((p) => p.name === name)
      if (meta && !meta.valid) {
        showToast("Невалидный профиль: " + name, meta.error || "invalid profile", "error")
        return
      }
      try {
        const res = await rpc().select({ name })
        const changed = res.changed || []
        showToast(
          "Profiles",
          changed.length ? "Профиль применён: " + name : "Профиль уже применён: " + name,
          "success",
        )
        await refresh()
      } catch (err) {
        showToast("Не удалось применить профиль " + name, errorText(err), "error")
      }
    }

    async function openProfileDialog() {
      let res
      try {
        res = await fetchProfiles()
      } catch (err) {
        showToast("Не удалось загрузить профили", errorText(err), "error")
        return
      }
      if (!res.profiles.length) {
        showToast("Профили не найдены", "В каталоге profiles нет профилей", "error")
        return
      }
      const picked = await context.ui.dialog.select({
        title: "Profiles",
        placeholder: "Выберите профиль",
        current: res.current ?? undefined,
        options: res.profiles.map((p) => ({
          title: p.label + (p.name === res.current ? " (current)" : ""),
          value: p.name,
          description: p.valid
            ? p.description
              ? p.description + " — " + p.name
              : p.name
            : p.error || "invalid profile",
          disabled: !p.valid,
        })),
      })
      if (!picked) return
      const target = res.profiles.find((p) => p.name === picked)
      if (!target || !target.valid) {
        showToast("Невалидный профиль: " + picked, (target && target.error) || "invalid profile", "error")
        return
      }
      await selectProfile(picked)
    }

    async function runProfileCommand(input) {
      const arg = typeof input === "string" ? input.trim() : ""
      if (!arg) {
        await openProfileDialog()
        return
      }
      let res
      try {
        res = await fetchProfiles()
      } catch (err) {
        showToast("Не удалось загрузить профили", errorText(err), "error")
        return
      }
      const lower = arg.toLowerCase()
      const target =
        res.profiles.find((p) => p.name.toLowerCase() === lower) ||
        res.profiles.find((p) => p.label.toLowerCase() === lower)
      if (!target) {
        showToast(
          "Профиль не найден: " + arg,
          res.profiles.length ? "Доступно: " + res.profiles.map((p) => p.name).join(", ") : "Профили не найдены",
          "error",
        )
        return
      }
      if (!target.valid) {
        showToast("Невалидный профиль: " + target.name, target.error || "invalid profile", "error")
        return
      }
      await selectProfile(target.name)
    }

    context.keymap.layer(() => ({
      mode: "global",
      priority: 10,
      commands: [
        {
          id: "profile.tui.select",
          title: "Профиль моделей",
          description: "Выбрать профиль моделей",
          group: "Profiles",
          palette: true,
          slash: { name: "profile", arguments: true },
          run: (input) => runProfileCommand(input),
        },
      ],
    }))

    const disposeSlot = context.ui.slot({
      append: "sidebar.footer",
      render: () => <text>Profile: {profileState.name || "custom"}</text>,
    })

    await refresh()

    let unsubscribe
    try {
      const client = rpc()
      if (client && client.events && typeof client.events.on === "function") {
        unsubscribe = client.events.on("changed", () => {
          void refresh()
        })
      }
    } catch (err) {
      console.error("[profile.tui] rpc event subscription failed: " + errorText(err))
    }

    return () => {
      if (typeof disposeSlot === "function") disposeSlot()
      if (typeof unsubscribe === "function") unsubscribe()
    }
  },
})
