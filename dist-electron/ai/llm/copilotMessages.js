"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.copilotMessages = void 0;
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
};
const es = {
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
};
const copilotMessages = (lang) => lang === 'es' ? es : en;
exports.copilotMessages = copilotMessages;
