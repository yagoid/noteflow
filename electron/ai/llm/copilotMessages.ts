import type { Lang } from '../../i18n'

const en = {
  title: 'Connect GitHub Copilot',
  code: 'Enter this code on GitHub to authorize NoteFlow',
  open: 'Copy code and open GitHub',
  cancel: 'Cancel',
  cancelled: 'Copilot sign-in was cancelled.',
  expired: 'The GitHub code expired. Start the connection again.',
  auth: 'GitHub could not authorize this connection. Try signing in again.',
  scope: 'GitHub granted permissions beyond the requested profile access. NoteFlow discarded this token.',
  keyring: 'Unlock the system keychain to use your Copilot subscription.',
  signIn: 'Connect your GitHub Copilot account in Settings → AI.',
  models: 'GitHub did not return any enabled Copilot models. Check your subscription and organization policy.',
  runtime: 'The Copilot runtime could not start. Reinstall NoteFlow and try again.',
  request: 'Copilot could not complete the request. Check your connection, subscription, and available quota.',
  unauthorized: 'GitHub rejected this Copilot authorization. Reconnect in Settings → AI.',
  quota: 'Your Copilot quota or rate limit was reached. Check your usage on GitHub and try again later.',
  timeout: 'GitHub Copilot took too long to respond. Try again.',
  attachment: 'This Copilot connection supports text. Remove the image or PDF to continue.',
}

const es: typeof en = {
  title: 'Conectar GitHub Copilot',
  code: 'Introduce este código en GitHub para autorizar a NoteFlow',
  open: 'Copiar código y abrir GitHub',
  cancel: 'Cancelar',
  cancelled: 'Se canceló la conexión con Copilot.',
  expired: 'El código de GitHub ha caducado. Inicia de nuevo la conexión.',
  auth: 'GitHub no pudo autorizar la conexión. Vuelve a iniciar sesión.',
  scope: 'GitHub concedió permisos adicionales al acceso solicitado al perfil. NoteFlow ha descartado el token.',
  keyring: 'Desbloquea el llavero del sistema para usar tu suscripción de Copilot.',
  signIn: 'Conecta tu cuenta de GitHub Copilot en Ajustes → IA.',
  models: 'GitHub no devolvió ningún modelo de Copilot habilitado. Comprueba tu suscripción y la política de tu organización.',
  runtime: 'No se pudo iniciar el motor de Copilot. Reinstala NoteFlow y vuelve a intentarlo.',
  request: 'Copilot no pudo completar la petición. Comprueba la conexión, la suscripción y la cuota disponible.',
  unauthorized: 'GitHub rechazó esta autorización de Copilot. Vuelve a conectar la cuenta en Ajustes → IA.',
  quota: 'Has alcanzado el límite de uso o de peticiones de Copilot. Consulta el consumo en GitHub y vuelve a intentarlo más tarde.',
  timeout: 'GitHub Copilot ha tardado demasiado en responder. Vuelve a intentarlo.',
  attachment: 'Esta conexión de Copilot admite texto. Quita la imagen o el PDF para continuar.',
}

const zhCN: typeof en = {
  title: '连接 GitHub Copilot',
  code: '在 GitHub 输入此代码以授权 NoteFlow',
  open: '复制代码并打开 GitHub',
  cancel: '取消',
  cancelled: '已取消 Copilot 登录。',
  expired: 'GitHub 代码已过期，请重新连接。',
  auth: 'GitHub 无法授权此连接，请重新登录。',
  scope: 'GitHub 授予的权限超出所请求的个人资料访问范围。NoteFlow 已丢弃该令牌。',
  keyring: '请解锁系统钥匙串以使用 Copilot 订阅。',
  signIn: '请在「设置 → AI」中连接 GitHub Copilot 账号。',
  models: 'GitHub 没有返回已启用的 Copilot 模型。请检查订阅和组织策略。',
  runtime: '无法启动 Copilot 运行时，请重新安装 NoteFlow 后重试。',
  request: 'Copilot 无法完成请求，请检查网络连接、订阅和可用额度。',
  unauthorized: 'GitHub 拒绝了此 Copilot 授权，请在「设置 → AI」中重新连接。',
  quota: '已达到 Copilot 额度或速率上限。请在 GitHub 查看用量并稍后重试。',
  timeout: 'GitHub Copilot 响应超时，请重试。',
  attachment: '此 Copilot 连接仅支持文本，请移除图片或 PDF 后继续。',
}

export const copilotMessages = (lang: Lang) => lang === 'zh-CN' ? zhCN : lang === 'es' ? es : en
