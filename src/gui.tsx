import { Command, SettingsPage, Panel, ComposerPill, Slot, Style, Plugin, createKeyed } from "@opencode/plugin/gui"
import { createSignal, createMemo, onMount, For, Show } from "solid-js"
import { ProfileRpc } from "./rpc.js"
import guiCss from "./gui.css?inline"

const INDICATOR_VALUES = ["panel", "composerPill", "windowBottom", "panelEnd", "tuiSidebar", "none"]
const FALLBACK_EFFORTS = ["low", "medium", "high", "max"]

function formatModel(model) {
  if (!model) return "—"
  return model.providerID + "/" + model.modelID + (model.variant ? "#" + model.variant : "")
}

const MESSAGES = {
  en: {
  "profile.common.apply": "Apply",
  "profile.common.cancel": "Cancel",
  "profile.common.save": "Save",
  "profile.common.delete": "Delete",
  "profile.common.duplicate": "Duplicate",
  "profile.common.rename": "Rename",
  "profile.common.exportJson": "Export JSON",
  "profile.common.refresh": "Refresh",
  "profile.common.done": "Done",
  "profile.common.applied": "Applied",
  "profile.common.noChanges": "No changes",
  "profile.common.alreadyApplied": "Already applied",
  "profile.common.custom": "custom",
  "profile.common.profileLabel": "Profile",
  "profile.common.profilesTitle": "Profiles",
  "profile.common.modelPlaceholder": "Model",
  "profile.common.invalid": "invalid",
  "profile.common.currentSuffix": " (current)",
  "profile.common.invalidSuffix": " — invalid",
  "profile.common.compactionSuffix": " (compaction)",
  "profile.common.unknownError": "Unknown error",
  "profile.indicator.panel": "Side panel",
  "profile.indicator.composerPill": "Pill above composer",
  "profile.indicator.windowBottom": "Bottom window strip",
  "profile.indicator.panelEnd": "Tab bar indicator",
  "profile.indicator.tuiSidebar": "TUI sidebar (TUI only)",
  "profile.indicator.none": "Don't show",
  "profile.preview.checkFailed": "Failed to preview changes",
  "profile.preview.noopTitle": "Already applied",
  "profile.preview.noopDescription": "No changes",
  "profile.preview.more": "… and {{count}} more",
  "profile.preview.files": "Files: {{count}}",
  "profile.preview.after": "Profile after: {{name}}",
  "profile.preview.confirmTitle": "Apply changes?",
  "profile.preview.confirmSelect": "Apply profile {{name}}?",
  "profile.preview.confirmApplyDefaultOnly": "Apply default model only?",
  "profile.preview.confirmApplyAgents": "Apply agent models?",
  "profile.error.invalidProfile": "Invalid profile: {{name}}",
  "profile.error.loadProfiles": "Failed to load profiles",
  "profile.error.loadIndicator": "Failed to load indicator",
  "profile.error.loadAgentsProviders": "Failed to load agents and providers",
  "profile.error.loadBackups": "Failed to load backups",
  "profile.error.loadSettingsTitle": "Failed to load profile settings",
  "profile.error.loadDataFallback": "Failed to load data",
  "profile.error.applyProfileFailed": "Failed to apply profile {{name}}",
  "profile.error.noProfilesTitle": "No profiles found",
  "profile.error.enterProfileName": "Enter a profile name",
  "profile.error.saveFailed": "Failed to save profile {{name}}",
  "profile.error.deleteFailed": "Failed to delete profile {{name}}",
  "profile.error.selectProfile": "Select a profile",
  "profile.error.duplicateFailed": "Failed to duplicate profile {{name}}",
  "profile.error.enterNewName": "Enter a new profile name",
  "profile.error.renameFailed": "Failed to rename profile {{name}}",
  "profile.error.copyJsonTitle": "Failed to copy JSON to clipboard",
  "profile.error.copyJsonDescription": "The profile JSON is ready ({{count}} characters), but the clipboard is unavailable",
  "profile.error.exportFailed": "Failed to export profile {{name}}",
  "profile.error.saveFavoritesFailed": "Failed to save favorites",
  "profile.error.noDefaultModelTitle": "No default model for the selected provider",
  "profile.error.noDefaultModelDescription": "Choose a default model for this provider",
  "profile.error.selectSourceAgent": "Select a source agent",
  "profile.error.sourceAgentNoModel": "The source agent has no model",
  "profile.error.revertFailed": "Failed to undo the change",
  "profile.error.selectDefaultModel": "Select a default model",
  "profile.error.applyDefaultFailed": "Failed to apply the default model",
  "profile.error.applyChangesFailed": "Failed to apply changes",
  "profile.error.saveIndicatorFailed": "Failed to save the indicator",
  "profile.error.profileNotFoundTitle": "Profile not found: {{name}}",
  "profile.error.availableProfiles": "Available: {{names}}",
  "profile.error.noChangesToApply": "No changes to apply",
  "profile.error.alreadyExistsTitle": "Profile already exists: {{name}}",
  "profile.error.alreadyExistsDescription": "Click \"Overwrite\" to replace it with the current state.",
  "profile.action.overwrite": "Overwrite",
  "profile.toast.profileApplied": "Profile applied: {{name}}",
  "profile.toast.saved": "Profile saved: {{name}}",
  "profile.toast.deleted": "Profile deleted: {{name}}",
  "profile.toast.duplicated": "Profile duplicated: {{name}}",
  "profile.toast.renamed": "Profile renamed: {{name}}",
  "profile.toast.exportedTitle": "Profile exported: {{name}}",
  "profile.toast.exportedDescription": "JSON copied to clipboard ({{count}} characters)",
  "profile.toast.defaultAppliedTitle": "Default model applied to all agents",
  "profile.toast.defaultAppliedDescription": "Click \"Apply\"",
  "profile.toast.copiedTitle": "Model copied to agents",
  "profile.toast.revertedTitle": "Change undone",
  "profile.toast.indicatorUpdated": "Profile indicator updated",
  "profile.favorites.add": "Add to favorites",
  "profile.favorites.remove": "Remove from favorites",
  "profile.effort.none": "no variants",
  "profile.settings.title": "Profiles",
  "profile.settings.description": "Model profiles, agent models and indicator",
  "profile.settings.sectionProfiles": "Profiles",
  "profile.settings.current.title": "Current profile",
  "profile.settings.current.description": "Applied immediately when selected",
  "profile.settings.current.placeholder": "custom (not a profile)",
  "profile.settings.current.valid": "Profile is valid",
  "profile.settings.current.invalid": "Invalid: {{error}}",
  "profile.settings.save.title": "Save current as profile",
  "profile.settings.save.description": "Snapshot of opencode.jsonc and agents/*.md models",
  "profile.settings.save.nameLabel": "Profile name",
  "profile.settings.revert.title": "Undo last change",
  "profile.settings.revert.lastBackup": "Last backup: {{time}}{{profile}}",
  "profile.settings.revert.noBackups": "No backups yet",
  "profile.settings.revert.description": "Restore state from backup {{time}}{{profile}}?",
  "profile.settings.revert.descriptionNoBackup": "Restore the latest backup?",
  "profile.settings.revert.profileNote": " (profile {{profile}})",
  "profile.settings.revert.confirm": "Undo change",
  "profile.settings.revert.cancel": "Don't undo",
  "profile.settings.sectionManage": "Profile management",
  "profile.settings.newName.title": "New profile name",
  "profile.settings.newName.description": "For a copy (empty — suffix -copy) or for rename",
  "profile.settings.duplicate.title": "Duplicate profile",
  "profile.settings.duplicate.description": "Create a copy of the selected profile",
  "profile.settings.rename.title": "Rename profile",
  "profile.settings.rename.description": "Rename the selected profile to the new name",
  "profile.settings.export.title": "Export JSON",
  "profile.settings.export.description": "Copy the selected profile's JSON to the clipboard",
  "profile.settings.delete.title": "Delete profile",
  "profile.settings.delete.rowDescription": "Delete the selected profile",
  "profile.settings.delete.confirm": "Delete profile {{name}}?",
  "profile.settings.sectionProvider": "Provider and agent models",
  "profile.settings.provider.title": "Provider",
  "profile.settings.provider.placeholder": "Select a provider",
  "profile.settings.search.title": "Model search",
  "profile.settings.search.description": "Filter model lists by id or name",
  "profile.settings.search.placeholder": "For example: deepseek",
  "profile.settings.favoritesOnly.title": "Favorites only",
  "profile.settings.favoritesOnly.description": "Show only favorite models of the current provider",
  "profile.settings.defaultModel.title": "Default model",
  "profile.settings.agentModelLabel": "Model {{name}}",
  "profile.settings.agentEffortLabel": "Effort {{name}}",
  "profile.settings.bulkDefault.title": "Default model for all agents",
  "profile.settings.bulkDefault.description": "Fill agent drafts",
  "profile.settings.bulkDefault.button": "To all agents",
  "profile.settings.bulkCopy.title": "Copy model from an agent",
  "profile.settings.bulkCopy.description": "Copy the model and effort to all other agents",
  "profile.settings.bulkCopy.sourceLabel": "Source agent",
  "profile.settings.bulkCopy.sourcePlaceholder": "Agent",
  "profile.settings.bulkCopy.button": "Copy",
  "profile.settings.defaultOnly.title": "Default model only",
  "profile.settings.defaultOnly.description": "Apply only the top-level model; agent drafts stay unchanged",
  "profile.settings.defaultOnly.label": "Default model only (leave agents untouched)",
  "profile.settings.apply.title": "Apply",
  "profile.settings.apply.description": "Apply agent drafts and the default model",
  "profile.settings.sectionIndicator": "Profile indicator",
  "profile.settings.indicator.title": "Where to show the indicator",
  "profile.settings.indicator.description": "The profile is shown in one selected place",
  "profile.settings.indicator.label": "Profile indicator",
  "profile.settings.entry.current.title": "Current profile",
  "profile.settings.entry.current.keywords": "profile current select",
  "profile.settings.entry.save.title": "Save current as profile",
  "profile.settings.entry.save.keywords": "profile save",
  "profile.settings.entry.revert.title": "Undo last change",
  "profile.settings.entry.revert.keywords": "revert backup undo",
  "profile.settings.entry.newName.title": "New profile name",
  "profile.settings.entry.newName.keywords": "profile new name copy rename",
  "profile.settings.entry.manage.title": "Duplicate profile",
  "profile.settings.entry.manage.keywords": "duplicate rename export json profile",
  "profile.settings.entry.rename.title": "Rename profile",
  "profile.settings.entry.rename.keywords": "rename profile",
  "profile.settings.entry.export.title": "Export JSON",
  "profile.settings.entry.export.keywords": "export json profile",
  "profile.settings.entry.delete.title": "Delete profile",
  "profile.settings.entry.delete.keywords": "delete remove profile",
  "profile.settings.entry.provider.title": "Provider and agent models",
  "profile.settings.entry.provider.keywords": "provider model agent",
  "profile.settings.entry.modelSearch.title": "Model search",
  "profile.settings.entry.modelSearch.keywords": "search model filter favorites",
  "profile.settings.entry.favoritesFilter.title": "Favorites only",
  "profile.settings.entry.favoritesFilter.keywords": "favorites filter models",
  "profile.settings.entry.defaultModel.title": "Default model",
  "profile.settings.entry.defaultModel.keywords": "default model agent",
  "profile.settings.entry.bulkDefault.title": "Default model for all agents",
  "profile.settings.entry.bulkDefault.keywords": "bulk agents default",
  "profile.settings.entry.bulkCopy.title": "Copy model from an agent",
  "profile.settings.entry.bulkCopy.keywords": "bulk copy agents",
  "profile.settings.entry.defaultOnly.title": "Default model only",
  "profile.settings.entry.defaultOnly.keywords": "apply default model only agents",
  "profile.settings.entry.apply.title": "Apply models",
  "profile.settings.entry.apply.keywords": "apply model agent",
  "profile.settings.entry.indicator.title": "Profile indicator",
  "profile.settings.entry.indicator.keywords": "indicator panel pill",
  "profile.panel.title": "Profile: {{name}}",
  "profile.panel.subtitle": "Active model profile",
  "profile.panel.tabTitle": "Profile",
  "profile.command.title": "Profiles",
  "profile.command.description": "Select a model profile",
  "profile.command.group": "Profiles",
  "profile.bottom.label": "Profile: {{name}}",
  "profile.bottom.hint": "Profiles"
  },
  ru: {
  "profile.common.apply": "Применить",
  "profile.common.cancel": "Отмена",
  "profile.common.save": "Сохранить",
  "profile.common.delete": "Удалить",
  "profile.common.duplicate": "Дублировать",
  "profile.common.rename": "Переименовать",
  "profile.common.exportJson": "Экспорт JSON",
  "profile.common.refresh": "Обновить",
  "profile.common.done": "Готово",
  "profile.common.applied": "Применено",
  "profile.common.noChanges": "Без изменений",
  "profile.common.alreadyApplied": "Уже применён",
  "profile.common.custom": "custom",
  "profile.common.profileLabel": "Профиль",
  "profile.common.profilesTitle": "Профили",
  "profile.common.modelPlaceholder": "Модель",
  "profile.common.invalid": "невалиден",
  "profile.common.currentSuffix": " (текущий)",
  "profile.common.invalidSuffix": " — невалиден",
  "profile.common.compactionSuffix": " (compaction)",
  "profile.common.unknownError": "Неизвестная ошибка",
  "profile.indicator.panel": "Панель в боковой области",
  "profile.indicator.composerPill": "Пилюля над композером",
  "profile.indicator.windowBottom": "Полоса внизу окна",
  "profile.indicator.panelEnd": "Индикатор в полосе вкладок",
  "profile.indicator.tuiSidebar": "TUI sidebar (только TUI)",
  "profile.indicator.none": "Не показывать",
  "profile.preview.checkFailed": "Не удалось проверить изменения",
  "profile.preview.noopTitle": "Уже применено",
  "profile.preview.noopDescription": "Изменений нет",
  "profile.preview.more": "… и ещё {{count}}",
  "profile.preview.files": "Файлов: {{count}}",
  "profile.preview.after": "Профиль после: {{name}}",
  "profile.preview.confirmTitle": "Применить изменения?",
  "profile.preview.confirmSelect": "Применить профиль {{name}}?",
  "profile.preview.confirmApplyDefaultOnly": "Применить только модель по умолчанию?",
  "profile.preview.confirmApplyAgents": "Применить модели агентов?",
  "profile.error.invalidProfile": "Невалидный профиль: {{name}}",
  "profile.error.loadProfiles": "Не удалось загрузить профили",
  "profile.error.loadIndicator": "Не удалось загрузить индикатор",
  "profile.error.loadAgentsProviders": "Не удалось загрузить агентов и провайдеров",
  "profile.error.loadBackups": "Не удалось загрузить бэкапы",
  "profile.error.loadSettingsTitle": "Ошибка загрузки настроек профиля",
  "profile.error.loadDataFallback": "Не удалось загрузить данные",
  "profile.error.applyProfileFailed": "Не удалось применить профиль {{name}}",
  "profile.error.noProfilesTitle": "Профили не найдены",
  "profile.error.enterProfileName": "Введите имя профиля",
  "profile.error.saveFailed": "Не удалось сохранить профиль {{name}}",
  "profile.error.deleteFailed": "Не удалось удалить профиль {{name}}",
  "profile.error.selectProfile": "Выберите профиль",
  "profile.error.duplicateFailed": "Не удалось дублировать профиль {{name}}",
  "profile.error.enterNewName": "Введите новое имя профиля",
  "profile.error.renameFailed": "Не удалось переименовать профиль {{name}}",
  "profile.error.copyJsonTitle": "Не удалось скопировать JSON в буфер обмена",
  "profile.error.copyJsonDescription": "JSON профиля готов ({{count}} символов), но clipboard недоступен",
  "profile.error.exportFailed": "Не удалось экспортировать профиль {{name}}",
  "profile.error.saveFavoritesFailed": "Не удалось сохранить избранное",
  "profile.error.noDefaultModelTitle": "Нет модели по умолчанию для выбранного провайдера",
  "profile.error.noDefaultModelDescription": "Выберите модель по умолчанию этого провайдера",
  "profile.error.selectSourceAgent": "Выберите агента-источника",
  "profile.error.sourceAgentNoModel": "У агента-источника не задана модель",
  "profile.error.revertFailed": "Не удалось отменить изменение",
  "profile.error.selectDefaultModel": "Выберите модель по умолчанию",
  "profile.error.applyDefaultFailed": "Не удалось применить модель по умолчанию",
  "profile.error.applyChangesFailed": "Не удалось применить изменения",
  "profile.error.saveIndicatorFailed": "Не удалось сохранить индикатор",
  "profile.error.profileNotFoundTitle": "Профиль не найден: {{name}}",
  "profile.error.availableProfiles": "Доступно: {{names}}",
  "profile.error.noChangesToApply": "Нет изменений для применения",
  "profile.error.alreadyExistsTitle": "Профиль уже существует: {{name}}",
  "profile.error.alreadyExistsDescription": "Нажмите «Перезаписать», чтобы заменить его текущим состоянием.",
  "profile.action.overwrite": "Перезаписать",
  "profile.toast.profileApplied": "Профиль применён: {{name}}",
  "profile.toast.saved": "Профиль сохранён: {{name}}",
  "profile.toast.deleted": "Профиль удалён: {{name}}",
  "profile.toast.duplicated": "Профиль дублирован: {{name}}",
  "profile.toast.renamed": "Профиль переименован: {{name}}",
  "profile.toast.exportedTitle": "Профиль экспортирован: {{name}}",
  "profile.toast.exportedDescription": "JSON скопирован в буфер обмена ({{count}} символов)",
  "profile.toast.defaultAppliedTitle": "Модель по умолчанию применена ко всем агентам",
  "profile.toast.defaultAppliedDescription": "Нажмите «Применить»",
  "profile.toast.copiedTitle": "Модель скопирована агентам",
  "profile.toast.revertedTitle": "Изменение отменено",
  "profile.toast.indicatorUpdated": "Индикатор профиля обновлён",
  "profile.favorites.add": "В избранное",
  "profile.favorites.remove": "Убрать из избранного",
  "profile.effort.none": "нет вариантов",
  "profile.settings.title": "Профили",
  "profile.settings.description": "Профили моделей, модели агентов и индикатор",
  "profile.settings.sectionProfiles": "Профили",
  "profile.settings.current.title": "Текущий профиль",
  "profile.settings.current.description": "Применяется сразу при выборе",
  "profile.settings.current.placeholder": "custom (не профиль)",
  "profile.settings.current.valid": "Профиль валиден",
  "profile.settings.current.invalid": "Невалиден: {{error}}",
  "profile.settings.save.title": "Сохранить текущее как профиль",
  "profile.settings.save.description": "Снимок моделей opencode.jsonc и agents/*.md",
  "profile.settings.save.nameLabel": "Имя профиля",
  "profile.settings.revert.title": "Отменить последнее изменение",
  "profile.settings.revert.lastBackup": "Последний бэкап: {{time}}{{profile}}",
  "profile.settings.revert.noBackups": "Бэкапов пока нет",
  "profile.settings.revert.description": "Восстановить состояние из бэкапа {{time}}{{profile}}?",
  "profile.settings.revert.descriptionNoBackup": "Восстановить последний бэкап?",
  "profile.settings.revert.profileNote": " (профиль {{profile}})",
  "profile.settings.revert.confirm": "Отменить изменение",
  "profile.settings.revert.cancel": "Не отменять",
  "profile.settings.sectionManage": "Управление профилем",
  "profile.settings.newName.title": "Новое имя профиля",
  "profile.settings.newName.description": "Для копии (пусто — суффикс -copy) или для переименования",
  "profile.settings.duplicate.title": "Дублировать профиль",
  "profile.settings.duplicate.description": "Создать копию выбранного профиля",
  "profile.settings.rename.title": "Переименовать профиль",
  "profile.settings.rename.description": "Переименовать выбранный профиль в новое имя",
  "profile.settings.export.title": "Экспорт JSON",
  "profile.settings.export.description": "Скопировать JSON выбранного профиля в буфер обмена",
  "profile.settings.delete.title": "Удалить профиль",
  "profile.settings.delete.rowDescription": "Удалить выбранный профиль",
  "profile.settings.delete.confirm": "Удалить профиль {{name}}?",
  "profile.settings.sectionProvider": "Провайдер и модели агентов",
  "profile.settings.provider.title": "Провайдер",
  "profile.settings.provider.placeholder": "Выберите провайдера",
  "profile.settings.search.title": "Поиск моделей",
  "profile.settings.search.description": "Фильтр списков моделей по id или названию",
  "profile.settings.search.placeholder": "Например: deepseek",
  "profile.settings.favoritesOnly.title": "Только избранные",
  "profile.settings.favoritesOnly.description": "Показывать только избранные модели текущего провайдера",
  "profile.settings.defaultModel.title": "Модель по умолчанию",
  "profile.settings.agentModelLabel": "Модель {{name}}",
  "profile.settings.agentEffortLabel": "Effort {{name}}",
  "profile.settings.bulkDefault.title": "Модель по умолчанию всем агентам",
  "profile.settings.bulkDefault.description": "Заполнить черновики агентов",
  "profile.settings.bulkDefault.button": "Всем агентам",
  "profile.settings.bulkCopy.title": "Скопировать модель от агента",
  "profile.settings.bulkCopy.description": "Перенести модель и effort всем остальным",
  "profile.settings.bulkCopy.sourceLabel": "Агент-источник",
  "profile.settings.bulkCopy.sourcePlaceholder": "Агент",
  "profile.settings.bulkCopy.button": "Скопировать",
  "profile.settings.defaultOnly.title": "Только модель по умолчанию",
  "profile.settings.defaultOnly.description": "Применять только верхнеуровневую model; черновики агентов не изменяются",
  "profile.settings.defaultOnly.label": "Только модель по умолчанию (агентов не трогать)",
  "profile.settings.apply.title": "Применить",
  "profile.settings.apply.description": "Применить черновики агентов и модель по умолчанию",
  "profile.settings.sectionIndicator": "Индикатор профиля",
  "profile.settings.indicator.title": "Где показывать индикатор",
  "profile.settings.indicator.description": "Профиль показывается в одном выбранном месте",
  "profile.settings.indicator.label": "Индикатор профиля",
  "profile.settings.entry.current.title": "Текущий профиль",
  "profile.settings.entry.current.keywords": "profile current select",
  "profile.settings.entry.save.title": "Сохранить текущее как профиль",
  "profile.settings.entry.save.keywords": "profile save",
  "profile.settings.entry.revert.title": "Отменить последнее изменение",
  "profile.settings.entry.revert.keywords": "revert backup undo",
  "profile.settings.entry.newName.title": "Новое имя профиля",
  "profile.settings.entry.newName.keywords": "profile new name copy rename",
  "profile.settings.entry.manage.title": "Дублировать профиль",
  "profile.settings.entry.manage.keywords": "duplicate rename export json profile",
  "profile.settings.entry.rename.title": "Переименовать профиль",
  "profile.settings.entry.rename.keywords": "rename profile",
  "profile.settings.entry.export.title": "Экспорт JSON",
  "profile.settings.entry.export.keywords": "export json profile",
  "profile.settings.entry.delete.title": "Удалить профиль",
  "profile.settings.entry.delete.keywords": "delete remove profile",
  "profile.settings.entry.provider.title": "Провайдер и модели агентов",
  "profile.settings.entry.provider.keywords": "provider model agent",
  "profile.settings.entry.modelSearch.title": "Поиск моделей",
  "profile.settings.entry.modelSearch.keywords": "search model filter favorites",
  "profile.settings.entry.favoritesFilter.title": "Только избранные",
  "profile.settings.entry.favoritesFilter.keywords": "favorites filter models",
  "profile.settings.entry.defaultModel.title": "Модель по умолчанию",
  "profile.settings.entry.defaultModel.keywords": "default model agent",
  "profile.settings.entry.bulkDefault.title": "Модель по умолчанию всем агентам",
  "profile.settings.entry.bulkDefault.keywords": "bulk agents default",
  "profile.settings.entry.bulkCopy.title": "Скопировать модель от агента",
  "profile.settings.entry.bulkCopy.keywords": "bulk copy agents",
  "profile.settings.entry.defaultOnly.title": "Только модель по умолчанию",
  "profile.settings.entry.defaultOnly.keywords": "apply default model only agents",
  "profile.settings.entry.apply.title": "Применить модели",
  "profile.settings.entry.apply.keywords": "apply model agent",
  "profile.settings.entry.indicator.title": "Индикатор профиля",
  "profile.settings.entry.indicator.keywords": "indicator panel pill",
  "profile.panel.title": "Профиль: {{name}}",
  "profile.panel.subtitle": "Активный профиль моделей",
  "profile.panel.tabTitle": "Профиль",
  "profile.command.title": "Профили",
  "profile.command.description": "Выбрать профиль моделей",
  "profile.command.group": "Профили",
  "profile.bottom.label": "Профиль: {{name}}",
  "profile.bottom.hint": "Profiles"
  },
  zh: {
  "profile.common.apply": "应用",
  "profile.common.cancel": "取消",
  "profile.common.save": "保存",
  "profile.common.delete": "删除",
  "profile.common.duplicate": "复制",
  "profile.common.rename": "重命名",
  "profile.common.exportJson": "导出 JSON",
  "profile.common.refresh": "刷新",
  "profile.common.done": "完成",
  "profile.common.applied": "已应用",
  "profile.common.noChanges": "无变更",
  "profile.common.alreadyApplied": "已应用",
  "profile.common.custom": "自定义",
  "profile.common.profileLabel": "配置方案",
  "profile.common.profilesTitle": "配置方案",
  "profile.common.modelPlaceholder": "模型",
  "profile.common.invalid": "无效",
  "profile.common.currentSuffix": "（当前）",
  "profile.common.invalidSuffix": " — 无效",
  "profile.common.compactionSuffix": "（压缩）",
  "profile.common.unknownError": "未知错误",
  "profile.indicator.panel": "侧边面板",
  "profile.indicator.composerPill": "输入框上方胶囊",
  "profile.indicator.windowBottom": "窗口底部条",
  "profile.indicator.panelEnd": "标签栏指示器",
  "profile.indicator.tuiSidebar": "TUI 侧边栏（仅 TUI）",
  "profile.indicator.none": "不显示",
  "profile.preview.checkFailed": "无法预览更改",
  "profile.preview.noopTitle": "已应用",
  "profile.preview.noopDescription": "无更改",
  "profile.preview.more": "… 还有 {{count}} 个",
  "profile.preview.files": "文件：{{count}}",
  "profile.preview.after": "配置方案应用后：{{name}}",
  "profile.preview.confirmTitle": "应用更改？",
  "profile.preview.confirmSelect": "应用配置方案 {{name}}？",
  "profile.preview.confirmApplyDefaultOnly": "仅应用默认模型？",
  "profile.preview.confirmApplyAgents": "应用智能体模型？",
  "profile.error.invalidProfile": "无效的配置方案：{{name}}",
  "profile.error.loadProfiles": "无法加载配置方案",
  "profile.error.loadIndicator": "无法加载指示器",
  "profile.error.loadAgentsProviders": "无法加载智能体和提供商",
  "profile.error.loadBackups": "无法加载备份",
  "profile.error.loadSettingsTitle": "加载配置方案设置失败",
  "profile.error.loadDataFallback": "无法加载数据",
  "profile.error.applyProfileFailed": "无法应用配置方案 {{name}}",
  "profile.error.noProfilesTitle": "未找到配置方案",
  "profile.error.enterProfileName": "请输入配置方案名称",
  "profile.error.saveFailed": "无法保存配置方案 {{name}}",
  "profile.error.deleteFailed": "无法删除配置方案 {{name}}",
  "profile.error.selectProfile": "请选择配置方案",
  "profile.error.duplicateFailed": "无法复制配置方案 {{name}}",
  "profile.error.enterNewName": "请输入新的配置方案名称",
  "profile.error.renameFailed": "无法重命名配置方案 {{name}}",
  "profile.error.copyJsonTitle": "无法将 JSON 复制到剪贴板",
  "profile.error.copyJsonDescription": "配置方案 JSON 已生成（{{count}} 个字符），但剪贴板不可用",
  "profile.error.exportFailed": "无法导出配置方案 {{name}}",
  "profile.error.saveFavoritesFailed": "无法保存收藏",
  "profile.error.noDefaultModelTitle": "所选提供商没有默认模型",
  "profile.error.noDefaultModelDescription": "请选择该提供商的默认模型",
  "profile.error.selectSourceAgent": "请选择源智能体",
  "profile.error.sourceAgentNoModel": "源智能体未设置模型",
  "profile.error.revertFailed": "无法撤销更改",
  "profile.error.selectDefaultModel": "请选择默认模型",
  "profile.error.applyDefaultFailed": "无法应用默认模型",
  "profile.error.applyChangesFailed": "无法应用更改",
  "profile.error.saveIndicatorFailed": "无法保存指示器",
  "profile.error.profileNotFoundTitle": "未找到配置方案：{{name}}",
  "profile.error.availableProfiles": "可用：{{names}}",
  "profile.error.noChangesToApply": "没有可应用的更改",
  "profile.error.alreadyExistsTitle": "配置方案已存在：{{name}}",
  "profile.error.alreadyExistsDescription": "点击“覆盖”以用当前状态替换它。",
  "profile.action.overwrite": "覆盖",
  "profile.toast.profileApplied": "已应用配置方案：{{name}}",
  "profile.toast.saved": "已保存配置方案：{{name}}",
  "profile.toast.deleted": "已删除配置方案：{{name}}",
  "profile.toast.duplicated": "已复制配置方案：{{name}}",
  "profile.toast.renamed": "已重命名配置方案：{{name}}",
  "profile.toast.exportedTitle": "已导出配置方案：{{name}}",
  "profile.toast.exportedDescription": "JSON 已复制到剪贴板（{{count}} 个字符）",
  "profile.toast.defaultAppliedTitle": "已将默认模型应用到所有智能体",
  "profile.toast.defaultAppliedDescription": "点击“应用”",
  "profile.toast.copiedTitle": "已将模型复制到智能体",
  "profile.toast.revertedTitle": "已撤销更改",
  "profile.toast.indicatorUpdated": "配置方案指示器已更新",
  "profile.favorites.add": "添加到收藏",
  "profile.favorites.remove": "取消收藏",
  "profile.effort.none": "无变体",
  "profile.settings.title": "配置方案",
  "profile.settings.description": "模型配置方案、智能体模型和指示器",
  "profile.settings.sectionProfiles": "配置方案",
  "profile.settings.current.title": "当前配置方案",
  "profile.settings.current.description": "选择后立即应用",
  "profile.settings.current.placeholder": "自定义（非配置方案）",
  "profile.settings.current.valid": "配置方案有效",
  "profile.settings.current.invalid": "无效：{{error}}",
  "profile.settings.save.title": "将当前保存为配置方案",
  "profile.settings.save.description": "opencode.jsonc 和 agents/*.md 模型快照",
  "profile.settings.save.nameLabel": "配置方案名称",
  "profile.settings.revert.title": "撤销上次更改",
  "profile.settings.revert.lastBackup": "上次备份：{{time}}{{profile}}",
  "profile.settings.revert.noBackups": "暂无备份",
  "profile.settings.revert.description": "从备份恢复状态 {{time}}{{profile}}？",
  "profile.settings.revert.descriptionNoBackup": "恢复上次备份？",
  "profile.settings.revert.profileNote": "（配置方案 {{profile}}）",
  "profile.settings.revert.confirm": "撤销更改",
  "profile.settings.revert.cancel": "不撤销",
  "profile.settings.sectionManage": "配置方案管理",
  "profile.settings.newName.title": "新的配置方案名称",
  "profile.settings.newName.description": "用于复制（留空则加 -copy 后缀）或重命名",
  "profile.settings.duplicate.title": "复制配置方案",
  "profile.settings.duplicate.description": "创建所选配置方案的副本",
  "profile.settings.rename.title": "重命名配置方案",
  "profile.settings.rename.description": "将所选配置方案重命名为新名称",
  "profile.settings.export.title": "导出 JSON",
  "profile.settings.export.description": "将所选配置方案的 JSON 复制到剪贴板",
  "profile.settings.delete.title": "删除配置方案",
  "profile.settings.delete.rowDescription": "删除所选配置方案",
  "profile.settings.delete.confirm": "删除配置方案 {{name}}？",
  "profile.settings.sectionProvider": "提供商和智能体模型",
  "profile.settings.provider.title": "提供商",
  "profile.settings.provider.placeholder": "选择提供商",
  "profile.settings.search.title": "搜索模型",
  "profile.settings.search.description": "按 ID 或名称筛选模型列表",
  "profile.settings.search.placeholder": "例如：deepseek",
  "profile.settings.favoritesOnly.title": "仅收藏",
  "profile.settings.favoritesOnly.description": "仅显示当前提供商收藏的模型",
  "profile.settings.defaultModel.title": "默认模型",
  "profile.settings.agentModelLabel": "模型 {{name}}",
  "profile.settings.agentEffortLabel": "推理强度 {{name}}",
  "profile.settings.bulkDefault.title": "为所有智能体设置默认模型",
  "profile.settings.bulkDefault.description": "填充智能体草稿",
  "profile.settings.bulkDefault.button": "所有智能体",
  "profile.settings.bulkCopy.title": "从智能体复制模型",
  "profile.settings.bulkCopy.description": "将模型和推理强度复制到其他智能体",
  "profile.settings.bulkCopy.sourceLabel": "源智能体",
  "profile.settings.bulkCopy.sourcePlaceholder": "智能体",
  "profile.settings.bulkCopy.button": "复制",
  "profile.settings.defaultOnly.title": "仅默认模型",
  "profile.settings.defaultOnly.description": "仅应用顶层 model；智能体草稿保持不变",
  "profile.settings.defaultOnly.label": "仅默认模型（不改动智能体）",
  "profile.settings.apply.title": "应用",
  "profile.settings.apply.description": "应用智能体草稿和默认模型",
  "profile.settings.sectionIndicator": "配置方案指示器",
  "profile.settings.indicator.title": "显示指示器的位置",
  "profile.settings.indicator.description": "配置方案显示在所选的一个位置",
  "profile.settings.indicator.label": "配置方案指示器",
  "profile.settings.entry.current.title": "当前配置方案",
  "profile.settings.entry.current.keywords": "配置方案 当前 选择",
  "profile.settings.entry.save.title": "将当前保存为配置方案",
  "profile.settings.entry.save.keywords": "配置方案 保存",
  "profile.settings.entry.revert.title": "撤销上次更改",
  "profile.settings.entry.revert.keywords": "撤销 备份 还原",
  "profile.settings.entry.newName.title": "新的配置方案名称",
  "profile.settings.entry.newName.keywords": "配置方案 新名称 复制 重命名",
  "profile.settings.entry.manage.title": "复制配置方案",
  "profile.settings.entry.manage.keywords": "复制 重命名 导出 JSON 配置方案",
  "profile.settings.entry.rename.title": "重命名配置方案",
  "profile.settings.entry.rename.keywords": "重命名 配置方案",
  "profile.settings.entry.export.title": "导出 JSON",
  "profile.settings.entry.export.keywords": "导出 JSON 配置方案",
  "profile.settings.entry.delete.title": "删除配置方案",
  "profile.settings.entry.delete.keywords": "删除 配置方案",
  "profile.settings.entry.provider.title": "提供商和智能体模型",
  "profile.settings.entry.provider.keywords": "提供商 模型 智能体",
  "profile.settings.entry.modelSearch.title": "搜索模型",
  "profile.settings.entry.modelSearch.keywords": "搜索 模型 筛选 收藏",
  "profile.settings.entry.favoritesFilter.title": "仅收藏",
  "profile.settings.entry.favoritesFilter.keywords": "收藏 筛选 模型",
  "profile.settings.entry.defaultModel.title": "默认模型",
  "profile.settings.entry.defaultModel.keywords": "默认 模型 智能体",
  "profile.settings.entry.bulkDefault.title": "为所有智能体设置默认模型",
  "profile.settings.entry.bulkDefault.keywords": "批量 智能体 默认",
  "profile.settings.entry.bulkCopy.title": "从智能体复制模型",
  "profile.settings.entry.bulkCopy.keywords": "批量 复制 智能体",
  "profile.settings.entry.defaultOnly.title": "仅默认模型",
  "profile.settings.entry.defaultOnly.keywords": "应用 默认 模型 仅 智能体",
  "profile.settings.entry.apply.title": "应用模型",
  "profile.settings.entry.apply.keywords": "应用 模型 智能体",
  "profile.settings.entry.indicator.title": "配置方案指示器",
  "profile.settings.entry.indicator.keywords": "指示器 面板 胶囊",
  "profile.panel.title": "配置方案：{{name}}",
  "profile.panel.subtitle": "当前模型配置方案",
  "profile.panel.tabTitle": "配置方案",
  "profile.command.title": "配置方案",
  "profile.command.description": "选择模型配置方案",
  "profile.command.group": "配置方案",
  "profile.bottom.label": "配置方案：{{name}}",
  "profile.bottom.hint": "配置方案"
  },
}

