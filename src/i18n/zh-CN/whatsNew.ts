export const whatsNew = {
  titleDiscover: '探索 NoteFlow',
  titleNew: 'NoteFlow v{version} 新功能',
  titleNewNoVersion: 'NoteFlow 新功能',
  dialogLabel: 'NoteFlow 更新内容',
  counter: '{current} / {total}',
  back: '返回',
  next: '下一步',
  skip: '跳过',
  startWriting: '开始写作',
  close: '关闭导览',
  progressLabel: '导览幻灯片',
  goToSlide: '转到第 {n} 页：{title}',
  keysLabel: '快捷键',
  keyboardHint: '← → 翻页 · Esc 关闭',

  slides: {
    sections: {
      title: '一篇笔记，多个分区',
      body: '每篇笔记都能用标签页划分多个分区，方便管理同一项目的不同页面。点击标签栏的 +（或按 {newSection}）添加分区，命名后即可开始输入。按 {nextSection} 切换分区。',
    },
    kanban: {
      title: '笔记中的看板',
      body: '输入 /kanban，即可在各列间拖动卡片。底层仍是纯 Markdown，方便在各处同步。',
    },
    'links-palette': {
      title: '链接内容，快速跳转',
      body: '输入 / 并选择「链接分区」，将不同笔记中的想法关联起来。按 {palette} 打开命令面板，快速访问任意笔记或操作。',
    },
    'quick-capture': {
      title: '临时笔记',
      body: '需要随手记点东西？点击侧边栏的计时器按钮（{tempNote}）打开临时笔记，24 小时后自动删除。点击日期可修改删除时间或永久保留。随时按 {showApp} 唤出 NoteFlow。',
    },
    windows: {
      title: '便签和浮动窗口',
      body: '按 {sticky} 将分区置顶，或在独立窗口中打开它，方便并排工作。',
    },
    brain: {
      title: '认识知识图谱',
      body: '每篇笔记都是一个节点，链接形成连线，所有关系均在本机计算。在 AI 面板中选择服务商（使用你的 AI 订阅、自己的 API 密钥或本地模型）并提问，回答用到的笔记会亮起。',
    },
    ai: {
      title: '了解你笔记的 AI',
      body: '与笔记对话，让智能体帮你整理笔记，充实你的第二大脑。可登录你的 ChatGPT、Claude 或 Copilot 订阅，或使用自己的 API 密钥。',
    },
    agents: {
      title: 'AI 智能体也能记笔记',
      body: 'Claude Code、Codex 或脚本都能通过 noteflow CLI 读写笔记。用自然语言提出要求，更改会实时显示在应用中。',
    },
    sync: {
      title: '在每台设备上查看笔记',
      body: '同步到自己的私有 GitHub 仓库，或启用支持可选端到端加密的 NoteFlow Cloud。',
    },
    snippets: {
      title: '一键插入文本片段',
      body: '点击工具栏的印章按钮，在光标处插入默认片段，可包含当天日期。点击旁边的箭头查看其他片段或创建自己的片段。',
    },
    'agent-tasks': {
      title: '将任务交给 AI 智能体',
      body: '将清单任务交给 Claude Code、Codex 等编程智能体。点击任务旁的机器人图标，再点击「运行」。智能体在终端中工作，笔记会实时显示进度，完成后勾选任务，点击即可查看报告。点击标题栏的智能体按钮，可在图谱上查看所有项目、各智能体的工作及需要你处理的事项。',
    },
    'linked-files': {
      title: '直接编辑文本文件',
      body: '右键点击大号 + 按钮，或将 Markdown 或文本文件（如项目 README、.txt 或配置文件）拖入窗口即可链接。也可从系统选择「打开方式 → NoteFlow」。编辑会直接写入原文件，反映在项目和 Git 历史中，外部更改也会在这里显示。链接文件仅保留在本机。',
    },
    drawings: {
      title: '在笔记中绘图',
      body: '输入 /draw 打开画布，用形状、箭头和文字绘图。点击「完成」插入笔记，绘图以纯文本存储并正常同步。你、AI 或 CLI 编写的 Mermaid 图表也会渲染，还能手动编辑。',
    },
    mobile: {
      title: '随身携带 NoteFlow',
      body: 'Android 版 NoteFlow 已上架 Google Play。连接同一 GitHub 仓库或 NoteFlow Cloud 账号，即可像电脑上一样双向同步笔记。iPhone 版将于稍后推出。',
    },
    'release-2-3-0': {
      title: 'v2.3 的其他更新',
      body: '本版本还带来了以下改进，点击查看功能和使用位置。',
    },
    'release-2-4-0': {
      title: 'v2.4 的其他更新',
      body: '本版本的更多更新，点击查看功能和使用位置。',
    },
    more: {
      title: '更多功能',
      body: '日常使用中，你还会发现这些实用的小改进。',
    },
  },

  extras: {
    encrypted: '加密笔记',
    templates: '模板',
    themes: '主题与强调色',
    alarms: '带提醒的任务',
    split: '分屏视图 ({split})',
    allContent: '全部内容视图',
    import: '从 Notion、Keep 和 OneNote 导入',
    tables: '电子表格式操作',
    versionHistory: '分区版本历史',
    navHistory: '后退与前进 ({nav})',
    dragOut: '将笔记拖出为独立窗口',
    taskDrag: '拖动任务排序',
    checkedToBottom: '已完成任务自动移至底部',
    taskProgress: '清单进度',
    agentsView: '图谱上的智能体视图',
    remoteRun: '在其他电脑上运行任务',
    aiSubscription: '使用 ChatGPT、Claude 或 Copilot 订阅聊天',
    aiOff: '关闭 AI 助手',
    brain2d: '星座图，全新的二维知识图谱',
    oneNote: '从 OneNote 导入',
    textMenu: '文本右键菜单',
    drawingImages: '将图片粘贴到绘图',
  },

  extrasInfo: {
    encrypted: '打开笔记的 ⋯ 菜单，选择「加密笔记」并设置密码。在侧边栏右键点击即可解锁或重新锁定。',
    templates: '在笔记的 ⋯ 菜单中选择「保存为模板」，即可将笔记转为模板。在「设置 → 模板」中用它创建新笔记。',
    themes: '在「设置 → 外观」中从 14 款浅色和深色主题中选择，还能调整强调色、字体和编辑器配色。',
    alarms: '将鼠标悬停在任务上，点击日历图标设置截止日期和提醒时间。届时你会收到系统通知。',
    split: '在侧边栏对笔记使用 {split}（或右键选择「并排打开」），即可与当前笔记并排显示。',
    allContent: '点击侧边栏搜索框旁的网格按钮，全屏浏览全部笔记。左侧是分组和文件夹，中间按日期或自定义顺序列出笔记，右侧可编辑所选分区。点击侧边栏的分组名称即可在此打开分组。',
    import: '前往「设置 → 数据 → 导入笔记」，选择 Notion、Google Keep 或 OneNote，查看导出笔记的步骤。',
    tables: '输入 /table 插入表格。悬停在单元格上可显示行列手柄，点击打开菜单，拖动调整位置。拖动列的右边缘调整列宽，选中单元格查看总和，还能与 Excel 或 Google 表格互相复制粘贴。',
    versionHistory: 'NoteFlow Cloud 为每个分区保留 30 天历史版本。打开编辑器中分区的 ⋯ 菜单（或右键点击标签），选择「版本历史」即可比较、预览和恢复。',
    navHistory: '使用鼠标侧键或 {nav}，就能像在浏览器里一样在访问过的笔记和视图间后退或前进。',
    dragOut: '从侧边栏或内容视图拖动笔记，在 NoteFlow 窗口外松开，即可在该位置打开独立窗口。',
    taskDrag: '悬停在任务上，拖动左侧的 ⋮⋮ 手柄，即可将任务连同子任务移到列表中的任意位置。',
    checkedToBottom: '开启「设置 → 编辑器 → 将已勾选项移到底部」。勾选任务会将其移至列表末尾，取消勾选则移回已完成任务上方。',
    taskProgress: '宽度设为「适合阅读」时，包含至少两项任务的清单左侧会显示细进度条，随勾选进度填充。可在「设置 → 编辑器 → 清单进度」中关闭。',
    agentsView: '启用智能体任务后，点击标题栏的智能体按钮即可在图谱上查看所有项目、排队的任务和智能体的工作，还可直接运行任务。',
    remoteRun: '在要运行任务的电脑上开启「设置 → 智能体任务 → 来自其他设备的请求」，点击「配对设备」。在本机的「添加电脑」中粘贴配对码。然后点击「运行」旁的 ▾，选择在那台电脑上运行。任务会在目标电脑同步时开始，请保持该电脑上的 NoteFlow 打开。',
    aiSubscription: '在「设置 → AI → 助手」中选择「你的订阅」。在浏览器中连接符合条件的 ChatGPT Plus、Pro 或 GitHub Copilot 订阅，也可通过 Claude Code CLI 连接 Claude 订阅。聊天会计入订阅用量，无需 API 密钥。',
    aiOff: '选择「设置 → AI → 助手 → 关闭」可隐藏 AI 聊天及所有入口。相关笔记仍可使用，各服务商的设置会保留到下次开启。',
    brain2d: '二维图谱以个人资料为中心排列各个分组。使用图例高亮分组，按 / 搜索，也可缩放。它比三维视图更节省资源，可在「设置 → 外观 → 知识图谱视图」中选择。',
    oneNote: '在 Windows 版 OneNote 中选择「文件 → 导出」，将页面或分区保存为单个文件网页 (.mht)。然后选择「设置 → 数据 → 导入笔记 → OneNote」。分区将转为分组，页面将转为笔记。',
    textMenu: '在笔记、表格单元格或输入框中右键点击文字，即可剪切、复制、粘贴或复制全部。右键点击链接可复制链接地址，右键点击图片可复制图片。',
    drawingImages: '复制图片并粘贴到已打开的绘图（/draw）中，即可像其他形状一样在画布上移动图片或调整大小。',
  },

  agentTasksAsk: {
    question: '你会使用 Claude Code 或 Codex 等编程智能体吗？',
    off: '开启智能体任务',
    on: '智能体任务已开启',
    hintOff: '此设置会在各设备间同步。稍后可在「设置 → 智能体任务」中更改。',
    hintOn: '在清单任务旁找到机器人图标。',
  },

  links: {
    googlePlay: '在 Google Play 获取',
  },

  settings: {
    playTour: '播放完整导览',
    playTourHint: '通过图文导览快速了解 NoteFlow 的功能。',
    slidesTitle: '幻灯片',
    releasesTitle: '版本说明',
    newBadge: '新分区',
    openSlide: '打开「{title}」',
    sinceVersion: 'v{version}',
  },
}
