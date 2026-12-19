"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ChatGptHttpError = void 0;
exports.chatGptMessages = chatGptMessages;
exports.assertChatGptResponse = assertChatGptResponse;
const en = {
    keyring: 'Unlock the system keychain to connect ChatGPT.',
    store: 'The saved ChatGPT account could not be opened.',
    busy: 'Another ChatGPT account operation is in progress.',
    signIn: 'Continue with ChatGPT in AI settings to connect your account.',
    identity: 'OpenAI could not verify the selected ChatGPT account. Sign in again.',
    denied: 'ChatGPT plan access was not granted. You can enable it in AI settings.',
    timeout: 'ChatGPT sign-in expired. Start again in AI settings.',
    cancelled: 'ChatGPT sign-in was cancelled.',
    browser: 'Return to NoteFlow to finish signing in.',
    remoteLogout: 'Signed out locally. To confirm disconnection, open ChatGPT Settings → Usage.',
    service: 'ChatGPT could not complete the request.',
    quota: 'ChatGPT usage limit reached. Review your app limit in ChatGPT Settings → Usage.',
    stream: 'ChatGPT stopped before completing the response.',
    tools: 'ChatGPT returned an invalid note action.',
    textOnly: 'This connection accepts text attachments only.',
    models: 'No ChatGPT models are available for this account.',
};
const es = {
    keyring: 'Desbloquea el llavero del sistema para conectar ChatGPT.',
    store: 'No se pudo abrir la cuenta de ChatGPT guardada.',
    busy: 'Hay otra operación de cuenta de ChatGPT en curso.',
    signIn: 'Pulsa Continuar con ChatGPT en los ajustes de IA para conectar tu cuenta.',
    identity: 'OpenAI no pudo verificar la cuenta de ChatGPT seleccionada. Vuelve a iniciar sesión.',
    denied: 'No se concedió acceso al plan de ChatGPT. Puedes habilitarlo en los ajustes de IA.',
    timeout: 'El inicio de sesión de ChatGPT ha caducado. Inícialo de nuevo en los ajustes de IA.',
    cancelled: 'Se canceló el inicio de sesión de ChatGPT.',
    browser: 'Vuelve a NoteFlow para terminar de iniciar sesión.',
    remoteLogout: 'Se cerró la sesión local. Para confirmar la desconexión, abre Ajustes → Uso en ChatGPT.',
    service: 'ChatGPT no pudo completar la petición.',
    quota: 'Has alcanzado un límite de uso de ChatGPT. Revisa el límite de la aplicación en Ajustes → Uso de ChatGPT.',
    stream: 'ChatGPT se detuvo antes de completar la respuesta.',
    tools: 'ChatGPT devolvió una acción de notas no válida.',
    textOnly: 'Esta conexión solo admite adjuntos de texto.',
    models: 'Esta cuenta no tiene modelos de ChatGPT disponibles.',
};
const zhCN = {
    keyring: '请解锁系统钥匙串以连接 ChatGPT。',
    store: '无法打开已保存的 ChatGPT 账号。',
    busy: '正在执行其他 ChatGPT 账号操作。',
    signIn: '请在 AI 设置中选择「使用 ChatGPT 继续」以连接账号。',
    identity: 'OpenAI 无法验证所选 ChatGPT 账号，请重新登录。',
    denied: '尚未授予 ChatGPT 订阅访问权限，可在 AI 设置中启用。',
    timeout: 'ChatGPT 登录已过期，请在 AI 设置中重新开始。',
    cancelled: '已取消 ChatGPT 登录。',
    browser: '返回 NoteFlow 完成登录。',
    remoteLogout: '已在本机退出登录。请打开 ChatGPT「设置 → 用量」确认连接已断开。',
    service: 'ChatGPT 无法完成请求。',
    quota: '已达到 ChatGPT 使用上限。请在 ChatGPT「设置 → 用量」中查看应用限额。',
    stream: 'ChatGPT 在完成回复前停止了响应。',
    tools: 'ChatGPT 返回了无效的笔记操作。',
    textOnly: '此连接仅接受文本附件。',
    models: '此账号没有可用的 ChatGPT 模型。',
};
function chatGptMessages(lang) { return lang === 'zh-CN' ? zhCN : lang === 'es' ? es : en; }
// Only known-format service codes are shown. Never echo token payloads or request bodies.
class ChatGptHttpError extends Error {
    constructor(lang, status, code) {
        const m = chatGptMessages(lang);
        const message = code === 'subscription_sharing_usage_limit_exceeded' ? m.quota : m.service;
        super([message, status || '', /^[a-z][a-z0-9_]{0,80}$/.test(code) ? code : ''].filter(Boolean).join(' '));
        this.status = status;
        this.code = code;
    }
}
exports.ChatGptHttpError = ChatGptHttpError;
async function assertChatGptResponse(res, lang) {
    if (res.ok)
        return;
    const body = await res.json().catch(() => null);
    const code = typeof body?.error === 'string' ? body.error : body?.error?.code;
    throw new ChatGptHttpError(lang, res.status, typeof code === 'string' ? code : '');
}
