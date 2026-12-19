export const encryption = {
  encryptNote: '加密笔记',
  unlockNote: '解锁笔记',
  removeEncryption: '移除加密',

  encryptWarning:
    '如果忘记密码，笔记内容将永久丢失，无法恢复。',
  agentTasksWarning:
    '此笔记含有已交给 AI 智能体的任务。加密会永久删除所有同步设备上的相关报告，任务本身仍保留在笔记中。',
  agentTasksConfirm: '删除智能体报告',
  removeWarning:
    '此操作将永久解密笔记，内容将以明文存储在磁盘上。',

  password: '密码',
  enterPassword: '输入密码',
  confirmPassword: '确认密码',
  passwordsDoNotMatch: '两次输入的密码不一致',

  advancedOptions: '高级选项',
  iterations: '迭代次数',
  iterationsInfo:
    'PBKDF2 密钥派生轮数。次数越多，暴力破解越难，加密和解密也越慢。OWASP 建议至少 210,000 次。',
  saltLength: '盐值长度',
  saltLengthInfo:
    '用于密钥派生的随机盐值大小，以字节计。标准最小值为 16 字节（128 位）。',
  bytesRange: '字节（{min}–{max}）',
  hashAlgorithm: '哈希算法',
  hashAlgorithmInfo:
    'PBKDF2 使用的哈希函数。SHA-512 在 GPU 上运行较慢，更能抵御并行暴力破解。',

  encryptError: '加密时出错，请重试。',
  wrongPassword: '密码错误，请重试。',

  noteEncrypted: '此笔记已加密',
  unlock: '解锁',
}