export default Plugin.define({
  i18n: MESSAGES,
  setup(ctx) {
    const rpc = () => ctx.client.rpc(ProfileRpc)

    function errorText(err) {
      if (!err) return ctx.t("profile.common.unknownError")
      if (typeof err === "string") return err
      if (typeof err === "object" && err.message) return String(err.message)
      return String(err)
    }

    function indicatorOptions() {
      return [
        { value: "panel", label: ctx.t("profile.indicator.panel") },
        { value: "composerPill", label: ctx.t("profile.indicator.composerPill") },
        { value: "windowBottom", label: ctx.t("profile.indicator.windowBottom") },
        { value: "panelEnd", label: ctx.t("profile.indicator.panelEnd") },
        { value: "tuiSidebar", label: ctx.t("profile.indicator.tuiSidebar") },
        { value: "none", label: ctx.t("profile.indicator.none") },
      ]
    }

    const [profiles, setProfiles] = createSignal([])
    const [current, setCurrent] = createSignal(null)
    const [profileChoice, setProfileChoice] = createSignal("")
    const [indicator, setIndicator] = createSignal("panel")
    const [agents, setAgents] = createSignal([])
    const [defaultModel, setDefaultModel] = createSignal(null)
    const [providers, setProviders] = createSignal([])
    const [selectedProvider, setSelectedProvider] = createSignal("")
    const [drafts, setDrafts] = createSignal({})
    const [defaultDraft, setDefaultDraft] = createSignal(null)
    const [newProfileName, setNewProfileName] = createSignal("")
    const [profileActionName, setProfileActionName] = createSignal("")
    const [loadError, setLoadError] = createSignal("")
    const [favorites, setFavorites] = createSignal([])
    const [modelSearch, setModelSearch] = createSignal("")
    const [favoritesOnly, setFavoritesOnly] = createSignal(false)
    const [defaultOnly, setDefaultOnly] = createSignal(false)
    const [copySource, setCopySource] = createSignal("")
    const [backups, setBackups] = createSignal([])
    let refreshTimer = null
    let refreshing = false
    let refreshAgain = false
    let subscriptionCleanup = null

    const selectedProfile = createMemo(() => profiles().find((p) => p.name === profileChoice()) ?? null)
    const panelOn = createMemo(() => indicator() === "panel")
    const pillOn = createMemo(() => indicator() === "composerPill")
    const windowBottomOn = createMemo(() => indicator() === "windowBottom")
    const panelEndOn = createMemo(() => indicator() === "panelEnd")

    ctx.add(Style, guiCss)

    function toastError(title, err) {
      ctx.toast.show({ variant: "error", title, description: errorText(err) })
    }

    function toastSuccess(title, description) {
      ctx.toast.show({ variant: "success", title, description })
    }

    function formatBackupTime(value) {
      if (!value) return ""
      const date = new Date(value)
      if (Number.isNaN(date.getTime())) return String(value)
      try {
        return new Intl.DateTimeFormat(ctx.locale.locale(), {
          dateStyle: "medium",
          timeStyle: "short",
        }).format(date)
      } catch {
        return date.toLocaleString()
      }
    }

    async function previewAndConfirm(input, title) {
      let res
      try {
        res = await rpc().preview(input)
      } catch (err) {
        toastError(ctx.t("profile.preview.checkFailed"), err)
        return false
      }
      if (res.noop) {
        ctx.toast.show({
          title: ctx.t("profile.preview.noopTitle"),
          description: ctx.t("profile.preview.noopDescription"),
        })
        return false
      }
      const files = res.files || []
      const lines = files.slice(0, 5).map((f) => f.rel)
      if (files.length > 5) lines.push(ctx.t("profile.preview.more", { count: files.length - 5 }))
      const description =
        ctx.t("profile.preview.files", { count: files.length }) +
        (lines.length ? "\n" + lines.join("\n") : "") +
        (res.currentAfter !== undefined
          ? "\n" + ctx.t("profile.preview.after", { name: res.currentAfter ?? ctx.t("profile.common.custom") })
          : "")
      const confirmed = await ctx.dialogs.confirm({
        title: title || ctx.t("profile.preview.confirmTitle"),
        description,
        confirm: ctx.t("profile.common.apply"),
        cancel: ctx.t("profile.common.cancel"),
      })
      return Boolean(confirmed)
    }

    function normalizeIndicator(value) {
      return INDICATOR_VALUES.includes(value) ? value : "panel"
    }

    function setLoadFailure(prefix, err) {
      const message = prefix + ": " + errorText(err)
      setLoadError(message)
      console.error("[profile] " + message)
    }

    async function loadProfiles(silent) {
      try {
        const res = await rpc().list({})
        setProfiles(res.profiles || [])
        setCurrent(res.current ?? null)
        setProfileChoice(res.current ?? "")
        return true
      } catch (err) {
        const title = ctx.t("profile.error.loadProfiles")
        setLoadFailure(title, err)
        if (!silent) toastError(title, err)
        return false
      }
    }

    async function loadUi(silent) {
      try {
        const res = await rpc()["ui.get"]({})
        setIndicator(normalizeIndicator(res.indicator))
        setFavorites(Array.isArray(res.favorites) ? res.favorites : [])
        return true
      } catch (err) {
        const title = ctx.t("profile.error.loadIndicator")
        setLoadFailure(title, err)
        if (!silent) toastError(title, err)
        return false
      }
    }

    async function loadAgents(silent, preserveDrafts = false) {
      try {
        const [agentRes, providerRes] = await Promise.all([
          rpc()["agents.list"]({}),
          rpc()["providers.list"]({}),
        ])
        const list = agentRes.agents || []
        const provs = providerRes.providers || []
        setAgents(list)
        setProviders(provs)
        if (list.length && !list.some((a) => a.name === copySource())) {
          setCopySource(list[0].name)
        }
        setDefaultModel(agentRes.defaultModel ?? null)
        const nextDrafts = {}
        for (const a of list) {
          nextDrafts[a.name] = a.model
            ? {
                providerID: a.model.providerID,
                modelID: a.model.modelID,
                reasoningEffort: a.model.variant ?? null,
              }
            : { providerID: "", modelID: "", reasoningEffort: null }
        }
        if (!preserveDrafts) setDrafts(nextDrafts)
        const def = agentRes.defaultModel
        setDefaultDraft(def ? { providerID: def.providerID, modelID: def.modelID } : null)
        if (provs.length && !provs.some((p) => p.id === selectedProvider())) {
          const preferred = def && provs.some((p) => p.id === def.providerID) ? def.providerID : provs[0].id
          setSelectedProvider(preferred)
        }
        return true
      } catch (err) {
        const title = ctx.t("profile.error.loadAgentsProviders")
        setLoadFailure(title, err)
        if (!silent) toastError(title, err)
        return false
      }
    }

    async function loadBackups(silent) {
      try {
        const res = await rpc()["backups.list"]({})
        setBackups(res.backups || [])
        return true
      } catch (err) {
        console.error("[profile] backups load failed: " + errorText(err))
        if (!silent) toastError(ctx.t("profile.error.loadBackups"), err)
        return false
      }
    }

    function scheduleRefresh() {
      if (refreshTimer !== null) return
      refreshTimer = setTimeout(() => {
        refreshTimer = null
        void refreshAll()
      }, 250)
    }

    async function refreshAll() {
      if (refreshing) {
        refreshAgain = true
        return
      }
      refreshing = true
      setLoadError("")
      try {
        const results = await Promise.all([loadProfiles(true), loadUi(true), loadAgents(true), loadBackups(true)])
        if (results.includes(false)) {
          ctx.toast.show({
            variant: "error",
            title: ctx.t("profile.error.loadSettingsTitle"),
            description: loadError() || ctx.t("profile.error.loadDataFallback"),
          })
        }
      } finally {
        refreshing = false
        if (refreshAgain) {
          refreshAgain = false
          scheduleRefresh()
        }
      }
    }

    async function selectProfileByName(name) {
      const prevChoice = profileChoice()
      const meta = profiles().find((p) => p.name === name)
      if (meta && !meta.valid) {
        ctx.toast.show({
          variant: "error",
          title: ctx.t("profile.error.invalidProfile", { name }),
          description: meta.error || ctx.t("profile.common.invalid"),
        })
        setProfileChoice(prevChoice)
        await loadProfiles(true)
        return
      }
      const confirmed = await previewAndConfirm({ name }, ctx.t("profile.preview.confirmSelect", { name }))
      if (!confirmed) {
        setProfileChoice(prevChoice)
        await loadProfiles(true)
        return
      }
      setProfileChoice(name)
      try {
        const res = await rpc().select({ name })
        const changed = res.changed || []
        toastSuccess(ctx.t("profile.toast.profileApplied", { name }), changed.length ? changed.join(", ") : ctx.t("profile.common.alreadyApplied"))
        await Promise.all([loadProfiles(true), loadAgents(true), loadBackups(true)])
      } catch (err) {
        toastError(ctx.t("profile.error.applyProfileFailed", { name }), err)
        setProfileChoice(prevChoice)
        await loadProfiles(true)
        setProfileChoice(prevChoice)
      }
    }

    async function openProfileDialog() {
      let res
      try {
        res = await rpc().list({})
        setProfiles(res.profiles || [])
        setCurrent(res.current ?? null)
        setProfileChoice(res.current ?? "")
      } catch (err) {
        toastError(ctx.t("profile.error.loadProfiles"), err)
        return
      }
      const list = res.profiles || []
      if (!list.length) {
        ctx.toast.show({ variant: "error", title: ctx.t("profile.error.noProfilesTitle") })
        return
      }
      const options = list.map((p) => ({
        title:
          p.label +
          (p.name === res.current ? ctx.t("profile.common.currentSuffix") : "") +
          (p.valid ? "" : ctx.t("profile.common.invalidSuffix")),
        value: p.name,
        description: p.valid ? p.name : p.error || ctx.t("profile.common.invalid"),
      }))
      const picked = await ctx.dialogs.select({
        title: ctx.t("profile.common.profilesTitle"),
        current: res.current ?? undefined,
        options,
      })
      if (!picked) return
      const target = list.find((p) => p.name === picked)
      if (!target || !target.valid) {
        ctx.toast.show({
          variant: "error",
          title: ctx.t("profile.error.invalidProfile", { name: picked }),
          description: target && target.error ? target.error : ctx.t("profile.common.invalid"),
        })
        return
      }
      await selectProfileByName(picked)
    }

    async function saveProfileFromUi(rawName, overwrite) {
      const name = String(rawName ?? "").trim()
      if (!name) {
        ctx.toast.show({ variant: "error", title: ctx.t("profile.error.enterProfileName") })
        return
      }
      try {
        const input = { name }
        if (overwrite) input.overwrite = true
        await rpc()["profiles.save"](input)
        toastSuccess(ctx.t("profile.toast.saved", { name }))
        if (!overwrite) setNewProfileName("")
        await loadProfiles(true)
      } catch (err) {
        const exists = Boolean(
          err && (err.type === "profile_exists" || /already exists|profile_exists/i.test(errorText(err))),
        )
        if (exists) {
          ctx.toast.show({
            variant: "error",
            title: ctx.t("profile.error.alreadyExistsTitle", { name }),
            description: ctx.t("profile.error.alreadyExistsDescription"),
            actions: [
              {
                label: ctx.t("profile.action.overwrite"),
                run: () => {
                  void saveProfileFromUi(name, true)
                },
              },
            ],
          })
          return
        }
        toastError(ctx.t("profile.error.saveFailed", { name }), err)
      }
    }

    async function deleteProfileByName(name) {
      if (!name) return
      const confirmed = await ctx.dialogs.confirm({
        title: ctx.t("profile.settings.delete.title"),
        description: ctx.t("profile.settings.delete.confirm", { name }),
        confirm: ctx.t("profile.common.delete"),
        danger: true,
      })
      if (!confirmed) return
      try {
        await rpc()["profiles.delete"]({ name })
        toastSuccess(ctx.t("profile.toast.deleted", { name }))
        await loadProfiles(true)
      } catch (err) {
        toastError(ctx.t("profile.error.deleteFailed", { name }), err)
        await loadProfiles(true)
      }
    }

    async function duplicateProfileFromUi() {
      const source = profileChoice()
      if (!source) {
        ctx.toast.show({ variant: "error", title: ctx.t("profile.error.selectProfile") })
        return
      }
      const target = profileActionName().trim()
      try {
        const input = { name: source }
        if (target) input.newName = target
        const res = await rpc()["profiles.duplicate"](input)
        toastSuccess(ctx.t("profile.toast.duplicated", { name: res.name }))
        setProfileActionName("")
        await loadProfiles(true)
        setProfileChoice(res.name)
      } catch (err) {
        toastError(ctx.t("profile.error.duplicateFailed", { name: source }), err)
      }
    }

    async function renameProfileFromUi() {
      const source = profileChoice()
      const target = profileActionName().trim()
      if (!source) {
        ctx.toast.show({ variant: "error", title: ctx.t("profile.error.selectProfile") })
        return
      }
      if (!target) {
        ctx.toast.show({ variant: "error", title: ctx.t("profile.error.enterNewName") })
        return
      }
      try {
        const res = await rpc()["profiles.rename"]({ name: source, newName: target })
        toastSuccess(ctx.t("profile.toast.renamed", { name: res.name }))
        setProfileActionName("")
        await loadProfiles(true)
        setProfileChoice(res.name)
      } catch (err) {
        toastError(ctx.t("profile.error.renameFailed", { name: source }), err)
        await loadProfiles(true)
      }
    }

    async function exportProfileFromUi() {
      const source = profileChoice()
      if (!source) return
      try {
        const res = await rpc()["profiles.export"]({ name: source })
        const content = res.content ?? ""
        let copied = false
        try {
          if (
            typeof navigator !== "undefined" &&
            navigator.clipboard &&
            typeof navigator.clipboard.writeText === "function"
          ) {
            await navigator.clipboard.writeText(content)
            copied = true
          }
        } catch {}
        if (copied) {
          toastSuccess(
            ctx.t("profile.toast.exportedTitle", { name: source }),
            ctx.t("profile.toast.exportedDescription", { count: content.length }),
          )
        } else {
          ctx.toast.show({
            variant: "error",
            title: ctx.t("profile.error.copyJsonTitle"),
            description: ctx.t("profile.error.copyJsonDescription", { count: content.length }),
          })
        }
      } catch (err) {
        toastError(ctx.t("profile.error.exportFailed", { name: source }), err)
      }
    }

    function profileOptions() {
      return profiles().map((p) => ({
        value: p.name,
        label:
          p.label +
          (p.name === current() ? ctx.t("profile.common.currentSuffix") : "") +
          (p.valid ? "" : ctx.t("profile.common.invalidSuffix")),
      }))
    }

    function providerOptions() {
      return providers().map((p) => ({ value: p.id, label: p.name + " (" + p.id + ")" }))
    }

    function favoriteRef(providerID, modelID) {
      return providerID + "/" + modelID
    }

    function isFavorite(providerID, modelID) {
      if (!providerID || !modelID) return false
      return favorites().includes(favoriteRef(providerID, modelID))
    }

    async function toggleFavorite(providerID, modelID) {
      if (!providerID || !modelID) return
      const ref = favoriteRef(providerID, modelID)
      const prev = favorites()
      const next = prev.includes(ref) ? prev.filter((x) => x !== ref) : [...prev, ref]
      setFavorites(next)
      try {
        const res = await rpc()["ui.set"]({ favorites: next })
        setFavorites(Array.isArray(res.favorites) ? res.favorites : next)
      } catch (err) {
        setFavorites(prev)
        toastError(ctx.t("profile.error.saveFavoritesFailed"), err)
      }
    }

    function modelCapabilityMarkers(model) {
      const modalities = Array.isArray(model.modalities) ? model.modalities : []
      const markers = []
      if (modalities.includes("image")) markers.push("[image]")
      if (modalities.includes("pdf")) markers.push("[pdf]")
      return markers.length ? " " + markers.join(" ") : ""
    }

    function modelOptionsForSelectedProvider() {
      const provider = providers().find((p) => p.id === selectedProvider())
      if (!provider) return []
      const query = modelSearch().trim().toLowerCase()
      const onlyFav = favoritesOnly()
      return provider.models
        .filter((m) => {
          if (onlyFav && !isFavorite(provider.id, m.id)) return false
          if (!query) return true
          return m.id.toLowerCase().includes(query) || m.label.toLowerCase().includes(query)
        })
        .map((m) => ({ value: m.id, label: (m.label || m.id) + modelCapabilityMarkers(m) }))
    }

    function findModelDef(providerID, modelID) {
      const provider = providers().find((p) => p.id === providerID)
      return provider ? provider.models.find((m) => m.id === modelID) : undefined
    }

    function variantsForModel(providerID, modelID) {
      const model = findModelDef(providerID, modelID)
      if (model && Array.isArray(model.variants)) return model.variants
      return FALLBACK_EFFORTS
    }

    function draftModelValue(agentName) {
      const draft = drafts()[agentName]
      if (!draft || draft.providerID !== selectedProvider()) return undefined
      return draft.modelID || undefined
    }

    function defaultDraftModelValue() {
      const draft = defaultDraft()
      if (!draft || draft.providerID !== selectedProvider()) return undefined
      return draft.modelID || undefined
    }

    function draftEffortValue(agentName) {
      const draft = drafts()[agentName]
      if (!draft) return ""
      const model =
        draft.providerID && draft.modelID ? findModelDef(draft.providerID, draft.modelID) : undefined
      if (model && Array.isArray(model.variants) && model.variants.length === 0) return ""
      return draft.reasoningEffort ? draft.reasoningEffort : ""
    }

    function effortOptionsFor(agentName) {
      const draft = drafts()[agentName]
      const model =
        draft && draft.providerID && draft.modelID
          ? findModelDef(draft.providerID, draft.modelID)
          : undefined
      if (model && Array.isArray(model.variants)) {
        if (model.variants.length === 0) return [{ value: "", label: ctx.t("profile.effort.none") }]
        return [{ value: "", label: "—" }, ...model.variants.map((v) => ({ value: v, label: v }))]
      }
      return [{ value: "", label: "—" }, ...FALLBACK_EFFORTS.map((v) => ({ value: v, label: v }))]
    }

    function onProviderChange(providerID) {
      setSelectedProvider(providerID)
      const nextDrafts = { ...drafts() }
      for (const a of agents()) {
        const draft = nextDrafts[a.name]
        if (draft && draft.providerID !== providerID) {
          nextDrafts[a.name] = a.model
            ? {
                providerID: a.model.providerID,
                modelID: a.model.modelID,
                reasoningEffort: a.model.variant ?? null,
              }
            : { providerID: "", modelID: "", reasoningEffort: null }
        }
      }
      setDrafts(nextDrafts)
      const draftDef = defaultDraft()
      if (draftDef && draftDef.providerID !== providerID) {
        const cur = defaultModel()
        setDefaultDraft(cur ? { providerID: cur.providerID, modelID: cur.modelID } : null)
      }
    }

    function onAgentModelChange(agentName, modelID) {
      const providerID = selectedProvider()
      const model = findModelDef(providerID, modelID)
      const prev = drafts()[agentName] || { providerID: "", modelID: "", reasoningEffort: null }
      let effort = agentName === "compaction" ? null : prev.reasoningEffort
      if (effort && model && Array.isArray(model.variants) && !model.variants.includes(effort)) effort = null
      setDrafts({ ...drafts(), [agentName]: { providerID, modelID, reasoningEffort: effort } })
    }

    function onAgentEffortChange(agentName, value) {
      const prev = drafts()[agentName]
      if (!prev) return
      setDrafts({ ...drafts(), [agentName]: { ...prev, reasoningEffort: value ? value : null } })
    }

    function onDefaultModelChange(modelID) {
      setDefaultDraft({ providerID: selectedProvider(), modelID })
    }

    function applyDefaultModelToAll() {
      const providerID = selectedProvider()
      const def = defaultModel()
      const draftDef = defaultDraft()
      let modelID = ""
      if (draftDef && draftDef.providerID === providerID && draftDef.modelID) modelID = draftDef.modelID
      else if (def && def.providerID === providerID && def.modelID) modelID = def.modelID
      if (!modelID) {
        ctx.toast.show({
          variant: "error",
          title: ctx.t("profile.error.noDefaultModelTitle"),
          description: ctx.t("profile.error.noDefaultModelDescription"),
        })
        return
      }
      const next = { ...drafts() }
      for (const a of agents()) {
        next[a.name] = { providerID, modelID, reasoningEffort: null }
      }
      setDrafts(next)
      toastSuccess(ctx.t("profile.toast.defaultAppliedTitle"), ctx.t("profile.toast.defaultAppliedDescription"))
    }

    function copyFromAgent() {
      const source = agents().find((a) => a.name === copySource())
      if (!source) {
        ctx.toast.show({ variant: "error", title: ctx.t("profile.error.selectSourceAgent") })
        return
      }
      const draft = drafts()[source.name]
      const providerID = draft && draft.providerID ? draft.providerID : source.model && source.model.providerID
      const modelID = draft && draft.modelID ? draft.modelID : source.model && source.model.modelID
      if (!providerID || !modelID) {
        ctx.toast.show({ variant: "error", title: ctx.t("profile.error.sourceAgentNoModel") })
        return
      }
      let effort = null
      if (source.name !== "compaction") {
        const raw = draft && draft.providerID === providerID ? draft.reasoningEffort : source.model && source.model.variant
        const model = findModelDef(providerID, modelID)
        effort = raw && (!model || !Array.isArray(model.variants) || model.variants.includes(raw)) ? raw : null
      }
      if (providerID !== selectedProvider()) setSelectedProvider(providerID)
      const next = { ...drafts() }
      for (const a of agents()) {
        if (a.name === source.name) continue
        next[a.name] = {
          providerID,
          modelID,
          reasoningEffort: a.name === "compaction" ? null : effort,
        }
      }
      setDrafts(next)
      toastSuccess(ctx.t("profile.toast.copiedTitle"), ctx.t("profile.toast.defaultAppliedDescription"))
    }

    async function revertLastProfile() {
      const last = backups()[0]
      const confirmed = await ctx.dialogs.confirm({
        title: ctx.t("profile.settings.revert.title"),
        description: last
          ? ctx.t("profile.settings.revert.description", {
              time: formatBackupTime(last.createdAt),
              profile: last.profile ? ctx.t("profile.settings.revert.profileNote", { profile: last.profile }) : "",
            })
          : ctx.t("profile.settings.revert.descriptionNoBackup"),
        confirm: ctx.t("profile.settings.revert.confirm"),
        cancel: ctx.t("profile.settings.revert.cancel"),
        danger: true,
      })
      if (!confirmed) return
      try {
        const res = await rpc().revert({})
        const restored = res.restored || []
        toastSuccess(ctx.t("profile.toast.revertedTitle"), restored.length ? restored.join(", ") : ctx.t("profile.common.done"))
        await Promise.all([loadProfiles(true), loadAgents(true), loadBackups(true)])
      } catch (err) {
        toastError(ctx.t("profile.error.revertFailed"), err)
        await Promise.all([loadProfiles(true), loadAgents(true), loadBackups(true)])
      }
    }

    const FavoriteButton = (props) => {
      const fav = () => isFavorite(props.providerID, props.modelID)
      return (
        <ctx.ui.IconButton
          class="profile-star-button"
          icon={fav() ? "star-filled" : "star"}
          label={fav() ? ctx.t("profile.favorites.remove") : ctx.t("profile.favorites.add")}
          pressed={fav()}
          disabled={!props.providerID || !props.modelID}
          onClick={() => void toggleFavorite(props.providerID, props.modelID)}
        />
      )
    }

    async function applyDrafts() {
      if (defaultOnly()) {
        const draftDef = defaultDraft()
        if (!draftDef || !draftDef.providerID || !draftDef.modelID) {
          ctx.toast.show({ variant: "error", title: ctx.t("profile.error.selectDefaultModel") })
          return
        }
        const input = { model: draftDef.providerID + "/" + draftDef.modelID }
        const confirmedDefault = await previewAndConfirm(input, ctx.t("profile.preview.confirmApplyDefaultOnly"))
        if (!confirmedDefault) return
        try {
          const res = await rpc().apply(input)
          const changed = res.changed || []
          toastSuccess(ctx.t("profile.common.applied"), changed.length ? changed.join(", ") : ctx.t("profile.common.noChanges"))
          await Promise.all([loadProfiles(true), loadAgents(true, true), loadBackups(true)])
        } catch (err) {
          toastError(ctx.t("profile.error.applyDefaultFailed"), err)
        }
        return
      }
      const agentPatch = {}
      for (const a of agents()) {
        const draft = drafts()[a.name]
        if (!draft || !draft.providerID || !draft.modelID) continue
        const model = draft.providerID + "/" + draft.modelID
        const currentModel = a.model ? a.model.providerID + "/" + a.model.modelID : null
        if (a.name === "compaction") {
          if (model !== currentModel) agentPatch[a.name] = { model }
        } else {
          const effort = draft.reasoningEffort ? draft.reasoningEffort : null
          const currentEffort = a.model && a.model.variant ? a.model.variant : null
          if (model !== currentModel || effort !== currentEffort) {
            agentPatch[a.name] = { model, reasoningEffort: effort }
          }
        }
      }
      const input = {}
      if (Object.keys(agentPatch).length) input.agent = agentPatch
      const draftDef = defaultDraft()
      if (draftDef && draftDef.providerID && draftDef.modelID) {
        const cur = defaultModel()
        const curDef = cur ? cur.providerID + "/" + cur.modelID : null
        const nextDef = draftDef.providerID + "/" + draftDef.modelID
        if (nextDef !== curDef) input.model = nextDef
      }
      if (!Object.keys(input).length) {
        ctx.toast.show({ title: ctx.t("profile.error.noChangesToApply") })
        return
      }
      const confirmed = await previewAndConfirm(input, ctx.t("profile.preview.confirmApplyAgents"))
      if (!confirmed) return
      try {
        const res = await rpc().apply(input)
        const changed = res.changed || []
        toastSuccess(ctx.t("profile.common.applied"), changed.length ? changed.join(", ") : ctx.t("profile.common.noChanges"))
        await Promise.all([loadProfiles(true), loadAgents(true), loadBackups(true)])
      } catch (err) {
        toastError(ctx.t("profile.error.applyChangesFailed"), err)
      }
    }

    async function updateIndicator(value) {
      const prev = indicator()
      setIndicator(value)
      try {
        const res = await rpc()["ui.set"]({ indicator: value })
        setIndicator(normalizeIndicator(res.indicator))
        toastSuccess(ctx.t("profile.toast.indicatorUpdated"))
      } catch (err) {
        setIndicator(prev)
        toastError(ctx.t("profile.error.saveIndicatorFailed"), err)
      }
    }

    const ProfilePanelView = () => (
      <div class="profile-panel">
        <div>
          <div class="profile-panel-title">
            {ctx.t("profile.panel.title", { name: current() ?? ctx.t("profile.common.custom") })}
          </div>
          <div class="profile-panel-subtitle">{ctx.t("profile.panel.subtitle")}</div>
        </div>
        <div class="profile-panel-list">
          <For each={profiles()}>
            {(p) => (
              <div class="profile-panel-row">
                <div class="profile-panel-row-text">
                  <div class="profile-panel-row-label">
                    {p.label}
                    {current() === p.name ? ctx.t("profile.common.currentSuffix") : ""}
                    {p.valid ? "" : ctx.t("profile.common.invalidSuffix")}
                  </div>
                  <div class="profile-panel-row-detail">{p.valid ? p.name : p.error}</div>
                </div>
                <ctx.ui.Button
                  class="profile-panel-row-btn"
                  disabled={!p.valid || current() === p.name}
                  onClick={() => void selectProfileByName(p.name)}
                >
                  {ctx.t("profile.common.apply")}
                </ctx.ui.Button>
              </div>
            )}
          </For>
        </div>
        <ctx.ui.Button variant="ghost" onClick={() => void refreshAll()}>
          {ctx.t("profile.common.refresh")}
        </ctx.ui.Button>
      </div>
    )

    const ProfilesSettings = () => {
      onMount(() => {
        void refreshAll()
      })
      return (
        <ctx.ui.SettingsLayout
          title={ctx.t("profile.settings.title")}
          description={ctx.t("profile.settings.description")}
        >
          <ctx.ui.SettingsSection
            title={ctx.t("profile.settings.sectionProfiles")}
            footer={
              <Show when={loadError()}>
                <div class="profile-load-error" role="alert">
                  {loadError()}
                </div>
              </Show>
            }
          >
            <ctx.ui.SettingsRow
              id="profile-current"
              title={ctx.t("profile.settings.current.title")}
              description={ctx.t("profile.settings.current.description")}
            >
              <div class="profile-stack">
                <ctx.ui.Select
                  class="profile-field"
                  label={ctx.t("profile.common.profileLabel")}
                  options={profileOptions()}
                  value={profileChoice() || undefined}
                  placeholder={ctx.t("profile.settings.current.placeholder")}
                  onChange={(value) => void selectProfileByName(value)}
                />
                <Show when={selectedProfile()}>
                  <Show when={selectedProfile().description}>
                    <div class="profile-selected-description">{selectedProfile().description}</div>
                  </Show>
                  <div
                    class={
                      selectedProfile().valid
                        ? "profile-validity"
                        : "profile-validity profile-validity-invalid"
                    }
                    role={selectedProfile().valid ? "status" : "alert"}
                  >
                    {selectedProfile().valid
                      ? ctx.t("profile.settings.current.valid")
                      : ctx.t("profile.settings.current.invalid", {
                          error: selectedProfile().error || ctx.t("profile.common.invalid"),
                        })}
                  </div>
                </Show>
              </div>
            </ctx.ui.SettingsRow>
            <ctx.ui.SettingsRow
              id="profile-save"
              title={ctx.t("profile.settings.save.title")}
              description={ctx.t("profile.settings.save.description")}
            >
              <div class="profile-inline">
                <ctx.ui.TextInput
                  class="profile-inline-input"
                  label={ctx.t("profile.settings.save.nameLabel")}
                  placeholder="my-profile"
                  value={newProfileName()}
                  onInput={setNewProfileName}
                  onSubmit={(value) => void saveProfileFromUi(value)}
                />
                <ctx.ui.Button
                  class="profile-inline-btn"
                  disabled={!newProfileName().trim()}
                  onClick={() => void saveProfileFromUi(newProfileName())}
                >
                  {ctx.t("profile.common.save")}
                </ctx.ui.Button>
              </div>
            </ctx.ui.SettingsRow>
            <ctx.ui.SettingsRow
              id="profile-revert"
              title={ctx.t("profile.settings.revert.title")}
              description={
                backups().length
                  ? ctx.t("profile.settings.revert.lastBackup", {
                      time: formatBackupTime(backups()[0].createdAt),
                      profile: backups()[0].profile
                        ? ctx.t("profile.settings.revert.profileNote", { profile: backups()[0].profile })
                        : "",
                    })
                  : ctx.t("profile.settings.revert.noBackups")
              }
            >
              <ctx.ui.Button
                class="profile-action-btn"
                variant="danger"
                disabled={!backups().length}
                onClick={() => void revertLastProfile()}
              >
                {ctx.t("profile.settings.revert.confirm")}
              </ctx.ui.Button>
            </ctx.ui.SettingsRow>
          </ctx.ui.SettingsSection>

          <ctx.ui.SettingsSection title={ctx.t("profile.settings.sectionManage")}>
            <ctx.ui.SettingsRow
              id="profile-new-name"
              title={ctx.t("profile.settings.newName.title")}
              description={ctx.t("profile.settings.newName.description")}
            >
              <ctx.ui.TextInput
                class="profile-field"
                label={ctx.t("profile.settings.newName.title")}
                placeholder="new-name"
                value={profileActionName()}
                onInput={setProfileActionName}
              />
            </ctx.ui.SettingsRow>
            <ctx.ui.SettingsRow
              id="profile-manage"
              title={ctx.t("profile.settings.duplicate.title")}
              description={ctx.t("profile.settings.duplicate.description")}
            >
              <ctx.ui.Button
                class="profile-action-btn"
                disabled={!profileChoice()}
                onClick={() => void duplicateProfileFromUi()}
              >
                {ctx.t("profile.common.duplicate")}
              </ctx.ui.Button>
            </ctx.ui.SettingsRow>
            <ctx.ui.SettingsRow
              id="profile-rename"
              title={ctx.t("profile.settings.rename.title")}
              description={ctx.t("profile.settings.rename.description")}
            >
              <ctx.ui.Button
                class="profile-action-btn"
                disabled={!profileChoice() || !profileActionName().trim()}
                onClick={() => void renameProfileFromUi()}
              >
                {ctx.t("profile.common.rename")}
              </ctx.ui.Button>
            </ctx.ui.SettingsRow>
            <ctx.ui.SettingsRow
              id="profile-export"
              title={ctx.t("profile.settings.export.title")}
              description={ctx.t("profile.settings.export.description")}
            >
              <ctx.ui.Button
                class="profile-action-btn"
                disabled={!profileChoice()}
                onClick={() => void exportProfileFromUi()}
              >
                {ctx.t("profile.common.exportJson")}
              </ctx.ui.Button>
            </ctx.ui.SettingsRow>
            <ctx.ui.SettingsRow
              id="profile-delete"
              title={ctx.t("profile.settings.delete.title")}
              description={ctx.t("profile.settings.delete.rowDescription")}
            >
              <ctx.ui.Button
                class="profile-action-btn"
                variant="danger"
                disabled={!profileChoice()}
                onClick={() => void deleteProfileByName(profileChoice())}
              >
                {ctx.t("profile.common.delete")}
              </ctx.ui.Button>
            </ctx.ui.SettingsRow>
          </ctx.ui.SettingsSection>

          <ctx.ui.SettingsSection title={ctx.t("profile.settings.sectionProvider")}>
            <ctx.ui.SettingsRow id="profile-provider" title={ctx.t("profile.settings.provider.title")}>
              <ctx.ui.Select
                class="profile-field profile-field-wide"
                label={ctx.t("profile.settings.provider.title")}
                options={providerOptions()}
                value={selectedProvider() || undefined}
                placeholder={ctx.t("profile.settings.provider.placeholder")}
                onChange={onProviderChange}
              />
            </ctx.ui.SettingsRow>
            <ctx.ui.SettingsRow
              id="profile-model-search"
              title={ctx.t("profile.settings.search.title")}
              description={ctx.t("profile.settings.search.description")}
            >
              <ctx.ui.TextInput
                class="profile-field"
                label={ctx.t("profile.settings.search.title")}
                type="search"
                placeholder={ctx.t("profile.settings.search.placeholder")}
                value={modelSearch()}
                onInput={setModelSearch}
              />
            </ctx.ui.SettingsRow>
            <ctx.ui.SettingsRow
              id="profile-favorites-filter"
              title={ctx.t("profile.settings.favoritesOnly.title")}
              description={ctx.t("profile.settings.favoritesOnly.description")}
            >
              <ctx.ui.Switch
                label={ctx.t("profile.settings.favoritesOnly.title")}
                hideLabel
                checked={favoritesOnly()}
                onChange={setFavoritesOnly}
              />
            </ctx.ui.SettingsRow>
            <ctx.ui.SettingsRow id="profile-default-model" title={ctx.t("profile.settings.defaultModel.title")}>
              <div class="profile-model-grid">
                <ctx.ui.Select
                  class="profile-agent-model"
                  label={ctx.t("profile.settings.defaultModel.title")}
                  options={modelOptionsForSelectedProvider()}
                  value={defaultDraftModelValue()}
                  placeholder={ctx.t("profile.common.modelPlaceholder")}
                  onChange={onDefaultModelChange}
                />
                <span class="profile-grid-spacer" aria-hidden="true" />
                <FavoriteButton providerID={selectedProvider()} modelID={defaultDraftModelValue() ?? ""} />
              </div>
            </ctx.ui.SettingsRow>
            <For each={agents()}>
              {(a) => (
                <ctx.ui.SettingsRow
                  id={"profile-agent-" + a.name}
                  title={
                    a.name +
                    (a.source === "config" && a.name !== "compaction"
                      ? ctx.t("profile.common.compactionSuffix")
                      : "")
                  }
                >
                  <div class="profile-model-grid">
                    <ctx.ui.Select
                      class="profile-agent-model"
                      label={ctx.t("profile.settings.agentModelLabel", { name: a.name })}
                      options={modelOptionsForSelectedProvider()}
                      value={draftModelValue(a.name)}
                      placeholder={ctx.t("profile.common.modelPlaceholder")}
                      onChange={(value) => onAgentModelChange(a.name, value)}
                    />
                    <Show
                      when={a.name !== "compaction"}
                      fallback={<span class="profile-grid-spacer" aria-hidden="true" />}
                    >
                      <ctx.ui.Select
                        class="profile-agent-effort"
                        label={ctx.t("profile.settings.agentEffortLabel", { name: a.name })}
                        options={effortOptionsFor(a.name)}
                        value={draftEffortValue(a.name)}
                        placeholder="—"
                        onChange={(value) => onAgentEffortChange(a.name, value)}
                      />
                    </Show>
                    <FavoriteButton providerID={selectedProvider()} modelID={draftModelValue(a.name) ?? ""} />
                  </div>
                </ctx.ui.SettingsRow>
              )}
            </For>
            <ctx.ui.SettingsRow
              id="profile-bulk-default"
              title={ctx.t("profile.settings.bulkDefault.title")}
              description={ctx.t("profile.settings.bulkDefault.description")}
            >
              <ctx.ui.Button class="profile-action-btn" onClick={applyDefaultModelToAll}>
                {ctx.t("profile.settings.bulkDefault.button")}
              </ctx.ui.Button>
            </ctx.ui.SettingsRow>
            <ctx.ui.SettingsRow
              id="profile-bulk-copy"
              title={ctx.t("profile.settings.bulkCopy.title")}
              description={ctx.t("profile.settings.bulkCopy.description")}
            >
              <div class="profile-inline">
                <ctx.ui.Select
                  class="profile-inline-input"
                  label={ctx.t("profile.settings.bulkCopy.sourceLabel")}
                  options={agents().map((a) => ({ value: a.name, label: a.name }))}
                  value={copySource() || undefined}
                  placeholder={ctx.t("profile.settings.bulkCopy.sourcePlaceholder")}
                  onChange={(value) => setCopySource(value)}
                />
                <ctx.ui.Button class="profile-inline-btn" onClick={copyFromAgent}>
                  {ctx.t("profile.settings.bulkCopy.button")}
                </ctx.ui.Button>
              </div>
            </ctx.ui.SettingsRow>
            <ctx.ui.SettingsRow
              id="profile-default-only"
              title={ctx.t("profile.settings.defaultOnly.title")}
              description={ctx.t("profile.settings.defaultOnly.description")}
            >
              <ctx.ui.Switch
                label={ctx.t("profile.settings.defaultOnly.label")}
                hideLabel
                checked={defaultOnly()}
                onChange={setDefaultOnly}
              />
            </ctx.ui.SettingsRow>
            <ctx.ui.SettingsRow
              id="profile-apply"
              title={ctx.t("profile.settings.apply.title")}
              description={ctx.t("profile.settings.apply.description")}
            >
              <ctx.ui.Button
                class="profile-action-btn"
                variant="contrast"
                onClick={() => void applyDrafts()}
              >
                {ctx.t("profile.common.apply")}
              </ctx.ui.Button>
            </ctx.ui.SettingsRow>
          </ctx.ui.SettingsSection>

          <ctx.ui.SettingsSection title={ctx.t("profile.settings.sectionIndicator")}>
            <ctx.ui.SettingsRow
              id="profile-indicator"
              title={ctx.t("profile.settings.indicator.title")}
              description={ctx.t("profile.settings.indicator.description")}
            >
              <ctx.ui.Select
                class="profile-field"
                label={ctx.t("profile.settings.indicator.label")}
                options={indicatorOptions()}
                value={indicator()}
                placeholder={ctx.t("profile.indicator.panel")}
                onChange={(value) => void updateIndicator(value)}
              />
            </ctx.ui.SettingsRow>
          </ctx.ui.SettingsSection>
        </ctx.ui.SettingsLayout>
      )
    }

    createKeyed(
      () => true,
      () => {
        void refreshAll()
      },
    )

    async function runProfileCommand(input) {
      const arg = typeof input === "string" ? input.trim() : ""
      if (!arg) return openProfileDialog()
      let res
      try {
        res = await rpc().list({})
      } catch (err) {
        toastError(ctx.t("profile.error.loadProfiles"), err)
        return
      }
      const list = res.profiles || []
      setProfiles(list)
      setCurrent(res.current ?? null)
      setProfileChoice(res.current ?? "")
      const lower = arg.toLowerCase()
      const target =
        list.find((p) => p.name.toLowerCase() === lower) || list.find((p) => p.label.toLowerCase() === lower)
      if (!target) {
        ctx.toast.show({
          variant: "error",
          title: ctx.t("profile.error.profileNotFoundTitle", { name: arg }),
          description: list.length
            ? ctx.t("profile.error.availableProfiles", { names: list.map((p) => p.name).join(", ") })
            : ctx.t("profile.error.noProfilesTitle"),
        })
        return
      }
      if (!target.valid) {
        ctx.toast.show({
          variant: "error",
          title: ctx.t("profile.error.invalidProfile", { name: target.name }),
          description: target.error || ctx.t("profile.common.invalid"),
        })
        return
      }
      await selectProfileByName(target.name)
    }

    ctx.add(Command, () => ({
      id: "profile",
      title: ctx.t("profile.command.title"),
      description: ctx.t("profile.command.description"),
      group: ctx.t("profile.command.group"),
      slash: { name: "profile", arguments: true },
      run: (input) => runProfileCommand(input),
    }))

    ctx.add(SettingsPage, {
      id: "profile",
      icon: "server",
      get title() {
        return ctx.t("profile.settings.title")
      },
      get entries() {
        return [
          {
            id: "profile-current",
            title: ctx.t("profile.settings.entry.current.title"),
            keywords: ctx.t("profile.settings.entry.current.keywords"),
          },
          {
            id: "profile-save",
            title: ctx.t("profile.settings.entry.save.title"),
            keywords: ctx.t("profile.settings.entry.save.keywords"),
          },
          {
            id: "profile-revert",
            title: ctx.t("profile.settings.entry.revert.title"),
            keywords: ctx.t("profile.settings.entry.revert.keywords"),
          },
          {
            id: "profile-new-name",
            title: ctx.t("profile.settings.entry.newName.title"),
            keywords: ctx.t("profile.settings.entry.newName.keywords"),
          },
          {
            id: "profile-manage",
            title: ctx.t("profile.settings.entry.manage.title"),
            keywords: ctx.t("profile.settings.entry.manage.keywords"),
          },
          {
            id: "profile-rename",
            title: ctx.t("profile.settings.entry.rename.title"),
            keywords: ctx.t("profile.settings.entry.rename.keywords"),
          },
          {
            id: "profile-export",
            title: ctx.t("profile.settings.entry.export.title"),
            keywords: ctx.t("profile.settings.entry.export.keywords"),
          },
          {
            id: "profile-delete",
            title: ctx.t("profile.settings.entry.delete.title"),
            keywords: ctx.t("profile.settings.entry.delete.keywords"),
          },
          {
            id: "profile-provider",
            title: ctx.t("profile.settings.entry.provider.title"),
            keywords: ctx.t("profile.settings.entry.provider.keywords"),
          },
          {
            id: "profile-model-search",
            title: ctx.t("profile.settings.entry.modelSearch.title"),
            keywords: ctx.t("profile.settings.entry.modelSearch.keywords"),
          },
          {
            id: "profile-favorites-filter",
            title: ctx.t("profile.settings.entry.favoritesFilter.title"),
            keywords: ctx.t("profile.settings.entry.favoritesFilter.keywords"),
          },
          {
            id: "profile-default-model",
            title: ctx.t("profile.settings.entry.defaultModel.title"),
            keywords: ctx.t("profile.settings.entry.defaultModel.keywords"),
          },
          {
            id: "profile-bulk-default",
            title: ctx.t("profile.settings.entry.bulkDefault.title"),
            keywords: ctx.t("profile.settings.entry.bulkDefault.keywords"),
          },
          {
            id: "profile-bulk-copy",
            title: ctx.t("profile.settings.entry.bulkCopy.title"),
            keywords: ctx.t("profile.settings.entry.bulkCopy.keywords"),
          },
          {
            id: "profile-default-only",
            title: ctx.t("profile.settings.entry.defaultOnly.title"),
            keywords: ctx.t("profile.settings.entry.defaultOnly.keywords"),
          },
          {
            id: "profile-apply",
            title: ctx.t("profile.settings.entry.apply.title"),
            keywords: ctx.t("profile.settings.entry.apply.keywords"),
          },
          {
            id: "profile-indicator",
            title: ctx.t("profile.settings.entry.indicator.title"),
            keywords: ctx.t("profile.settings.entry.indicator.keywords"),
          },
        ]
      },
      render: () => <ProfilesSettings />,
    })

    const profileTab = {
      id: "profile",
      get title() {
        return ctx.t("profile.panel.tabTitle")
      },
      closable: false,
      pinned: true,
      fallback: true,
    }

    ctx.add(Panel, () =>
      panelOn()
        ? {
            id: "profile",
            region: "side",
            render: () => <ProfilePanelView />,
            list: () => [profileTab],
          }
        : undefined,
    )

    ctx.add(ComposerPill, () => {
      if (!pillOn()) return undefined
      return {
        id: "profile",
        order: 0,
        show() {
          const list = profiles()
          if (!list.length) return undefined
          const rows = list.map((p) => ({
            id: p.name,
            label:
              p.label +
              (current() === p.name ? ctx.t("profile.common.currentSuffix") : "") +
              (p.valid ? "" : ctx.t("profile.common.invalidSuffix")),
            detail: p.valid ? p.name : ctx.t("profile.common.invalid"),
            tone: p.valid ? (current() === p.name ? "success" : undefined) : "danger",
            run: () => {
              if (p.valid) void selectProfileByName(p.name)
              else {
                ctx.toast.show({
                  variant: "error",
                  title: ctx.t("profile.error.invalidProfile", { name: p.name }),
                  description: p.error || ctx.t("profile.common.invalid"),
                })
              }
            },
          }))
          return {
            label: current() ?? ctx.t("profile.common.custom"),
            title: ctx.t("profile.common.profilesTitle"),
            rows,
          }
        },
      }
    })

    ctx.add(Slot, () =>
      windowBottomOn()
        ? {
            at: "window.bottom",
            order: 10,
            render: () => (
              <div class="profile-bottom-strip">
                <ctx.ui.Button
                  class="profile-bottom-button"
                  size="small"
                  variant="ghost"
                  onClick={() => ctx.layout.settings("profile")}
                >
                  <span class="profile-bottom-label">
                    {ctx.t("profile.bottom.label", { name: current() ?? ctx.t("profile.common.custom") })}
                  </span>
                  <span class="profile-bottom-hint">{ctx.t("profile.bottom.hint")}</span>
                </ctx.ui.Button>
              </div>
            ),
          }
        : undefined,
    )

    ctx.add(Slot, () =>
      panelEndOn()
        ? {
            at: "session.panel.end",
            order: 10,
            render: () => (
              <ctx.ui.Button
                size="small"
                variant="ghost"
                onClick={() => {
                  if (!ctx.commands.run(ctx.id + ".profile")) void openProfileDialog()
                }}
              >
                {current() ?? ctx.t("profile.common.custom")}
              </ctx.ui.Button>
            ),
          }
        : undefined,
    )

    try {
      const client = ctx.client.rpc(ProfileRpc)
      if (client && client.events && typeof client.events.on === "function") {
        subscriptionCleanup = client.events.on("changed", () => {
          scheduleRefresh()
        })
      }
    } catch (err) {
      console.error("[profile] rpc event subscription failed: " + errorText(err))
    }

    return () => {
      if (refreshTimer !== null) clearTimeout(refreshTimer)
      if (typeof subscriptionCleanup === "function") subscriptionCleanup()
    }
  },
})