export const exportImport = {
  export: '导出',
  import: '导入',

  selectAll: '全选（已选 {selected}/{total}）',
  noNotes: '暂无笔记',
  formatLabel: '格式：',
  exportToFolder: '导出到文件夹…',
  exportToFile: '导出到文件…',
  exporting: '正在等待保存对话框…',
  exportComplete: '导出完成',
  exportFailed: '导出失败',
  done: '完成',
  back: '返回',
  unknownError: '未知错误',

  sources: {
    noteflow: {
      label: 'NoteFlow 文件',
      cta: '选择文件',
      tutorial: '选择导出的 .noteflow 或 .json 文件，或单个 .md 或 .txt 文件。',
    },
    mdFolder: {
      label: 'Markdown 文件夹',
      cta: '选择文件夹',
      tutorial:
        '选择包含 .md 或 .txt 文件的文件夹（如 Obsidian 仓库）。子目录将转为分组和文件夹，并保留 YAML 前置元数据和 #标签。',
    },
    notion: {
      label: 'Notion',
      cta: '选择 .zip 文件',
      steps: [
        '在 Notion 中打开要导出的页面。',
        '点击右上角的 ••• → 导出。',
        '将导出格式设为 HTML。',
        '开启「包含子页面」和「为子页面创建文件夹」。',
        '点击「导出」，然后在此导入下载的 .zip 文件。',
      ],
    },
    keep: {
      label: 'Google Keep',
      cta: '选择 .zip 文件',
      steps: [
        '访问 takeout.google.com。',
        '点击「全部取消选择」，然后仅勾选 Keep。',
        '创建导出任务并下载 .zip 文件。',
        '在此导入下载的 .zip 文件。',
      ],
    },
    oneNote: {
      label: 'OneNote',
      cta: '选择 .mht 文件',
      folderCta: '选择文件夹',
      steps: [
        '在 Windows 版 OneNote 桌面应用中打开所需页面或分区。',
        '选择「文件 → 导出」。',
        '在「导出当前内容」下选择「页面」或「分区」。',
        '在「选择格式」下选择「单个文件网页 (*.mht)」，然后点击「导出」。',
        '在此导入一个或多个 .mht 文件，或包含这些文件的文件夹。分区将转为分组，页面将转为笔记。',
      ],
      note: 'OneNote 网页版和 Mac 版无法导出为 .mht。',
    },
  },

  picking: '正在打开文件选择器…',
  importing: '正在导入笔记…',
  importFailed: '导入失败',
  close: '关闭',
  invalidFile: '文件无效',
  couldNotRead: '无法读取导出文件',
  noNotesFound: '导出文件中未找到笔记',
  noNotesWithContent: '导出文件中未找到有内容的笔记',
  notesImported: {
    one: '已导入 {count} 篇笔记',
    other: '已导入 {count} 篇笔记',
  },

  noteCount: {
    one: '{count} 篇笔记',
    other: '{count} 篇笔记',
  },
  exportedOn: '导出于 {date}',
  conflictCount: {
    one: '{count} 处冲突',
    other: '{count} 处冲突',
  },
  idConflict: 'ID 已存在',
  dirConflict: '文件夹已存在',
  strategySkip: '跳过',
  strategyOverwrite: '覆盖',
  strategyKeepBoth: '两者都保留',
  willBeImported: '将导入 {count}/{total} 项',
  importNotes: '导入笔记',
}
